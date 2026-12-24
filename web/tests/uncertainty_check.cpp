// How often the intervals of Uncertainty.hpp hold. A day of the data plays the
// part of the real trips; one trip in eight of it, taken in order of pickup, is
// a sample, as the data itself was drawn. There are eight such samples, one for
// each trip to start from. For many random places and hours, the estimate from
// one of them is compared with the count in the whole day.
//
//
// Then, how often an hour or a day of the data is inside its usual range, taken
// from the same hour or day of the four weeks before and the four after.
//
//   web_uncertainty_check DATA.kdtrip [DAYS]
#include "../server/Aggregate.hpp"
#include "PopulatedDays.hpp"
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <random>

struct Tally {
    int inside = 0, tried = 0;
    void add(double truth, const Estimate &estimate) {
        if (estimate.margin < 0) return;
        ++tried;
        inside += std::abs(estimate.value - truth) <= estimate.margin;
    }
    double share() const { return tried ? double(inside) / tried : 0; }
};

// Hours and days inside their usual range, and inside the one between the lowest and the highest tenth.
struct Ordinary {
    int tried = 0, inside = 0, tenths = 0;
    void add(const std::vector<double> &series, size_t week) {
        for (size_t at = 4 * week; at + 4 * week < series.size(); ++at) {
            std::vector<double> seen;
            for (size_t k = 0; k <= 8; ++k)
                if (k != 4 && series[at + k * week - 4 * week] > 0) seen.push_back(series[at + k * week - 4 * week]);
            if (series[at] <= 0 || seen.size() < 8) continue; // as the server: only times with trips are compared
            const Usual usual(seen);
            std::sort(seen.begin(), seen.end());
            ++tried;
            inside += series[at] >= usual.low && series[at] <= usual.high;
            tenths += series[at] >= quantile(seen, 0.1) && series[at] <= quantile(seen, 0.9);
        }
    }
    double share(int n) const { return tried ? 100.0 * n / tried : 0; }
};

// Every hour and day of the data against the weeks around it. They include holidays and storms, which should be outside.
static void checkUsual(const KdTrip &data)
{
    std::vector<double> hours; // by hour of the New York clock, so that a week later is the same hour of the day
    const std::vector<uint32_t> &pickups = data.pickupsPerHour();
    for (size_t hour = 0; hour < pickups.size(); ++hour) {
        if (!pickups[hour]) continue;
        const time_t at = time_t(hour) * 3600;
        struct tm local;
        localtime_r(&at, &local);
        if (at + local.tm_gmtoff < 0) continue; // a trip without a time, at the start of 1970
        const size_t wall = size_t((at + local.tm_gmtoff) / 3600);
        if (wall >= hours.size()) hours.resize(wall + 1);
        hours[wall] += pickups[hour];
    }
    std::vector<double> days((hours.size() + 23) / 24);
    for (size_t hour = 0; hour < hours.size(); ++hour) days[hour / 24] += hours[hour];
    Ordinary byHour, byDay;
    byHour.add(hours, 7 * 24);
    byDay.add(days, 7);
    if (byDay.tried < 100) {
        std::printf("too few weeks to check what is usual\n");
        return;
    }
    std::printf("usual range from the 8 weeks around: it holds %.1f%% of %d hours and %.1f%% of %d days; "
                "between the lowest and the highest tenth, %.1f%% and %.1f%%\n",
                byHour.share(byHour.inside), byHour.tried, byDay.share(byDay.inside), byDay.tried, byHour.share(byHour.tenths), byDay.share(byDay.tenths));
    if (byHour.share(byHour.inside) < 85 || byDay.share(byDay.inside) < 85 || byHour.share(byHour.inside) > 99)
        throw std::runtime_error("the usual range does not hold the ordinary periods");
}

int main(int argc, char **argv)
{
    setenv("TZ", "America/New_York", 1);
    tzset();
    if (argc < 2) { std::cerr << "Usage: web_uncertainty_check DATA.kdtrip [DAYS]\n"; return 2; }
    try {
        const KdTrip data(argv[1]);
        const int days = argc > 2 ? std::atoi(argv[2]) : 1, rate = 8;
        const int day = initialDay(populatedDayNumbers(data.pickupsPerHour()), 20130101);
        struct tm local = {};
        local.tm_year = day / 10000 - 1900;
        local.tm_mon = day / 100 % 100 - 1;
        local.tm_mday = day % 100 - (days - 1);
        local.tm_isdst = -1;
        const uint32_t start = uint32_t(mktime(&local)), end = start + 86400 * days;

        // In order of pickup; trips of the same second in no particular order.
        Trips real = queryTrips(data, start, end, {});
        const KdTrip::Trip *first = *std::min_element(real.begin(), real.end());
        const auto mixed = [first](const KdTrip::Trip *trip) { // by its place in the file, the same in every run
            uint64_t x = uint64_t(trip - first) * 0x9E3779B97F4A7C15ull;
            return x ^ (x >> 29);
        };
        std::sort(real.begin(), real.end(), [&](const KdTrip::Trip *a, const KdTrip::Trip *b) {
            return a->pickup_time != b->pickup_time ? a->pickup_time < b->pickup_time : mixed(a) < mixed(b);
        });
        std::vector<Trips> samples(rate);
        for (size_t i = 0; i < real.size(); ++i) samples[i % rate].push_back(real[i]);
        if (samples[0].size() < 500) throw std::runtime_error("too few trips to check anything");

        struct Sums { double n = 0, fare = 0, fare2 = 0, miles = 0, miles2 = 0, fareMiles = 0; };
        std::mt19937 random(2013);
        std::uniform_real_distribution<double> unit(0, 1);
        const int lengths[] = {1, 2, 3, 6, 24};
        Tally count, total, mean, ratio, wide, naive, few;
        double ours = 0, theirs = 0;
        int small = 0;
        for (int round = 0; round < 20000; ++round) {
            // An hour or more, a box from a block to the whole city around some pickup, and the end of the trip to look at.
            const uint32_t length = 3600 * lengths[round % 5];
            const uint32_t from = start + uint32_t(unit(random) * (end - start - length)) / 900 * 900, to = from + length;
            const KdTrip::Trip *centre = real[size_t(unit(random) * real.size())];
            const double half = 0.002 * std::pow(100, unit(random));
            const bool pickups = round % 2;
            const auto within = [&](const KdTrip::Trip *trip, Sums &sums) {
                if (trip->pickup_time < from || trip->pickup_time >= to) return false;
                const double lat = pickups ? trip->pickup_lat : trip->dropoff_lat, lon = pickups ? trip->pickup_long : trip->dropoff_long;
                if (std::abs(lat - centre->pickup_lat) <= half && std::abs(lon - centre->pickup_long) <= half) {
                    const double fare = trip->fare_amount / 100.0, miles = trip->distance / 100.0;
                    sums.n += 1;
                    sums.fare += fare;
                    sums.fare2 += fare * fare;
                    sums.miles += miles;
                    sums.miles2 += miles * miles;
                    sums.fareMiles += fare * miles;
                }
                return true;
            };
            Sums truth, seen;
            double kept = 0;
            for (const KdTrip::Trip *trip : real) within(trip, truth);
            for (const KdTrip::Trip *trip : samples[round / 5 % rate]) kept += within(trip, seen);
            const Sampling sampling{double(rate), 1, kept};
            if (seen.n < 10) { // too few trips: counted apart
                ++small;
                few.add(truth.n, sampling.count(seen.n));
                continue;
            }
            const Estimate trips = sampling.count(seen.n);
            count.add(truth.n, trips);
            total.add(truth.fare, sampling.total(seen.n, seen.fare, seen.fare2));
            mean.add(truth.fare / truth.n, sampling.mean(seen.n, seen.fare, seen.fare2));
            if (truth.miles > 0) ratio.add(truth.fare / truth.miles, sampling.ratio(seen.n, seen.fare, seen.miles, seen.fare2, seen.miles2, seen.fareMiles));
            if (sampling.share(seen.n) >= 0.5) { // most of the city: where the usual formula is far off
                const Estimate usual{trips.value, rate * 1.96 * std::sqrt(seen.n)};
                wide.add(truth.n, trips);
                naive.add(truth.n, usual);
                ours += trips.margin;
                theirs += usual.margin;
            }
        }
        std::printf("%zu trips, %zu in each sample; %d selections, %d more with under 10 trips\n", real.size(), samples[0].size(), count.tried, small);
        std::printf("intervals of 95%% that hold the truth: counts %.1f%%, totals %.1f%%, means %.1f%%, ratios %.1f%%\n",
                    100 * count.share(), 100 * total.share(), 100 * mean.share(), 100 * ratio.share());
        std::printf("with under 10 trips in the sample: counts %.1f%%\n", 100 * few.share());
        std::printf("selections with half the city or more (%d): %.1f%% hold; the usual sqrt(n) interval holds %.1f%% and is %.1f times as wide\n",
                    wide.tried, 100 * wide.share(), 100 * naive.share(), ours > 0 ? theirs / ours : 0);
        for (const Tally *tally : {&count, &total, &mean, &ratio, &few})
            if (tally->tried < 500 || tally->share() < 0.92 || tally->share() > 0.995) throw std::runtime_error("the intervals do not hold as often as they say");
        if (wide.tried < 100 || wide.share() < 0.90) throw std::runtime_error("the intervals of large selections are too narrow");
        checkUsual(data);
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
    return 0;
}
