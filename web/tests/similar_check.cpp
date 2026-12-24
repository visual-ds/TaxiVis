// Whether the search for similar days (server/Similar.hpp) finds the days that
// are alike, and whether its ceiling is what two samples of one day have in
// common.
//
// It makes up a city of ordinary weekdays and weekends with a few days of
// storm among them, each counted as a sample would. The other storm days should
// be the most like a storm day, and weekdays the most like a weekday; and two
// samples of the same day should have in common what the ceiling says.
//
//   web_similar_check [DATA.kdtrip NEIGHBORHOODS.txt]
//
// With data, it says how often the day most like a day is of its own kind,
// weekday or weekend, and how close to the ceiling the most alike comes.
#include "../server/PlaceHours.hpp"
#include "../server/Similar.hpp"
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <random>

namespace {

const int kDays = 70;
const int kStorms[] = {9, 30, 52}; // a Wednesday, a Wednesday and a Thursday
// Trips in the data an hour at the busiest time of a weekday, from a large neighborhood to a small one; the last is everywhere else.
const double kBusiest[] = {160, 80, 40, 20, 10, 4, 1, 120};
const size_t kPlaces = sizeof(kBusiest) / sizeof(*kBusiest) - 1;

// What each place has in each hour before counting: weekdays with two rush hours, weekends that start late, and
// storms that empty the afternoon.
double rate(size_t place, int hour)
{
    const int clock = hour % 24, day = hour / 24;
    const bool weekend = day % 7 >= 5;
    const bool storm = std::find(std::begin(kStorms), std::end(kStorms), day) != std::end(kStorms);
    const double morning = std::exp(-0.5 * std::pow((clock - (weekend ? 12.0 : 8.5)) / 2.0, 2)), evening = std::exp(-0.5 * std::pow((clock - 19) / 3.5, 2));
    double rhythm = 0.12 + (weekend ? 0.3 : 0.5) * morning + (weekend ? 0.7 : 0.88) * evening;
    if (weekend && clock < 4) rhythm += 0.35; // out late
    if (storm) rhythm *= clock < 12 ? 0.7 : 0.2;
    // Places differ in when they are busy: the small ones, more in the morning.
    return kBusiest[place] * rhythm * (place % 2 ? 0.8 + 0.4 * morning : 1);
}

struct City {
    std::vector<std::vector<uint32_t>> trips;
    explicit City(uint32_t seed) : trips(kPlaces + 1, std::vector<uint32_t>(kDays * 24)) {
        std::mt19937 random(seed);
        for (int day = 0; day < kDays; ++day) {
            const double busy = std::exp(std::normal_distribution<double>(0, 0.04)(random)); // a day a little busier or quieter
            for (size_t place = 0; place <= kPlaces; ++place)
                for (int hour = day * 24; hour < day * 24 + 24; ++hour)
                    trips[place][hour] = std::poisson_distribution<uint32_t>(std::max(1e-9, busy * rate(place, hour)))(random);
        }
    }
    HourCounts counts() const {
        return [this](size_t place, bool, int64_t from, int64_t to) {
            uint32_t sum = 0;
            for (int64_t hour = std::max<int64_t>(0, from); hour < std::min<int64_t>(kDays * 24, to); ++hour) sum += trips[place][size_t(hour)];
            return sum;
        };
    }
    SimilarAnswer like(int day, size_t limit) const {
        std::vector<int64_t> starts;
        for (int other = 0; other < kDays; ++other) starts.push_back(other * 24);
        return similarDays(counts(), kPlaces, day * 24, 24, starts, true, false, limit);
    }
};

}

int main(int argc, char **argv)
{
    setenv("TZ", "America/New_York", 1);
    tzset();
    try {
        // The storms find each other, and a weekday finds weekdays, in every city made up.
        int storms = 0, weekdays = 0, tried = 0;
        double ceiling = 0, twins = 0;
        const int kCities = 40;
        for (int seed = 0; seed < kCities; ++seed) {
            const City city(700 + seed);
            for (int storm : kStorms) {
                const SimilarAnswer answer = city.like(storm, 2);
                for (const SimilarDay &day : answer.days) storms += std::find(std::begin(kStorms), std::end(kStorms), int(day.first / 24)) != std::end(kStorms);
            }
            const SimilarAnswer tuesday = city.like(15, 5);
            for (const SimilarDay &day : tuesday.days) {
                const int other = int(day.first / 24);
                weekdays += other % 7 < 5 && std::find(std::begin(kStorms), std::end(kStorms), other) == std::end(kStorms);
            }
            // The same city counted again is another sample of the same days: what day 15 has in common with itself.
            const City again(9000 + seed);
            double common = 0, both = 0;
            for (size_t place = 0; place <= kPlaces; ++place) {
                for (int hour = 15 * 24; hour < 16 * 24; ++hour) {
                    // (the two draw their own "busy", so the rates differ a little: take that out by the totals)
                    common += std::min(city.trips[place][hour], again.trips[place][hour]);
                    both += city.trips[place][hour] + again.trips[place][hour];
                }
            }
            twins += 2 * common / both;
            ceiling += tuesday.ceiling;
            ++tried;
        }
        std::printf("made-up cities: the 2 days most like a storm day are other storm days %d times in %d; the 5 most like a weekday are weekdays %d times in %d\n",
                    storms, kCities * 6, weekdays, kCities * 5);
        std::printf("two samples of a day have %.1f%% of their trips in common; the ceiling says %.1f%%\n", 100 * twins / tried, 100 * ceiling / tried);
        if (storms < kCities * 6 * 95 / 100 || weekdays < kCities * 5 * 95 / 100) throw std::runtime_error("the days that are alike are not found");
        // The two samples also differ by how busy each made the day, 4% or so: the ceiling, which has no such
        // difference, is the higher by a point or two.
        if (std::abs(twins - ceiling) / tried > 0.03 || twins > ceiling) throw std::runtime_error("the ceiling is not what two samples have in common");

        if (argc < 3) return 0;
        const KdTrip data(argv[1]);
        const Neighborhoods neighborhoods(argv[2]);
        const PlaceHours table(data, neighborhoods);
        const HourCounts counts = [&](size_t place, bool dropoffs, int64_t from, int64_t to) -> uint32_t {
            if (to <= 0) return 0;
            return dropoffs ? table.dropoffs(place, uint32_t(std::max<int64_t>(0, from)), uint32_t(to)) : table.pickups(place, uint32_t(std::max<int64_t>(0, from)), uint32_t(to));
        };
        // Each day from its own midnight.
        std::vector<int64_t> starts;
        std::vector<bool> weekend;
        for (int64_t day = int64_t(table.firstHour()) / 24; day * 24 < int64_t(table.firstHour()) + table.hours(); ++day) {
            const time_t noon = time_t(day) * 86400 + 17 * 3600;
            struct tm local;
            localtime_r(&noon, &local);
            local.tm_hour = local.tm_min = local.tm_sec = 0;
            local.tm_isdst = -1;
            const int64_t start = int64_t(mktime(&local)) / 3600;
            if (start < int64_t(table.firstHour()) || start + 24 > int64_t(table.firstHour()) + table.hours()) continue;
            starts.push_back(start);
            weekend.push_back(local.tm_wday == 0 || local.tm_wday == 6);
        }
        size_t days = 0, same = 0;
        std::vector<double> reached;
        for (size_t i = 0; i < starts.size(); ++i) {
            const SimilarAnswer answer = similarDays(counts, neighborhoods.size(), starts[i], 24, starts, true, false, 1);
            if (answer.days.empty() || answer.trips < 1000) continue; // a day the data hardly has
            ++days;
            const size_t other = size_t(std::find(starts.begin(), starts.end(), answer.days[0].first) - starts.begin());
            same += weekend[other] == weekend[i];
            reached.push_back(answer.days[0].alike / answer.ceiling);
        }
        if (reached.empty()) { std::printf("too few days of data to compare them\n"); return 0; }
        std::sort(reached.begin(), reached.end());
        std::printf("the data: of %zu days, the day most like each is of its kind, weekday or weekend, for %.1f%%; it reaches %.0f%% of the ceiling for half of them, "
                    "and under %.0f%% for one in ten\n", days, 100.0 * same / days, 100 * reached[reached.size() / 2], 100 * reached[reached.size() / 10]);
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
    return 0;
}
