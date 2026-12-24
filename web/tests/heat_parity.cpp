// The web server's heat map must be the desktop application's.
// Run with TAXIVIS_DATA set to another index to check that one.
#include "geographicalviewwidget.h" // GLEW must precede Qt OpenGL headers.
#include "layers/HeatMap.hpp"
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
        size_t busiest = 0;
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

            const WebHeatMap web(trips, type != Selection::END, type != Selection::START, seconds / 3600);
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
        std::cout << "6 heat maps agree with the desktop application, up to " << busiest << " coloured pixels\n";
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
    return 0;
}
