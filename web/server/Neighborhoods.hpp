#ifndef TAXIVIS_WEB_NEIGHBORHOODS_HPP
#define TAXIVIS_WEB_NEIGHBORHOODS_HPP

// Trips by neighborhood, as the desktop application's NumTripsGridMap counts
// them. The web_heat_parity test compares them.
#include "TripQuery.hpp"
#include <boost/json.hpp>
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
    }

    size_t size() const { return cells_.size(); }

    // Trips of each neighborhood: those with the chosen ends inside it, both in
    // the same one when both are chosen. Where outlines overlap, the first wins.
    std::vector<uint32_t> counts(const Trips &trips, bool pickups, bool dropoffs) const {
        std::vector<uint32_t> out(cells_.size(), 0);
        for (const KdTrip::Trip *trip : trips) {
            for (size_t i = 0; i < cells_.size(); ++i) {
                if (pickups && !cells_[i].contains(trip->pickup_lat, trip->pickup_long)) continue;
                if (dropoffs && !cells_[i].contains(trip->dropoff_lat, trip->dropoff_long)) continue;
                ++out[i];
                break;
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
    // The first neighborhood with a place, or -1.
    int find(double lat, double lon) const {
        for (size_t i = 0; i < cells_.size(); ++i) if (cells_[i].contains(lat, lon)) return int(i);
        return -1;
    }
    std::vector<Cell> cells_;
};

#endif
