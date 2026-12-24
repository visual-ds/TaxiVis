#ifndef DATASET_TIME_HPP
#define DATASET_TIME_HPP

#include <QDateTime>
#include <QVector>
#include <algorithm>
#include <cstdint>
#include <ctime>
#include <functional>
#include <map>
#include <set>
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

// Days with a normal volume of trips. `pickupsPerHour[h]` counts the pickups in
// hour h since the epoch. A day qualifies with at least half the volume of the
// day a typical trip falls on, which ignores records with broken timestamps.
inline std::set<QDate> populatedDays(const std::vector<uint32_t> &pickupsPerHour)
{
    std::map<QDate, uint64_t> days;
    uint64_t total = 0;
    for (size_t hour = 0; hour < pickupsPerHour.size(); ++hour) {
        if (pickupsPerHour[hour] == 0) continue;
        days[QDateTime::fromSecsSinceEpoch(qint64(hour) * 3600).date()] += pickupsPerHour[hour];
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

    std::set<QDate> result;
    for (const auto &day : days)
        if (day.second >= typical - typical / 2) result.insert(day.first);
    return result;
}

// Day shown when a map opens: `preferred` if populated, otherwise the latest
// populated day.
inline QDate initialDay(const std::set<QDate> &populated, QDate preferred)
{
    return populated.empty() || populated.count(preferred) ? preferred : *populated.rbegin();
}

// Years offered by the recurrent selection, in ascending order.
inline QVector<int> populatedYears(const std::set<QDate> &populated)
{
    QVector<int> years;
    for (const QDate &day : populated)
        if (years.isEmpty() || years.back() != day.year()) years.push_back(day.year());
    return years;
}

#endif // DATASET_TIME_HPP
