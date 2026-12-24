#ifndef TAXIVIS_WEB_CALENDAR_HPP
#define TAXIVIS_WEB_CALENDAR_HPP

// What each day was like, to choose days by it: a federal holiday of the United
// States, or its weather in a file of daily summaries.
//
// The weather is that of one station, as NOAA gives it (data/weather_central_park.csv
// is Central Park, from "Daily Summaries" in metric units): columns DATE, PRCP and
// SNOW in millimeters, TMAX and TMIN in degrees Celsius. A day is of one kind:
// a holiday, whatever its weather; else of snow, when an inch or more fell
// (25 mm); else of rain, with a millimeter or more of precipitation, which is
// what counts as a wet day; else dry. Without its weather, a day that is not a
// holiday has no kind.
#include <cmath>
#include <fstream>
#include <map>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

// Day of the week of a date, from 0 for Sunday (Sakamoto).
inline int weekdayOf(int year, int month, int day)
{
    static const int shift[] = {0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4};
    if (month < 3) --year;
    return (year + year / 4 - year / 100 + year / 400 + shift[month - 1] + day) % 7;
}

// The federal holiday of a date, or nothing. The date itself, not the working day off when it falls on a weekend.
inline std::string holidayOf(int year, int month, int day)
{
    const int weekday = weekdayOf(year, month, day);
    const int nth = (day - 1) / 7 + 1; // which one of its weekday in the month
    const bool monday = weekday == 1;
    if (month == 1 && day == 1) return "New Year's Day";
    if (month == 1 && monday && nth == 3 && year >= 1986) return "Martin Luther King Jr. Day";
    if (month == 2 && monday && nth == 3) return "Washington's Birthday";
    if (month == 5 && monday && day + 7 > 31) return "Memorial Day";
    if (month == 6 && day == 19 && year >= 2021) return "Juneteenth";
    if (month == 7 && day == 4) return "Independence Day";
    if (month == 9 && monday && nth == 1) return "Labor Day";
    if (month == 10 && monday && nth == 2) return "Columbus Day";
    if (month == 11 && day == 11) return "Veterans Day";
    if (month == 11 && weekday == 4 && nth == 4) return "Thanksgiving Day";
    if (month == 12 && day == 25) return "Christmas Day";
    return "";
}

struct Weather {
    double rain = NAN, snow = NAN, high = NAN, low = NAN; // millimeters and degrees Celsius; not a number when missing
};

const double kWetDay = 1, kSnowDay = 25; // millimeters

class Calendar {
public:
    Calendar() {}
    // Daily summaries with a header that names the columns; values may be quoted.
    explicit Calendar(const std::string &file) {
        std::ifstream in(file);
        if (!in) throw std::runtime_error("cannot read " + file);
        std::string line;
        std::map<std::string, size_t> columns;
        while (std::getline(in, line)) {
            std::vector<std::string> cells;
            std::stringstream row(line);
            for (std::string cell; std::getline(row, cell, ',');) {
                while (!cell.empty() && (cell.back() == '\r' || cell.back() == '"' || cell.back() == ' ')) cell.pop_back();
                cells.push_back(cell.empty() || cell.front() != '"' ? cell : cell.substr(1));
            }
            if (columns.empty()) {
                for (size_t i = 0; i < cells.size(); ++i) columns[cells[i]] = i;
                if (!columns.count("DATE") || !columns.count("PRCP")) throw std::runtime_error(file + " needs the columns DATE and PRCP");
                continue;
            }
            const auto value = [&](const char *name) {
                const auto column = columns.find(name);
                if (column == columns.end() || column->second >= cells.size() || cells[column->second].empty()) return double(NAN);
                return std::atof(cells[column->second].c_str());
            };
            int year, month, day;
            if (columns["DATE"] >= cells.size() || std::sscanf(cells[columns["DATE"]].c_str(), "%d-%d-%d", &year, &month, &day) != 3) continue;
            weather_[year * 10000 + month * 100 + day] = {value("PRCP"), value("SNOW"), value("TMAX"), value("TMIN")};
        }
        if (weather_.empty()) throw std::runtime_error("no days in " + file);
    }

    bool hasWeather() const { return !weather_.empty(); }
    // Of a day as yyyymmdd; nothing is known of one the file does not have.
    Weather weather(int day) const {
        const auto found = weather_.find(day);
        return found == weather_.end() ? Weather() : found->second;
    }
    static std::string holiday(int day) { return holidayOf(day / 10000, day / 100 % 100, day % 100); }
    // "holiday", "snow", "rain", "dry", or nothing when it is not known.
    std::string kind(int day) const {
        if (!holiday(day).empty()) return "holiday";
        const Weather that = weather(day);
        if (std::isnan(that.rain)) return "";
        return that.snow >= kSnowDay ? "snow" : that.rain >= kWetDay ? "rain" : "dry";
    }

private:
    std::map<int, Weather> weather_;
};

#endif
