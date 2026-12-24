// The web server's Qt-free queries must return the desktop application's trips.
// Run with TAXIVIS_DATA set to another index to check that one.
#include "geographicalviewwidget.h" // GLEW must precede Qt OpenGL headers.
#include "../server/Export.hpp"
#include "viewwidget.h"
#include <QSignalSpy>
#include <QTemporaryDir>
#include <QTest>
#include "DatasetTime.hpp"
#include "global.h"
#include "layers/TripLocationLOD.hpp"
#include <QApplication>
#include <iostream>
#include <random>
#include <set>
#include <stdexcept>

static void require(bool ok, const char *message) { if (!ok) throw std::runtime_error(message); }

int main(int argc, char **argv) {
    useNewYorkTime();
    QApplication app(argc, argv);
    try {
        const auto data = Global::getInstance()->dataset();
        const QDateTime day(Global::getInstance()->initialDay(), QTime(0, 0));
        std::mt19937 random(7);
        std::uniform_real_distribution<double> lat(40.70, 40.80), lon(-74.02, -73.93), size(0.005, 0.04);
        size_t matched = 0, nonEmpty = 0;
        for (int round = 0; round < 120; ++round) {
            const QDateTime start = day.addSecs(round % 12 * 3600), end = start.addSecs(round % 3 ? 86400 : 3600);
            SelectionGraph graph;
            std::vector<Constraint> constraints;
            SelectionGraphNode *previous = nullptr;
            Polygon previousPolygon;
            const auto type = Selection::TYPE(round % 3);
            for (int r = 0; r < round % 4; ++r) {
                // Star-shaped, concave and sometimes self-crossing outlines.
                Polygon polygon;
                const double a = lat(random), b = lon(random), radius = size(random);
                const int corners = 3 + int(random() % 6);
                for (int c = 0; c < corners; ++c) {
                    const double angle = 6.283185 * c * (round % 5 ? 1 : 2) / corners, scale = radius * (c % 2 ? 0.5 : 1.0);
                    polygon.points.push_back({a + scale * std::cos(angle), b + scale * std::sin(angle)});
                }
                QPolygonF outline;
                for (const auto &p : polygon.points) outline << QPointF(p.first, p.second);
                QPainterPath path;
                path.addPolygon(outline);
                path.closeSubpath();
                auto selection = new Selection(path);
                selection->setType(type);
                auto node = graph.addNode(selection);
                if (round % 8 >= 4 && r == 1) { // link the first two: origin to destination
                    graph.addEdge(previous, node)->setGroup(Group(Qt::red));
                    constraints.clear();
                    Constraint both;
                    both.pickup = previousPolygon;
                    both.dropoff = polygon;
                    constraints.push_back(both);
                } else {
                    Constraint one;
                    if (type != Selection::END) { one.pickup = polygon; constraints.push_back(one); one.pickup = Polygon(); }
                    if (type != Selection::START) { one.dropoff = polygon; constraints.push_back(one); }
                }
                if (r == 0) { previous = node; previousPolygon = polygon; }
            }
            const auto expected = QueryManager::query(data, SelectionSnapshot::capture(&graph), start, end, Cancellation());
            const Trips actual = queryTrips(*data, start.toSecsSinceEpoch(), end.toSecsSinceEpoch(), constraints);
            std::set<const KdTrip::Trip*> reference;
            for (auto trip : expected) reference.insert(trip);
            require(reference == std::set<const KdTrip::Trip*>(actual.begin(), actual.end()) && reference.size() == actual.size(),
                    "Web and desktop queries differ");
            matched += actual.size();
            nonEmpty += !actual.empty() && !constraints.empty();

            const Trips some = thinned(actual, actual.size() / 3 + 1);
            const std::set<const KdTrip::Trip*> distinct(some.begin(), some.end());
            require(distinct.size() == some.size() && some.size() == std::min(actual.size(), actual.size() / 3 + 1)
                    && std::includes(reference.begin(), reference.end(), distinct.begin(), distinct.end()), "Thinning");
        }
        require(nonEmpty > 30, "Too few regions matched any trip to be a useful check");
        for (double zoom = 5; zoom < 24; ++zoom)
            require(tripLimit(zoom) == size_t(TripLocationLOD::tripLimit(zoom)), "Trip limits differ");
        // The exported file has the same rows; the desktop's are in no order.
        ViewWidget view;
        view.updateTimes(day, day.addDays(1));
        auto geo = qobject_cast<GeographicalViewWidget*>(view.mapWidget());
        require(QTest::qWaitFor([&] { return !geo->queryBusy(); }, 30000), "Query timed out");
        QTemporaryDir folder;
        QSignalSpy exported(&view, &ViewWidget::exportFinished);
        require(view.exportToFile(folder.filePath("trips.csv")) && exported.wait(30000), "Desktop export");
        QFile file(folder.filePath("trips.csv"));
        require(file.open(QIODevice::ReadOnly), "Exported file");
        QList<QByteArray> theirs = file.readAll().split('\n');
        const std::string csv = csvExport(queryTrips(*data, day.toSecsSinceEpoch(), day.addDays(1).toSecsSinceEpoch(), {}));
        QList<QByteArray> mine = QByteArray::fromStdString(csv).split('\n');
        require(mine.size() > 1000 && mine.first() == theirs.first(), "CSV headers differ");
        std::sort(mine.begin(), mine.end());
        std::sort(theirs.begin(), theirs.end());
        require(mine == theirs, "CSV rows differ");
        std::cout << mine.size() - 2 << " exported rows agree with the desktop application\n";
        std::cout << "120 queries agree with the desktop application, " << nonEmpty << " with regions, " << matched << " trips\n";
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
    return 0;
}
