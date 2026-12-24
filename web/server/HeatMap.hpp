#ifndef TAXIVIS_WEB_HEAT_MAP_HPP
#define TAXIVIS_WEB_HEAT_MAP_HPP

// The heat map of the desktop application (layers/HeatMap.cpp), pixel by pixel:
// trips are counted in a grid over the city and every cell stamps a soft brush,
// more times the more trips per hour it has. The web_heat_parity test compares them.
#include "TripQuery.hpp"
#include <array>
#include <cstdint>

struct HeatMap {
    static constexpr int kSize = 2048;
    static constexpr double kSouth = 40.5641, kWest = -74.0591, kHeight = 0.293033, kWidth = 0.335083; // degrees

    // Position in the palette of each pixel, by rows from the northwest corner.
    std::vector<uint8_t> pixels;
    // Trips counted in the busiest cell of the grid, a square of about 15 m: the top of the relative scale.
    int most = 0;

    // 0xAARRGGBB. The most trips are first; the last colour is transparent.
    static const std::array<uint32_t, 256> &palette() {
        static const std::array<uint32_t, 256> colors = [] {
            static const struct { int last; uint32_t color; } runs[] = {
                 {76, 0xb39d4f00}, {101, 0xb3ae5d00}, {127, 0xb3c57000}, {152, 0xb3e08500}, {178, 0xb3fa9b00},
                 {203, 0xb3ffb500}, {229, 0xb3ffdf6d}, {230, 0x19ffe174}, {231, 0x18ffe47b}, {232, 0x17ffe886},
                 {233, 0x16ffea8e}, {234, 0x15ffed95}, {235, 0x14ffef9c}, {236, 0x13fff0a0}, {237, 0x12fff3a7},
                 {238, 0x11fff6ae}, {239, 0x10fff8b6}, {240, 0x0ffff9b9}, {241, 0x0efffcc1}, {242, 0x0dfffdc4},
                 {243, 0x0cffffcc}, {244, 0x0bffffcf}, {245, 0x0affffd3}, {246, 0x09ffffda}, {247, 0x08ffffde},
                 {248, 0x07ffffe1}, {249, 0x06ffffe5}, {250, 0x05ffffe9}, {251, 0x04ffffec}, {252, 0x03fffff0},
                 {253, 0x02fffff4}, {254, 0x01fffff7}, {255, 0x00ffffff},
            };
            std::array<uint32_t, 256> out{};
            int i = 0;
            for (const auto &run : runs) while (i <= run.last) out[i++] = run.color;
            return out;
        }();
        return colors;
    }

    // Colours say trips per hour or, when `relative`, how a place compares with the busiest one.
    HeatMap(const Trips &trips, bool pickups, bool dropoffs, double hours, bool relative = false) : pixels(size_t(kSize) * kSize, 255) {
        std::vector<int> counts(pixels.size(), 0);
        const auto count = [&](float lat, float lon) {
            const int row = int((lat - kSouth) / kHeight * (kSize - 1)), column = int((lon - kWest) / kWidth * (kSize - 1));
            if (row >= 0 && row < kSize && column >= 0 && column < kSize) ++counts[size_t(row) * kSize + column];
        };
        for (const KdTrip::Trip *trip : trips) {
            if (pickups) count(trip->pickup_lat, trip->pickup_long);
            if (dropoffs) count(trip->dropoff_lat, trip->dropoff_long);
        }
        most = *std::max_element(counts.begin(), counts.end());
        // Stamping n times multiplies the light that passes by (1 - alpha)^n.
        std::vector<float> dark(pixels.size(), 0.f); // minus its logarithm
        static const int kSide = 18;
        static const char brush[] = // alpha, of 255
    "000000000000000000"
    "000000000100000000"
    "000001111211100000"
    "000011222222211000"
    "000112333333221000"
    "001123344443332100"
    "001233455554432110"
    "001234556665433210"
    "001234566765433210"
    "012234567776543210"
    "001234566765433210"
    "001233455655433210"
    "001223444544332100"
    "000123333433321100"
    "000112233333211000"
    "000001122222110000"
    "000000111111000000"
    "000000000000000000";
        float density[10];
        for (int alpha = 0; alpha < 10; ++alpha) density[alpha] = -std::log(1 - alpha / 255.f);
        for (int row = 0; row < kSize; ++row) {
            for (int column = 0; column < kSize; ++column) {
                const int trips = counts[size_t(row) * kSize + column];
                if (!trips) continue;
                const int repeats = relative ? int(trips * 32.0 / most) : int(std::ceil(trips / hours * 4));
                if (!repeats) continue;
                for (int py = 0; py < kSide; ++py) {
                    const int y = kSize - 1 - row + py - kSide / 2;
                    if (y < 0 || y >= kSize) continue;
                    for (int px = 0; px < kSide; ++px) {
                        const int x = column + px - kSide / 2;
                        if (x >= 0 && x < kSize) dark[size_t(y) * kSize + x] += repeats * density[brush[py * kSide + px] - '0'];
                    }
                }
            }
        }
        for (size_t i = 0; i < pixels.size(); ++i) if (dark[i] > 0) pixels[i] = uint8_t(64 + 191 * std::exp(-dark[i]));
    }
};

#endif
