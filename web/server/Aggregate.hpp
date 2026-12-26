#ifndef TAXIVIS_WEB_AGGREGATE_HPP
#define TAXIVIS_WEB_AGGREGATE_HPP

// Data of the plots, as TemporalSeriesPlotWidget, HistogramWidget and
// ScatterPlotWidget compute it. The web_plot_parity test compares them. Amounts
// are in dollars, distances in miles and durations in minutes.
#include "TripQuery.hpp"
#include "Uncertainty.hpp"
#include <array>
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

// ---- Payment

// The payment codes whose trips record their tip. The files do not say what a
// code means, but they show it: tips are recorded for card payments and almost
// never for cash. The server fills this in when it loads the data.
inline std::array<bool, 256> &cardCodes()
{
    static std::array<bool, 256> codes{};
    return codes;
}
inline bool paidByCard(const KdTrip::Trip &trip) { return cardCodes()[trip.payment_type]; }

// ---- Time series

struct Slot {
    uint64_t trips = 0, cabs = 0;
    double miles = 0, fares = 0, tips = 0, tolls = 0, minutes = 0, speeds = 0;
    // For the sampling error: sums of squares and of products.
    double miles2 = 0, fares2 = 0, tips2 = 0, tolls2 = 0, minutes2 = 0, speeds2 = 0, revenue2 = 0, fareMiles = 0, tipMiles = 0;
    // Trips paid by card, the only ones whose tip is known.
    struct { double trips = 0, tips = 0, tips2 = 0, miles = 0, miles2 = 0, tipMiles = 0; } card;
    void add(const KdTrip::Trip &trip) {
        const double mile = trip.distance / 100.0, fare = trip.fare_amount / 100.0, tip = trip.tip_amount / 100.0, toll = trip.tolls_amount / 100.0;
        ++trips;
        miles += mile;
        fares += fare;
        tips += tip;
        tolls += toll;
        miles2 += mile * mile;
        fares2 += fare * fare;
        tips2 += tip * tip;
        tolls2 += toll * toll;
        revenue2 += (fare + tip) * (fare + tip);
        fareMiles += fare * mile;
        tipMiles += tip * mile;
        if (paidByCard(trip)) {
            card.trips += 1;
            card.tips += tip;
            card.tips2 += tip * tip;
            card.miles += mile;
            card.miles2 += mile * mile;
            card.tipMiles += tip * mile;
        }
        const int64_t seconds = tripSeconds(trip);
        if (seconds > 0) {
            const double minute = seconds / 60.0, speed = trip.distance * 36.0 / seconds;
            minutes += minute;
            speeds += speed;
            minutes2 += minute * minute;
            speeds2 += speed * speed;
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

// The same attributes as estimates for the real trips, with their sampling
// error. `all` is the slot of every trip of the data in the same time, and
// `cardTips` takes tips per trip and per mile over card trips only. With every
// trip in the data and tips over all trips, the values are those above.
typedef Estimate (*SlotEstimate)(const Slot &, const Slot &all, double rate, bool cardTips);
inline const std::map<std::string, SlotEstimate> &seriesEstimates()
{
    static const std::map<std::string, SlotEstimate> attributes = {
        {"trips", [](const Slot &s, const Slot &all, double rate, bool) { return Sampling{rate, 1, double(all.trips), &s == &all}.count(double(s.trips)); }},
        {"cabs", [](const Slot &s, const Slot &all, double rate, bool) { return Sampling{rate, 1, double(all.cabs), &s == &all}.count(double(s.cabs)); }},
        {"fare", [](const Slot &s, const Slot &all, double rate, bool) { return Sampling{rate, 1, double(all.trips), &s == &all}.total(double(s.trips), s.fares, s.fares2); }},
        {"tip", [](const Slot &s, const Slot &all, double rate, bool) { return Sampling{rate, 1, double(all.trips), &s == &all}.total(double(s.trips), s.tips, s.tips2); }},
        {"revenue", [](const Slot &s, const Slot &all, double rate, bool) {
            return Sampling{rate, 1, double(all.trips), &s == &all}.total(double(s.trips), s.fares + s.tips, s.revenue2);
        }},
        {"tolls", [](const Slot &s, const Slot &all, double rate, bool) { return Sampling{rate, 1, double(all.trips), &s == &all}.total(double(s.trips), s.tolls, s.tolls2); }},
        {"fare_per_trip", [](const Slot &s, const Slot &, double rate, bool) { return Sampling{rate}.mean(double(s.trips), s.fares, s.fares2); }},
        {"tip_per_trip", [](const Slot &s, const Slot &, double rate, bool cardTips) {
            return cardTips ? Sampling{rate}.mean(s.card.trips, s.card.tips, s.card.tips2) : Sampling{rate}.mean(double(s.trips), s.tips, s.tips2);
        }},
        {"tolls_per_trip", [](const Slot &s, const Slot &, double rate, bool) { return Sampling{rate}.mean(double(s.trips), s.tolls, s.tolls2); }},
        {"distance", [](const Slot &s, const Slot &, double rate, bool) { return Sampling{rate}.mean(double(s.trips), s.miles, s.miles2); }},
        {"duration", [](const Slot &s, const Slot &, double rate, bool) { return Sampling{rate}.mean(double(s.trips), s.minutes, s.minutes2); }},
        {"speed", [](const Slot &s, const Slot &, double rate, bool) { return Sampling{rate}.mean(double(s.trips), s.speeds, s.speeds2); }},
        {"fare_per_mile", [](const Slot &s, const Slot &, double rate, bool) {
            return Sampling{rate}.ratio(double(s.trips), s.fares, s.miles, s.fares2, s.miles2, s.fareMiles);
        }},
        {"tip_per_mile", [](const Slot &s, const Slot &, double rate, bool cardTips) {
            return cardTips ? Sampling{rate}.ratio(s.card.trips, s.card.tips, s.card.miles, s.card.tips2, s.card.miles2, s.card.tipMiles)
                            : Sampling{rate}.ratio(double(s.trips), s.tips, s.miles, s.tips2, s.miles2, s.tipMiles);
        }},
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

// The service of a trip, in records made by src/preprocess/tlc_zones.py: a yellow taxi, or a for-hire company.
// Other records keep nothing there, and are all of one service.
const uint32_t kYellow = 1, kUber = 2, kLyft = 3, kOtherForHire = 4;
inline const char *serviceName(uint32_t service)
{
    return service == kYellow ? "Yellow taxi" : service == kUber ? "Uber" : service == kLyft ? "Lyft" : "Other for-hire";
}

// What a filter can be about: the histogram's attributes, how the trip was
// paid (1 by card, 0 otherwise) and its passengers; and, in records by zone, its
// service and the congestion fee it was charged, in dollars.
inline const std::map<std::string, TripValue> &filterAttributes()
{
    static const std::map<std::string, TripValue> attributes = [] {
        std::map<std::string, TripValue> all = histogramAttributes();
        all["card"] = [](const KdTrip::Trip &t) { return paidByCard(t) ? 1.f : 0.f; };
        all["passengers"] = [](const KdTrip::Trip &t) { return float(t.passengers); };
        all["service"] = [](const KdTrip::Trip &t) { return float(t.field1); };
        all["fee"] = [](const KdTrip::Trip &t) { return float(t.field2 / 100.0); };
        return all;
    }();
    return attributes;
}

// Trips whose value of an attribute is within [min, max].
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
