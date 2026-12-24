#ifndef TAXIVIS_WEB_PLACE_HOURS_HPP
#define TAXIVIS_WEB_PLACE_HOURS_HPP

// Trips by neighborhood and hour, counted once when the server starts: pickups
// by the hour they start in, dropoffs by the hour they end in. What compares
// many places and hours at once reads this table instead of the trips.
//
// It holds every trip, whatever the regions and filters of a query, and an hour
// has the trips that start in it even when they end later: a query for the same
// hour only has those that also end in it. Trips that start outside the hours of
// the table are left out, also as dropoffs. web_place_hours_check compares the
// table with the trips counted one by one.
#include "Neighborhoods.hpp"
#include "PopulatedDays.hpp"
#include <atomic>
#include <chrono>
#include <memory>
#include <thread>

class PlaceHours {
public:
    // From the first day with a normal volume of trips to the day after the last, for the trips that end then.
    PlaceHours(const KdTrip &data, const Neighborhoods &neighborhoods) : places_(neighborhoods.size() + 1) {
        const auto began = std::chrono::steady_clock::now();
        const std::set<int> days = populatedDayNumbers(data.pickupsPerHour());
        if (days.empty()) return;
        const auto hourOf = [](int day, int more) {
            struct tm local = {};
            local.tm_year = day / 10000 - 1900;
            local.tm_mon = day / 100 % 100 - 1;
            local.tm_mday = day % 100 + more;
            local.tm_isdst = -1;
            return uint32_t(mktime(&local) / 3600);
        };
        first_ = hourOf(*days.begin(), 0);
        hours_ = hourOf(*days.rbegin(), 2) - first_;
        // The trips are read in the order of the file, not through the index: every one is counted, also the
        // few that a query for their hour would miss. Workers take a stretch of the file each.
        const size_t cells = places_ * (size_t(hours_) + 1);
        const std::unique_ptr<std::atomic<uint32_t>[]> started(new std::atomic<uint32_t>[cells]()), ended(new std::atomic<uint32_t>[cells]());
        const size_t kStretch = 1 << 16;
        std::vector<KdTrip::Iterator> stretches;
        size_t seen = 0;
        for (KdTrip::Iterator trip = data.begin(); trip != data.end(); trip++)
            if (seen++ % kStretch == 0) stretches.push_back(trip);
        stretches.push_back(data.end());
        std::atomic<size_t> next(0);
        const auto work = [&] {
            for (size_t stretch = next++; stretch + 1 < stretches.size(); stretch = next++) {
                for (KdTrip::Iterator trip = stretches[stretch]; trip != stretches[stretch + 1]; trip++) {
                    const uint32_t from = trip->pickup_time / 3600, to = trip->dropoff_time / 3600;
                    if (from < first_ || from - first_ >= hours_) continue; // a broken time, or a day with hardly any trips
                    started[at(placeOf(neighborhoods, trip->pickup_lat, trip->pickup_long), from - first_)].fetch_add(1, std::memory_order_relaxed);
                    if (to < first_ || to - first_ >= hours_) continue;
                    ended[at(placeOf(neighborhoods, trip->dropoff_lat, trip->dropoff_long), to - first_)].fetch_add(1, std::memory_order_relaxed);
                }
            }
        };
        std::vector<std::thread> workers;
        for (unsigned i = 1; i < std::max(1u, std::thread::hardware_concurrency()); ++i) workers.emplace_back(work);
        work();
        for (std::thread &worker : workers) worker.join();

        // Each cell then holds the trips before its hour, so that any range of hours is one subtraction.
        pickups_.resize(cells);
        dropoffs_.resize(cells);
        for (size_t place = 0; place < places_; ++place) {
            uint32_t pickups = 0, dropoffs = 0;
            for (size_t hour = 0; hour <= hours_; ++hour) {
                const size_t cell = at(place, uint32_t(hour));
                pickups_[cell] = pickups;
                dropoffs_[cell] = dropoffs;
                pickups += started[cell].load(std::memory_order_relaxed);
                dropoffs += ended[cell].load(std::memory_order_relaxed);
            }
        }
        seconds_ = std::chrono::duration<double>(std::chrono::steady_clock::now() - began).count();
    }

    // The neighborhoods, in their order, and after them everywhere else.
    size_t places() const { return places_; }
    // The hours it covers, since the epoch: `hours()` of them from `firstHour()`.
    uint32_t firstHour() const { return first_; }
    uint32_t hours() const { return hours_; }
    double seconds() const { return seconds_; } // that counting took
    size_t bytes() const { return (pickups_.size() + dropoffs_.size()) * sizeof(uint32_t); }

    // Trips of a place in the hours [from, to) since the epoch; those outside the table count nothing.
    uint32_t pickups(size_t place, uint32_t from, uint32_t to) const { return sum(pickups_, place, from, to); }
    uint32_t dropoffs(size_t place, uint32_t from, uint32_t to) const { return sum(dropoffs_, place, from, to); }

private:
    static size_t placeOf(const Neighborhoods &neighborhoods, double lat, double lon) {
        const int found = neighborhoods.find(lat, lon);
        return found < 0 ? neighborhoods.size() : size_t(found);
    }
    size_t at(size_t place, uint32_t hour) const { return place * (size_t(hours_) + 1) + hour; }
    uint32_t sum(const std::vector<uint32_t> &before, size_t place, uint32_t from, uint32_t to) const {
        const uint32_t low = std::min(hours_, from < first_ ? 0 : from - first_), high = std::min(hours_, to < first_ ? 0 : to - first_);
        return low < high ? before[at(place, high)] - before[at(place, low)] : 0;
    }

    size_t places_;
    uint32_t first_ = 0, hours_ = 0;
    std::vector<uint32_t> pickups_, dropoffs_;
    double seconds_ = 0;
};

#endif
