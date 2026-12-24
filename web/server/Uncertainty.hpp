#ifndef TAXIVIS_WEB_UNCERTAINTY_HPP
#define TAXIVIS_WEB_UNCERTAINTY_HPP

// Sampling error of the server's answers, for a data set that keeps one trip in
// `rate`, taken in order of pickup: a systematic sample.
//
// Such a sample fixes how many trips it keeps of any period (to within one at
// each end), so a count of all the trips of a period has almost no error. Which
// of the trips kept fall in a region or pass a filter is, in effect, random: m
// trips drawn without replacement from the rate * m of the period. A selection
// with n of those m (a share p = n / m) then has
//     Var(n) = (1 - 1/rate) m p (1 - p) + periods p^2 / 6,
// which goes from that of a random sample, for a small region, to almost none,
// for the whole city. Near p = 0 and p = 1 the share is taken as (n + 2) / (m + 4)
// (Agresti and Coull), so that a region with all the trips seen, or with none,
// is not given as certain. Means and ratios use Student's t, and have no
// interval under 10 trips: there it held only 88% of the time. The
// web_uncertainty_check test measures how often the intervals hold: 95 to 96%
// for counts and totals, 93 to 94% for means and ratios, whose values are skewed.
#include <algorithm>
#include <cmath>
#include <vector>

struct Estimate {
    double value = 0;
    double margin = 0; // half the width of the 95% interval; negative when the trips are too few to tell
};

// The 97.5% point of Student's t (Cornish and Fisher's expansion; exact to three figures from 3 degrees of freedom).
inline double student(double freedom)
{
    const double f = std::max(1.0, freedom);
    return 1.959964 + 2.372 / f + 2.823 / (f * f) + 2.556 / (f * f * f);
}

// Under this many trips in the data, a mean or a ratio is given without an interval.
const double kFewTrips = 10;

struct Sampling {
    double rate = 1;    // 1: every trip is in the data
    int periods = 1;    // separate time ranges in the selection
    double all = 0;     // trips of the data in those ranges, wherever they are (m)
    bool whole = false; // the selection is all of them, by what was asked

    bool sampled() const { return rate > 1; }
    double share(double n) const { return all > 0 ? std::min(1.0, n / all) : 1; }
    double left() const { return 1 - 1 / rate; } // of the trips, those not in the data
    // Var(n) in trips of the data.
    double spread(double n) const {
        const double p = share(n), ends = periods * p * p / 6;
        if (whole || all == 0) return ends; // with no trip of the data in the period, there are fewer real ones than `rate`
        const double adjusted = (n + 2) / (std::max(all, n) + 4);
        return left() * (std::max(all, n) + 4) * adjusted * (1 - adjusted) + ends;
    }

    // Real trips, from the n of the selection in the data.
    Estimate count(double n) const {
        if (!sampled()) return {n, 0};
        return {rate * n, rate * 1.959964 * std::sqrt(spread(n))};
    }
    // A real total, from the sum and the sum of squares over those n trips.
    Estimate total(double n, double sum, double squares) const {
        if (!sampled() || n == 0) return {rate * sum, sampled() && !whole ? -1.0 : 0.0};
        const double mean = sum / n;
        const double variance = left() * std::max(0.0, squares - sum * sum / n) + spread(n) * mean * mean;
        return {rate * sum, rate * 1.959964 * std::sqrt(variance)};
    }
    // A mean per trip.
    Estimate mean(double n, double sum, double squares) const {
        if (n == 0) return {0, sampled() ? -1.0 : 0.0};
        if (!sampled()) return {sum / n, 0};
        if (n < kFewTrips) return {sum / n, -1};
        return {sum / n, student(n - 1) * std::sqrt(std::max(0.0, left() * (squares - sum * sum / n) / (n - 1) / n))};
    }
    // A ratio of two totals y / x, such as dollars per mile, from their sums, sums of squares and of products.
    Estimate ratio(double n, double y, double x, double yy, double xx, double xy) const {
        if (!(x > 0)) return {0, sampled() ? -1.0 : 0.0};
        const double r = y / x;
        if (!sampled()) return {r, 0};
        if (n < kFewTrips) return {r, -1};
        return {r, student(n - 1) * std::sqrt(std::max(0.0, left() * n / (n - 1) * (yy - 2 * r * xy + r * r * xx))) / x};
    }
};

// ---- What is usual

// A value of a list in order, by linear interpolation: q = 0.5 is the median.
inline double quantile(const std::vector<double> &sorted, double q)
{
    const double at = q * (sorted.size() - 1);
    const size_t below = size_t(at);
    return below + 1 < sorted.size() ? sorted[below] + (at - below) * (sorted[below + 1] - sorted[below]) : sorted.back();
}

// What a value usually is, from what it was in comparable periods: their median
// and the range an ordinary period stays in, 3.5 robust standard deviations to
// each side. That is the limit of the modified z-score of Iglewicz and Hoaglin
// (How to Detect and Handle Outliers, 1993). The deviation comes from the median
// distance to the median, so an odd period among those compared (a storm, a
// holiday) does not widen the range; when more than half of them are equal that
// distance is zero, and the mean distance stands in for it. The range between
// the lowest and the highest tenth leaves out three ordinary periods in ten;
// web_uncertainty_check measures both. Fewer than four periods say nothing.
const size_t kFewPeriods = 4;
const double kOrdinary = 3.5;
struct Usual {
    bool known = false;
    double median = 0, low = 0, high = 0;
    explicit Usual(std::vector<double> seen) {
        if (seen.size() < kFewPeriods) return;
        std::sort(seen.begin(), seen.end());
        known = true;
        median = quantile(seen, 0.5);
        std::vector<double> away;
        double sum = 0;
        for (double each : seen) {
            away.push_back(std::abs(each - median));
            sum += away.back();
        }
        std::sort(away.begin(), away.end());
        const double middle = quantile(away, 0.5);
        const double deviation = middle > 0 ? 1.4826 * middle : 1.2533 * sum / away.size();
        low = median - kOrdinary * deviation;
        high = median + kOrdinary * deviation;
        if (seen.front() >= 0) low = std::max(low, 0.0); // counts and amounts do not go below zero
    }
};

#endif
