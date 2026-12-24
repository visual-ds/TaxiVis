// The table of trips by neighborhood and hour (server/PlaceHours.hpp) against
// the trips counted one by one, and the grid that finds the neighborhood of a
// place (server/Neighborhoods.hpp) against asking every outline.
//
//   web_place_hours_check DATA.kdtrip NEIGHBORHOODS.txt [WEEKS]
//
// With more than three weeks of data, WEEKS of them taken at random are
// counted one by one (3 unless given); the sums of every hour are always checked.
#include "../server/PlaceHours.hpp"
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <random>

int main(int argc, char **argv)
{
    setenv("TZ", "America/New_York", 1);
    tzset();
    if (argc < 3) { std::cerr << "Usage: web_place_hours_check DATA.kdtrip NEIGHBORHOODS.txt [WEEKS]\n"; return 2; }
    try {
        const KdTrip data(argv[1]);
        const Neighborhoods neighborhoods(argv[2]);
        const PlaceHours table(data, neighborhoods);
        const uint32_t first = table.firstHour(), hours = table.hours(), week = 7 * 24;
        if (!hours) throw std::runtime_error("the table is empty");
        std::printf("%zu neighborhoods by %u hours: counted in %.2f s, %.1f MB\n", neighborhoods.size(), hours, table.seconds(), table.bytes() / 1048576.0);

        // Every hour of the table adds up to the pickups the data has in it.
        const std::vector<uint32_t> &perHour = data.pickupsPerHour();
        uint64_t all = 0;
        for (uint32_t hour = first; hour < first + hours; ++hour) {
            uint32_t sum = 0;
            for (size_t place = 0; place < table.places(); ++place) sum += table.pickups(place, hour, hour + 1);
            if (sum != (hour < perHour.size() ? perHour[hour] : 0)) {
                char what[120];
                std::snprintf(what, sizeof(what), "hour %u of the table has %u pickups, and the data %u", hour, sum, hour < perHour.size() ? perHour[hour] : 0);
                throw std::runtime_error(what);
            }
            all += sum;
        }
        // The index itself may have a few trips out of place, which a query for their own time then misses: the
        // table reads the file instead. This only says how many, asking two weeks at a time.
        uint64_t found = 0;
        for (uint32_t from = 0; from < hours; from += 2 * week) {
            KdTrip::Query query;
            query.setPickupTimeInterval((first + from) * 3600, (first + std::min(hours, from + 2 * week)) * 3600 - 1);
            found += data.execute(query).trips->size();
        }

        // The places to try: the ends of the trips, and around every corner of every outline, where a grid could slip.
        size_t tried = 0;
        const auto same = [&](double lat, double lon) {
            ++tried;
            if (neighborhoods.find(lat, lon) != neighborhoods.search(lat, lon)) {
                char where[96];
                std::snprintf(where, sizeof(where), "the grid and the outlines disagree at %.9f, %.9f", lat, lon);
                throw std::runtime_error(where);
            }
        };
        for (double broken : {1e30, -1e30, 1e9, -1e9, 90.0, -90.0, 0.0})
            for (double other : {40.75, -73.98, broken}) { same(broken, other); same(other, broken); }
        const boost::json::value outlines = boost::json::parse(neighborhoods.geoJson());
        for (const boost::json::value &feature : outlines.at("features").as_array()) {
            for (const boost::json::value &polygon : feature.at("geometry").at("coordinates").as_array()) {
                const boost::json::array &ring = polygon.as_array().at(0).as_array();
                for (size_t i = 0; i < ring.size(); ++i) {
                    const boost::json::array &a = ring[i].as_array(), &b = ring[(i + 1) % ring.size()].as_array();
                    const double lon = a[0].to_number<double>(), lat = a[1].to_number<double>();
                    const double midLon = (lon + b[0].to_number<double>()) / 2, midLat = (lat + b[1].to_number<double>()) / 2;
                    same(lat, lon);
                    same(midLat, midLon);
                    for (double far : {1e-9, 1e-7, 1e-5, 1e-4, 2e-4})
                        for (int side = 0; side < 8; ++side) {
                            const double north = (side % 3 - 1) * far, east = (side / 3 - 1) * far;
                            same(lat + north, lon + east);
                            same(midLat + north, midLon + east);
                        }
                }
            }
        }

        // Weeks of the data, or all of it when it is short, counted one trip at a time with every outline asked.
        std::vector<uint32_t> starts;
        if (hours <= 3 * week) starts.push_back(0);
        else {
            std::mt19937 random(2013);
            const int weeks = argc > 3 ? std::atoi(argv[3]) : 3;
            for (int i = 0; i < weeks; ++i) starts.push_back(std::uniform_int_distribution<uint32_t>(0, hours - week)(random));
        }
        size_t counted = 0, compared = 0;
        for (uint32_t start : starts) {
            const uint32_t length = hours <= 3 * week ? hours : week;
            std::vector<uint32_t> pickups(table.places() * length, 0), dropoffs(pickups);
            const auto placeOf = [&](double lat, double lon) {
                same(lat, lon);
                const int found = neighborhoods.search(lat, lon);
                return found < 0 ? neighborhoods.size() : size_t(found);
            };
            for (KdTrip::Iterator trip = data.begin(); trip != data.end(); trip++) {
                const uint32_t from = trip->pickup_time / 3600, to = trip->dropoff_time / 3600;
                if (from < first || from - first >= hours) continue; // the table leaves out the trips that start outside it
                if (from - first >= start && from - first < start + length) {
                    ++pickups[placeOf(trip->pickup_lat, trip->pickup_long) * length + (from - first - start)];
                    ++counted;
                }
                if (to >= first + start && to - first < start + length) ++dropoffs[placeOf(trip->dropoff_lat, trip->dropoff_long) * length + (to - first - start)];
            }
            std::mt19937 random(start);
            for (size_t place = 0; place < table.places(); ++place) {
                for (uint32_t hour = 0; hour < length; ++hour, ++compared) {
                    const uint32_t at = first + start + hour;
                    if (table.pickups(place, at, at + 1) != pickups[place * length + hour] || table.dropoffs(place, at, at + 1) != dropoffs[place * length + hour])
                        throw std::runtime_error("the table and the trips disagree in " + (place < neighborhoods.size() ? neighborhoods.name(place) : "the rest"));
                }
                // Some hours at once.
                for (int round = 0; round < 20; ++round, ++compared) {
                    uint32_t from = std::uniform_int_distribution<uint32_t>(0, length - 1)(random), to = std::uniform_int_distribution<uint32_t>(0, length)(random);
                    if (from > to) std::swap(from, to);
                    uint32_t sum = 0;
                    for (uint32_t hour = from; hour < to; ++hour) sum += pickups[place * length + hour];
                    if (table.pickups(place, first + start + from, first + start + to) != sum) throw std::runtime_error("the table and the trips disagree over several hours");
                }
            }
        }
        // Outside the table there is nothing.
        if (table.pickups(0, 0, first) || table.dropoffs(0, first + hours, first + hours + 1000) || table.pickups(0, first + 5, first + 5))
            throw std::runtime_error("the table counts trips outside its hours");
        std::printf("its hours add up to the %llu pickups of the data; %zu numbers agree with %zu trips counted one by one\n",
                    static_cast<unsigned long long>(all), compared, counted);
        if (found != all)
            std::printf("the index has trips out of place: asked two weeks at a time, queries find %llu of them, %lld fewer\n",
                        static_cast<unsigned long long>(found), static_cast<long long>(all - found));
        std::printf("the grid finds the neighborhood of %zu places as the outlines do\n", tried);
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
    return 0;
}
