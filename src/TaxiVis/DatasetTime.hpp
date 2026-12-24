#ifndef DATASET_TIME_HPP
#define DATASET_TIME_HPP

#include "PopulatedDays.hpp"
#include <QDateTime>
#include <QVector>
#include <ctime>

// Trips are New York trips, so every date shown or typed is New York wall-clock
// time wherever the application runs. Qt's local time and the C library both
// follow TZ. Call this first in main(), before any date is converted and before
// any thread starts.
inline void useNewYorkTime()
{
    qputenv("TZ", "America/New_York");
    tzset();
}

// Days with a normal volume of trips; see populatedDayNumbers().
inline std::set<QDate> populatedDays(const std::vector<uint32_t> &pickupsPerHour)
{
    std::set<QDate> result;
    for (int day : populatedDayNumbers(pickupsPerHour))
        result.insert(QDate(day / 10000, day / 100 % 100, day % 100));
    return result;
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
