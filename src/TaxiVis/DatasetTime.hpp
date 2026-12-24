#ifndef DATASET_TIME_HPP
#define DATASET_TIME_HPP

#include <QDateTime>
#include <algorithm>
#include <cstdint>
#include <ctime>
#include <functional>
#include <map>
#include <vector>

// Trips are New York trips, so every date shown or typed is New York wall-clock
// time wherever the application runs. Qt's local time and the C library both
// follow TZ. Call this first in main(), before any date is converted and before
// any thread starts.
inline void useNewYorkTime()
{
    qputenv("TZ", "America/New_York");
    tzset();
}

// Day shown when a map opens. `pickupsPerHour[h]` counts the pickups in hour h
// since the epoch. A day qualifies with at least half the volume of the day a
// typical trip falls on, which ignores stray records with broken timestamps.
// Returns `preferred` if it qualifies, otherwise the latest day that does.
inline QDate initialDay(const std::vector<uint32_t> &pickupsPerHour, QDate preferred)
{
    std::map<QDate, uint64_t> days;
    uint64_t total = 0;
    for (size_t hour = 0; hour < pickupsPerHour.size(); ++hour) {
        if (pickupsPerHour[hour] == 0) continue;
        days[QDateTime::fromSecsSinceEpoch(qint64(hour) * 3600).date()] += pickupsPerHour[hour];
        total += pickupsPerHour[hour];
    }
    if (days.empty()) return preferred;

    std::vector<uint64_t> volumes;
    for (const auto &day : days) volumes.push_back(day.second);
    std::sort(volumes.begin(), volumes.end(), std::greater<uint64_t>());
    uint64_t typical = 0, covered = 0;
    for (uint64_t volume : volumes) {
        typical = volume;
        covered += volume;
        if (covered >= total - total / 2) break;
    }

    const auto qualifies = [typical](uint64_t volume) { return volume >= typical - typical / 2; };
    const auto wanted = days.find(preferred);
    if (wanted != days.end() && qualifies(wanted->second)) return preferred;
    for (auto day = days.rbegin(); day != days.rend(); ++day)
        if (qualifies(day->second)) return day->first;
    return preferred;
}

#endif // DATASET_TIME_HPP
