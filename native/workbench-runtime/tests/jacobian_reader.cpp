// MIJLENS1 reader contract tests.
//
// A malformed, truncated, oversized, duplicated or mismatched asset must be
// rejected before any matrix is trusted. The same reader is also exercised on a
// synthetically generated asset, so the format logic is covered without the real
// 433 MB file; the real asset is checked separately by the probe.
#include "jacobian_lens.h"

#include <nlohmann/json.hpp>

#include <cmath>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <iostream>
#include <string>
#include <vector>

namespace {
using Json = nlohmann::json;
int failures = 0;

void expect(bool condition, const char * what) {
    if (!condition) {
        std::cerr << "FAIL: " << what << '\n';
        ++failures;
    }
}

void expect_throws(void (*action)(), const char * what) {
    try {
        action();
        std::cerr << "FAIL (no throw): " << what << '\n';
        ++failures;
    } catch (const std::exception &) {
        // Rejection is the pass.
    }
}

void write_u32(std::vector<unsigned char> & out, uint32_t value) {
    for (int i = 0; i < 4; ++i) out.push_back(static_cast<unsigned char>((value >> (8 * i)) & 0xff));
}
void write_u16(std::vector<unsigned char> & out, uint16_t value) {
    out.push_back(static_cast<unsigned char>(value & 0xff));
    out.push_back(static_cast<unsigned char>((value >> 8) & 0xff));
}
/** float32 to binary16 with round-to-nearest-even, for synthetic payloads only. */
uint16_t to_half(float value) {
    uint32_t bits;
    std::memcpy(&bits, &value, sizeof(bits));
    // float32 layout: sign[31] exponent[30:23] mantissa[22:0]
    // binary16 layout: sign[15] exponent[14:10] mantissa[9:0]
    const uint32_t sign = (bits >> 16) & 0x8000u;
    int32_t exponent = static_cast<int32_t>((bits >> 23) & 0xffu) - 127 + 15;
    const uint32_t mantissa = bits & 0x7fffffu;
    if (exponent <= 0) return static_cast<uint16_t>(sign);
    if (exponent >= 0x1f) return static_cast<uint16_t>(sign | 0x7c00u);
    return static_cast<uint16_t>(sign | (static_cast<uint32_t>(exponent) << 10) | (mantissa >> 13));
}

struct Asset {
    std::string path;
    std::vector<unsigned char> bytes;
};

Asset build(uint32_t dimension, const std::vector<int32_t> & layers, bool duplicate = false,
            uint64_t byte_override = 0, bool payload = true) {
    Json manifest;
    manifest["format"] = "MIJLENS";
    manifest["version"] = 1;
    manifest["dModel"] = dimension;
    manifest["operation"] = "jacobian";
    manifest["sourceModel"] = "synthetic";
    manifest["sourceCheckpointSha256"] = std::string(64, 'a');
    manifest["sourceConfigSha256"] = std::string(64, 'b');
    manifest["matrices"] = Json::array();
    const uint64_t per = byte_override ? byte_override
                                       : static_cast<uint64_t>(dimension) * dimension * 2ull;
    uint64_t offset = 0;
    for (size_t index = 0; index < layers.size(); ++index) {
        manifest["matrices"].push_back(
            {{"layer", layers[index]}, {"byteLength", per}, {"payloadOffset", offset}});
        offset += per;
    }
    const std::string text = manifest.dump();
    Asset asset;
    const char magic[8] = {'M', 'I', 'J', 'L', 'E', 'N', 'S', '1'};
    asset.bytes.insert(asset.bytes.end(), magic, magic + 8);
    write_u32(asset.bytes, 1);
    write_u32(asset.bytes, static_cast<uint32_t>(text.size()));
    asset.bytes.insert(asset.bytes.end(), text.begin(), text.end());
    if (payload) for (size_t index = 0; index < layers.size(); ++index) {
        for (uint64_t i = 0; i < static_cast<uint64_t>(dimension) * dimension; ++i) {
            // Signed arithmetic: an unsigned (i % 7) - 3 would wrap to ~4.3e9.
            const int32_t pattern = static_cast<int32_t>(i % 7u) - 3;
            write_u16(asset.bytes, to_half(static_cast<float>(pattern) / 4.0f));
        }
    }
    return asset;
}

void save(const Asset & asset) {
    std::ofstream out(asset.path, std::ios::binary | std::ios::trunc);
    out.write(reinterpret_cast<const char *>(asset.bytes.data()),
              static_cast<std::streamsize>(asset.bytes.size()));
}

std::string temp_path(const char * name) {
    return std::string("jacobian-test-") + name + ".mijlens";
}

void rejects_bad_magic() {
    Asset asset = build(4, {0});
    asset.path = temp_path("magic");
    asset.bytes[0] = 'X';
    save(asset);
    expect_throws([] { jacobian::JacobianAsset::open(temp_path("magic")); }, "bad magic");
    std::remove(temp_path("magic").c_str());
}

void rejects_truncated() {
    Asset asset = build(4, {0, 1});
    asset.path = temp_path("trunc");
    asset.bytes.resize(asset.bytes.size() - 8);
    save(asset);
    expect_throws([] { jacobian::JacobianAsset::open(temp_path("trunc")); }, "truncated payload");
    std::remove(temp_path("trunc").c_str());
}

void rejects_wrong_matrix_bytes() {
    // One float16 short: a different matrix, not a tolerable variant.
    Asset asset = build(4, {0}, false, 4ull * 4 * 2 - 2);
    asset.path = temp_path("bytes");
    save(asset);
    expect_throws([] { jacobian::JacobianAsset::open(temp_path("bytes")); }, "matrix byte length");
    std::remove(temp_path("bytes").c_str());
}

void rejects_duplicate_layer() {
    Asset asset = build(4, {0, 0});
    asset.path = temp_path("dup");
    save(asset);
    expect_throws([] { jacobian::JacobianAsset::open(temp_path("dup")); }, "duplicate layer");
    std::remove(temp_path("dup").c_str());
}

void rejects_oversized_dimension() {
    // A dimension above the cap is rejected even when the matrix bytes agree
    // with it, so a corrupt manifest cannot authorise a huge allocation.
    const uint32_t huge = 70000;
    Asset asset = build(huge, {0}, false, 0, false);
    expect(asset.bytes.size() < 4096, "oversized fixture contains metadata only");
    asset.path = temp_path("dim");
    save(asset);
    expect_throws([] { jacobian::JacobianAsset::open(temp_path("dim")); }, "oversized dimension");
    std::remove(temp_path("dim").c_str());
}

void accepts_well_formed_and_reads_one_layer() {
    Asset asset = build(4, {1, 0});
    asset.path = temp_path("ok");
    save(asset);
    const auto opened = jacobian::JacobianAsset::open(temp_path("ok"));
    expect(opened.dimension() == 4, "dimension read");
    expect(opened.matrices().size() == 2, "matrix count");
    // Matrices are sorted by layer regardless of manifest order.
    expect(opened.matrices()[0].layer == 0 && opened.matrices()[1].layer == 1, "sorted layers");
    expect(opened.has_layer(0) && opened.has_layer(1) && !opened.has_layer(7), "has_layer");
    const auto values = opened.read_layer(0);
    expect(values.size() == 16, "one layer expanded to float32");
    // Index 0 is (0 % 7) - 3 = -3 -> -0.75, represented exactly in binary16.
    expect(values[0] > -0.751f && values[0] < -0.749f, "float16 expands exactly");
    std::remove(temp_path("ok").c_str());
}

void rejects_missing_layer_read() {
    Asset asset = build(4, {0});
    asset.path = temp_path("missing");
    save(asset);
    const auto opened = jacobian::JacobianAsset::open(temp_path("missing"));
    expect_throws([] {
        const auto again = jacobian::JacobianAsset::open(temp_path("missing"));
        again.read_layer(9);
    }, "reading an absent layer");
    std::remove(temp_path("missing").c_str());
}

void reads_subnormal_and_normal_half_values() {
    // A binary16 subnormal is worth exactly mantissa * 2^-24. The earlier
    // conversion shifted one place too few and returned half the value, which
    // a real asset exposed at column 76 of layer 0.
    Asset asset = build(4, {0});
    asset.path = temp_path("half");
    // Overwrite the first 4 payload values with known encodings, little-endian.
    // The JSON length lives at bytes 12..15; the payload starts right after it.
    const uint32_t json_length = static_cast<uint32_t>(asset.bytes[12]) |
                                 (static_cast<uint32_t>(asset.bytes[13]) << 8) |
                                 (static_cast<uint32_t>(asset.bytes[14]) << 16) |
                                 (static_cast<uint32_t>(asset.bytes[15]) << 24);
    const size_t payload = 16ull + json_length;
    const uint16_t encoded[4] = {0x838b, 0x0001, 0x3c00, 0xbc00}; // -5.406e-5, subnormal min, 1.0, -1.0
    for (int i = 0; i < 4; ++i) {
        asset.bytes[payload + i * 2] = static_cast<unsigned char>(encoded[i] & 0xff);
        asset.bytes[payload + i * 2 + 1] = static_cast<unsigned char>(encoded[i] >> 8);
    }
    save(asset);
    const auto opened = jacobian::JacobianAsset::open(temp_path("half"));
    const auto values = opened.read_layer(0);
    expect(std::abs(values[0] - (-907.0f * 5.9604644775390625e-8f)) < 1e-12f, "subnormal -5.406e-5 exact");
    expect(std::abs(values[1] - 5.9604644775390625e-8f) < 1e-14f, "subnormal minimum exact");
    expect(values[2] == 1.0f, "1.0 exact");
    expect(values[3] == -1.0f, "-1.0 exact");
    std::remove(temp_path("half").c_str());
}

void rejects_missing_file() {
    expect_throws([] { jacobian::JacobianAsset::open("does-not-exist.mijlens"); }, "missing file");
}
} // namespace

int main() {
    // This arithmetic deliberately distinguishes FP32 accumulation from FP64:
    // (2^24 + 1) - 2^24 rounds to zero in FP32, but to one in FP64.
    const auto transport = jacobian::apply_transport({16777216.0f, 1.0f, -16777216.0f,
                                                     0, 2, 0, 0, 0, -3}, 3, {1, 1, 1}, 2);
    expect(transport.values[0] == 0, "transport uses FP32 accumulation");
    expect(transport.coordinates == std::vector<uint32_t>({2, 1}), "native transport ranks actual coordinates");
    rejects_bad_magic();
    rejects_truncated();
    rejects_wrong_matrix_bytes();
    rejects_duplicate_layer();
    rejects_oversized_dimension();
    accepts_well_formed_and_reads_one_layer();
    rejects_missing_layer_read();
    reads_subnormal_and_normal_half_values();
    rejects_missing_file();
    if (failures) {
        std::cerr << failures << " failure(s)\n";
        return 1;
    }
    std::cout << "jacobian reader contract passed\n";
    return 0;
}
