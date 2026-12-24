// The web server's routes must be those of the desktop application's trip animation.
// Run with TAXIVIS_DATA set to another index to check that one.
#include "geographicalviewwidget.h" // GLEW must precede Qt OpenGL headers.
#include "layers/TripAnimation.hpp"
#include "../server/Routes.hpp"
#include "DatasetTime.hpp"
#include "global.h"
#include <QApplication>
#include <QTest>
#include <iostream>
#include <stdexcept>

static void require(bool ok, const std::string &message) { if (!ok) throw std::runtime_error(message); }

// The layer cannot be switched on without geometry shaders, as on macOS, but
// it prepares its paths all the same.
struct Desktop : TripAnimation {
    using TripAnimation::TripAnimation;
    void prepare() { updateData(); buildAnimPath(); }
};

int main(int argc, char **argv) {
    useNewYorkTime();
    QApplication app(argc, argv);
    try {
        const auto data = Global::getInstance()->dataset();
        const QDateTime start(Global::getInstance()->initialDay(), QTime(8, 0)), end = start.addSecs(2 * 3600);
        const uint32_t epoch = start.toSecsSinceEpoch();
        // Trips that take some time: the desktop application divides by it.
        Trips trips;
        KdTrip::TripSet set;
        for (const KdTrip::Trip *trip : queryTrips(*data, epoch, end.toSecsSinceEpoch(), {})) {
            if (trip->dropoff_time <= trip->pickup_time) continue;
            trips.push_back(trip);
            set.insert(trip);
            if (trips.size() == 1500) break;
        }
        require(trips.size() > 300, "Too few trips");

        SelectionGraph graph;
        GeographicalViewWidget geo;
        geo.setSelectedTripsRepository(&set);
        geo.setSelectionGraph(&graph);
        geo.setSelectionTime(start, end);
        geo.emitDatasetUpdated();
        Desktop desktop(&geo);
        desktop.prepare();
        require(QTest::qWaitFor([&] { return !desktop.computationBusy() && !desktop.segmentTimes().empty(); }, 60000), "Timed out");

        // Every street of every trip, by when it is entered and left.
        typedef std::vector<std::pair<float, float>> Streets;
        Streets theirs, mine;
        const std::vector<float> &times = desktop.segmentTimes();
        for (size_t i = 0; i + 3 < times.size(); i += 4) theirs.push_back({times[i], times[i + 1]});
        const Routes routes = routesOf(*Global::getInstance()->getMap(), trips, epoch);
        size_t point = 0;
        for (uint32_t count : routes.counts) {
            for (uint32_t i = 0; i + 1 < count; ++i) mine.push_back({routes.times[point + i], routes.times[point + i + 1]});
            point += count;
        }
        require(routes.size() > trips.size() / 2, "Too few trips have a route");
        require(mine.size() == theirs.size(), "The routes have " + std::to_string(mine.size()) + " streets instead of " + std::to_string(theirs.size()));
        std::sort(mine.begin(), mine.end());
        std::sort(theirs.begin(), theirs.end());
        for (size_t i = 0; i < mine.size(); ++i)
            require(std::abs(mine[i].first - theirs[i].first) < 0.01 && std::abs(mine[i].second - theirs[i].second) < 0.01, "Times differ");
        std::cout << routes.size() << " routes of " << trips.size() << " trips agree with the desktop application, " << mine.size() << " streets\n";
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
    return 0;
}
