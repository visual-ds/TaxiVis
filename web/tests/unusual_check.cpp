// How well the search for unusual stretches (server/Unusual.hpp) tells what is
// planted from what is chance.
//
// It makes up weeks of trips by neighborhood and hour, with the daily rhythm of
// a city and the noise of counting a sample, and looks at a day of them against
// the four weeks before and the four after. On ordinary days it should find
// nothing; with a drop or a rise planted in some hours of a neighborhood, it
// should find that neighborhood in about those hours.
//
//   web_unusual_check [DATA.kdtrip NEIGHBORHOODS.txt RATE [LIMIT]]
//
// With data, it also says how many stretches each of its days gives. LIMIT tries
// another limit than kStandsOut, and then nothing fails.
#include "../server/PlaceHours.hpp"
#include "../server/Unusual.hpp"
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <random>

namespace {

const int kWeeks = 9, kHours = kWeeks * 7 * 24, kDay = 4 * 7 * 24; // the day looked at: the first of the middle week
const double kRate = 24;
// Real trips an hour at the busiest time of a weekday, from a large neighborhood to a small one; the last is everywhere else.
const double kBusiest[] = {4000, 2000, 1000, 500, 250, 100, 3000};
const size_t kPlaces = sizeof(kBusiest) / sizeof(*kBusiest) - 1;

// The trips in the data of every place in every hour: one in kRate of a city with two rush hours and quiet nights
// and weekends, each week a little busier or quieter than the last.
struct City {
    std::vector<std::vector<uint32_t>> trips;
    explicit City(uint32_t seed, size_t place = 0, int from = 0, int to = 0, double times = 1) : trips(kPlaces + 1, std::vector<uint32_t>(kHours)) {
        std::mt19937 random(seed);
        std::vector<double> week(kWeeks);
        for (double &each : week) each = std::exp(std::normal_distribution<double>(0, 0.04)(random));
        for (size_t p = 0; p <= kPlaces; ++p) {
            for (int hour = 0; hour < kHours; ++hour) {
                const int clock = hour % 24, day = hour / 24 % 7;
                const double rhythm = 0.12 + 0.5 * std::exp(-0.5 * std::pow((clock - 8.5) / 2.0, 2)) + 0.88 * std::exp(-0.5 * std::pow((clock - 19) / 3.5, 2));
                double real = kBusiest[p] * rhythm * (day >= 5 ? 0.8 : 1) * week[hour / (7 * 24)];
                if (p == place && hour >= kDay + from && hour < kDay + to) real *= times;
                // The real trips vary more than by chance alone; the data keeps one in kRate of them.
                const double varied = real * std::exp(std::normal_distribution<double>(0, 0.05)(random));
                trips[p][hour] = std::poisson_distribution<uint32_t>(std::max(1e-9, varied / kRate))(random);
            }
        }
    }
    UnusualAnswer unusual(double limit) const {
        const HourCounts counts = [this](size_t place, bool, int64_t from, int64_t to) {
            uint32_t sum = 0;
            for (int64_t hour = std::max<int64_t>(0, from); hour < std::min<int64_t>(kHours, to); ++hour) sum += trips[place][size_t(hour)];
            return sum;
        };
        std::vector<int64_t> shifts;
        for (int week = -4; week <= 4; ++week) if (week) shifts.push_back(week * 7 * 24);
        return unusualStretches(counts, kPlaces, kRate, kDay, 24, shifts, false, limit);
    }
};

}

int main(int argc, char **argv)
{
    setenv("TZ", "America/New_York", 1);
    tzset();
    try {
        const double limit = argc > 4 ? std::atof(argv[4]) : kStandsOut;
        // Ordinary days: whatever is found is a false alarm.
        const int kDays = 400;
        int alarms = 0, quiet = 0;
        for (int day = 0; day < kDays; ++day) {
            const size_t found = City(1000 + day).unusual(limit).stretches.size();
            alarms += int(found);
            quiet += found == 0;
        }
        std::printf("ordinary days made up: %d of %d give no stretch, and all of them %d stretches\n", quiet, kDays, alarms);
        if (quiet < kDays * 97 / 100 && argc <= 4) throw std::runtime_error("ordinary days give too many unusual stretches");

        // A change planted from 4 to 8 PM: found when a stretch of that place, in the right direction, shares most of its hours.
        std::printf("planted from 4 to 8 PM, found in 100 days out of 100, by the real trips an hour of the place at its busiest:\n");
        std::printf("%10s", "");
        for (size_t place = 0; place < kPlaces; ++place) std::printf("%7.0f", kBusiest[place]);
        std::printf("\n");
        int clear = 0;
        for (double times : {0.3, 0.5, 0.7, 0.85, 1.3, 1.6, 2.0}) {
            std::printf("  %+4.0f%%   ", 100 * (times - 1));
            for (size_t place = 0; place < kPlaces; ++place) {
                int found = 0;
                for (int day = 0; day < 100; ++day) {
                    for (const Stretch &stretch : City(5000 + day, place, 16, 20, times).unusual(limit).stretches) {
                        const int64_t shared = std::min<int64_t>(stretch.to, kDay + 20) - std::max<int64_t>(stretch.from, kDay + 16);
                        if (stretch.place == place && (stretch.away() < 0) == (times < 1) && shared >= 3 && stretch.to - stretch.from <= 8) { ++found; break; }
                    }
                }
                std::printf("%7d", found);
                // What should not be missed: a busy place that loses half its trips or more, or gains as many.
                if (place <= 1 && (times <= 0.5 || times >= 2)) clear += found;
            }
            std::printf("\n");
        }
        if (clear < 6 * 85 && argc <= 4) throw std::runtime_error("large changes planted in busy neighborhoods are not found");

        if (argc < 4) return 0;
        // The data: how many stretches each of its days gives, against the weeks around it.
        const KdTrip data(argv[1]);
        const Neighborhoods neighborhoods(argv[2]);
        const PlaceHours table(data, neighborhoods);
        const double rate = std::atof(argv[3]);
        const HourCounts counts = [&](size_t place, bool dropoffs, int64_t from, int64_t to) -> uint32_t {
            if (to <= 0) return 0;
            return dropoffs ? table.dropoffs(place, uint32_t(std::max<int64_t>(0, from)), uint32_t(to)) : table.pickups(place, uint32_t(std::max<int64_t>(0, from)), uint32_t(to));
        };
        std::vector<size_t> perDay;
        size_t none = 0;
        // Each day from its own midnight; the days and weeks where the clock changes are left out, as the server does.
        const auto clock = [](int64_t hour) {
            const time_t at = time_t(hour) * 3600;
            struct tm local;
            localtime_r(&at, &local);
            return local.tm_gmtoff;
        };
        for (int64_t first = table.firstHour(); first + 24 <= int64_t(table.firstHour()) + table.hours(); first += 24) {
            first -= (first * 3600 + clock(first)) / 3600 % 24; // back to midnight after a change of the clock
            if (clock(first) != clock(first + 23)) continue;
            std::vector<int64_t> shifts;
            for (int week = -4; week <= 4; ++week) {
                const int64_t shift = week * 7 * 24 + (clock(first) - clock(first + week * 7 * 24)) / 3600;
                if (week && clock(first + shift) == clock(first + shift + 23)) shifts.push_back(shift);
            }
            const UnusualAnswer answer = unusualStretches(counts, neighborhoods.size(), rate, first, 24, shifts, false, limit);
            if (answer.used < 8) continue; // at the ends of the data, and beside a year without it
            perDay.push_back(answer.stretches.size());
            none += answer.stretches.empty();
        }
        if (perDay.empty()) { std::printf("too few weeks of data to look at its days\n"); return 0; }
        std::sort(perDay.begin(), perDay.end());
        std::printf("the data: of %zu days, %.0f%% give no stretch; half give %zu or fewer, nine in ten %zu or fewer, the most %zu\n", perDay.size(),
                    100.0 * none / perDay.size(), perDay[perDay.size() / 2], perDay[perDay.size() * 9 / 10], perDay.back());
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
    return 0;
}
