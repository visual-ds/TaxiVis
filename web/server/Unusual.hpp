#ifndef TAXIVIS_WEB_UNUSUAL_HPP
#define TAXIVIS_WEB_UNUSUAL_HPP

// Where and when the trips are far from what is usual: for a range of hours,
// the neighborhoods and the stretches of it whose trips are outside their usual
// range, the largest differences first.
//
// Every neighborhood is looked at over every stretch of 1, 2, 3, 4, 6, 8, 12
// and 24 hours of the range, and over the whole of it, against the same hours
// of the comparable times. A stretch stands out when its trips are further
// from the usual median than kStandsOut ordinary deviations. That deviation is
// the robust one of Uncertainty.hpp, and never less than what counting alone
// gives, the square root of the count. So many stretches are looked at that the
// limit is well above the 3.5 that says "above" or "below" of one selection:
// web_unusual_check measures that made-up ordinary days give none, how large a
// planted change has to be to be found, and how many stretches the days of the
// data give.
#include "Uncertainty.hpp"
#include <cstdint>
#include <functional>

// Trips in the data of a place in the hours [from, to) since the epoch: pickups, or dropoffs.
typedef std::function<uint32_t(size_t place, bool dropoffs, int64_t from, int64_t to)> HourCounts;

// A neighborhood during some hours.
struct Stretch {
    size_t place = 0;
    bool dropoffs = false;   // counted where and when the trips end
    int64_t from = 0, to = 0; // hours since the epoch
    Estimate trips;          // the real trips
    double median = 0, low = 0, high = 0; // what is usual there in those hours
    double beyond = 0;       // ordinary deviations from the usual median
    double away() const { return trips.value - median; }
};

const double kStandsOut = 6;
const uint32_t kStretches[] = {1, 2, 3, 4, 6, 8, 12, 24};

struct UnusualAnswer {
    std::vector<Stretch> stretches; // the largest differences first
    size_t asked = 0, used = 0;     // comparable times, and those of them with trips
};

// `places` neighborhoods, numbered from 0; the place after them is everywhere else, and is only counted in the
// trips of the whole city. `shifts` are the hours from the range to each comparable time.
inline UnusualAnswer unusualStretches(const HourCounts &counts, size_t places, double rate, int64_t first, uint32_t hours,
                                      const std::vector<int64_t> &shifts, bool dropoffs, double standsOut = kStandsOut)
{
    UnusualAnswer answer;
    answer.asked = shifts.size();
    // Trips of the whole city before each hour of the range, for the sampling margins.
    std::vector<double> before(hours + 1, 0);
    for (uint32_t hour = 0; hour < hours; ++hour) {
        before[hour + 1] = before[hour];
        for (size_t place = 0; place <= places; ++place) before[hour + 1] += counts(place, dropoffs, first + hour, first + hour + 1);
    }
    // A time the data does not cover says nothing of what is usual.
    std::vector<int64_t> used;
    for (int64_t shift : shifts) {
        bool any = false;
        for (size_t place = 0; place <= places && !any; ++place) any = counts(place, dropoffs, first + shift, first + shift + hours) > 0;
        if (any) used.push_back(shift);
    }
    answer.used = used.size();
    if (used.size() < kFewPeriods) return answer;

    std::vector<uint32_t> lengths;
    for (uint32_t length : kStretches) if (length < hours) lengths.push_back(length);
    lengths.push_back(hours);
    std::vector<double> seen(used.size());
    // A neighborhood from an hour of the range on: false when its trips are too few to say anything.
    const auto measure = [&](size_t place, uint32_t start, uint32_t length, Stretch &stretch) {
        const int64_t from = first + start, to = from + length;
        const double here = counts(place, dropoffs, from, to);
        for (size_t i = 0; i < used.size(); ++i) seen[i] = rate * counts(place, dropoffs, from + used[i], to + used[i]);
        const Usual usual(seen);
        // A handful of trips, now and usually, says nothing; and so does a difference of a handful.
        if (std::max(here, usual.median / rate) < kFewTrips) return false;
        Sampling sampling{rate, 1, before[start + length] - before[start], false};
        stretch.trips = sampling.count(here);
        stretch.median = usual.median;
        if (std::abs(stretch.away()) < kFewTrips * rate) return false;
        // The comparable times differ by what really changes and by the chance of counting; when they happen to
        // agree more than counting allows, counting alone says how far an ordinary time strays.
        const double deviation = std::max((usual.high - usual.median) / kOrdinary, std::sqrt(rate * std::max(usual.median, rate)));
        stretch.beyond = std::abs(stretch.away()) / deviation;
        stretch.place = place;
        stretch.dropoffs = dropoffs;
        stretch.from = from;
        stretch.to = to;
        stretch.low = usual.low;
        stretch.high = usual.high;
        return true;
    };
    for (size_t place = 0; place < places; ++place) {
        std::vector<Stretch> found;
        Stretch stretch;
        for (uint32_t length : lengths)
            for (uint32_t start = 0; start + length <= hours; ++start)
                if (measure(place, start, length, stretch) && stretch.beyond > standsOut) found.push_back(stretch);
        // Of the stretches of a neighborhood that overlap, the one furthest from usual stays.
        std::sort(found.begin(), found.end(), [](const Stretch &a, const Stretch &b) {
            return a.beyond != b.beyond ? a.beyond > b.beyond : a.to - a.from != b.to - b.from ? a.to - a.from > b.to - b.from : a.from < b.from;
        });
        std::vector<Stretch> kept;
        for (const Stretch &each : found) {
            bool free = true;
            for (size_t i = 0; i < kept.size() && free; ++i) free = each.to <= kept[i].from || each.from >= kept[i].to;
            if (free) kept.push_back(each);
        }
        // What is left of one change can come in pieces: neighbors on the same side of usual, an hour apart at
        // most, are one stretch when together they still stand out.
        std::sort(kept.begin(), kept.end(), [](const Stretch &a, const Stretch &b) { return a.from < b.from; });
        for (size_t i = 0; i + 1 < kept.size();) {
            const Stretch &a = kept[i], &b = kept[i + 1];
            if ((a.away() < 0) == (b.away() < 0) && b.from - a.to <= 1 && measure(place, uint32_t(a.from - first), uint32_t(b.to - a.from), stretch)
                && stretch.beyond > standsOut && (stretch.away() < 0) == (a.away() < 0)) {
                kept[i] = stretch;
                kept.erase(kept.begin() + i + 1);
            } else {
                ++i;
            }
        }
        answer.stretches.insert(answer.stretches.end(), kept.begin(), kept.end());
    }
    std::sort(answer.stretches.begin(), answer.stretches.end(), [](const Stretch &a, const Stretch &b) {
        return std::abs(a.away()) != std::abs(b.away()) ? std::abs(a.away()) > std::abs(b.away()) : a.place != b.place ? a.place < b.place : a.from < b.from;
    });
    return answer;
}

#endif
