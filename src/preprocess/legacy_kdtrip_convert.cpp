// legacy_kdtrip_convert: rewrite a legacy .kdtrip index into the current layout.
//
// Legacy indexes (built in 2013, before the four custom uint32 fields existed)
// store a 40-byte Trip: times and coordinates, then taxi id, distance, monetary
// fields, payment code and passengers. A leaf is a KdNode whose child_node is 0
// with the Trip starting at its median_value, so it spans 4 nodes (48 bytes).
// The current Trip is 56 bytes and a leaf spans KdTrip::kLeafNodeSpan nodes.
//
// The tree shape, medians and node order are kept exactly; only leaves grow and
// child offsets shift accordingly. field1..field4 are set to 0. The output is
// written to a temporary file, reopened with KdTrip (which validates the whole
// layout), compared trip by trip against the input, and only then renamed.
//
//   legacy_kdtrip_convert INPUT.kdtrip OUTPUT.kdtrip

#include "../TaxiVis/KdTrip.hpp"
#include <boost/iostreams/device/mapped_file.hpp>
#include <algorithm>
#include <cstddef>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <vector>

namespace {

const size_t kNodeSize = 12;
const size_t kLegacyTripSize = 40;
const size_t kLegacyLeafSpan = 4;                       // 1 + (8 + 40) / 12
const size_t kHeadSize = offsetof(KdTrip::Trip, field1); // times + coordinates
const size_t kTailSize = kLegacyTripSize - kHeadSize;    // id_taxi .. passengers
const uint64_t kEmpty = UINT64_MAX;

static_assert(sizeof(KdTrip::Trip) - offsetof(KdTrip::Trip, id_taxi) == kTailSize,
              "Legacy tail must match the current Trip tail");

struct Legacy {
    const unsigned char *data;
    size_t nodeCount;
    uint64_t child(size_t i) const { uint64_t c; std::memcpy(&c, data + i*kNodeSize, 8); return c; }
    uint32_t median(size_t i) const { uint32_t m; std::memcpy(&m, data + i*kNodeSize + 8, 4); return m; }
    const unsigned char *trip(size_t i) const { return data + i*kNodeSize + 8; }
};

KdTrip::Trip expand(const unsigned char *legacy) {
    KdTrip::Trip t;
    std::memset(&t, 0, sizeof(t));
    std::memcpy(&t, legacy, kHeadSize);
    std::memcpy(&t.id_taxi, legacy + kHeadSize, kTailSize);
    return t;
}

// Nodes tile the file in order: a leaf occupies kLegacyLeafSpan slots, any
// other node one slot. Collect the leaf starts (sorted by construction).
std::vector<uint32_t> scanLeaves(const Legacy &in) {
    std::vector<uint32_t> leaves;
    size_t i = 0;
    while (i < in.nodeCount) {
        if (in.child(i) == 0) {
            if (in.nodeCount - i < kLegacyLeafSpan)
                throw std::runtime_error("truncated leaf at node " + std::to_string(i));
            leaves.push_back(static_cast<uint32_t>(i));
            i += kLegacyLeafSpan;
        } else {
            uint64_t c = in.child(i);
            if (c != kEmpty && (c <= i || c >= in.nodeCount))
                throw std::runtime_error("invalid child offset at node " + std::to_string(i) +
                                         "; not a legacy 40-byte index?");
            i += 1;
        }
    }
    if (leaves.empty()) throw std::runtime_error("no trips found");
    return leaves;
}

uint64_t remap(uint64_t old, const std::vector<uint32_t> &leaves) {
    size_t before = std::lower_bound(leaves.begin(), leaves.end(), old) - leaves.begin();
    if (before > 0 && old < uint64_t(leaves[before-1]) + kLegacyLeafSpan)
        throw std::runtime_error("child offset points inside a leaf: " + std::to_string(old));
    return old + before * (KdTrip::kLeafNodeSpan - kLegacyLeafSpan);
}

void write(const Legacy &in, const std::vector<uint32_t> &leaves, const std::string &path) {
    std::ofstream out(path, std::ios::binary | std::ios::trunc);
    if (!out) throw std::runtime_error("cannot create " + path);
    std::vector<char> buffer(1 << 24);
    out.rdbuf()->pubsetbuf(buffer.data(), buffer.size());

    unsigned char leaf[KdTrip::kLeafNodeSpan * kNodeSize];
    size_t i = 0;
    while (i < in.nodeCount) {
        uint64_t c = in.child(i);
        if (c == 0) {
            std::memset(leaf, 0, sizeof(leaf));
            KdTrip::Trip t = expand(in.trip(i));
            std::memcpy(leaf + 8, &t, sizeof(t));
            out.write(reinterpret_cast<const char*>(leaf), sizeof(leaf));
            i += kLegacyLeafSpan;
        } else {
            unsigned char node[kNodeSize];
            uint64_t nc = c == kEmpty ? kEmpty : remap(c, leaves);
            uint32_t m = in.median(i);
            std::memcpy(node, &nc, 8);
            std::memcpy(node + 8, &m, 4);
            out.write(reinterpret_cast<const char*>(node), sizeof(node));
            i += 1;
        }
    }
    out.flush();
    if (!out) throw std::runtime_error("write failed for " + path);
}

void verify(const Legacy &in, const std::vector<uint32_t> &leaves, const std::string &path) {
    KdTrip tree(path); // throws unless the full layout validates
    if (tree.tripCount() != leaves.size())
        throw std::runtime_error("trip count mismatch after conversion");
    size_t k = 0;
    for (auto it = tree.begin(); it != tree.end(); it++, k++) {
        if (k >= leaves.size()) throw std::runtime_error("converted file has extra trips");
        KdTrip::Trip expected = expand(in.trip(leaves[k]));
        if (std::memcmp(&expected, &*it, sizeof(expected)) != 0)
            throw std::runtime_error("trip " + std::to_string(k) + " differs after conversion");
    }
    if (k != leaves.size()) throw std::runtime_error("converted file is missing trips");
}

} // namespace

int main(int argc, char **argv) {
    if (argc != 3) {
        std::cerr << "Usage: legacy_kdtrip_convert INPUT.kdtrip OUTPUT.kdtrip\n";
        return 2;
    }
    const std::string input = argv[1], output = argv[2], tmp = output + ".tmp";
    try {
        boost::iostreams::mapped_file_source file(input);
        if (file.size() == 0 || file.size() % kNodeSize != 0)
            throw std::runtime_error("input is empty or not a whole number of nodes");
        Legacy in{reinterpret_cast<const unsigned char*>(file.data()), file.size() / kNodeSize};

        std::cout << "Scanning " << in.nodeCount << " legacy nodes..." << std::endl;
        std::vector<uint32_t> leaves = scanLeaves(in);
        std::cout << "  " << leaves.size() << " trips" << std::endl;

        std::cout << "Writing " << tmp << "..." << std::endl;
        write(in, leaves, tmp);

        std::cout << "Verifying..." << std::endl;
        verify(in, leaves, tmp);

        if (std::rename(tmp.c_str(), output.c_str()) != 0)
            throw std::runtime_error("cannot rename " + tmp + " to " + output);
        std::cout << "Done: " << output << " (" << leaves.size() << " trips)" << std::endl;
    } catch (const std::exception &e) {
        std::remove(tmp.c_str());
        std::cerr << "legacy_kdtrip_convert: " << e.what() << std::endl;
        return 1;
    }
    return 0;
}
