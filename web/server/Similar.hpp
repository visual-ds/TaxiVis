#ifndef TAXIVIS_WEB_SIMILAR_HPP
#define TAXIVIS_WEB_SIMILAR_HPP

// Days like this one: the other days of the data whose trips are most like
// those of a given day, neighborhood by neighborhood and hour by hour.
//
// Two days are as alike as the share of their trips that they have in common:
// in every neighborhood and hour, the trips of the day that has fewer there,
// over the average of both days. A day with the same rhythm and half the trips
// has two thirds in common; one with as many trips at other hours, or in other
// places, has few.
//
// Counting leaves its mark: two samples of the very same day would not have
// every trip in common, because where few trips are counted the numbers differ
// by chance. `ceiling` says how much they would, taking each count as Poisson,
// so that what a day has in common can be read against it.
// web_similar_check measures that the ceiling is right and that planted days
// are found.
#include "Unusual.hpp"

struct SimilarDay {
    int64_t first = 0; // its first hour since the epoch
    double alike = 0;  // the share of trips in common with the day asked about
    double trips = 0;  // in the data
};

struct SimilarAnswer {
    double trips = 0;   // of the day asked about, in the data
    double ceiling = 1; // what two samples of that same day would have in common
    size_t looked = 0;  // days compared
    std::vector<SimilarDay> days; // the most alike first
};

// The expected smaller of two counts that are both Poisson around `mean`.
inline double expectedSmaller(double mean)
{
    if (mean <= 0) return 0;
    if (mean > 60) return mean - std::sqrt(mean / 3.14159265358979); // their difference is close to normal
    // The sum over k >= 1 of P(count >= k) squared.
    double below = std::exp(-mean), term = below, sum = 0; // P(count < k), P(count = k - 1)
    for (int k = 1; k < 400; ++k) {
        const double atLeast = 1 - below;
        sum += atLeast * atLeast;
        if (atLeast < 1e-9) break;
        term *= mean / k;
        below += term;
    }
    return sum;
}

// `places` neighborhoods and, after them, everywhere else. `starts` are the first hours of the days to compare with,
// each as long as the one asked about.
inline SimilarAnswer similarDays(const HourCounts &counts, size_t places, int64_t first, uint32_t hours, const std::vector<int64_t> &starts,
                                 bool pickups, bool dropoffs, size_t limit)
{
    SimilarAnswer answer;
    // The day asked about, cell by cell: an end of the trips, a place and an hour.
    std::vector<uint32_t> own;
    own.reserve((size_t(pickups) + dropoffs) * (places + 1) * hours);
    double smaller = 0;
    for (int end = 0; end < 2; ++end) {
        if (!(end ? dropoffs : pickups)) continue;
        for (size_t place = 0; place <= places; ++place) {
            for (uint32_t hour = 0; hour < hours; ++hour) {
                own.push_back(counts(place, end, first + hour, first + hour + 1));
                answer.trips += own.back();
                smaller += expectedSmaller(own.back());
            }
        }
    }
    if (!(answer.trips > 0)) return answer;
    answer.ceiling = smaller / answer.trips;

    for (int64_t start : starts) {
        if (start < first + hours && start + hours > first) continue; // itself, or part of it
        SimilarDay day;
        day.first = start;
        double common = 0;
        size_t cell = 0;
        for (int end = 0; end < 2; ++end) {
            if (!(end ? dropoffs : pickups)) continue;
            for (size_t place = 0; place <= places; ++place) {
                for (uint32_t hour = 0; hour < hours; ++hour, ++cell) {
                    const uint32_t there = counts(place, end, start + hour, start + hour + 1);
                    day.trips += there;
                    common += std::min(there, own[cell]);
                }
            }
        }
        if (!(day.trips > 0)) continue; // a day the data does not have
        day.alike = 2 * common / (answer.trips + day.trips);
        ++answer.looked;
        answer.days.push_back(day);
    }
    std::sort(answer.days.begin(), answer.days.end(), [](const SimilarDay &a, const SimilarDay &b) { return a.alike != b.alike ? a.alike > b.alike : a.first < b.first; });
    if (answer.days.size() > limit) answer.days.resize(limit);
    return answer;
}

#endif
