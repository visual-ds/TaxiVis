#ifndef POPULATED_DAYS_HPP
#define POPULATED_DAYS_HPP

// Shared by the desktop application and the web server: no Qt here.
#include <algorithm>
#include <cstdint>
#include <ctime>
#include <functional>
#include <map>
#include <set>
#include <vector>

// Days with a normal volume of trips, as yyyymmdd in local time (see TZ).
// `pickupsPerHour[h]` counts the pickups in hour h since the epoch. A day
// qualifies with at least half the volume of the day a typical trip falls on,
// which ignores records with broken timestamps.
inline std::set<int> populatedDayNumbers(const std::vector<uint32_t> &pickupsPerHour)
{
    std::map<int, uint64_t> days;
    uint64_t total = 0;
    for (size_t hour = 0; hour < pickupsPerHour.size(); ++hour) {
        if (pickupsPerHour[hour] == 0) continue;
        const time_t seconds = time_t(hour) * 3600;
        struct tm local;
        localtime_r(&seconds, &local);
        days[(local.tm_year + 1900) * 10000 + (local.tm_mon + 1) * 100 + local.tm_mday] += pickupsPerHour[hour];
        total += pickupsPerHour[hour];
    }

    std::vector<uint64_t> volumes;
    for (const auto &day : days) volumes.push_back(day.second);
    std::sort(volumes.begin(), volumes.end(), std::greater<uint64_t>());
    uint64_t typical = 0, covered = 0;
    for (uint64_t volume : volumes) {
        typical = volume;
        covered += volume;
        if (covered >= total - total / 2) break;
    }

    std::set<int> result;
    for (const auto &day : days)
        if (day.second >= typical - typical / 2) result.insert(day.first);
    return result;
}

// Day shown when a map opens: `preferred` if populated, otherwise the latest
// populated day.
template<class Day>
Day initialDay(const std::set<Day> &populated, Day preferred)
{
    return populated.empty() || populated.count(preferred) ? preferred : *populated.rbegin();
}

#endif // POPULATED_DAYS_HPP
