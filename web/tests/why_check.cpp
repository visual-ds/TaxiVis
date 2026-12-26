// How well the search for the parts of a selection that stand apart (server/Why.hpp)
// tells a part that changed from chance.
//
// It makes up selections: trips in parts of very different sizes, now and in
// eight comparable times, with the noise of counting a sample and a little more,
// as real trips have. A selection that changes alike all over, whether it stays
// as usual or loses most of its trips, should give no part; with a change planted
// in one part, or in some hours, that part should be found.
//
//   web_why_check [DATA.kdtrip NEIGHBORHOODS.txt RATE [LIMIT]]
//
// With data, it also says how many parts each of its days gives, against the four
// weeks before and the four after. LIMIT tries another limit than kStandsApart,
// and then nothing fails.
#include "../server/Why.hpp"
#include "PopulatedDays.hpp"
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <random>

namespace {

const double kRate = 24;
const size_t kTimes = 8;                                  // comparable times
const size_t kPlaces = 60, kSlots = 24;
const size_t kPlanted[] = {0, 2, 7, 17, 37};              // places a change is planted in, from the largest

// The usual share of each place: a few large ones and many small, as neighborhoods are.
std::vector<double> placeShares()
{
    std::vector<double> shares(kPlaces);
    double sum = 0;
    for (size_t place = 0; place < kPlaces; ++place) sum += shares[place] = 1.0 / (place + 3);
    for (double &each : shares) each /= sum;
    return shares;
}

// And of each hour of a day: two rush hours and a quiet night.
std::vector<double> hourShares()
{
    std::vector<double> shares(kSlots);
    double sum = 0;
    for (size_t hour = 0; hour < kSlots; ++hour)
        sum += shares[hour] = 0.12 + 0.5 * std::exp(-0.5 * std::pow((hour - 8.5) / 2.0, 2)) + 0.88 * std::exp(-0.5 * std::pow((hour - 19.0) / 3.5, 2));
    for (double &each : shares) each /= sum;
    return shares;
}

// A selection of `real` trips at a usual time, in parts of those shares: the trips in the data of each part now,
// first, and in each comparable time. Now the whole has `whole` times its usual trips, and the parts from `from`
// to `to`, `times` as many again.
std::vector<std::vector<double>> counted(std::mt19937 &random, const std::vector<double> &shares, double real, double whole, size_t from, size_t to, double times)
{
    std::vector<std::vector<double>> counts(kTimes + 1, std::vector<double>(shares.size()));
    for (size_t time = 0; time <= kTimes; ++time) {
        // Each time is a little busier or quieter than the others, all over.
        const double busy = std::exp(std::normal_distribution<double>(0, 0.04)(random)) * (time ? 1 : whole);
        for (size_t part = 0; part < shares.size(); ++part) {
            // The real trips of a part vary more than by chance alone; the data keeps one in kRate of them.
            double trips = real * busy * shares[part] * std::exp(std::normal_distribution<double>(0, 0.05)(random));
            if (!time && part >= from && part < to) trips *= times;
            counts[time][part] = std::poisson_distribution<uint32_t>(std::max(1e-9, trips / kRate))(random);
        }
    }
    return counts;
}

ApartAnswer apart(const std::vector<std::vector<double>> &counts, bool runs, double limit, int way = 0)
{
    Tally tally;
    const auto all = [](const std::vector<double> &parts) {
        double sum = 0;
        for (double each : parts) sum += each;
        return sum;
    };
    tally.now = all(counts[0]);
    for (size_t time = 1; time < counts.size(); ++time) tally.then.push_back(all(counts[time]));
    if (runs) {
        tally.parts = runsOf(counts);
    } else {
        for (size_t part = 0; part < counts[0].size(); ++part) {
            tally.parts.push_back({part, part, counts[0][part], {}});
            for (size_t time = 1; time < counts.size(); ++time) tally.parts.back().then.push_back(counts[time][part]);
        }
    }
    return standingApart(tally.parts, tally.now, tally.then, Sampling{kRate, 1, 4 * tally.now, false}, runs ? counts[0].size() : 0, way, limit);
}

}

int main(int argc, char **argv)
{
    setenv("TZ", "America/New_York", 1);
    tzset();
    try {
        const double limit = argc > 4 ? std::atof(argv[4]) : kStandsApart;
        const std::vector<double> places = placeShares(), hours = hourShares();
        std::mt19937 random(2013);

        // Selections that change alike all over: whatever is found is a false answer.
        const int kAsked = 400;
        int quiet = 0, answers = 0;
        for (int i = 0; i < kAsked; ++i) {
            const double real = i % 2 ? 400000 : 20000, whole = i % 4 < 2 ? 1 : 0.3; // a day of the city or an hour of it; as usual, or with a third of its trips
            const size_t found = apart(counted(random, places, real, whole, 0, 0, 1), false, limit).parts.size()
                + apart(counted(random, hours, real, whole, 0, 0, 1), true, limit).parts.size();
            answers += int(found);
            quiet += found == 0;
        }
        std::printf("selections made up that change alike all over: %d of %d give no part, and all of them %d parts\n", quiet, kAsked, answers);
        if (quiet < kAsked * 97 / 100 && argc <= 4) throw std::runtime_error("selections that change alike all over give too many parts that stand apart");

        // A change planted in one place of a day of the city that lost half its trips.
        std::printf("planted in a place, found in 100 selections out of 100, by the usual share of the place:\n%10s", "");
        for (size_t place : kPlanted) std::printf("%7.1f%%", 100 * places[place]);
        std::printf("\n");
        int clear = 0;
        const double kChanges[] = {0.3, 0.5, 0.7, 0.85, 1.3, 1.6, 2.0};
        for (double times : kChanges) {
            std::printf("  %+4.0f%%   ", 100 * (times - 1));
            for (size_t place : kPlanted) {
                int found = 0;
                for (int i = 0; i < 100; ++i) {
                    for (const Apart &each : apart(counted(random, places, 400000, 0.5, place, place + 1, times), false, limit).parts)
                        if (each.first == place && (each.excess < 0) == (times < 1)) { ++found; break; }
                }
                std::printf("%8d", found);
                // What should not be missed: a large place that loses half its trips or more, or gains as many.
                if (place <= 2 && (times <= 0.5 || times >= 2)) clear += found;
            }
            std::printf("\n");
        }
        // And in four hours of it, from 4 to 8 PM: found when a run on the right side shares most of those hours.
        std::printf("planted from 4 to 8 PM, found in 100 selections out of 100:\n");
        for (double times : kChanges) {
            int found = 0;
            for (int i = 0; i < 100; ++i) {
                for (const Apart &each : apart(counted(random, hours, 400000, 0.5, 16, 20, times), true, limit).parts) {
                    const int64_t shared = int64_t(std::min<size_t>(each.last, 19)) - int64_t(std::max<size_t>(each.first, 16)) + 1;
                    if ((each.excess < 0) == (times < 1) && shared >= 3 && each.last - each.first < 8) { ++found; break; }
                }
            }
            std::printf("  %+4.0f%%   %8d\n", 100 * (times - 1), found);
            if (times <= 0.5 || times >= 2) clear += found;
        }
        if (clear < 9 * 85 && argc <= 4) throw std::runtime_error("large changes planted in large parts are not found");

        if (argc < 4) return 0;
        // The data: how many parts each of its days gives, by each way of telling its trips apart.
        const KdTrip data(argv[1]);
        const Neighborhoods neighborhoods(argv[2]);
        const double rate = std::atof(argv[3]);
        std::array<uint64_t, 256> paid{}, tipped{};
        for (auto trip = data.begin(); trip != data.end(); trip++) {
            ++paid[trip->payment_type];
            tipped[trip->payment_type] += trip->tip_amount > 0;
        }
        for (int code = 0; code < 256; ++code) cardCodes()[code] = paid[code] * 200 >= data.tripCount() && tipped[code] * 2 >= paid[code];
        const auto midnight = [](time_t day, int weeks) {
            struct tm local;
            localtime_r(&day, &local);
            local.tm_mday += 7 * weeks;
            local.tm_hour = local.tm_min = local.tm_sec = 0;
            local.tm_isdst = -1;
            return uint32_t(mktime(&local));
        };
        const auto dayOf = [&](time_t day, int weeks) {
            const uint32_t start = midnight(day, weeks);
            return Period{start, midnight(time_t(start) + 36 * 3600, 0)};
        };
        const char *kNames[] = {"where they start", "where they end", "the hours", "how they were paid", "the distance", "the fare", "the duration", "the passengers"};
        std::vector<std::vector<size_t>> perDay(8);
        std::vector<size_t> all;
        for (int number : populatedDayNumbers(data.pickupsPerHour())) {
            struct tm noon = {};
            noon.tm_year = number / 10000 - 1900;
            noon.tm_mon = number / 100 % 100 - 1;
            noon.tm_mday = number % 100;
            noon.tm_hour = 12;
            noon.tm_isdst = -1;
            const time_t day = mktime(&noon);
            const Period period = dayOf(day, 0);
            const Trips now = queryTrips(data, period.start, period.end, {});
            std::vector<Period> others;
            std::vector<Trips> then;
            for (int week = -4; week <= 4; ++week) {
                if (!week) continue;
                const Period other = dayOf(day, week);
                Trips trips = queryTrips(data, other.start, other.end, {});
                if (trips.empty()) continue;
                others.push_back(other);
                then.push_back(std::move(trips));
            }
            if (now.empty() || then.size() < 8) continue; // at the ends of the data, and beside a year without it
            const Sampling sampling{rate, 1, double(now.size()), false};
            uint32_t width = 0;
            std::vector<Tally> tallies{byPlace(neighborhoods, false, now, then), byPlace(neighborhoods, true, now, then), byTime(period, others, now, then, &width)};
            for (const char *attribute : {"card", "distance", "fare", "duration", "passengers"})
                for (const Bands &bands : whyBands()) if (std::string(attribute) == bands.attribute) tallies.push_back(byBands(bands, now, then));
            size_t sum = 0;
            for (size_t kind = 0; kind < tallies.size(); ++kind) {
                const size_t found = standingApart(tallies[kind].parts, tallies[kind].now, tallies[kind].then, sampling, tallies[kind].bins, 0, limit).parts.size();
                perDay[kind].push_back(found);
                sum += found;
            }
            all.push_back(sum);
        }
        if (all.empty()) { std::printf("too few weeks of data to look at its days\n"); return 0; }
        const auto say = [](const char *name, std::vector<size_t> found) {
            std::sort(found.begin(), found.end());
            const size_t none = size_t(std::count(found.begin(), found.end(), size_t(0)));
            std::printf("  %-20s %3.0f%% of the days give none; half give %zu or fewer, nine in ten %zu or fewer, the most %zu\n", name,
                        100.0 * none / found.size(), found[found.size() / 2], found[found.size() * 9 / 10], found.back());
        };
        std::printf("the data, %zu days, by the parts that stand apart in each:\n", all.size());
        for (size_t kind = 0; kind < perDay.size(); ++kind) say(kNames[kind], perDay[kind]);
        say("in all", all);
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
    return 0;
}
