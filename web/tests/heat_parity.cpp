// The web server's heat map must be the desktop application's.
// Run with TAXIVIS_DATA set to another index to check that one.
#include "geographicalviewwidget.h" // GLEW must precede Qt OpenGL headers.
#include "layers/HeatMap.hpp"
#include "layers/GridMap.hpp"
#include "../server/Neighborhoods.hpp"
#define HeatMap WebHeatMap
#include "../server/HeatMap.hpp"
#undef HeatMap
#include "DatasetTime.hpp"
#include "global.h"
#include <QApplication>
#include <QTest>
#include <iostream>
#include <stdexcept>

static void require(bool ok, const std::string &message) { if (!ok) throw std::runtime_error(message); }

struct DesktopFlows : PickupDropoffGridMap {
    using PickupDropoffGridMap::PickupDropoffGridMap;
    const std::vector<int> &trips() const { return counts; }
    const std::vector<std::vector<float>> &shares() const { return ratios; }
};

struct DesktopNeighborhoods : NumTripsGridMap {
    using NumTripsGridMap::NumTripsGridMap;
    const std::vector<int> &trips() const { return counts; }
};

struct Desktop : HeatMap {
    using HeatMap::HeatMap;
    const QImage &image() const { return textureImage; }
};

int main(int argc, char **argv) {
    useNewYorkTime();
    QApplication app(argc, argv);
    try {
        const auto data = Global::getInstance()->dataset();
        const QDateTime day(Global::getInstance()->initialDay(), QTime(0, 0));
        size_t busiest = 0, inNeighborhoods = 0, flowing = 0;
        for (int round = 0; round < 6; ++round) {
            // A day, two hours, and two separate periods.
            const auto type = Selection::TYPE(round % 3);
            DateTimeList times;
            if (round < 2) times.append(DateTimePair(day, day.addDays(1)));
            else if (round < 4) times.append(DateTimePair(day.addSecs(9 * 3600), day.addSecs(11 * 3600)));
            else times << DateTimePair(day.addSecs(6 * 3600), day.addSecs(7 * 3600 - 1)) << DateTimePair(day.addSecs(9 * 3600), day.addSecs(11 * 3600 - 1));
            std::vector<Period> periods;
            double seconds = 0;
            SelectionGraph graph;
            KdTrip::TripSet expected;
            for (const auto &range : times) {
                periods.push_back({uint32_t(range.first.toSecsSinceEpoch()), uint32_t(range.second.toSecsSinceEpoch())});
                seconds += periods.back().end - periods.back().start;
                KdTrip::TripSet slice;
                Global::getInstance()->queryData(&graph, range.first, range.second, slice);
                for (auto trip : slice) expected.insert(trip);
            }
            const Trips trips = queryTrips(*data, periods, {});
            require(trips.size() == expected.size() && trips.size() > 100, "Trips differ");

            GeographicalViewWidget geo;
            geo.setSelectedTripsRepository(&expected);
            geo.setSelectionGraph(&graph);
            geo.setSelectionTimes(times);
            geo.setSelectionType(type);
            geo.emitDatasetUpdated(); // the query above is already current
            Desktop desktop(&geo);
            desktop.setEnabled(true);
            require(QTest::qWaitFor([&] { return !desktop.computationBusy() && !desktop.image().isNull(); }, 30000), "Timed out");

            // The neighborhoods layer counts the same trips in each outline.
            const QString outlines = QStringLiteral(TAXIVIS_NEIGHBORHOODS);
            DesktopNeighborhoods layer(&geo);
            layer.loadGrid(outlines);
            layer.setEnabled(true);
            layer.updateData();
            require(QTest::qWaitFor([&] { return !layer.computationBusy() && !layer.trips().empty(); }, 30000), "Timed out");
            const std::vector<uint32_t> counted = Neighborhoods(outlines.toStdString()).counts(trips, type != Selection::END, type != Selection::START);
            require(counted.size() == 132 && std::vector<uint32_t>(layer.trips().begin(), layer.trips().end()) == counted, "Neighborhood counts differ");
            for (uint32_t count : counted) inNeighborhoods += count;
            if (type == Selection::START) { // where the pickups of each neighborhood go
                DesktopFlows flows(&geo);
                flows.loadGrid(outlines);
                flows.setEnabled(true);
                flows.updateData();
                require(QTest::qWaitFor([&] { return !flows.computationBusy() && !flows.trips().empty(); }, 30000), "Timed out");
                const Neighborhoods web(outlines.toStdString());
                for (size_t origin = 0; origin < web.size(); ++origin) {
                    const std::vector<uint32_t> going = web.destinations(trips, origin);
                    uint32_t total = 0;
                    for (uint32_t count : going) total += count;
                    require(int(total) == flows.trips()[origin], "Trips leaving a neighborhood differ");
                    for (size_t to = 0; total && to < going.size(); ++to)
                        require(std::abs(going[to] / float(total) - flows.shares()[origin][to]) < 1e-5, "Destinations differ");
                    flowing += total;
                }
            }

            // Odd rounds use the scale relative to the busiest place.
            const bool relative = round % 2;
            if (relative) {
                desktop.setNormalized(true);
                QTest::qWait(50);
                require(QTest::qWaitFor([&] { return !desktop.computationBusy(); }, 30000), "Timed out");
                QApplication::processEvents();
            }
            const WebHeatMap web(trips, type != Selection::END, type != Selection::START, seconds / 3600, relative);
            const int size = WebHeatMap::kSize;
            require(desktop.image().size() == QSize(size, size), "Sizes differ");
            size_t drawn = 0, different = 0;
            for (int y = 0; y < size; ++y) {
                const QRgb *line = reinterpret_cast<const QRgb*>(desktop.image().constScanLine(y));
                for (int x = 0; x < size; ++x) {
                    const uint32_t color = WebHeatMap::palette()[web.pixels[size_t(y) * size + x]];
                    drawn += qAlpha(line[x]) > 100;
                    different += line[x] != color;
                }
            }
            // Rounding can move a pixel on the edge of two colours.
            require(drawn > 1000 && different < drawn / 500, std::to_string(different) + " of " + std::to_string(drawn) + " pixels differ");
            busiest = std::max(busiest, drawn);
        }
        require(inNeighborhoods > 1000 && flowing > 500, "Too few trips in neighborhoods to be a useful check");
        std::cout << "6 heat maps agree with the desktop application, up to " << busiest << " coloured pixels, and "
                  << inNeighborhoods << " trips by neighborhood, " << flowing << " by destination\n";
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
    return 0;
}
