#ifndef TAXIVIS_WEB_ROUTES_HPP
#define TAXIVIS_WEB_ROUTES_HPP

// The way of each trip along the streets, as the desktop application's trip
// animation estimates it: the shortest path between the crossings nearest to
// its pickup and its dropoff, travelled in the time the trip took, each street
// in proportion to its weight. The web_route_parity test compares them.
#include "CityMap.hpp"
#include "TripQuery.hpp"
#include <thread>

struct Routes {
    std::vector<uint32_t> counts;   // points of each route
    std::vector<float> positions;   // longitude, latitude of every point
    std::vector<float> times;       // seconds since `epoch` at every point
    size_t size() const { return counts.size(); }
};

// Appends the route of a trip. False when it has none: an end is off the street
// map, both ends are at the same crossing, or it took no time.
inline bool appendRoute(const CityMap &city, const KdTrip::Trip &trip, uint32_t epoch, Routes &out)
{
    if (trip.dropoff_time <= trip.pickup_time) return false;
    const int from = city.mapToIntersection(CityMap::Location(trip.pickup_lat, trip.pickup_long));
    const int to = city.mapToIntersection(CityMap::Location(trip.dropoff_lat, trip.dropoff_long));
    CityMap::Path path; // from the dropoff back to the pickup
    if (from == -1 || to == -1 || !city.computeShortestPath(from, to, path) || path.size() < 2) return false;
    std::vector<float> weights(1, 0.f);
    for (size_t i = path.size() - 1; i > 0; --i)
        weights.push_back(weights.back() + city.getStreetWeight(CityMap::Street(path[i], path[i - 1])));
    if (!(weights.back() > 0)) return false;
    const float pace = (trip.dropoff_time - trip.pickup_time) / weights.back();
    const float start = float(double(trip.pickup_time) - epoch);
    for (size_t i = 0; i < path.size(); ++i) {
        const CityMap::Location &crossing = city.getIntersection(path[path.size() - 1 - i]);
        out.positions.push_back(float(crossing.lon));
        out.positions.push_back(float(crossing.lat));
        out.times.push_back(weights[i] * pace + start);
    }
    out.counts.push_back(uint32_t(path.size()));
    return true;
}

// Routes of the trips that have one, in their order. Searching a path is the
// slow part, so the trips are shared among the processors.
inline Routes routesOf(const CityMap &city, const Trips &trips, uint32_t epoch)
{
    const size_t workers = std::max<size_t>(1, std::min<size_t>(std::thread::hardware_concurrency(), trips.size() / 64 + 1));
    std::vector<Routes> parts(workers);
    std::vector<std::thread> threads;
    for (size_t w = 0; w < workers; ++w) {
        threads.emplace_back([&, w] {
            for (size_t i = trips.size() * w / workers; i < trips.size() * (w + 1) / workers; ++i) appendRoute(city, *trips[i], epoch, parts[w]);
        });
    }
    for (std::thread &thread : threads) thread.join();
    Routes out;
    for (const Routes &part : parts) {
        out.counts.insert(out.counts.end(), part.counts.begin(), part.counts.end());
        out.positions.insert(out.positions.end(), part.positions.begin(), part.positions.end());
        out.times.insert(out.times.end(), part.times.begin(), part.times.end());
    }
    return out;
}

#endif
