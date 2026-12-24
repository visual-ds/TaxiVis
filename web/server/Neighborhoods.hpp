#ifndef TAXIVIS_WEB_NEIGHBORHOODS_HPP
#define TAXIVIS_WEB_NEIGHBORHOODS_HPP

// Trips by neighborhood, as the desktop application's NumTripsGridMap counts
// them. The web_heat_parity test compares them.
//
// The neighborhood of a place is asked for every trip, so a grid over them all
// answers most places at once: each square holds the neighborhood of all its
// points, unless an outline crosses it, and then the outlines decide as before.
// web_place_hours_check compares both ways.
#include "TripQuery.hpp"
#include <boost/json.hpp>
#include <cstdint>
#include <fstream>
#include <stdexcept>
#include <string>

class Neighborhoods {
public:
    // The format of data/neighborhoods.txt: how many, then for each its name,
    // how many outlines and, for each outline, how many points and their
    // "longitude latitude" lines.
    explicit Neighborhoods(const std::string &file) {
        std::ifstream in(file);
        std::string line;
        const auto number = [&] {
            if (!std::getline(in, line)) throw std::runtime_error("unexpected end of " + file);
            return std::stoi(line);
        };
        for (int cell = 0, cells = number(); cell < cells; ++cell) {
            Cell next;
            if (!std::getline(in, next.name)) throw std::runtime_error("unexpected end of " + file);
            while (!next.name.empty() && std::isspace(static_cast<unsigned char>(next.name.back()))) next.name.pop_back();
            for (int outline = 0, outlines = number(); outline < outlines; ++outline) {
                Polygon polygon;
                for (int point = 0, points = number(); point < points; ++point) {
                    double lon, lat;
                    if (!std::getline(in, line) || std::sscanf(line.c_str(), "%lf %lf", &lon, &lat) != 2)
                        throw std::runtime_error("invalid point in " + file);
                    polygon.points.push_back({lat, lon});
                }
                if (polygon.points.empty()) continue;
                const auto bounds = polygon.bounds();
                if (next.polygons.empty()) next.bounds = bounds;
                next.bounds.first = {std::min(next.bounds.first.first, bounds.first.first), std::min(next.bounds.first.second, bounds.first.second)};
                next.bounds.second = {std::max(next.bounds.second.first, bounds.second.first), std::max(next.bounds.second.second, bounds.second.second)};
                next.polygons.push_back(polygon);
            }
            cells_.push_back(next);
        }
        buildGrid();
    }

    size_t size() const { return cells_.size(); }
    const std::string &name(size_t place) const { return cells_[place].name; }

    // The first neighborhood with a place, or -1.
    int find(double lat, double lon) const {
        const int16_t known = grid_.at(lat, lon);
        return known == kCrossed ? search(lat, lon) : known;
    }
    // The same, asking every outline in turn.
    int search(double lat, double lon, size_t from = 0) const {
        for (size_t i = from; i < cells_.size(); ++i) if (cells_[i].contains(lat, lon)) return int(i);
        return -1;
    }

    // Trips of each neighborhood: those with the chosen ends inside it, both in
    // the same one when both are chosen. Where outlines overlap, the first wins.
    std::vector<uint32_t> counts(const Trips &trips, bool pickups, bool dropoffs) const {
        std::vector<uint32_t> out(cells_.size(), 0);
        for (const KdTrip::Trip *trip : trips) {
            const int from = pickups ? find(trip->pickup_lat, trip->pickup_long) : -1;
            const int to = dropoffs ? find(trip->dropoff_lat, trip->dropoff_long) : -1;
            if (!pickups || !dropoffs) {
                const int place = pickups ? from : to;
                if (place >= 0) ++out[place];
            } else if (from >= 0 && from == to) {
                ++out[from];
            } else if (from >= 0 && to >= 0) {
                // Where outlines overlap, the later of the two, or one after it, may still hold both ends.
                for (size_t i = size_t(std::max(from, to)); i < cells_.size(); ++i) {
                    if (!cells_[i].contains(trip->pickup_lat, trip->pickup_long) || !cells_[i].contains(trip->dropoff_lat, trip->dropoff_long)) continue;
                    ++out[i];
                    break;
                }
            }
        }
        return out;
    }

    // Where the trips picked up in a neighborhood are dropped off: trips by
    // neighborhood of the dropoff. Trips dropped off outside all of them do not count.
    std::vector<uint32_t> destinations(const Trips &trips, size_t origin) const {
        std::vector<uint32_t> out(cells_.size(), 0);
        for (const KdTrip::Trip *trip : trips) {
            if (find(trip->pickup_lat, trip->pickup_long) != int(origin)) continue;
            const int to = find(trip->dropoff_lat, trip->dropoff_long);
            if (to >= 0) ++out[to];
        }
        return out;
    }

    // From where to where: trips by the neighborhood of their pickup and that of their dropoff, in rows of
    // size() + 1 from each origin. The last row and the last of each row are for everywhere else.
    std::vector<uint32_t> flows(const Trips &trips) const {
        const size_t side = cells_.size() + 1;
        std::vector<uint32_t> out(side * side, 0);
        for (const KdTrip::Trip *trip : trips) {
            const int from = find(trip->pickup_lat, trip->pickup_long), to = find(trip->dropoff_lat, trip->dropoff_long);
            ++out[size_t(from < 0 ? int(cells_.size()) : from) * side + size_t(to < 0 ? int(cells_.size()) : to)];
        }
        return out;
    }

    // GeoJSON, with the position of each neighborhood as its id.
    std::string geoJson() const {
        boost::json::array features;
        for (size_t i = 0; i < cells_.size(); ++i) {
            boost::json::array polygons;
            for (const Polygon &polygon : cells_[i].polygons) {
                boost::json::array ring;
                for (const auto &point : polygon.points) ring.push_back(boost::json::array{point.second, point.first});
                polygons.push_back(boost::json::array{std::move(ring)});
            }
            features.push_back(boost::json::object{
                {"type", "Feature"}, {"id", i}, {"properties", boost::json::object{{"name", cells_[i].name}}},
                {"geometry", boost::json::object{{"type", "MultiPolygon"}, {"coordinates", std::move(polygons)}}}});
        }
        return boost::json::serialize(boost::json::object{{"type", "FeatureCollection"}, {"features", std::move(features)}});
    }

private:
    struct Cell {
        std::string name;
        std::vector<Polygon> polygons;
        std::pair<std::pair<double, double>, std::pair<double, double>> bounds;
        bool contains(double lat, double lon) const {
            if (polygons.empty() || lat < bounds.first.first || lat > bounds.second.first || lon < bounds.first.second || lon > bounds.second.second)
                return false;
            for (const Polygon &polygon : polygons) if (polygon.contains(lat, lon)) return true;
            return false;
        }
    };
    std::vector<Cell> cells_;

    // Squares of about 15 m over all the neighborhoods, with a margin of one. A square outside them holds
    // kNone, as does one inside with no neighborhood.
    static constexpr int16_t kNone = -1, kCrossed = -2;
    struct Grid {
        static constexpr int kSide = 2048;
        double south = 0, west = 0, high = 0, wide = 0; // of a square, in degrees
        std::vector<int16_t> squares;
        int row(double lat) const { return int(std::floor((lat - south) / high)); }
        int column(double lon) const { return int(std::floor((lon - west) / wide)); }
        int16_t at(double lat, double lon) const {
            // Broken coordinates can be anything: they are compared as numbers before they become a square.
            if (squares.empty() || !(lat >= south && lat < south + kSide * high && lon >= west && lon < west + kSide * wide)) return kNone;
            const int r = std::min(kSide - 1, row(lat)), c = std::min(kSide - 1, column(lon));
            return squares[size_t(r) * kSide + c];
        }
    } grid_;

    void buildGrid() {
        bool any = false;
        double south = 0, west = 0, north = 0, east = 0;
        for (const Cell &cell : cells_) {
            if (cell.polygons.empty()) continue;
            if (!any) { south = cell.bounds.first.first; west = cell.bounds.first.second; north = cell.bounds.second.first; east = cell.bounds.second.second; }
            any = true;
            south = std::min(south, cell.bounds.first.first);
            west = std::min(west, cell.bounds.first.second);
            north = std::max(north, cell.bounds.second.first);
            east = std::max(east, cell.bounds.second.second);
        }
        if (!any || cells_.size() > 32000) return; // without a grid, every place is searched
        const int side = Grid::kSide;
        grid_.high = (north - south) / (side - 2);
        grid_.wide = (east - west) / (side - 2);
        if (!(grid_.high > 0) || !(grid_.wide > 0)) return;
        grid_.south = south - grid_.high;
        grid_.west = west - grid_.wide;
        grid_.squares.assign(size_t(side) * side, kNone);
        // An outline crosses the squares it passes through. Points along it a quarter of a square apart, each
        // with the squares around its own, leave none out.
        for (const Cell &cell : cells_) {
            for (const Polygon &polygon : cell.polygons) {
                for (size_t i = 0; i < polygon.points.size(); ++i) {
                    const auto &a = polygon.points[i], &b = polygon.points[(i + 1) % polygon.points.size()];
                    const double rows = (b.first - a.first) / grid_.high, columns = (b.second - a.second) / grid_.wide;
                    const int steps = std::max(1, int(std::ceil(std::max(std::abs(rows), std::abs(columns)) * 4)));
                    for (int step = 0; step <= steps; ++step) {
                        const double t = double(step) / steps;
                        const int r = grid_.row(a.first + (b.first - a.first) * t), c = grid_.column(a.second + (b.second - a.second) * t);
                        for (int dr = -1; dr <= 1; ++dr)
                            for (int dc = -1; dc <= 1; ++dc)
                                if (r + dr >= 0 && r + dr < side && c + dc >= 0 && c + dc < side) grid_.squares[size_t(r + dr) * side + c + dc] = kCrossed;
                    }
                }
            }
        }
        // Along a row, squares side by side that no outline crosses are in the same neighborhood: one search
        // at the centre of the first is enough for them all.
        for (int r = 0; r < side; ++r) {
            int16_t run = kNone;
            bool fresh = true;
            for (int c = 0; c < side; ++c) {
                int16_t &square = grid_.squares[size_t(r) * side + c];
                if (square == kCrossed) { fresh = true; continue; }
                if (fresh) run = int16_t(search(grid_.south + (r + 0.5) * grid_.high, grid_.west + (c + 0.5) * grid_.wide));
                fresh = false;
                square = run;
            }
        }
    }
};

#endif
