// The web server's plot data must be what the desktop widgets draw.
// Run with TAXIVIS_DATA set to another index to check that one.
#include "geographicalviewwidget.h" // GLEW must precede Qt OpenGL headers.
#include "../server/Aggregate.hpp"
#include "DatasetTime.hpp"
#include "global.h"
#include "extendedhistogram.h"
#include "extendedplotwidget.h"
#include "histogramwidget.h"
#include "scatterplotwidget.h"
#include "temporalseriesplotwidget.h"
#include <QApplication>
#include <QComboBox>
#include <QTest>
#include <iostream>
#include <random>
#include <stdexcept>

static void require(bool ok, const std::string &message) { if (!ok) throw std::runtime_error(message); }
static void close(double actual, double expected, const std::string &message) {
    // The widgets add up single precision numbers.
    if (std::abs(actual - expected) > 1e-3 * std::max(1.0, std::abs(expected)))
        throw std::runtime_error(message + ": " + std::to_string(actual) + " instead of " + std::to_string(expected));
}

// `factor` corrects attributes that the desktop application draws in other
// units than its axis says: hundredths of a dollar or of a mile.
struct Attribute { const char *name, *label; double factor; };
static const Attribute kSeries[] = {
    {"trips", "Num Trips", 1}, {"fare", "Fare Amount", 1}, {"tip", "Tip", 1}, {"revenue", "Total Revenue", 1},
    {"fare_per_trip", "Fare per Trip", 1}, {"fare_per_mile", "Fare per Mile", 100}, {"tip_per_trip", "Tips per Trip", 1},
    {"tip_per_mile", "Tips per Mile", 100}, {"tolls", "Tolls Amount", 100}, {"tolls_per_trip", "Tolls Per Trip", 100},
    {"cabs", "Active Cabs", 1}, {"distance", "Distance", 1}, {"duration", "Duration", 1}, {"speed", "Average Speed", 1}};
static const Attribute kHistogram[] = {{"fare", "Fare Amount", 1}, {"tip", "Tip", 1}, {"distance", "Distance", 1}, {"duration", "Duration", 1}};
static const Attribute kScatter[] = {
    {"fare", "Fare Amount", 1}, {"tip", "Tip Amount", 1}, {"distance", "Distance", 0.01}, {"duration", "Duration", 1},
    {"tolls", "Tolls Amount", 1}, {"speed", "Average Speed", 1}, {"hour", "Hour of Day", 1}};

static const QColor kColors[] = {QColor(31, 119, 180), QColor(255, 127, 14), QColor(44, 160, 44)};
static int groupOf(QColor color) {
    color.setAlpha(255);
    for (int i = 0; i < 3; ++i) if (color == kColors[i]) return i;
    return -1;
}

// The desktop application subtracts unsigned times and truncates speeds.
static double comparable(const std::string &name, double value, bool desktop) {
    if (name == "speed") return std::floor(value);
    if (name == "duration" && desktop && value > 1e6) return value - 4294967296.0 / 60;
    return value;
}

int main(int argc, char **argv) {
    useNewYorkTime();
    QApplication app(argc, argv);
    try {
        const auto data = Global::getInstance()->dataset();
        const QDateTime day(Global::getInstance()->initialDay(), QTime(0, 0));
        std::mt19937 random(11);
        std::uniform_real_distribution<double> lat(40.71, 40.79), lon(-74.01, -73.95), size(0.01, 0.04);
        size_t compared = 0, severalGroups = 0;
        for (int round = 0; round < 24; ++round) {
            const QDateTime start = day.addSecs(round % 5 * 3000), end = start.addSecs(round % 4 ? 86400 : 5000);
            const uint32_t t0 = start.toSecsSinceEpoch(), t1 = end.toSecsSinceEpoch();
            const int bins = 1 + round * 7 % 60;
            SelectionGraph graph;
            Groups groups;
            std::vector<Constraint> constraints;
            const auto add = [&](int group, const Constraint &c) { groups[group].push_back(c); constraints.push_back(c); };
            SelectionGraphNode *previous = nullptr;
            Polygon previousArea;
            for (int r = 0; r < round % 4; ++r) {
                const double a = lat(random), b = lon(random), side = size(random);
                Polygon area;
                area.points = {{a, b}, {a + side, b}, {a + side, b + side}, {a, b + side}};
                QPainterPath path;
                path.addRect(QRectF(a, b, side, side));
                const auto type = Selection::TYPE((round + r) % 3);
                auto selection = new Selection(path);
                selection->setType(type);
                auto node = graph.addNode(selection);
                const int group = random() % 3;
                node->setGroup(Group(kColors[group]));
                Constraint one;
                if (round % 8 >= 4 && r == 1) {
                    graph.addEdge(previous, node)->setGroup(Group(kColors[group]));
                    groups.clear();
                    constraints.clear();
                    one.pickup = previousArea;
                    one.dropoff = area;
                    add(group, one);
                } else {
                    if (type != Selection::END) { one.pickup = area; add(group, one); one.pickup = Polygon(); }
                    if (type != Selection::START) { one.dropoff = area; add(group, one); }
                }
                previous = node;
                previousArea = area;
                if (round % 8 >= 4 && r == 1) break; // the first two are linked
            }
            if (constraints.empty()) groups[-1].push_back(Constraint());
            severalGroups += groups.size() > 1;

            KdTrip::TripSet expected;
            Global::getInstance()->queryData(&graph, start, end, expected);
            const Trips trips = queryTrips(*data, t0, t1, constraints);
            require(trips.size() == expected.size(), "Trips differ");

            TemporalSeriesPlotWidget temporal;
            HistogramWidget bars;
            ScatterPlotWidget scatter;
            const auto settle = [&] {
                require(QTest::qWaitFor([&] { return !temporal.computationBusy() && !bars.computationBusy() && !scatter.computationBusy(); }, 30000),
                        "Timed out");
                QApplication::processEvents();
            };
            temporal.setSelectedTripsRepository(&expected);
            temporal.setSelectionGraph(&graph);
            temporal.setDateTimes(start, end);
            temporal.setNumberOfBins(bins);
            bars.setSelectedTripsRepository(&expected);
            bars.setSelectionGraph(&graph);
            bars.setNumberOfBins(bins);
            bars.recomputePlots();
            settle();

            const auto series = timeSeries(trips, groups, t0, t1, bins);
            auto timePlot = temporal.findChild<ExtendedPlotWidget*>();
            for (const Attribute &attribute : kSeries) {
                temporal.findChild<QComboBox*>("attributeComboBox")->setCurrentText(attribute.label);
                require(timePlot->graphCount() == int(series.size()), "Series groups");
                for (int g = 0; g < timePlot->graphCount(); ++g) {
                    const auto &cells = series.at(groupOf(timePlot->graph(g)->pen().color()));
                    const auto points = timePlot->graph(g)->data();
                    require(points->size() == bins, "Series bins");
                    for (int i = 0; i < bins; ++i, ++compared) {
                        close(t0 + i * slotWidth(t0, t1, bins), points->at(i)->key, "Slot start");
                        // Without miles, the widget draws dollars as dollars per mile.
                        if (QString(attribute.name).endsWith("per_mile") && cells[i].miles == 0) continue;
                        close(seriesAttributes().at(attribute.name)(cells[i]), points->at(i)->value * attribute.factor, attribute.label);
                    }
                }
            }

            auto barPlot = bars.findChild<ExtendedHistogram*>();
            for (const Attribute &attribute : kHistogram) {
                bars.findChild<QComboBox*>("attributeComboBox")->setCurrentText(attribute.label);
                const Histogram result = histogram(trips, groups, histogramAttributes().at(attribute.name), bins);
                require(barPlot->plottableCount() == int(result.counts.size()), "Histogram groups");
                const auto labels = qSharedPointerDynamicCast<QCPAxisTickerText>(barPlot->xAxis->ticker())->ticks();
                require(labels.first().startsWith("[" + QString::number(result.low, 'f', 1) + ","), "Histogram bounds");
                require(labels.last().endsWith("," + QString::number(result.low + (bins - 1) * ((result.high - result.low) / bins)
                                                                    + (result.high - result.low) / bins, 'f', 1) + "]"), "Histogram bounds");
                for (int g = 0; g < barPlot->plottableCount(); ++g) {
                    auto plot = qobject_cast<QCPBars*>(barPlot->plottable(g));
                    const auto &counts = result.counts.at(groupOf(plot->pen().color()));
                    for (int i = 0; i < bins; ++i, ++compared) require(plot->data()->at(i)->value == counts[i], "Histogram counts");
                }
            }

            const Attribute &x = kScatter[round % 7], &y = kScatter[(round * 3 + 1) % 7];
            scatter.findChild<QComboBox*>("comboBox")->setCurrentText(x.label);
            scatter.findChild<QComboBox*>("comboBox_2")->setCurrentText(y.label);
            scatter.setSelectedTripsRepository(&expected);
            scatter.setSelectionGraph(&graph);
            scatter.recomputePlots();
            settle();
            auto pointPlot = scatter.findChild<QCustomPlot*>();
            require(pointPlot->graphCount() == int(groups.size()), "Scatter groups");
            for (int g = 0; g < pointPlot->graphCount(); ++g) {
                std::vector<std::pair<double, double>> mine, theirs;
                for (const auto *trip : tripsInGroup(trips, groups.at(groupOf(pointPlot->graph(g)->pen().color()))))
                    mine.push_back({comparable(x.name, scatterAttributes().at(x.name)(*trip), false),
                                    comparable(y.name, scatterAttributes().at(y.name)(*trip), false)});
                for (const auto &point : *pointPlot->graph(g)->data())
                    theirs.push_back({comparable(x.name, point.key * x.factor, true), comparable(y.name, point.value * y.factor, true)});
                require(mine.size() == theirs.size(), "Scatter points");
                // Rounded before sorting, so that both sort alike.
                for (auto *points : {&mine, &theirs}) {
                    for (auto &p : *points) p = {std::round(p.first * 1e4), std::round(p.second * 1e4)};
                    std::sort(points->begin(), points->end());
                }
                require(mine == theirs, std::string("Scatter ") + x.label + ", " + y.label);
                compared += mine.size();
            }
        }
        require(severalGroups > 4, "Too few rounds had several groups");
        std::cout << compared << " plot values agree with the desktop application, " << severalGroups << " of 24 rounds with several groups\n";
    } catch (const std::exception &error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
    return 0;
}
