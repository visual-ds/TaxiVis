// New York time regardless of the host zone, and a populated initial day.
// CTest runs this with TZ=America/Lima, which has no daylight saving time.
#include "geographicalviewwidget.h" // GLEW must precede Qt OpenGL headers.
#include "viewwidget.h"
#include "timeselectionwidget.h"
#include "DatasetTime.hpp"
#include "global.h"
#include "layers/TripLocationLOD.hpp"
#include "timewidget.h"
#include <QApplication>
#include <QComboBox>
#include <QTest>
#include <iostream>
#include <stdexcept>

static void require(bool ok, const char *message) { if (!ok) throw std::runtime_error(message); }

static void addDay(std::vector<uint32_t> &hours, QDate day, uint32_t perHour) {
    const qint64 first = QDateTime(day, QTime(0, 0)).toSecsSinceEpoch() / 3600;
    if (hours.size() < size_t(first + 24)) hours.resize(first + 24);
    for (int h = 0; h < 24; ++h) hours[first + h] += perHour;
}

int main(int argc, char **argv) {
    useNewYorkTime();
    QApplication app(argc, argv);
    try {
        // 12:00 UTC is 08:00 in summer (EDT) and 07:00 in winter (EST).
        const time_t summer = 1304251200, winter = 1357041600;
        require(QDateTime::fromSecsSinceEpoch(summer).time().hour() == 8, "Qt summer time");
        require(QDateTime::fromSecsSinceEpoch(winter).time().hour() == 7, "Qt winter time");
        require(localtime(&summer)->tm_hour == 8 && localtime(&winter)->tm_hour == 7, "C library time");
        require(QDateTime(QDate(2011, 5, 1), QTime(8, 0)).toSecsSinceEpoch() == summer, "Typed summer time");
        require(KdTrip::Query::createTime(2011, 5, 1, 8, 0, 0) == uint64_t(summer), "Query::createTime");

        const QDate preferred(2013, 1, 1);
        require(initialDay(populatedDays({}), preferred) == preferred, "No data keeps the preferred day");
        std::vector<uint32_t> hours;
        hours.assign(1, 1);                              // broken timestamp in 1970
        for (int d = 1; d <= 31; ++d) addDay(hours, QDate(2012, 12, d), 100);
        addDay(hours, QDate(2012, 12, 31), 20);
        const size_t end = QDateTime(preferred, QTime(0, 0)).toSecsSinceEpoch() / 3600;
        hours.resize(end + 1);
        hours[end] = 40;                                 // the data ends just after midnight
        require(initialDay(populatedDays(hours), preferred) == QDate(2012, 12, 31), "Nearly empty preferred day replaced");
        addDay(hours, QDate(2030, 1, 1), 1);             // stray future records
        require(initialDay(populatedDays(hours), preferred) == QDate(2012, 12, 31), "Stray future day chosen");
        addDay(hours, preferred, 80);
        require(initialDay(populatedDays(hours), preferred) == preferred, "Populated preferred day kept");
        // One dominant day among many sparse ones, like the bundled sample.
        hours.clear();
        for (int d = 1; d <= 18; ++d) addDay(hours, QDate(2013, 1, d), d == 13 ? 400 : 1);
        require(initialDay(populatedDays(hours), preferred) == QDate(2013, 1, 13), "Dominant day not chosen");

        // Years: a gap, a broken timestamp and a few minutes of the next year.
        hours.assign(1, 1);
        for (int year : {2009, 2011, 2012}) addDay(hours, QDate(year, 6, 1), 100);
        hours.resize(end + 1);
        hours[end] = 40;
        require(populatedYears(populatedDays(hours)) == QVector<int>({2009, 2011, 2012}), "Years with trips");
        require(populatedYears(populatedDays({})).isEmpty(), "Years without data");

        require(TripLocationLOD::tripLimit(10) == 10000 && TripLocationLOD::tripLimit(12) == 10000
                && TripLocationLOD::tripLimit(15) == 80000 && TripLocationLOD::tripLimit(23) == 1000000, "Trip limits");

        const auto data = Global::getInstance()->dataset();
        uint64_t counted = 0;
        for (uint32_t n : data->pickupsPerHour()) counted += n;
        require(counted == data->tripCount(), "Hourly counts do not add up");

        ViewWidget view;
        auto times = view.findChild<TimeSelectionWidget*>("timeSelectionWidget");
        require(times != nullptr, "Time selection widget");
        require(times->getStartTime() == QDateTime(QDate(2013, 1, 13), QTime(0, 0))
                && times->getEndTime() == QDateTime(QDate(2013, 1, 14), QTime(0, 0)), "Initial view range");
        QVector<int> years;
        Global::getInstance()->getDataYears(years);
        require(years == QVector<int>({2013}), "Sample years");
        TimeWidget recurrent; // opens on the initial year, month and weekday
        require(recurrent.getSelectedDays().contains(QDate(2013, 1, 13)), "Recurrent selection misses the initial day");
        require(Global::getInstance()->numExtraFields() == 4, "Extra fields not loaded");
        require(!Global::getInstance()->getExtraField(0).active, "Placeholder field shown");
        // Stepping by days keeps midnight when daylight saving time ends.
        require(times->findChild<QComboBox*>("comboBox_2")->currentText() == "1 day", "Default step size");
        const QDateTime sunday(QDate(2012, 11, 4), QTime(0, 0));
        times->setTimes(sunday, sunday.addDays(1));
        times->stepForward();
        require(times->getStartTime() == QDateTime(QDate(2012, 11, 5), QTime(0, 0))
                && times->getEndTime() == QDateTime(QDate(2012, 11, 6), QTime(0, 0)), "Day step across DST");
        times->stepBack();
        require(times->getStartTime() == sunday, "Day step back across DST");

        // An empty result is announced; a populated one is not.
        auto map = qobject_cast<GeographicalViewWidget*>(view.mapWidget());
        const auto message = [&](QDateTime start) {
            view.updateTimes(start, start.addDays(1));
            require(QTest::qWaitFor([&] { return !map->queryBusy(); }, 30000), "Query timed out");
            return map->emptyMessage();
        };
        require(!message(QDateTime(QDate(1990, 1, 1), QTime(0, 0))).isEmpty(), "Empty result not announced");
        require(message(QDateTime(QDate(2013, 1, 13), QTime(0, 0))).isEmpty(), "Populated result announced as empty");
        std::cout << "New York time and initial day passed\n";
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
    return 0;
}
