#ifndef TAXIVIS_WEB_WHY_HPP
#define TAXIVIS_WEB_WHY_HPP

// Why a selection is far from what is usual, as far as its own trips can tell:
// the parts of it that changed more, or less, than the whole.
//
// A part is the trips of the selection that also meet one more condition of the
// kind a query is made of: they start in a neighborhood, or end in one, are
// within some hours of the range, were paid in one way, or have a distance, a
// fare, a duration or a number of passengers within some limits. So every part
// is itself a query, and what is said of it is what that query gives.
//
// Had the selection changed alike all over, each part would still be its usual
// share of it. The share a part has now is therefore set against the shares it
// had in the comparable times, as Uncertainty.hpp sets a count against what is
// usual: their median, and their robust deviation. That deviation is never less
// than what counting alone gives for a share, and the share now has a counting
// error of its own. A part stands apart when its share is further from the
// usual one than kStandsApart such deviations, and both it and its difference
// are of more than a handful of trips. Hundreds of parts are looked at for one
// question, which is why the limit is above the 3.5 that says "above" or
// "below" of one selection; they are far fewer than the stretches Unusual.hpp
// looks at, which is why it is under that one's. web_why_check measures that
// selections that change alike all over give none, how large a planted change
// has to be to be found, and how many parts the days of the data give.
//
// Parts that come in order (hours, miles) are looked at in every run of them,
// and of the runs that overlap, the one furthest from usual stays. Two runs that
// make up the whole between them say the same thing twice, one losing the share
// the other gains: the one that goes the way of the whole stays. The parts that
// go that way, further than the whole itself, come first.
#include "Aggregate.hpp"
#include "Neighborhoods.hpp"
#include <string>

// The trips of a selection that also meet one more condition.
struct Part {
    size_t first = 0, last = 0; // where it is among the parts of its kind: a run of them, when they come in order
    double now = 0;             // its trips in the data
    std::vector<double> then;   // and in each comparable time
};

// A part whose share of the selection is far from the usual one.
struct Apart {
    size_t first = 0, last = 0;
    Estimate trips;                                                // its real trips
    double median = 0, low = 0, high = 0;                          // what they usually are
    double share = 0, usualShare = 0, lowShare = 0, highShare = 0; // of the trips of the selection
    double excess = 0; // real trips over what its usual share of the selection would be; negative when under
    double beyond = 0; // ordinary deviations of its share from the usual one
};

const double kStandsApart = 5;

struct ApartAnswer {
    std::vector<Apart> parts; // those that go the way of the whole first, and of them the largest excess
    size_t looked = 0;        // parts with trips enough to say anything of them
};

// `now` and `then` are the trips of the whole selection in the data, now and in each comparable time; a part
// has a count for each of those times too. `bins` is how many parts in order the runs are of, or 0 when the
// parts are not runs: then none overlaps another. `way` is -1 when the whole is below usual, 1 above, else 0.
inline ApartAnswer standingApart(const std::vector<Part> &parts, double now, const std::vector<double> &then, const Sampling &sampling,
                                 size_t bins, int way, double standsApart = kStandsApart)
{
    ApartAnswer answer;
    // A comparable time without trips has no shares.
    std::vector<size_t> used;
    for (size_t k = 0; k < then.size(); ++k) if (then[k] > 0) used.push_back(k);
    if (!(now > 0) || used.size() < kFewPeriods) return answer;
    std::vector<double> sizes;
    for (size_t k : used) sizes.push_back(then[k]);
    std::sort(sizes.begin(), sizes.end());
    const double typical = quantile(sizes, 0.5); // trips of the selection in a comparable time

    std::vector<Apart> found;
    std::vector<double> shares(used.size()), counts(used.size());
    for (const Part &part : parts) {
        for (size_t i = 0; i < used.size(); ++i) {
            shares[i] = part.then[used[i]] / then[used[i]];
            counts[i] = sampling.rate * part.then[used[i]];
        }
        const Usual share(shares);
        const double expected = share.median * now; // its trips in the data, were its share the usual one
        // A handful of trips, now and expected, says nothing; and so does a difference of a handful.
        if (std::max(part.now, expected) < kFewTrips) continue;
        ++answer.looked;
        if (std::abs(part.now - expected) < kFewTrips) continue;
        // Counting alone: a share seen in so many trips, taken a little away from 0 and 1 (Agresti and Coull)
        // so that a part never seen, or one that is everything, is not given as certain.
        const double usually = (share.median * typical + 2) / (typical + 4), here = (part.now + 2) / (now + 4);
        const double robust = (share.high - share.median) / kOrdinary;
        const double deviation = std::sqrt(std::max(robust * robust, usually * (1 - usually) / typical) + here * (1 - here) / now);
        Apart apart;
        apart.share = part.now / now;
        apart.beyond = std::abs(apart.share - share.median) / deviation;
        if (!(apart.beyond > standsApart)) continue;
        apart.first = part.first;
        apart.last = part.last;
        apart.trips = Sampling{sampling.rate, 1, sampling.all, false}.count(part.now);
        const Usual usual(counts);
        apart.median = usual.median;
        apart.low = usual.low;
        apart.high = usual.high;
        apart.usualShare = share.median;
        apart.lowShare = share.low;
        apart.highShare = std::min(1.0, share.high);
        apart.excess = sampling.rate * (part.now - expected);
        found.push_back(apart);
    }
    const auto withWhole = [way](const Apart &apart) { return way != 0 && (apart.excess < 0) == (way < 0); };
    if (bins) {
        // Of the runs that overlap, the one furthest from usual stays; of two as far, the longer.
        std::sort(found.begin(), found.end(), [](const Apart &a, const Apart &b) {
            return a.beyond != b.beyond ? a.beyond > b.beyond : a.last - a.first != b.last - b.first ? a.last - a.first > b.last - b.first : a.first < b.first;
        });
        std::vector<Apart> kept;
        for (const Apart &each : found) {
            bool free = true;
            for (size_t i = 0; i < kept.size() && free; ++i) free = each.last < kept[i].first || each.first > kept[i].last;
            if (free) kept.push_back(each);
        }
        // Of two that make up the whole, the one that goes its way; with the whole as usual, the smaller.
        for (size_t i = 0; i < kept.size(); ++i) {
            for (size_t j = 0; j < kept.size(); ++j) {
                if (kept[i].first != 0 || kept[j].last + 1 != bins || kept[i].last + 1 != kept[j].first) continue;
                const bool first = way != 0 ? withWhole(kept[i]) : kept[i].usualShare <= kept[j].usualShare;
                kept.erase(kept.begin() + (first ? j : i));
                i = kept.size(); // there is one such pair at most
                break;
            }
        }
        found.swap(kept);
    }
    std::sort(found.begin(), found.end(), [&](const Apart &a, const Apart &b) {
        return withWhole(a) != withWhole(b) ? withWhole(a) : std::abs(a.excess) != std::abs(b.excess) ? std::abs(a.excess) > std::abs(b.excess)
            : a.first != b.first ? a.first < b.first : a.last < b.last;
    });
    answer.parts.swap(found);
    return answer;
}

// ---- The parts of a selection, counted

// The parts of one kind, with the trips they were counted over: those of the selection now and in each
// comparable time, which are not all of them when some cannot be told apart in that way.
struct Tally {
    size_t bins = 0; // when the parts are runs of parts in order, which overlap: how many those are
    double now = 0;
    std::vector<double> then;
    std::vector<Part> parts;
};

// Every run of consecutive bins but the one with them all, from the trips of each bin: `bins[0]` now, and then
// in each comparable time.
inline std::vector<Part> runsOf(const std::vector<std::vector<double>> &bins)
{
    std::vector<Part> parts;
    const size_t count = bins.empty() ? 0 : bins[0].size();
    for (size_t first = 0; first < count; ++first) {
        std::vector<double> sums(bins.size(), 0);
        for (size_t last = first; last < count; ++last) {
            for (size_t time = 0; time < bins.size(); ++time) sums[time] += bins[time][last];
            if (first == 0 && last + 1 == count) continue;
            parts.push_back({first, last, sums[0], std::vector<double>(sums.begin() + 1, sums.end())});
        }
    }
    return parts;
}

// By the neighborhood where the trips start, or where they end.
inline Tally byPlace(const Neighborhoods &neighborhoods, bool dropoffs, const Trips &now, const std::vector<Trips> &then)
{
    const auto count = [&](const Trips &trips) {
        std::vector<double> out(neighborhoods.size(), 0);
        for (const KdTrip::Trip *trip : trips) {
            const int place = dropoffs ? neighborhoods.find(trip->dropoff_lat, trip->dropoff_long) : neighborhoods.find(trip->pickup_lat, trip->pickup_long);
            if (place >= 0) ++out[size_t(place)];
        }
        return out;
    };
    Tally tally;
    tally.now = double(now.size());
    const std::vector<double> here = count(now);
    for (size_t place = 0; place < here.size(); ++place) tally.parts.push_back({place, place, here[place], {}});
    for (const Trips &each : then) {
        tally.then.push_back(double(each.size()));
        const std::vector<double> there = count(each);
        for (size_t place = 0; place < there.size(); ++place) tally.parts[place].then.push_back(there[place]);
    }
    return tally;
}

// The length of the slots a range of so many seconds is cut into to tell its hours apart: the shortest of
// these that gives 24 or fewer, or 0 when the range is too short or too long for any.
inline uint32_t slotSeconds(uint32_t seconds)
{
    for (uint32_t width : {300u, 900u, 1800u, 3600u, 7200u, 10800u, 21600u, 43200u, 86400u, 604800u})
        if ((uint64_t(seconds) + width - 1) / width <= 24) return seconds >= 2 * width ? width : 0;
    return 0;
}

// By the time: the trips that start and end within each run of slots of the range, which is what a query of
// those hours gives. Comparable times of another length, where the clock changes, are left out.
inline Tally byTime(const Period &period, const std::vector<Period> &others, const Trips &now, const std::vector<Trips> &then, uint32_t *width)
{
    Tally tally;
    const uint32_t seconds = period.end - period.start;
    *width = slotSeconds(seconds);
    if (!*width) return tally;
    const size_t slots = size_t((uint64_t(seconds) + *width - 1) / *width);
    tally.bins = slots;
    // Trips by the slot they start in and the one they end in; a trip that ends as a slot does is within it.
    const auto count = [&](const Trips &trips, uint32_t start) {
        std::vector<double> within(slots * slots, 0);
        for (const KdTrip::Trip *trip : trips) {
            const size_t from = std::min<size_t>(slots - 1, trip->pickup_time <= start ? 0 : (trip->pickup_time - start) / *width);
            const size_t to = std::min<size_t>(slots - 1, trip->dropoff_time <= start ? 0 : (trip->dropoff_time - start - 1) / *width);
            ++within[std::min(from, to) * slots + std::max(from, to)];
        }
        return within;
    };
    std::vector<std::vector<double>> counted{count(now, period.start)};
    tally.now = double(now.size());
    for (size_t k = 0; k < others.size(); ++k) {
        if (others[k].end - others[k].start != seconds) continue;
        counted.push_back(count(then[k], others[k].start));
        tally.then.push_back(double(then[k].size()));
    }
    for (size_t first = 0; first < slots; ++first) {
        for (size_t last = first; last < slots; ++last) {
            if (first == 0 && last + 1 == slots) continue;
            Part part{first, last, 0, std::vector<double>(counted.size() - 1, 0)};
            for (size_t time = 0; time < counted.size(); ++time) {
                double sum = 0;
                for (size_t from = first; from <= last; ++from)
                    for (size_t to = from; to <= last; ++to) sum += counted[time][from * slots + to];
                (time ? part.then[time - 1] : part.now) = sum;
            }
            tally.parts.push_back(part);
        }
    }
    return tally;
}

// An attribute of the trips cut into bands, in the units the data keeps it in: `from` is where each band after
// the first starts, and `unit` how many of those units make one of a filter's.
struct Bands {
    const char *attribute; // as the filters name it
    int64_t (*value)(const KdTrip::Trip &);
    std::vector<int64_t> from;
    double unit;
};

inline const std::vector<Bands> &whyBands()
{
    static const std::vector<Bands> bands = {
        {"distance", [](const KdTrip::Trip &t) { return int64_t(t.distance); }, {100, 200, 300, 500, 1000}, 100},          // miles
        {"fare", [](const KdTrip::Trip &t) { return int64_t(t.fare_amount); }, {500, 750, 1000, 1500, 2500, 4500}, 100},  // dollars
        {"duration", [](const KdTrip::Trip &t) { return tripSeconds(t) / 60; }, {5, 10, 15, 20, 30, 45}, 1},              // whole minutes
        {"passengers", [](const KdTrip::Trip &t) { return int64_t(t.passengers); }, {2, 3, 5}, 1},
        {"card", [](const KdTrip::Trip &t) { return int64_t(paidByCard(t)); }, {1}, 1},                                   // 0 otherwise
        {"service", [](const KdTrip::Trip &t) { return int64_t(t.field1); }, {kUber, kLyft}, 1},                          // yellow taxis, Uber, Lyft and others
    };
    return bands;
}

// By an attribute: the trips within each run of its bands. As the filters do, it leaves out the trips that end
// before they start.
inline Tally byBands(const Bands &bands, const Trips &now, const std::vector<Trips> &then)
{
    const auto count = [&](const Trips &trips) {
        std::vector<double> out(bands.from.size() + 1, 0);
        for (const KdTrip::Trip *trip : trips) {
            if (tripSeconds(*trip) < 0) continue;
            ++out[size_t(std::upper_bound(bands.from.begin(), bands.from.end(), bands.value(*trip)) - bands.from.begin())];
        }
        return out;
    };
    const auto all = [](const std::vector<double> &counts) {
        double sum = 0;
        for (double each : counts) sum += each;
        return sum;
    };
    std::vector<std::vector<double>> counted{count(now)};
    for (const Trips &each : then) counted.push_back(count(each));
    Tally tally;
    tally.bins = bands.from.size() + 1;
    tally.now = all(counted[0]);
    for (size_t time = 1; time < counted.size(); ++time) tally.then.push_back(all(counted[time]));
    tally.parts = runsOf(counted);
    return tally;
}

#endif
