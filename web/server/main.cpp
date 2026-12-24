// TaxiVis web server: answers trip queries over HTTP and serves the web client.
//
//   taxivis_server DATA.kdtrip [--port 8080] [--host 127.0.0.1] [--client DIR]
//
// For internal use: there is no authentication, so it only listens on this
// computer unless --host says otherwise. The API is described in web/README.md.
#include "Aggregate.hpp"
#include "PopulatedDays.hpp"
#include "third_party/httplib.h"
#include <boost/json.hpp>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <string>

namespace json = boost::json;

struct BadRequest : std::runtime_error { using std::runtime_error::runtime_error; };

// "2012-12-31T00:00" or with seconds, New York wall-clock time.
static uint32_t parseTime(const json::object &request, const char *name)
{
    const json::value *value = request.if_contains(name);
    if (!value || !value->is_string()) throw BadRequest(std::string("missing time: ") + name);
    const std::string text(value->as_string().c_str());
    struct tm local = {};
    int consumed = 0;
    const bool minutes = std::sscanf(text.c_str(), "%4d-%2d-%2dT%2d:%2d%n", &local.tm_year, &local.tm_mon, &local.tm_mday,
                                     &local.tm_hour, &local.tm_min, &consumed) == 5;
    if (minutes && size_t(consumed) < text.size()) {
        int more = 0;
        if (std::sscanf(text.c_str() + consumed, ":%2d%n", &local.tm_sec, &more) != 1 || size_t(consumed + more) != text.size())
            throw BadRequest("invalid time: " + text);
    }
    if (!minutes || local.tm_mon < 1 || local.tm_mon > 12 || local.tm_mday < 1 || local.tm_mday > 31
        || local.tm_hour < 0 || local.tm_hour > 23 || local.tm_min < 0 || local.tm_min > 59 || local.tm_sec < 0 || local.tm_sec > 59)
        throw BadRequest("invalid time: " + text);
    local.tm_year -= 1900;
    local.tm_mon -= 1;
    local.tm_isdst = -1;
    const time_t seconds = mktime(&local);
    if (seconds < 0 || seconds > time_t(UINT32_MAX)) throw BadRequest("time out of range: " + text);
    return uint32_t(seconds);
}

static Polygon parsePolygon(const json::value &value)
{
    Polygon polygon;
    for (const json::value &point : value.as_array()) {
        const json::array &pair = point.as_array();
        if (pair.size() != 2) throw BadRequest("a point is [latitude, longitude]");
        const double lat = pair[0].to_number<double>(), lon = pair[1].to_number<double>();
        if (std::abs(lat) > 90 || std::abs(lon) > 180) throw BadRequest("point out of range");
        polygon.points.push_back({lat, lon});
    }
    if (polygon.points.size() < 3) throw BadRequest("a region needs at least three points");
    return polygon;
}

static std::vector<Constraint> parseConstraints(const json::object &request)
{
    std::vector<Constraint> constraints;
    const json::value *list = request.if_contains("constraints");
    if (!list) return constraints;
    for (const json::value &item : list->as_array()) {
        Constraint constraint;
        const json::object &object = item.as_object();
        if (const json::value *pickup = object.if_contains("pickup")) constraint.pickup = parsePolygon(*pickup);
        if (const json::value *dropoff = object.if_contains("dropoff")) constraint.dropoff = parsePolygon(*dropoff);
        if (constraint.pickup.points.empty() && constraint.dropoff.points.empty())
            throw BadRequest("a constraint needs a pickup or a dropoff region");
        constraints.push_back(constraint);
    }
    return constraints;
}

static std::string dayText(int day)
{
    char text[16];
    std::snprintf(text, sizeof(text), "%04d-%02d-%02d", day / 10000, day / 100 % 100, day % 100);
    return text;
}

static std::string metaResponse(const KdTrip &data)
{
    const std::set<int> days = populatedDayNumbers(data.pickupsPerHour());
    const int initial = initialDay(days, 20130101);
    std::set<int> years;
    for (int day : days) years.insert(day / 10000);
    if (years.empty()) years.insert(initial / 10000);
    return json::serialize(json::object{
        {"trips", data.tripCount()},
        {"initialDay", dayText(initial)},
        {"firstDay", dayText(days.empty() ? initial : *days.begin())},
        {"lastDay", dayText(days.empty() ? initial : *days.rbegin())},
        {"years", json::value_from(years)}});
}

// Little-endian: uint32 total, uint32 drawn, then `drawn` pickup positions and
// `drawn` dropoff positions, each float32 longitude, latitude.
static std::string tripsResponse(const KdTrip &data, const json::object &request)
{
    const uint32_t start = parseTime(request, "start"), end = parseTime(request, "end");
    if (start > end) throw BadRequest("start is after end");
    const Trips trips = queryTrips(data, start, end, parseConstraints(request));
    size_t limit = trips.size();
    if (const json::value *zoom = request.if_contains("zoom")) limit = tripLimit(zoom->to_number<double>());
    const Trips drawn = thinned(trips, limit);

    const uint32_t counts[2] = {uint32_t(trips.size()), uint32_t(drawn.size())};
    std::vector<float> positions;
    positions.reserve(drawn.size() * 4);
    for (const KdTrip::Trip *trip : drawn) { positions.push_back(trip->pickup_long); positions.push_back(trip->pickup_lat); }
    for (const KdTrip::Trip *trip : drawn) { positions.push_back(trip->dropoff_long); positions.push_back(trip->dropoff_lat); }
    std::string body(reinterpret_cast<const char*>(counts), sizeof(counts));
    body.append(reinterpret_cast<const char*>(positions.data()), positions.size() * sizeof(float));
    return body;
}

// Constraints by their "group", 0 when missing. Without constraints there is
// one group, -1, with every trip.
static Groups parseGroups(const json::object &request, const std::vector<Constraint> &constraints)
{
    Groups groups;
    if (constraints.empty()) groups[-1].push_back(Constraint());
    for (size_t i = 0; i < constraints.size(); ++i) {
        const json::value *group = request.at("constraints").as_array()[i].as_object().if_contains("group");
        const int index = group ? group->to_number<int>() : 0;
        if (index < 0) throw BadRequest("a group is not negative");
        groups[index].push_back(constraints[i]);
    }
    return groups;
}

static int parseBins(const json::object &request)
{
    const int bins = request.at("bins").to_number<int>();
    if (bins < 1 || bins > 10000) throw BadRequest("bins must be between 1 and 10000");
    return bins;
}

template <class Value>
static Value parseAttribute(const json::object &request, const char *name, const std::map<std::string, Value> &attributes)
{
    const auto found = attributes.find(request.at(name).as_string().c_str());
    if (found == attributes.end()) throw BadRequest(std::string("unknown attribute: ") + name);
    return found->second;
}

static const size_t kScatterLimit = 20000; // points sent for all the groups together

static std::string aggregateResponse(const KdTrip &data, const json::object &request)
{
    const uint32_t start = parseTime(request, "start"), end = parseTime(request, "end");
    if (start > end) throw BadRequest("start is after end");
    const std::vector<Constraint> constraints = parseConstraints(request);
    const Groups groups = parseGroups(request, constraints);
    const std::string plot(request.at("plot").as_string().c_str());
    json::object response{{"plot", plot}};
    json::array list;

    if (plot == "series") {
        const SlotValue value = parseAttribute(request, "attribute", seriesAttributes());
        const int bins = parseBins(request);
        for (const auto &group : timeSeries(queryTrips(data, start, end, constraints), groups, start, end, bins)) {
            json::array values;
            for (const Slot &slot : group.second) values.push_back(value(slot));
            list.push_back(json::object{{"group", group.first}, {"values", std::move(values)}});
        }
        response["start"] = start;
        response["end"] = end;
        response["width"] = slotWidth(start, end, bins);
    } else if (plot == "histogram") {
        const TripValue value = parseAttribute(request, "attribute", histogramAttributes());
        const int bins = parseBins(request);
        const Histogram result = histogram(queryTrips(data, start, end, constraints), groups, value, bins);
        for (const auto &group : result.counts)
            list.push_back(json::object{{"group", group.first}, {"values", json::value_from(group.second)}});
        response["low"] = result.low;
        response["high"] = result.high;
    } else if (plot == "scatter") {
        const TripCoordinate x = parseAttribute(request, "x", scatterAttributes()), y = parseAttribute(request, "y", scatterAttributes());
        std::map<int, Trips> members;
        size_t total = 0, drawn = 0;
        const Trips trips = queryTrips(data, start, end, constraints);
        for (const auto &group : groups) total += (members[group.first] = tripsInGroup(trips, group.second)).size();
        for (auto &group : members) {
            // Every group keeps the same share, and the ranges cover every trip.
            const size_t limit = total <= kScatterLimit ? group.second.size() : (group.second.size() * kScatterLimit + total - 1) / total;
            const Trips some = thinned(group.second, limit);
            json::array xs, ys;
            for (const KdTrip::Trip *trip : some) { xs.push_back(x(*trip)); ys.push_back(y(*trip)); }
            drawn += some.size();
            list.push_back(json::object{{"group", group.first}, {"x", std::move(xs)}, {"y", std::move(ys)}});
        }
        for (const auto &axis : {std::make_pair("xRange", x), std::make_pair("yRange", y)}) {
            double low = 0, high = 0;
            for (size_t i = 0; i < trips.size(); ++i) {
                const double value = axis.second(*trips[i]);
                low = i ? std::min(low, value) : value;
                high = i ? std::max(high, value) : value;
            }
            response[axis.first] = json::array{low, high};
        }
        response["total"] = total;
        response["drawn"] = drawn;
    } else throw BadRequest("unknown plot: " + plot);
    response["groups"] = std::move(list);
    return json::serialize(response);
}

int main(int argc, char **argv)
{
    setenv("TZ", "America/New_York", 1); // before any thread starts
    tzset();

    std::string file, host = "127.0.0.1", client;
    int port = 8080;
    for (int i = 1; i < argc; ++i) {
        const std::string option = argv[i];
        if (option == "--port" && i + 1 < argc) port = std::atoi(argv[++i]);
        else if (option == "--host" && i + 1 < argc) host = argv[++i];
        else if (option == "--client" && i + 1 < argc) client = argv[++i];
        else if (file.empty() && option[0] != '-') file = option;
        else { file.clear(); break; }
    }
    if (file.empty()) {
        std::cerr << "Usage: taxivis_server DATA.kdtrip [--port 8080] [--host 127.0.0.1] [--client DIR]\n";
        return 2;
    }

    try {
        const KdTrip data(file);
        const std::string meta = metaResponse(data);
        httplib::Server server;
        server.set_payload_max_length(1 << 20);
        if (!client.empty() && !server.set_mount_point("/", client)) throw std::runtime_error("no such directory: " + client);

        server.Get("/api/meta", [&](const httplib::Request &, httplib::Response &response) {
            response.set_content(meta, "application/json");
        });
        const auto post = [&](const char *path, std::string (*answer)(const KdTrip &, const json::object &), const char *type) {
            server.Post(path, [&data, answer, type](const httplib::Request &request, httplib::Response &response) {
                const auto fail = [&](const std::string &message) {
                    response.status = 400;
                    response.set_content(json::serialize(json::object{{"error", message}}), "application/json");
                };
                json::value parsed;
                try {
                    parsed = json::parse(request.body);
                    response.set_content(answer(data, parsed.as_object()), type);
                } catch (const BadRequest &error) {
                    fail(error.what());
                } catch (const boost::system::system_error &) { // malformed JSON or a value of the wrong type
                    fail("malformed request");
                } catch (const std::out_of_range &) { // a missing value, in some Boost versions
                    fail("malformed request");
                }
            });
        };
        post("/api/trips", tripsResponse, "application/octet-stream");
        post("/api/aggregate", aggregateResponse, "application/json");

        // Port 0 picks a free one.
        const bool bound = port == 0 ? (port = server.bind_to_any_port(host)) > 0 : server.bind_to_port(host, port);
        if (!bound) throw std::runtime_error("cannot listen on " + host + ":" + std::to_string(port));
        std::cout << data.tripCount() << " trips\nTaxiVis: http://" << (host == "0.0.0.0" ? "localhost" : host) << ':' << port << std::endl;
        return server.listen_after_bind() ? 0 : 1;
    } catch (const std::exception &error) {
        std::cerr << "taxivis_server: " << error.what() << std::endl;
        return 1;
    }
}
