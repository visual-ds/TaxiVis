#ifndef TAXIVIS_WEB_AGGREGATE_HPP
#define TAXIVIS_WEB_AGGREGATE_HPP

// Data of the plots, as TemporalSeriesPlotWidget, HistogramWidget and
// ScatterPlotWidget compute it. The web_plot_parity test compares them. Amounts
// are in dollars, distances in miles and durations in minutes.
#include "TripQuery.hpp"
#include <cstdint>
#include <ctime>
#include <limits>
#include <map>
#include <string>

// Constraints by colour group; a trip counts once in each group it matches.
typedef std::map<int, std::vector<Constraint>> Groups;

inline bool matchesAny(const std::vector<Constraint> &constraints, const KdTrip::Trip &trip)
{
    for (const Constraint &constraint : constraints) if (constraint.matches(trip)) return true;
    return false;
}

// The trips behind each series of a plot.
typedef std::map<int, Trips> Members;

inline Members membersOf(const Trips &trips, const Groups &groups)
{
    Members members;
    for (const auto &group : groups) {
        Trips &list = members[group.first];
        for (const KdTrip::Trip *trip : trips) if (matchesAny(group.second, *trip)) list.push_back(trip);
    }
    return members;
}

inline int64_t tripSeconds(const KdTrip::Trip &trip) { return int64_t(trip.dropoff_time) - trip.pickup_time; }

// ---- Time series

struct Slot {
    uint64_t trips = 0, cabs = 0;
    double miles = 0, fares = 0, tips = 0, tolls = 0, minutes = 0, speeds = 0;
    void add(const KdTrip::Trip &trip) {
        ++trips;
        miles += trip.distance / 100.0;
        fares += trip.fare_amount / 100.0;
        tips += trip.tip_amount / 100.0;
        tolls += trip.tolls_amount / 100.0;
        const int64_t seconds = tripSeconds(trip);
        if (seconds > 0) {
            minutes += seconds / 60.0;
            speeds += trip.distance * 36.0 / seconds;
        }
    }
    double perTrip(double sum) const { return trips ? sum / trips : 0; }
    double perMile(double sum) const { return miles > 0 ? sum / miles : 0; }
};

typedef double (*SlotValue)(const Slot &);
inline const std::map<std::string, SlotValue> &seriesAttributes()
{
    static const std::map<std::string, SlotValue> attributes = {
        {"trips", [](const Slot &s) { return double(s.trips); }},
        {"fare", [](const Slot &s) { return s.fares; }},
        {"tip", [](const Slot &s) { return s.tips; }},
        {"revenue", [](const Slot &s) { return s.fares + s.tips; }},
        {"fare_per_trip", [](const Slot &s) { return s.perTrip(s.fares); }},
        {"fare_per_mile", [](const Slot &s) { return s.perMile(s.fares); }},
        {"tip_per_trip", [](const Slot &s) { return s.perTrip(s.tips); }},
        {"tip_per_mile", [](const Slot &s) { return s.perMile(s.tips); }},
        {"tolls", [](const Slot &s) { return s.tolls; }},
        {"tolls_per_trip", [](const Slot &s) { return s.perTrip(s.tolls); }},
        {"cabs", [](const Slot &s) { return double(s.cabs); }},
        {"distance", [](const Slot &s) { return s.perTrip(s.miles); }},
        {"duration", [](const Slot &s) { return s.perTrip(s.minutes); }},
        {"speed", [](const Slot &s) { return s.perTrip(s.speeds); }},
    };
    return attributes;
}

inline int64_t slotWidth(uint32_t start, uint32_t end, int bins)
{
    return std::max<int64_t>(1, (int64_t(end) - start) / bins);
}

// Trips belong to the slot of their pickup; `cabs` counts them in every slot
// until their dropoff. The last slot reaches the end of the range.
inline std::vector<Slot> timeSeries(const Trips &trips, uint32_t start, uint32_t end, int bins)
{
    const int64_t width = slotWidth(start, end, bins);
    std::vector<Slot> cells(bins);
    for (const KdTrip::Trip *trip : trips) {
        if (trip->pickup_time < start || trip->pickup_time > end) continue;
        const int64_t first = std::min<int64_t>(bins - 1, (int64_t(trip->pickup_time) - start) / width);
        const int64_t last = std::min<int64_t>(bins - 1, (int64_t(trip->dropoff_time) - start) / width);
        cells[first].add(*trip);
        for (int64_t slot = first; slot <= last; ++slot) ++cells[slot].cabs;
    }
    return cells;
}

// ---- Histogram

typedef float (*TripValue)(const KdTrip::Trip &);
inline const std::map<std::string, TripValue> &histogramAttributes()
{
    static const std::map<std::string, TripValue> attributes = {
        {"fare", [](const KdTrip::Trip &t) { return float(t.fare_amount / 100.0); }},
        {"tip", [](const KdTrip::Trip &t) { return float(t.tip_amount / 100.0); }},
        {"distance", [](const KdTrip::Trip &t) { return float(t.distance / 100.0); }},
        {"duration", [](const KdTrip::Trip &t) { return float(tripSeconds(t) / 60); }}, // whole minutes
    };
    return attributes;
}

struct Histogram {
    float low = std::numeric_limits<float>::max(), high = std::numeric_limits<float>::lowest();
    std::map<int, std::vector<uint32_t>> counts;
};

// Equal bins from the lowest to the highest value of all the groups. Leaves out trips that end
// before they start.
inline Histogram histogram(const Members &members, TripValue value, int bins)
{
    Histogram out;
    for (const auto &group : members) for (const KdTrip::Trip *trip : group.second) {
        if (tripSeconds(*trip) < 0) continue;
        out.low = std::min(out.low, value(*trip));
        out.high = std::max(out.high, value(*trip));
    }
    if (out.low > out.high) { out.low = 0; out.high = 1; }
    else if (out.low == out.high) { out.low -= 1; out.high += 1; }
    for (const auto &group : members) {
        std::vector<uint32_t> &counts = out.counts[group.first];
        counts.resize(bins);
        for (const KdTrip::Trip *trip : group.second) {
            if (tripSeconds(*trip) < 0) continue;
            const int bin = int((value(*trip) - out.low) / (out.high - out.low) * bins);
            ++counts[std::min(std::max(bin, 0), bins - 1)];
        }
    }
    return out;
}

// ---- Filters by attribute

// Trips whose value of a histogram attribute is within [min, max].
struct Filter {
    TripValue value;
    float min = std::numeric_limits<float>::lowest(), max = std::numeric_limits<float>::max();
};

// Trips that pass the filters: for each attribute, within any of its ranges.
// As in the desktop application, filtering leaves out trips that end before
// they start.
inline Trips filtered(Trips trips, const std::vector<Filter> &filters)
{
    if (filters.empty()) return trips;
    trips.erase(std::remove_if(trips.begin(), trips.end(), [&](const KdTrip::Trip *trip) {
        if (tripSeconds(*trip) < 0) return true;
        for (size_t i = 0; i < filters.size(); ++i) {
            bool first = true, within = false;
            for (size_t j = 0; j < filters.size(); ++j) {
                if (filters[j].value != filters[i].value) continue;
                if (j < i) { first = false; break; } // this attribute was looked at already
                const float value = filters[j].value(*trip);
                within = within || (value >= filters[j].min && value <= filters[j].max);
            }
            if (first && !within) return true;
        }
        return false;
    }), trips.end());
    return trips;
}

// ---- Scatter plot

typedef double (*TripCoordinate)(const KdTrip::Trip &);
inline const std::map<std::string, TripCoordinate> &scatterAttributes()
{
    static const std::map<std::string, TripCoordinate> attributes = {
        {"fare", [](const KdTrip::Trip &t) { return t.fare_amount / 100.0; }},
        {"tip", [](const KdTrip::Trip &t) { return t.tip_amount / 100.0; }},
        {"distance", [](const KdTrip::Trip &t) { return t.distance / 100.0; }},
        {"duration", [](const KdTrip::Trip &t) { return tripSeconds(t) / 60.0; }},
        {"tolls", [](const KdTrip::Trip &t) { return t.tolls_amount / 100.0; }},
        {"speed", [](const KdTrip::Trip &t) { return tripSeconds(t) > 0 ? t.distance * 36.0 / tripSeconds(t) : 0.0; }},
        {"hour", [](const KdTrip::Trip &t) {
            const time_t time = t.pickup_time;
            struct tm local;
            return double(localtime_r(&time, &local)->tm_hour);
        }},
    };
    return attributes;
}

#endif
