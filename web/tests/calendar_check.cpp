// The holidays and the kinds of day of server/Calendar.hpp, against dates that
// are known and the weather file that comes with the repository.
//
//   web_calendar_check WEATHER.csv
#include "../server/Calendar.hpp"
#include <cstdio>
#include <iostream>

int main(int argc, char **argv)
{
    if (argc < 2) { std::cerr << "Usage: web_calendar_check WEATHER.csv\n"; return 2; }
    try {
        const auto expect = [](bool right, const char *what) { if (!right) throw std::runtime_error(what); };
        expect(weekdayOf(2012, 10, 29) == 1 && weekdayOf(2013, 1, 13) == 0 && weekdayOf(2000, 2, 29) == 2, "the day of the week of a date");
        // The federal holidays of 2012, and those that move in other years.
        const struct { int day; const char *name; } holidays[] = {
            {20120101, "New Year's Day"}, {20120116, "Martin Luther King Jr. Day"}, {20120220, "Washington's Birthday"}, {20120528, "Memorial Day"},
            {20120704, "Independence Day"}, {20120903, "Labor Day"}, {20121008, "Columbus Day"}, {20121111, "Veterans Day"},
            {20121122, "Thanksgiving Day"}, {20121225, "Christmas Day"}, {20090119, "Martin Luther King Jr. Day"}, {20090525, "Memorial Day"},
            {20110530, "Memorial Day"}, {20090907, "Labor Day"}, {20091126, "Thanksgiving Day"}, {20111124, "Thanksgiving Day"},
            {20131128, "Thanksgiving Day"}, {20210619, "Juneteenth"},
        };
        for (const auto &holiday : holidays) expect(Calendar::holiday(holiday.day) == holiday.name, holiday.name);
        int count = 0;
        for (int month = 1; month <= 12; ++month) for (int day = 1; day <= 31; ++day) count += !holidayOf(2012, month, day).empty();
        expect(count == 10, "ten holidays in 2012");
        for (int day : {20120619, 20120521, 20121129, 20121123, 20120213, 20121015, 20120910}) expect(Calendar::holiday(day).empty(), "a day that is not a holiday");

        const Calendar none;
        expect(!none.hasWeather() && none.kind(20121225) == "holiday" && none.kind(20121029).empty(), "without weather, only holidays have a kind");
        const Calendar calendar(argv[1]);
        // Hurricane Sandy, hurricane Irene, a blizzard, a dry day and a rainy Christmas.
        expect(calendar.weather(20121029).rain == 17.0 && calendar.kind(20121029) == "rain", "the rain of October 29, 2012");
        expect(calendar.weather(20110828).rain > 100 && calendar.kind(20110828) == "rain", "the rain of August 28, 2011");
        expect(calendar.weather(20110127).snow == 170.0 && calendar.kind(20110127) == "snow", "the snow of January 27, 2011");
        expect(calendar.kind(20130113) == "dry" && calendar.weather(20130113).high == 10.0, "a dry day");
        expect(calendar.weather(20121225).rain >= kWetDay && calendar.kind(20121225) == "holiday", "a holiday whatever its weather");
        expect(calendar.kind(19990101) == "holiday" && calendar.kind(19990102).empty(), "a day the file does not have");
        int dry = 0, rain = 0, snow = 0, holiday = 0;
        for (int year = 2009; year <= 2012; ++year)
            for (int month = 1; month <= 12; ++month)
                for (int day = 1; day <= 31; ++day) {
                    const std::string kind = calendar.kind(year * 10000 + month * 100 + day);
                    dry += kind == "dry"; rain += kind == "rain"; snow += kind == "snow"; holiday += kind == "holiday";
                }
        std::printf("2009 to 2012 in the weather file: %d dry days, %d of rain, %d of snow and %d holidays\n", dry, rain, snow, holiday);
        expect(dry + rain + snow + holiday == 1461 && holiday == 40 && rain > 300 && snow > 20, "every day of 2009 to 2012 has a kind");
    } catch (const std::exception &error) {
        std::cerr << "wrong: " << error.what() << '\n';
        return 1;
    }
    return 0;
}
