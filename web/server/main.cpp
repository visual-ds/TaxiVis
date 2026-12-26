// TaxiVis web server: answers trip queries over HTTP and serves the web client.
//
//   taxivis_server DATA.kdtrip [--port 8080] [--host 127.0.0.1] [--client DIR] [--neighborhoods FILE]
//                  [--streets FILE] [--sample RATE] [--weather FILE] [--ask PROGRAM] [--zones FILE]
//
// For internal use: there is no authentication, so it only listens on this
// computer unless --host says otherwise. The API is described in web/README.md.
#include "Aggregate.hpp"
#include "Ask.hpp"
#include "Calendar.hpp"
#include "Export.hpp"
#include "HeatMap.hpp"
#include "Neighborhoods.hpp"
#include "PlaceHours.hpp"
#include "Routes.hpp"
#include "Similar.hpp"
#include "Unusual.hpp"
#include "Why.hpp"
#include <memory>
#include "PopulatedDays.hpp"
#include "third_party/httplib.h"
#include <boost/json.hpp>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <string>

namespace json = boost::json;

struct BadRequest : std::runtime_error { using std::runtime_error::runtime_error; };
// What the server needs from elsewhere did not answer: the request itself was fine.
struct Unavailable : std::runtime_error { using std::runtime_error::runtime_error; };

// What is known of the data set as a whole, set once before serving.
static struct {
    double rate = 1;       // it keeps one trip in so many (--sample)
    bool cardTips = false; // tips are recorded for some payment codes and not for others
    bool zoned = false;    // a trip is known by the zones it starts and ends in, and is placed at their points (--zones)
    std::vector<uint32_t> services; // of the trips by zone: yellow taxis, Uber, Lyft
} dataset;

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

static Period parsePeriod(const json::object &object)
{
    const Period period = {parseTime(object, "start"), parseTime(object, "end")};
    if (period.start > period.end) throw BadRequest("start is after end");
    return period;
}

// "ranges", or a single one given by "start" and "end".
static std::vector<Period> parsePeriods(const json::object &request)
{
    const json::value *ranges = request.if_contains("ranges");
    if (!ranges) return {parsePeriod(request)};
    std::vector<Period> periods;
    for (const json::value &range : ranges->as_array()) periods.push_back(parsePeriod(range.as_object()));
    if (periods.empty()) throw BadRequest("no time ranges");
    if (periods.size() > 5000) throw BadRequest("too many time ranges");
    return periods;
}

// "reference": the same selection in other times, to tell what is usual. Each is
// a list with a range for each range of the selection.
static std::vector<std::vector<Period>> parseReference(const json::object &request, size_t ranges)
{
    std::vector<std::vector<Period>> out;
    const json::value *list = request.if_contains("reference");
    if (!list) return out;
    for (const json::value &each : list->as_array()) {
        std::vector<Period> periods;
        for (const json::value &range : each.as_array()) periods.push_back(parsePeriod(range.as_object()));
        if (periods.size() != ranges) throw BadRequest("a reference needs a range for each range of the selection");
        out.push_back(periods);
    }
    if (out.size() > 32) throw BadRequest("too many references");
    return out;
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

template <class Value>
static Value parseAttribute(const json::object &request, const char *name, const std::map<std::string, Value> &attributes)
{
    const auto found = attributes.find(request.at(name).as_string().c_str());
    if (found == attributes.end()) throw BadRequest(std::string("unknown attribute: ") + name);
    return found->second;
}

// "filters": [{attribute, min?, max?}], of the attributes a filter can be about.
static std::vector<Filter> parseFilters(const json::object &request)
{
    std::vector<Filter> filters;
    const json::value *list = request.if_contains("filters");
    if (!list) return filters;
    for (const json::value &item : list->as_array()) {
        const json::object &object = item.as_object();
        Filter filter;
        filter.value = parseAttribute(object, "attribute", filterAttributes());
        if (const json::value *min = object.if_contains("min")) filter.min = min->to_number<float>();
        if (const json::value *max = object.if_contains("max")) filter.max = max->to_number<float>();
        filters.push_back(filter);
    }
    return filters;
}

// The trips a request is about: of its time ranges, regions and filters.
static Trips selectedTrips(const KdTrip &data, const std::vector<Period> &periods, const std::vector<Constraint> &constraints,
                           const std::vector<Filter> &filters)
{
    return filtered(queryTrips(data, periods, constraints), filters);
}

// How many trips of the data are in the periods, wherever they are: what the
// sampling error of a selection is measured against.
static Sampling samplingOf(const KdTrip &data, const std::vector<Period> &periods, const Trips &selected, bool everything)
{
    Sampling sampling{dataset.rate, int(periods.size()), double(selected.size()), everything};
    if (sampling.sampled() && !everything) sampling.all = double(queryTrips(data, periods, {}).size());
    return sampling;
}

// Whether tips are taken over card trips only: "tips": "all" asks for every trip.
static bool cardTipsOnly(const json::object &request)
{
    const json::value *tips = request.if_contains("tips");
    if (!tips) return dataset.cardTips;
    const std::string choice(tips->as_string().c_str());
    if (choice != "card" && choice != "all") throw BadRequest("tips is card or all");
    return dataset.cardTips && choice == "card";
}

// Three lists, of what is usual for each value of a series or of a map: null where it is not known.
struct UsualLists {
    json::array median, low, high;
    void add(const Usual &usual) {
        median.push_back(usual.known ? json::value(usual.median) : json::value(nullptr));
        low.push_back(usual.known ? json::value(usual.low) : json::value(nullptr));
        high.push_back(usual.known ? json::value(usual.high) : json::value(nullptr));
    }
    json::object take() { return json::object{{"median", std::move(median)}, {"low", std::move(low)}, {"high", std::move(high)}}; }
};

// The references with trips: a period the data does not cover, like a missing year, says nothing.
static std::vector<std::vector<Period>> covered(const KdTrip &data, const std::vector<std::vector<Period>> &reference)
{
    std::vector<std::vector<Period>> out;
    for (const std::vector<Period> &periods : reference) if (!queryTrips(data, periods, {}).empty()) out.push_back(periods);
    return out;
}

static json::value marginValue(double margin)
{
    return margin < 0 ? json::value(nullptr) : json::value(margin);
}

static std::string dayText(int day)
{
    char text[16];
    std::snprintf(text, sizeof(text), "%04d-%02d-%02d", day / 10000, day / 100 % 100, day % 100);
    return text;
}

// What each day of the years of the data was like: its kind, the holiday it is, and its weather when known.
static std::string daysResponse(const KdTrip &data, const Calendar &calendar)
{
    const std::set<int> populated = populatedDayNumbers(data.pickupsPerHour());
    json::array days;
    if (!populated.empty()) {
        struct tm local = {};
        local.tm_year = *populated.begin() / 10000 - 1900;
        local.tm_mday = 1; // from the first of January of the first year
        local.tm_hour = 12;
        for (;; ++local.tm_mday) {
            local.tm_isdst = -1;
            mktime(&local); // the next day, whatever the month
            const int day = (local.tm_year + 1900) * 10000 + (local.tm_mon + 1) * 100 + local.tm_mday;
            if (day / 10000 > *populated.rbegin() / 10000) break;
            json::object entry{{"day", dayText(day)}};
            const std::string kind = calendar.kind(day), holiday = Calendar::holiday(day);
            if (!kind.empty()) entry["kind"] = kind;
            if (!holiday.empty()) entry["holiday"] = holiday;
            const Weather weather = calendar.weather(day);
            if (!std::isnan(weather.rain)) entry["rain"] = weather.rain;
            if (!std::isnan(weather.snow)) entry["snow"] = weather.snow;
            if (!std::isnan(weather.high)) entry["high"] = weather.high;
            if (!std::isnan(weather.low)) entry["low"] = weather.low;
            days.push_back(std::move(entry));
        }
    }
    return json::serialize(json::object{{"weather", calendar.hasWeather()}, {"days", std::move(days)}});
}

static std::string metaResponse(const KdTrip &data, bool neighborhoods, bool streets, bool ask)
{
    json::array services;
    for (uint32_t service : dataset.services) services.push_back(json::object{{"id", service}, {"name", serviceName(service)}});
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
        {"years", json::value_from(years)},
        {"neighborhoods", neighborhoods},
        {"streets", streets},
        {"sampleRate", dataset.rate},
        {"cardTips", dataset.cardTips},
        {"ask", ask},
        {"zones", dataset.zoned},
        {"services", std::move(services)}});
}

// Little-endian: uint32 total, uint32 drawn, float64 estimate of the real trips
// and float64 half its 95% interval, then `drawn` pickup positions and `drawn`
// dropoff positions, each float32 longitude, latitude.
static std::string tripsResponse(const KdTrip &data, const json::object &request)
{
    const std::vector<Period> periods = parsePeriods(request);
    const std::vector<Constraint> constraints = parseConstraints(request);
    const std::vector<Filter> filters = parseFilters(request);
    const Trips trips = selectedTrips(data, periods, constraints, filters);
    const Estimate real = samplingOf(data, periods, trips, constraints.empty() && filters.empty()).count(double(trips.size()));
    size_t limit = trips.size();
    if (const json::value *zoom = request.if_contains("zoom")) limit = tripLimit(zoom->to_number<double>());
    const Trips drawn = thinned(trips, limit);

    const uint32_t counts[2] = {uint32_t(trips.size()), uint32_t(drawn.size())};
    std::vector<float> positions;
    positions.reserve(drawn.size() * 4);
    for (const KdTrip::Trip *trip : drawn) { positions.push_back(trip->pickup_long); positions.push_back(trip->pickup_lat); }
    for (const KdTrip::Trip *trip : drawn) { positions.push_back(trip->dropoff_long); positions.push_back(trip->dropoff_lat); }
    const double estimate[2] = {real.value, real.margin};
    std::string body(reinterpret_cast<const char*>(counts), sizeof(counts));
    body.append(reinterpret_cast<const char*>(estimate), sizeof(estimate));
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

static const size_t kScatterLimit = 20000; // points sent for all the groups together

static std::string aggregateResponse(const KdTrip &data, const json::object &request)
{
    const std::vector<Period> periods = parsePeriods(request);
    const std::vector<Constraint> constraints = parseConstraints(request);
    const std::vector<Filter> filters = parseFilters(request);
    const json::value *option = request.if_contains("compare");
    const bool compare = option && option->as_bool();
    // Either the trips of all the periods by region group, or those of each
    // period, whose series all start together and last as the longest one.
    // `everything` holds, for each of them, all the trips of the data in the same
    // time: what the sampling error is measured against. It is only needed, and
    // only filled in, when the data is a sample and something narrows the selection.
    Members members, everything;
    Groups groups;
    const bool narrowed = dataset.rate > 1 && !(constraints.empty() && filters.empty());
    uint32_t start = periods.front().start, end = periods.back().end;
    if (compare) {
        uint32_t longest = 0;
        for (size_t i = 0; i < periods.size(); ++i) {
            members[int(i) + 1] = selectedTrips(data, {periods[i]}, constraints, filters);
            if (narrowed) everything[int(i) + 1] = queryTrips(data, periods[i].start, periods[i].end, {});
            longest = std::max(longest, periods[i].end - periods[i].start);
        }
        end = start + longest;
    } else {
        for (const Period &period : periods) { start = std::min(start, period.start); end = std::max(end, period.end); }
        groups = parseGroups(request, constraints);
        members = membersOf(selectedTrips(data, periods, constraints, filters), groups);
        if (narrowed) {
            const Trips all = queryTrips(data, periods, {});
            for (const auto &group : members) everything[group.first] = all;
        }
    }
    const auto allOf = [&](int group) -> const Trips & { return narrowed ? everything.at(group) : members.at(group); };
    const bool cardTips = cardTipsOnly(request);
    const auto cardOnly = [&] { // tips are only known for these
        for (auto &group : members)
            group.second.erase(std::remove_if(group.second.begin(), group.second.end(), [](const KdTrip::Trip *trip) { return !paidByCard(*trip); }),
                               group.second.end());
    };
    const std::string plot(request.at("plot").as_string().c_str());
    json::object response{{"plot", plot}};
    json::array list;

    if (plot == "series") {
        const SlotEstimate estimate = parseAttribute(request, "attribute", seriesEstimates());
        const int bins = parseBins(request);
        // The same series in each reference, moved in time to start where this one does.
        const std::vector<std::vector<Period>> asked = parseReference(request, periods.size());
        if (compare && !asked.empty()) throw BadRequest("a reference does not go with compare");
        const std::vector<std::vector<Period>> reference = covered(data, asked);
        std::vector<Members> elsewhere;
        for (const std::vector<Period> &each : reference) elsewhere.push_back(membersOf(selectedTrips(data, each, constraints, filters), groups));
        if (!asked.empty()) response["references"] = json::object{{"asked", asked.size()}, {"used", reference.size()}, {"needed", kFewPeriods}};
        for (const auto &group : members) {
            const uint32_t from = compare ? periods[group.first - 1].start : start;
            const std::vector<Slot> slots = timeSeries(group.second, from, from + (end - start), bins);
            // The same slots stand for every trip when nothing narrows the selection: then there is no error to speak of.
            const std::vector<Slot> others = narrowed ? timeSeries(allOf(group.first), from, from + (end - start), bins) : std::vector<Slot>();
            const std::vector<Slot> &all = narrowed ? others : slots;
            json::array values, margins;
            for (int i = 0; i < bins; ++i) {
                const Estimate each = estimate(slots[i], all[i], dataset.rate, cardTips);
                values.push_back(each.value);
                margins.push_back(marginValue(each.margin));
            }
            json::object series{{"group", group.first}, {"values", std::move(values)}, {"margins", std::move(margins)}};
            if (!asked.empty()) {
                std::vector<std::vector<double>> seen(bins);
                for (size_t k = 0; k < reference.size(); ++k) {
                    const int64_t moved = int64_t(from) + int64_t(reference[k][0].start) - int64_t(periods[0].start);
                    const std::vector<Slot> there = timeSeries(elsewhere[k].at(group.first), uint32_t(moved), uint32_t(moved + (end - start)), bins);
                    for (int i = 0; i < bins; ++i) {
                        const Estimate each = estimate(there[i], there[i], dataset.rate, cardTips);
                        if (each.margin >= 0) seen[i].push_back(each.value); // a mean of too few trips says nothing
                    }
                }
                UsualLists usual;
                for (int i = 0; i < bins; ++i) usual.add(Usual(seen[i]));
                series["usual"] = usual.take();
            }
            list.push_back(std::move(series));
        }
        response["start"] = start;
        response["end"] = end;
        response["width"] = slotWidth(start, end, bins);
    } else if (plot == "histogram") {
        const TripValue value = parseAttribute(request, "attribute", histogramAttributes());
        const int bins = parseBins(request);
        if (cardTips && std::string(request.at("attribute").as_string().c_str()) == "tip") cardOnly();
        const Histogram result = histogram(members, value, bins);
        for (const auto &group : result.counts) {
            const Sampling sampling{dataset.rate, int(compare ? 1 : periods.size()), double(allOf(group.first).size())};
            json::array values, margins;
            for (uint32_t count : group.second) {
                const Estimate each = sampling.count(count);
                values.push_back(each.value);
                margins.push_back(each.margin);
            }
            list.push_back(json::object{{"group", group.first}, {"values", std::move(values)}, {"margins", std::move(margins)}});
        }
        response["low"] = result.low;
        response["high"] = result.high;
    } else if (plot == "scatter") {
        const TripCoordinate x = parseAttribute(request, "x", scatterAttributes()), y = parseAttribute(request, "y", scatterAttributes());
        const TripCoordinate tip = scatterAttributes().at("tip");
        if (cardTips && (x == tip || y == tip)) cardOnly();
        size_t total = 0, drawn = 0;
        for (const auto &group : members) total += group.second.size();
        for (const auto &group : members) {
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
            bool any = false;
            for (const auto &group : members) for (const KdTrip::Trip *trip : group.second) {
                const double value = axis.second(*trip);
                low = any ? std::min(low, value) : value;
                high = any ? std::max(high, value) : value;
                any = true;
            }
            response[axis.first] = json::array{low, high};
        }
        response["total"] = total;
        response["drawn"] = drawn;
    } else throw BadRequest("unknown plot: " + plot);
    response["groups"] = std::move(list);
    response["tips"] = cardTips ? "card" : "all";
    return json::serialize(response);
}

// Which ends of the trips a map layer counts.
static std::string endsOf(const json::object &request)
{
    const std::string ends(request.at("ends").as_string().c_str());
    if (ends != "pickup" && ends != "dropoff" && ends != "either") throw BadRequest("unknown ends: " + ends);
    return ends;
}

// Little-endian: uint32 trips, uint32 side, float64 estimate of the real trips,
// float64 half its 95% interval and float64 the real trips of the busiest spot,
// 256 palette entries as RGBA bytes, then side * side palette positions by rows
// from the northwest corner.
static std::string heatMapResponse(const KdTrip &data, const json::object &request)
{
    const std::vector<Period> periods = parsePeriods(request);
    const std::string ends = endsOf(request);
    // Every step-th pixel, for small maps.
    const json::value *value = request.if_contains("step");
    const int step = value ? value->to_number<int>() : 1;
    if (step != 1 && step != 2 && step != 4) throw BadRequest("step must be 1, 2 or 4");
    double seconds = 0;
    for (const Period &period : periods) seconds += period.end - period.start;
    const std::vector<Constraint> constraints = parseConstraints(request);
    const std::vector<Filter> filters = parseFilters(request);
    const Trips trips = selectedTrips(data, periods, constraints, filters);
    const Estimate real = samplingOf(data, periods, trips, constraints.empty() && filters.empty()).count(double(trips.size()));
    const json::value *relative = request.if_contains("relative");
    const HeatMap map(trips, ends != "dropoff", ends != "pickup", std::max(1.0, seconds) / 3600, relative && relative->as_bool());

    const uint32_t header[2] = {uint32_t(trips.size()), uint32_t(HeatMap::kSize / step)};
    const double estimate[3] = {real.value, real.margin, dataset.rate * map.most};
    std::string body(reinterpret_cast<const char*>(header), sizeof(header));
    body.append(reinterpret_cast<const char*>(estimate), sizeof(estimate));
    body.reserve(body.size() + 1024 + size_t(header[1]) * header[1]);
    for (uint32_t color : HeatMap::palette()) for (int shift : {16, 8, 0, 24}) body.push_back(char(color >> shift & 255));
    for (int y = 0; y < HeatMap::kSize; y += step)
        for (int x = 0; x < HeatMap::kSize; x += step) body.push_back(char(map.pixels[size_t(y) * HeatMap::kSize + x]));
    return body;
}

static std::string exportResponse(const KdTrip &data, const json::object &request)
{
    return csvExport(selectedTrips(data, parsePeriods(request), parseConstraints(request), parseFilters(request)));
}

int main(int argc, char **argv)
{
    setenv("TZ", "America/New_York", 1); // before any thread starts
    tzset();

    std::string file, host = "127.0.0.1", client, neighborhoodFile, streetFile, weatherFile, askProgram, zoneFile;
    double rate = 1;
    int port = 8080;
    for (int i = 1; i < argc; ++i) {
        const std::string option = argv[i];
        if (option == "--port" && i + 1 < argc) port = std::atoi(argv[++i]);
        else if (option == "--host" && i + 1 < argc) host = argv[++i];
        else if (option == "--client" && i + 1 < argc) client = argv[++i];
        else if (option == "--neighborhoods" && i + 1 < argc) neighborhoodFile = argv[++i];
        else if (option == "--streets" && i + 1 < argc) streetFile = argv[++i];
        else if (option == "--weather" && i + 1 < argc) weatherFile = argv[++i];
        else if (option == "--ask" && i + 1 < argc) askProgram = argv[++i];
        else if (option == "--zones" && i + 1 < argc) zoneFile = argv[++i];
        else if (option == "--sample" && i + 1 < argc) rate = std::atof(argv[++i]);
        else if (file.empty() && option[0] != '-') file = option;
        else { file.clear(); break; }
    }
    if (file.empty() || !(rate >= 1)) {
        std::cerr << "Usage: taxivis_server DATA.kdtrip [--port 8080] [--host 127.0.0.1] [--client DIR] [--neighborhoods FILE] [--streets FILE]\n"
                     "                      [--sample RATE]   the data keeps one trip in RATE, taken in order of pickup\n"
                     "                      [--weather FILE]  daily summaries of a weather station, to choose days by their weather\n"
                     "                      [--zones FILE]    the trips are known by zone, not by point: the points of the zones\n"
                     "                                        that --neighborhoods outlines (src/preprocess/tlc_zones.py)\n"
                     "                      [--ask PROGRAM]   reads a question in words into a query (web/ask/ask.ts): it sends the\n"
                     "                                        question, never trips, to a language model outside this computer\n";
        return 2;
    }

    try {
        KdTrip loaded(file);
        dataset.zoned = !zoneFile.empty();
        // Which payment codes record tips: at least half of their trips have one.
        // The data distinguishes them when a common code almost never does. With
        // trips by zone, the codes are the taxis': a for-hire trip is paid in its
        // application, and its records carry the code of a card.
        {
            std::array<uint64_t, 256> trips{}, tipped{};
            std::array<uint64_t, 5> ofService{};
            uint64_t taxis = 0;
            for (auto trip = loaded.begin(); trip != loaded.end(); trip++) {
                if (dataset.zoned) ++ofService[std::min<uint32_t>(trip->field1, 4)];
                if (dataset.zoned && trip->field1 > kYellow) continue;
                ++taxis;
                ++trips[trip->payment_type];
                tipped[trip->payment_type] += trip->tip_amount > 0;
            }
            bool card = false, cash = false;
            for (int code = 0; code < 256; ++code) {
                if (trips[code] * 200 < taxis) continue; // under 0.5% of the trips
                cardCodes()[code] = tipped[code] * 2 >= trips[code];
                card = card || cardCodes()[code];
                cash = cash || (trips[code] * 20 >= taxis && tipped[code] * 20 <= trips[code]);
            }
            dataset.cardTips = card && cash;
            if (!dataset.cardTips) cardCodes().fill(false);
            // The services with a share of the trips worth telling apart.
            for (uint32_t service = 1; service <= 4; ++service)
                if (ofService[service] * 200 >= loaded.tripCount()) dataset.services.push_back(service);
            if (dataset.services.size() < 2) dataset.services.clear();
        }
        dataset.rate = rate;
        const KdTrip &data = loaded;
        std::unique_ptr<const Neighborhoods> neighborhoods;
        if (!neighborhoodFile.empty()) neighborhoods.reset(new Neighborhoods(neighborhoodFile));
        std::string outlines = neighborhoods ? neighborhoods->geoJson() : std::string();
        if (dataset.zoned) {
            // The point the trips of each zone are at, and its borough: lines of "number longitude latitude borough: name",
            // in the order of the outlines.
            if (!neighborhoods) throw std::runtime_error("--zones needs the outlines of the zones, as --neighborhoods");
            std::ifstream in(zoneFile);
            if (!in) throw std::runtime_error("cannot read " + zoneFile);
            json::value all = json::parse(outlines);
            json::array &features = all.as_object()["features"].as_array();
            size_t zone = 0;
            for (std::string line; std::getline(in, line); ++zone) {
                int number;
                double lon, lat;
                char borough[64];
                if (std::sscanf(line.c_str(), "%d %lf %lf %63[^:]", &number, &lon, &lat, borough) != 4 || zone >= features.size() || number != int(zone) + 1)
                    throw std::runtime_error("the zones of " + zoneFile + " are not those of " + neighborhoodFile);
                if (neighborhoods->find(lat, lon) != int(zone)) throw std::runtime_error("the point of zone " + std::to_string(number) + " is not in its outline");
                json::object &properties = features[zone].as_object()["properties"].as_object();
                properties["point"] = json::array{lon, lat};
                properties["borough"] = borough;
            }
            if (zone != features.size()) throw std::runtime_error("the zones of " + zoneFile + " are not those of " + neighborhoodFile);
            outlines = json::serialize(all);
        }
        // Trips by neighborhood and hour, counted once: what looks at many places and hours reads it.
        std::unique_ptr<const PlaceHours> placeHours;
        if (neighborhoods) placeHours.reset(new PlaceHours(data, *neighborhoods));
        std::unique_ptr<const CityMap> streets;
        if (!streetFile.empty()) streets.reset(new CityMap(streetFile.c_str()));
        // The program that reads questions: run as it is when it can be, and by Node otherwise.
        std::vector<std::string> ask;
        if (!askProgram.empty()) {
            if (access(askProgram.c_str(), R_OK) != 0) throw std::runtime_error("no such program: " + askProgram);
            if (access(askProgram.c_str(), X_OK) != 0) ask.push_back("node");
            ask.push_back(askProgram);
            signal(SIGPIPE, SIG_IGN); // a program that ends before reading its input is an error to report, not to die of
        }
        const std::string meta = metaResponse(data, bool(neighborhoods), bool(streets), !ask.empty());
        const Calendar calendar = weatherFile.empty() ? Calendar() : Calendar(weatherFile);
        const std::string days = daysResponse(data, calendar);
        httplib::Server server;
        server.set_payload_max_length(1 << 20);
        if (!client.empty() && !server.set_mount_point("/", client)) throw std::runtime_error("no such directory: " + client);

        server.Get("/api/meta", [&](const httplib::Request &, httplib::Response &response) {
            response.set_content(meta, "application/json");
        });
        server.Get("/api/days", [&](const httplib::Request &, httplib::Response &response) {
            response.set_content(days, "application/json");
        });
        typedef std::function<std::string(const KdTrip &, const json::object &)> Answer;
        const auto post = [&](const char *path, Answer answer, const char *type) {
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
                } catch (const Unavailable &error) {
                    fail(error.what());
                    response.status = 502;
                } catch (const boost::system::system_error &) { // malformed JSON or a value of the wrong type
                    fail("malformed request");
                } catch (const std::out_of_range &) { // a missing value, in some Boost versions
                    fail("malformed request");
                }
            });
        };
        post("/api/trips", tripsResponse, "application/octet-stream");
        post("/api/aggregate", aggregateResponse, "application/json");
        post("/api/heatmap", heatMapResponse, "application/octet-stream");
        post("/api/export", exportResponse, "text/csv");
        if (neighborhoods) {
            server.Get("/api/neighborhoods", [&](const httplib::Request &, httplib::Response &response) {
                response.set_content(outlines, "application/geo+json");
            });
            // Trips of each neighborhood, in the order of the outlines.
            post("/api/neighborhoods", [&](const KdTrip &trips, const json::object &request) {
                const std::vector<Period> periods = parsePeriods(request);
                const std::vector<Constraint> constraints = parseConstraints(request);
                const std::vector<Filter> filters = parseFilters(request);
                const Trips selected = selectedTrips(trips, periods, constraints, filters);
                // With an origin, where its pickups are dropped off.
                if (const json::value *origin = request.if_contains("origin")) {
                    const int64_t id = origin->to_number<int64_t>();
                    if (id < 0 || id >= int64_t(neighborhoods->size())) throw BadRequest("unknown neighborhood");
                    return json::serialize(json::object{{"counts", json::value_from(neighborhoods->destinations(selected, size_t(id)))}});
                }
                const std::string ends = endsOf(request);
                // `counts` are the trips in the data; `estimates` the real trips, and `margins` half their 95% intervals.
                const std::vector<uint32_t> counts = neighborhoods->counts(selected, ends != "dropoff", ends != "pickup");
                Sampling sampling = samplingOf(trips, periods, selected, constraints.empty() && filters.empty());
                sampling.whole = false; // a neighborhood is never all the trips
                json::array estimates, margins;
                for (uint32_t count : counts) {
                    const Estimate each = sampling.count(count);
                    estimates.push_back(each.value);
                    margins.push_back(each.margin);
                }
                json::object answer{{"counts", json::value_from(counts)}, {"estimates", std::move(estimates)}, {"margins", std::move(margins)}};
                // With a reference, what each neighborhood usually has.
                const std::vector<std::vector<Period>> asked = parseReference(request, periods.size());
                if (!asked.empty()) {
                    const std::vector<std::vector<Period>> reference = covered(trips, asked);
                    std::vector<std::vector<double>> seen(counts.size());
                    for (const std::vector<Period> &each : reference) {
                        const std::vector<uint32_t> there =
                            neighborhoods->counts(selectedTrips(trips, each, constraints, filters), ends != "dropoff", ends != "pickup");
                        for (size_t i = 0; i < there.size(); ++i) seen[i].push_back(dataset.rate * there[i]);
                    }
                    UsualLists usual;
                    for (const std::vector<double> &each : seen) usual.add(Usual(each));
                    answer["usual"] = usual.take();
                    answer["references"] = json::object{{"asked", asked.size()}, {"used", reference.size()}, {"needed", kFewPeriods}};
                }
                return json::serialize(answer);
            }, "application/json");
        }

        if (neighborhoods) {
            // The trips of the selection from each neighborhood to each other, for those with most of them: `places`
            // in that order, and `counts`, `estimates` and `margins` by rows from each origin, with one more row and
            // one more in each row for everywhere else.
            post("/api/flows", [&](const KdTrip &trips, const json::object &request) {
                const std::vector<Period> periods = parsePeriods(request);
                const std::vector<Constraint> constraints = parseConstraints(request);
                const std::vector<Filter> filters = parseFilters(request);
                const json::value *most = request.if_contains("limit");
                const int64_t limit = most ? most->to_number<int64_t>() : 10;
                if (limit < 1 || limit > 40) throw BadRequest("limit must be between 1 and 40");
                const Trips selected = selectedTrips(trips, periods, constraints, filters);
                const std::vector<uint32_t> all = neighborhoods->flows(selected);
                const size_t side = neighborhoods->size() + 1;
                // The neighborhoods with most trips starting or ending in them, the busiest first.
                std::vector<std::pair<uint64_t, size_t>> busy;
                for (size_t place = 0; place + 1 < side; ++place) {
                    uint64_t ends = 0;
                    for (size_t other = 0; other < side; ++other) ends += all[place * side + other] + all[other * side + place];
                    if (ends) busy.push_back({ends, place});
                }
                std::sort(busy.begin(), busy.end(), [](const auto &a, const auto &b) { return a.first != b.first ? a.first > b.first : a.second < b.second; });
                if (busy.size() > size_t(limit)) busy.resize(size_t(limit));
                // Each neighborhood kept has its row and column; the others go with everywhere else, the last.
                std::vector<size_t> position(side, busy.size());
                json::array places;
                for (size_t i = 0; i < busy.size(); ++i) {
                    position[busy[i].second] = i;
                    places.push_back(json::object{{"place", busy[i].second}, {"name", neighborhoods->name(busy[i].second)}});
                }
                const size_t kept = busy.size() + 1;
                std::vector<uint32_t> counts(kept * kept, 0);
                for (size_t from = 0; from < side; ++from)
                    for (size_t to = 0; to < side; ++to) counts[position[from] * kept + position[to]] += all[from * side + to];
                Sampling sampling = samplingOf(trips, periods, selected, constraints.empty() && filters.empty());
                sampling.whole = false; // a flow is never all the trips
                json::array rows, estimates, margins;
                for (size_t from = 0; from < kept; ++from) {
                    json::array row, real, margin;
                    for (size_t to = 0; to < kept; ++to) {
                        const Estimate each = sampling.count(counts[from * kept + to]);
                        row.push_back(counts[from * kept + to]);
                        real.push_back(each.value);
                        margin.push_back(each.margin);
                    }
                    rows.push_back(std::move(row));
                    estimates.push_back(std::move(real));
                    margins.push_back(std::move(margin));
                }
                return json::serialize(json::object{{"trips", selected.size()}, {"places", std::move(places)}, {"counts", std::move(rows)},
                                                    {"estimates", std::move(estimates)}, {"margins", std::move(margins)}});
            }, "application/json");
        }

        if (placeHours) {
            // Trips in the data of each neighborhood in each hour of a range of whole hours, from the table:
            // pickups by the hour they start in, or dropoffs by the hour they end in, whatever else the trip does.
            post("/api/hours", [&](const KdTrip &, const json::object &request) {
                const Period period = parsePeriod(request);
                const std::string ends = endsOf(request);
                if (ends == "either") throw BadRequest("hours are of pickups or of dropoffs");
                if (period.start % 3600 || period.end % 3600) throw BadRequest("hours need a range of whole hours");
                const uint32_t first = period.start / 3600, hours = period.end / 3600 - first;
                if (hours < 1 || hours > 24 * 366) throw BadRequest("hours need a range of 1 hour to 366 days");
                const auto of = [&](size_t place) {
                    json::array row;
                    row.reserve(hours);
                    for (uint32_t hour = first; hour < first + hours; ++hour)
                        row.push_back(ends == "pickup" ? placeHours->pickups(place, hour, hour + 1) : placeHours->dropoffs(place, hour, hour + 1));
                    return row;
                };
                json::array counts;
                for (size_t place = 0; place + 1 < placeHours->places(); ++place) counts.push_back(of(place));
                return json::serialize(json::object{{"start", period.start}, {"hours", hours}, {"counts", std::move(counts)},
                                                    {"elsewhere", of(placeHours->places() - 1)}});
            }, "application/json");
        }

        if (placeHours) {
            // The neighborhoods and stretches of a range of whole hours whose trips are far from what is usual in the
            // comparable times of "reference", the largest differences first; of every trip, whatever else it does.
            post("/api/unusual", [&](const KdTrip &, const json::object &request) {
                const Period period = parsePeriod(request);
                const std::string ends = endsOf(request);
                if (period.start % 3600 || period.end % 3600) throw BadRequest("unusual stretches need a range of whole hours");
                const int64_t first = period.start / 3600;
                const uint32_t hours = uint32_t(period.end / 3600 - first);
                if (hours < 1 || hours > 24 * 31) throw BadRequest("unusual stretches need a range of 1 hour to 31 days");
                const std::vector<std::vector<Period>> asked = parseReference(request, 1);
                if (asked.empty()) throw BadRequest("unusual stretches need a reference");
                const json::value *most = request.if_contains("limit");
                const int64_t limit = most ? most->to_number<int64_t>() : 20;
                if (limit < 1 || limit > 200) throw BadRequest("limit must be between 1 and 200");
                // Where the clock changes, an hour is not the same hour a week later: such times are not compared.
                const auto clock = [](uint32_t seconds) {
                    const time_t at = seconds;
                    struct tm local;
                    localtime_r(&at, &local);
                    return local.tm_gmtoff;
                };
                const bool changed = clock(period.start) != clock(period.end - 1);
                std::vector<int64_t> shifts;
                for (const std::vector<Period> &each : asked) {
                    const Period &other = each.front();
                    if (other.start % 3600 == 0 && other.end - other.start == period.end - period.start && clock(other.start) == clock(other.end - 1))
                        shifts.push_back(int64_t(other.start / 3600) - first);
                }
                const HourCounts counts = [&](size_t place, bool dropoffs, int64_t from, int64_t to) -> uint32_t {
                    if (to <= 0 || from >= int64_t(UINT32_MAX)) return 0;
                    const uint32_t low = uint32_t(std::max<int64_t>(0, from)), high = uint32_t(std::min<int64_t>(UINT32_MAX, to));
                    return dropoffs ? placeHours->dropoffs(place, low, high) : placeHours->pickups(place, low, high);
                };
                const size_t places = neighborhoods->size();
                std::vector<Stretch> stretches;
                size_t used = 0;
                for (bool dropoffs : {false, true}) {
                    if (changed || ends == (dropoffs ? "pickup" : "dropoff")) continue;
                    const UnusualAnswer answer = unusualStretches(counts, places, dataset.rate, first, hours, shifts, dropoffs);
                    stretches.insert(stretches.end(), answer.stretches.begin(), answer.stretches.end());
                    used = answer.used;
                }
                std::stable_sort(stretches.begin(), stretches.end(), [](const Stretch &a, const Stretch &b) { return std::abs(a.away()) > std::abs(b.away()); });
                json::array list;
                for (size_t i = 0; i < stretches.size() && i < size_t(limit); ++i) {
                    const Stretch &stretch = stretches[i];
                    // Its hours over the whole range, with what is usual in each, to draw beside it.
                    json::array values, median, low, high;
                    std::vector<double> seen;
                    for (uint32_t hour = 0; hour < hours; ++hour) {
                        values.push_back(dataset.rate * counts(stretch.place, stretch.dropoffs, first + hour, first + hour + 1));
                        seen.clear();
                        for (int64_t shift : shifts) {
                            bool any = false; // a time without trips anywhere says nothing
                            for (size_t place = 0; place <= places && !any; ++place) any = counts(place, stretch.dropoffs, first + shift, first + shift + hours) > 0;
                            if (any) seen.push_back(dataset.rate * counts(stretch.place, stretch.dropoffs, first + hour + shift, first + hour + shift + 1));
                        }
                        const Usual usual(seen);
                        median.push_back(usual.known ? json::value(usual.median) : json::value(nullptr));
                        low.push_back(usual.known ? json::value(usual.low) : json::value(nullptr));
                        high.push_back(usual.known ? json::value(usual.high) : json::value(nullptr));
                    }
                    list.push_back(json::object{
                        {"place", stretch.place}, {"name", neighborhoods->name(stretch.place)}, {"ends", stretch.dropoffs ? "dropoff" : "pickup"},
                        {"start", stretch.from * 3600}, {"end", stretch.to * 3600}, {"trips", stretch.trips.value}, {"margin", marginValue(stretch.trips.margin)},
                        {"usual", json::object{{"median", stretch.median}, {"low", stretch.low}, {"high", stretch.high}}}, {"beyond", stretch.beyond},
                        {"series", json::object{{"values", std::move(values)}, {"median", std::move(median)}, {"low", std::move(low)}, {"high", std::move(high)}}}});
                }
                return json::serialize(json::object{
                    {"start", period.start}, {"hours", hours}, {"clock", changed}, {"found", stretches.size()}, {"stretches", std::move(list)},
                    {"references", json::object{{"asked", asked.size()}, {"used", used}, {"needed", kFewPeriods}}}});
            }, "application/json");
        }

        if (placeHours) {
            // The days of the data most like a range of whole days, by the trips they have in common with it in each
            // neighborhood and hour; of every trip, whatever else it does.
            post("/api/similar", [&](const KdTrip &, const json::object &request) {
                const Period period = parsePeriod(request);
                const std::string ends = endsOf(request);
                if (period.start % 3600 || period.end % 3600) throw BadRequest("similar days need a range of whole hours");
                const int64_t first = period.start / 3600;
                const uint32_t hours = uint32_t(period.end / 3600 - first);
                if (hours < 1 || hours > 24 * 7) throw BadRequest("similar days need a range of 1 hour to 7 days");
                const json::value *most = request.if_contains("limit");
                const int64_t limit = most ? most->to_number<int64_t>() : 12;
                if (limit < 1 || limit > 100) throw BadRequest("limit must be between 1 and 100");
                const HourCounts counts = [&](size_t place, bool dropoffs, int64_t from, int64_t to) -> uint32_t {
                    if (to <= 0 || from >= int64_t(UINT32_MAX)) return 0;
                    const uint32_t low = uint32_t(std::max<int64_t>(0, from)), high = uint32_t(std::min<int64_t>(UINT32_MAX, to));
                    return dropoffs ? placeHours->dropoffs(place, low, high) : placeHours->pickups(place, low, high);
                };
                // Every day of the table, from the same time of day as the range.
                std::vector<int64_t> starts;
                const time_t began = period.start;
                struct tm clock;
                localtime_r(&began, &clock);
                for (int64_t day = int64_t(placeHours->firstHour()) / 24 - 1; day * 24 < int64_t(placeHours->firstHour()) + placeHours->hours(); ++day) {
                    const time_t noon = time_t(day) * 86400 + 43200 + 5 * 3600; // within that day in New York, whatever the season
                    struct tm local;
                    localtime_r(&noon, &local);
                    local.tm_hour = clock.tm_hour;
                    local.tm_min = local.tm_sec = 0;
                    local.tm_isdst = -1;
                    const int64_t start = int64_t(mktime(&local)) / 3600;
                    if (start >= int64_t(placeHours->firstHour()) && start + hours <= int64_t(placeHours->firstHour()) + placeHours->hours()) starts.push_back(start);
                }
                const size_t places = neighborhoods->size();
                const SimilarAnswer answer = similarDays(counts, places, first, hours, starts, ends != "dropoff", ends != "pickup", size_t(limit));
                // The trips of the whole city hour by hour, to draw each day over the one asked about.
                const auto series = [&](int64_t start) {
                    json::array values;
                    for (uint32_t hour = 0; hour < hours; ++hour) {
                        double sum = 0;
                        for (size_t place = 0; place <= places; ++place) {
                            if (ends != "dropoff") sum += counts(place, false, start + hour, start + hour + 1);
                            if (ends != "pickup") sum += counts(place, true, start + hour, start + hour + 1);
                        }
                        values.push_back(dataset.rate * sum);
                    }
                    return values;
                };
                json::array days;
                for (const SimilarDay &day : answer.days)
                    days.push_back(json::object{{"start", day.first * 3600}, {"alike", day.alike}, {"trips", dataset.rate * day.trips}, {"series", series(day.first)}});
                return json::serialize(json::object{
                    {"start", period.start}, {"hours", hours}, {"trips", dataset.rate * answer.trips}, {"ceiling", answer.ceiling}, {"looked", answer.looked},
                    {"series", series(first)}, {"days", std::move(days)}});
            }, "application/json");
        }

        // Why the trips of a selection of one time range are far from what is usual in the comparable times of
        // "reference": the parts of it whose share of its trips is far from the usual one, by each kind of thing
        // in "by" that tells trips apart. Each part says what to add to the query to have it: a neighborhood
        // ("place"), a time ("start" and "end"), or a "filter".
        post("/api/why", [&](const KdTrip &trips, const json::object &request) {
            const std::vector<Period> periods = parsePeriods(request);
            if (periods.size() != 1) throw BadRequest("why is asked of a single time range");
            const std::vector<Constraint> constraints = parseConstraints(request);
            const std::vector<Filter> filters = parseFilters(request);
            const std::vector<std::vector<Period>> asked = parseReference(request, 1);
            if (asked.empty()) throw BadRequest("why needs a reference");
            const json::value *most = request.if_contains("limit");
            const int64_t limit = most ? most->to_number<int64_t>() : 4;
            if (limit < 1 || limit > 50) throw BadRequest("limit must be between 1 and 50");
            std::vector<std::string> kinds;
            for (const json::value &each : request.at("by").as_array()) kinds.push_back(each.as_string().c_str());
            const auto bandsOf = [](const std::string &kind) -> const Bands * {
                for (const Bands &bands : whyBands()) if (kind == bands.attribute) return &bands;
                return nullptr;
            };
            for (const std::string &kind : kinds) {
                const bool place = kind == "pickup" || kind == "dropoff";
                if (!place && kind != "time" && !bandsOf(kind)) throw BadRequest("unknown way to tell trips apart: " + kind);
                if (place && !neighborhoods) throw BadRequest("the server has no neighborhoods");
                if (kind == "card" && !dataset.cardTips) throw BadRequest("the data does not tell how a trip was paid");
                if (kind == "service" && dataset.services.empty()) throw BadRequest("the data is of one service");
            }

            const std::vector<std::vector<Period>> reference = covered(trips, asked);
            const Trips now = selectedTrips(trips, periods, constraints, filters);
            std::vector<Trips> then;
            std::vector<Period> others;
            std::vector<double> seen;
            for (const std::vector<Period> &each : reference) {
                then.push_back(selectedTrips(trips, each, constraints, filters));
                others.push_back(each.front());
                seen.push_back(dataset.rate * then.back().size());
            }
            const Sampling sampling = samplingOf(trips, periods, now, constraints.empty() && filters.empty());
            const Estimate real = sampling.count(double(now.size()));
            const Usual usual(seen);
            // Below or above usual only when the whole margin is outside the usual range, as the page says it.
            const double doubt = std::max(0.0, real.margin);
            const int way = !usual.known ? 0 : real.value + doubt < usual.low ? -1 : real.value - doubt > usual.high ? 1 : 0;
            const auto range = [](double median, double low, double high) { return json::object{{"median", median}, {"low", low}, {"high", high}}; };
            json::array dimensions;
            for (const std::string &kind : kinds) {
                uint32_t width = 0;
                const Bands *bands = bandsOf(kind);
                const Tally tally = bands ? byBands(*bands, now, then) : kind == "time" ? byTime(periods[0], others, now, then, &width)
                                                                                        : byPlace(*neighborhoods, kind == "dropoff", now, then);
                const ApartAnswer answer = standingApart(tally.parts, tally.now, tally.then, sampling, tally.bins, way);
                json::array parts;
                for (size_t i = 0; i < answer.parts.size() && i < size_t(limit); ++i) {
                    const Apart &apart = answer.parts[i];
                    // Some hours of a selection that is every trip are every trip of those hours: a sample fixes how many it keeps of them.
                    const double data = apart.trips.value / dataset.rate;
                    const double margin = kind == "time" && sampling.whole ? Sampling{dataset.rate, 1, data, true}.count(data).margin : apart.trips.margin;
                    json::object part{
                        {"trips", apart.trips.value}, {"margin", marginValue(margin)}, {"usual", range(apart.median, apart.low, apart.high)},
                        {"share", apart.share}, {"usualShare", range(apart.usualShare, apart.lowShare, apart.highShare)},
                        {"excess", apart.excess}, {"beyond", apart.beyond}};
                    if (bands) {
                        // Within the limits a filter takes: from where its first band starts to just under where the one after its last does.
                        json::object filter{{"attribute", kind}};
                        if (apart.first > 0) filter["min"] = bands->from[apart.first - 1] / bands->unit;
                        if (apart.last < bands->from.size()) filter["max"] = (bands->from[apart.last] - 1) / bands->unit;
                        part["filter"] = std::move(filter);
                    } else if (kind == "time") {
                        part["start"] = uint64_t(periods[0].start) + uint64_t(apart.first) * width;
                        part["end"] = std::min<uint64_t>(periods[0].end, uint64_t(periods[0].start) + uint64_t(apart.last + 1) * width);
                    } else {
                        part["place"] = apart.first;
                        part["name"] = neighborhoods->name(apart.first);
                    }
                    parts.push_back(std::move(part));
                }
                json::object dimension{{"by", kind}, {"looked", answer.looked}, {"found", answer.parts.size()}, {"times", tally.then.size()}, {"parts", std::move(parts)}};
                if (kind == "time") dimension["width"] = width;
                dimensions.push_back(std::move(dimension));
            }
            return json::serialize(json::object{
                {"trips", json::object{{"value", real.value}, {"margin", marginValue(real.margin)}, {"data", now.size()}}},
                {"usual", usual.known ? json::value(range(usual.median, usual.low, usual.high)) : json::value(nullptr)},
                {"references", json::object{{"asked", asked.size()}, {"used", reference.size()}, {"needed", kFewPeriods}}},
                {"dimensions", std::move(dimensions)}});
        }, "application/json");

        if (!ask.empty()) {
            // A question in words, read into a query by the program of --ask. It is handed the question, the query
            // on screen as the page describes it ("current") and what the data has: the names of the neighborhoods,
            // the years. No trip goes to it. Its answer comes back as it is, for the page to check.
            const json::object known = json::parse(meta).as_object();
            post("/api/ask", [&, known](const KdTrip &, const json::object &request) {
                const std::string question(request.at("question").as_string().c_str());
                if (question.find_first_not_of(" \t\r\n") == std::string::npos) throw BadRequest("the question is empty");
                if (question.size() > 600) throw BadRequest("the question is too long: 600 characters at most");
                const json::value *current = request.if_contains("current");
                if (current && !current->is_object() && !current->is_null()) throw BadRequest("current is the query on screen, or nothing");
                if (current && json::serialize(*current).size() > 20000) throw BadRequest("the query on screen is too long to describe");
                json::array names;
                if (neighborhoods) for (size_t place = 0; place < neighborhoods->size(); ++place) names.push_back(json::value(neighborhoods->name(place)));
                const json::object input{
                    {"question", question}, {"current", current ? *current : json::value(nullptr)},
                    {"data", json::object{{"neighborhoods", std::move(names)}, {"years", known.at("years")}, {"firstDay", known.at("firstDay")},
                                          {"lastDay", known.at("lastDay")}, {"cardTips", dataset.cardTips}, {"weather", calendar.hasWeather()},
                                          {"zones", dataset.zoned}, {"services", known.at("services")}}}};
                const Ran ran = runProgram(ask, json::serialize(input), 120);
                if (!ran.started) throw Unavailable("The program that reads questions could not be run");
                if (!ran.finished) throw Unavailable("The program that reads questions took too long");
                boost::system::error_code broken;
                const json::value answer = json::parse(ran.output, broken);
                if (broken || !answer.is_object()) throw Unavailable("The program that reads questions gave no answer");
                if (const json::value *error = answer.as_object().if_contains("error"))
                    throw Unavailable(error->is_string() ? std::string(error->as_string().c_str()) : "The question could not be read");
                if (ran.status != 0 || !answer.as_object().contains("reading")) throw Unavailable("The program that reads questions gave no answer");
                return ran.output;
            }, "application/json");
        }

        if (streets) {
            // Little-endian: uint32 trips selected, trips looked at, routes, those of them along the streets (they
            // come first; the rest are straight) and points; then the points of each route as uint32, every point as float32 longitude, latitude, and every time as
            // float32 seconds since the start of the first range.
            post("/api/routes", [&](const KdTrip &trips, const json::object &request) {
                const std::vector<Period> periods = parsePeriods(request);
                uint32_t epoch = periods.front().start;
                for (const Period &period : periods) epoch = std::min(epoch, period.start);
                const json::value *value = request.if_contains("limit");
                const int64_t limit = value ? value->to_number<int64_t>() : 5000;
                if (limit < 1 || limit > 50000) throw BadRequest("limit must be between 1 and 50000");
                const Trips selected = selectedTrips(trips, periods, parseConstraints(request), parseFilters(request));
                const Trips some = thinned(selected, size_t(limit));
                // Whether trips without a route along the streets go in a straight line.
                const json::value *option = request.if_contains("straight");
                size_t alongStreets = 0;
                const Routes routes = routesOf(*streets, some, epoch, option && option->as_bool(), &alongStreets);
                const uint32_t header[5] = {uint32_t(selected.size()), uint32_t(some.size()), uint32_t(routes.size()), uint32_t(alongStreets),
                                            uint32_t(routes.times.size())};
                std::string body(reinterpret_cast<const char*>(header), sizeof(header));
                body.append(reinterpret_cast<const char*>(routes.counts.data()), routes.counts.size() * 4);
                body.append(reinterpret_cast<const char*>(routes.positions.data()), routes.positions.size() * 4);
                body.append(reinterpret_cast<const char*>(routes.times.data()), routes.times.size() * 4);
                return body;
            }, "application/octet-stream");
        }

        // Port 0 picks a free one.
        const bool bound = port == 0 ? (port = server.bind_to_any_port(host)) > 0 : server.bind_to_port(host, port);
        if (!bound) throw std::runtime_error("cannot listen on " + host + ":" + std::to_string(port));
        std::cout << data.tripCount() << " trips\n";
        if (placeHours) std::cout << neighborhoods->size() << " neighborhoods by " << placeHours->hours() << " hours\n";
        std::cout << "TaxiVis: http://" << (host == "0.0.0.0" ? "localhost" : host) << ':' << port << std::endl;
        return server.listen_after_bind() ? 0 : 1;
    } catch (const std::exception &error) {
        std::cerr << "taxivis_server: " << error.what() << std::endl;
        return 1;
    }
}
