#ifndef TAXIVIS_WEB_EXPORT_HPP
#define TAXIVIS_WEB_EXPORT_HPP

// The CSV file of the desktop application's export (ViewWidget::exportToFile),
// with the rows in order of pickup. The web_query_parity test compares them.
#include "TripQuery.hpp"
#include <cstdio>
#include <ctime>
#include <string>

inline std::string csvExport(Trips trips)
{
    std::sort(trips.begin(), trips.end(), [](const KdTrip::Trip *a, const KdTrip::Trip *b) {
        return a->pickup_time != b->pickup_time ? a->pickup_time < b->pickup_time : a < b;
    });
    std::string out = "id_taxi, payment_type, pickup_time, dropoff_time, pickup_long, pickup_lat, dropoff_long, dropoff_lat, "
                      "distance (in 0.01 miles unit), fare_amount (cents), surcharge (cents), mta_tax (cents), tip_amount (cents), "
                      "tolls_amount (cents),passengers\n";
    out.reserve(out.size() + trips.size() * 120);
    const auto time = [](uint32_t seconds, char *text) { // New York time, as the server's TZ says
        const time_t instant = seconds;
        struct tm local;
        strftime(text, 24, "%m/%d/%y %H:%M:%S", localtime_r(&instant, &local));
    };
    char pickup[24], dropoff[24], line[256];
    for (const KdTrip::Trip *trip : trips) {
        time(trip->pickup_time, pickup);
        time(trip->dropoff_time, dropoff);
        out.append(line, std::snprintf(line, sizeof(line), "%d,%d,%s,%s,%g,%g,%g,%g,%d,%d,%d,%d,%d,%d,%d\n",
                                       trip->id_taxi, trip->payment_type, pickup, dropoff,
                                       trip->pickup_long, trip->pickup_lat, trip->dropoff_long, trip->dropoff_lat,
                                       trip->distance, trip->fare_amount, trip->surcharge, trip->mta_tax,
                                       trip->tip_amount, trip->tolls_amount, trip->passengers));
    }
    return out;
}

#endif
