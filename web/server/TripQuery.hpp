#ifndef TAXIVIS_WEB_TRIP_QUERY_HPP
#define TAXIVIS_WEB_TRIP_QUERY_HPP

// Qt-free equivalent of QueryManager::query() and SelectionSnapshot. The
// web_query_parity test compares both on the same data.
#include "KdTrip.hpp"
#include <algorithm>
#include <cmath>
#include <queue>
#include <utility>
#include <vector>

typedef std::vector<const KdTrip::Trip*> Trips;

struct Polygon {
    std::vector<std::pair<double, double>> points; // latitude, longitude; implicitly closed

    // Even-odd rule with the edge conventions of QPolygonF::containsPoint().
    bool contains(double lat, double lon) const {
        bool inside = false;
        for (size_t i = 0; i < points.size(); ++i) {
            double x1 = points[i].first, y1 = points[i].second;
            double x2 = points[(i + 1) % points.size()].first, y2 = points[(i + 1) % points.size()].second;
            if (std::abs(y1 - y2) * 1e12 <= std::min(std::abs(y1), std::abs(y2))) continue;
            if (y2 < y1) { std::swap(x1, x2); std::swap(y1, y2); }
            if (lon >= y1 && lon < y2 && x1 + (x2 - x1) / (y2 - y1) * (lon - y1) <= lat) inside = !inside;
        }
        return inside;
    }
    // Minimum and maximum corners.
    std::pair<std::pair<double, double>, std::pair<double, double>> bounds() const {
        auto low = points.at(0), high = low;
        for (const auto &p : points) {
            low = {std::min(low.first, p.first), std::min(low.second, p.second)};
            high = {std::max(high.first, p.first), std::max(high.second, p.second)};
        }
        return {low, high};
    }
};

// A trip satisfies a constraint when each polygon present contains its end.
struct Constraint {
    Polygon pickup, dropoff;
    bool matches(const KdTrip::Trip &trip) const {
        return (pickup.points.empty() || pickup.contains(trip.pickup_lat, trip.pickup_long))
            && (dropoff.points.empty() || dropoff.contains(trip.dropoff_lat, trip.dropoff_long));
    }
};

// Trips that start and end within [start, end] and satisfy any constraint, or
// all of them when there is none. Each trip appears once.
inline Trips queryTrips(const KdTrip &data, uint32_t start, uint32_t end, const std::vector<Constraint> &constraints)
{
    Trips out;
    if (start > end) return out;
    const auto run = [&](const Constraint &constraint) {
        KdTrip::Query query;
        query.setPickupTimeInterval(start, end);
        query.setDropoffTimeInterval(start, end);
        if (!constraint.pickup.points.empty()) {
            const auto b = constraint.pickup.bounds();
            query.setPickupArea(b.first.first, b.first.second, b.second.first, b.second.second);
        }
        if (!constraint.dropoff.points.empty()) {
            const auto b = constraint.dropoff.bounds();
            query.setDropoffArea(b.first.first, b.first.second, b.second.first, b.second.second);
        }
        const auto result = data.execute(query);
        for (const KdTrip::Trip *trip : *result.trips)
            if (constraint.matches(*trip)) out.push_back(trip);
    };
    if (constraints.empty()) run(Constraint());
    for (const Constraint &constraint : constraints) run(constraint);
    std::sort(out.begin(), out.end());
    out.erase(std::unique(out.begin(), out.end()), out.end());
    return out;
}

struct Period { uint32_t start, end; };

// Trips of any of the periods, each once.
inline Trips queryTrips(const KdTrip &data, const std::vector<Period> &periods, const std::vector<Constraint> &constraints)
{
    if (periods.size() == 1) return queryTrips(data, periods[0].start, periods[0].end, constraints);
    Trips out;
    for (const Period &period : periods) {
        const Trips trips = queryTrips(data, period.start, period.end, constraints);
        out.insert(out.end(), trips.begin(), trips.end());
    }
    std::sort(out.begin(), out.end());
    out.erase(std::unique(out.begin(), out.end()), out.end());
    return out;
}

// Trips drawn at most at an OpenStreetMap zoom level; same as TripLocationLOD.
inline size_t tripLimit(double zoom)
{
    return size_t(std::min(1000000.0, 10000 * std::exp2(std::max(0.0, zoom - 12))));
}

// Up to `limit` trips spread evenly over the selection, like TripLocationLOD:
// sorted by position, then visited breadth first from the middle.
inline Trips thinned(Trips trips, size_t limit)
{
    if (trips.size() <= limit) return trips;
    const auto position = [](const KdTrip::Trip *t) { return t->pickup_lat * t->pickup_lat + t->pickup_long * t->pickup_long; };
    std::sort(trips.begin(), trips.end(), [&](const KdTrip::Trip *a, const KdTrip::Trip *b) { return position(a) < position(b); });
    Trips out;
    out.reserve(limit);
    std::queue<std::pair<size_t, size_t>> ranges; // half open
    ranges.push({0, trips.size()});
    while (out.size() < limit) {
        const auto range = ranges.front();
        ranges.pop();
        if (range.first == range.second) continue;
        const size_t middle = range.first + (range.second - range.first) / 2;
        out.push_back(trips[middle]);
        ranges.push({range.first, middle});
        ranges.push({middle + 1, range.second});
    }
    return out;
}

#endif
