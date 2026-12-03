// MIJLENS1 reader.
//
// The Jacobian Lens asset is an external, immutable file. This reader validates
// its identity and bounds before exposing anything, and it reads one matrix at
// a time so analysis memory does not scale with the whole asset:
//
//   magic "MIJLENS1" | u32 version | u32 jsonLength | JSON manifest | padding
//   then, for each matrix, float16 payload at manifestOffset + payloadOffset.
//
// Nothing here downloads, converts, copies or rewrites the asset. A malformed,
// truncated, oversized or mismatched file is rejected, never partially trusted.
#include "jacobian_lens.h"

#include <nlohmann/json.hpp>

#include <algorithm>
#include <cmath>
#include <numeric>
#include <cstring>
#include <fstream>
#include <limits>
#include <stdexcept>
#include <vector>

namespace jacobian {
TransportResult apply_transport(const std::vector<float> & matrix, uint32_t dimension,
                               const std::vector<float> & residual, size_t top_k) {
    if (!dimension || residual.size() != dimension || matrix.size() != static_cast<uint64_t>(dimension) * dimension)
        throw std::runtime_error("JACOBIAN_DIMENSION_MISMATCH");
    if (!std::all_of(matrix.begin(), matrix.end(), [](float v) { return std::isfinite(v); }) ||
        !std::all_of(residual.begin(), residual.end(), [](float v) { return std::isfinite(v); }))
        throw std::runtime_error("JACOBIAN_NON_FINITE");
    TransportResult result;
    result.values.resize(dimension);
    for (uint32_t row = 0; row < dimension; ++row) {
        float sum = 0;
        for (uint32_t column = 0; column < dimension; ++column) {
            const float product = matrix[static_cast<size_t>(row) * dimension + column] * residual[column];
            sum += product;
        }
        if (!std::isfinite(sum)) throw std::runtime_error("JACOBIAN_NON_FINITE");
        result.values[row] = sum;
    }
    result.coordinates.resize(dimension);
    std::iota(result.coordinates.begin(), result.coordinates.end(), 0u);
    std::sort(result.coordinates.begin(), result.coordinates.end(), [&](uint32_t a, uint32_t b) {
        const float left = std::abs(result.values[a]), right = std::abs(result.values[b]);
        return left != right ? left > right : a < b;
    });
    result.coordinates.resize(std::min(top_k, result.coordinates.size()));
    return result;
}
namespace {
using Json = nlohmann::json;

constexpr char kMagic[8] = {'M', 'I', 'J', 'L', 'E', 'N', 'S', '1'};
/** Bounded dispatch table: a lens asset is 33 layers of one model, never unbounded. */
constexpr uint32_t kMaximumMatrices = 512;
/** A single transport matrix above this is a corrupt manifest, not a real lens. */
constexpr uint64_t kMaximumMatrixBytes = 256ull * 1024ull * 1024ull;
constexpr uint32_t kMaximumDimension = 65536;

[[noreturn]] void invalid(const char * reason) { throw std::runtime_error(reason); }

uint16_t read_u16(const unsigned char * p) {
    return static_cast<uint16_t>(p[0] | (p[1] << 8));
}
uint32_t read_u32(const unsigned char * p) {
    return static_cast<uint32_t>(p[0]) | (static_cast<uint32_t>(p[1]) << 8) |
           (static_cast<uint32_t>(p[2]) << 16) | (static_cast<uint32_t>(p[3]) << 24);
}
/** IEEE 754 binary16 to float32, exact for every finite value. */
float half_to_float(uint16_t half) {
    const uint32_t sign = static_cast<uint32_t>(half & 0x8000u) << 16;
    uint32_t exponent = (half >> 10) & 0x1fu;
    uint32_t mantissa = half & 0x3ffu;
    uint32_t bits;
    if (exponent == 0) {
        if (mantissa == 0) {
            bits = sign;
        } else {
            // Subnormal binary16: value = mantissa * 2^-24.
            //
            // Converting by shifting until the implicit bit appears and then
            // subtracting the shift from the unbiased exponent is off by one:
            // the mantissa must be shifted one more place to land in float32's
            // normal form, because float32 keeps an implicit leading 1 in a
            // 23-bit field while binary16's subnormal field is 10 bits. Compute
            // the value directly instead, which has no edge case.
            const float value = static_cast<float>(mantissa) * 5.9604644775390625e-8f; // 2^-24
            float signed_value = sign ? -value : value;
            float result;
            std::memcpy(&result, &signed_value, sizeof(result));
            return result;
        }
    } else if (exponent == 0x1fu) {
        bits = sign | 0x7f800000u | (mantissa << 13);
    } else {
        bits = sign | ((exponent + (127u - 15u)) << 23) | (mantissa << 13);
    }
    float value;
    std::memcpy(&value, &bits, sizeof(value));
    return value;
}
} // namespace

JacobianAsset JacobianAsset::open(const std::filesystem::path & path) {
    std::ifstream input(path, std::ios::binary);
    if (!input) invalid("JACOBIAN_ASSET_MISSING");
    input.seekg(0, std::ios::end);
    const auto size = static_cast<uint64_t>(input.tellg());
    input.seekg(0, std::ios::beg);
    if (size < 16) invalid("JACOBIAN_ASSET_TRUNCATED");

    unsigned char header[16];
    if (!input.read(reinterpret_cast<char *>(header), sizeof(header))) invalid("JACOBIAN_ASSET_TRUNCATED");
    if (std::memcmp(header, kMagic, sizeof(kMagic)) != 0) invalid("JACOBIAN_ASSET_MAGIC");
    const uint32_t version = read_u32(header + 8);
    if (version != 1) invalid("JACOBIAN_ASSET_VERSION");
    const uint32_t json_length = read_u32(header + 12);
    if (json_length == 0 || json_length > 1024u * 1024u) invalid("JACOBIAN_ASSET_MANIFEST_SIZE");
    if (16ull + json_length > size) invalid("JACOBIAN_ASSET_TRUNCATED");

    std::vector<char> manifest_bytes(json_length);
    if (!input.read(manifest_bytes.data(), static_cast<std::streamsize>(json_length)))
        invalid("JACOBIAN_ASSET_TRUNCATED");
    Json manifest;
    try {
        manifest = Json::parse(manifest_bytes.begin(), manifest_bytes.end());
    } catch (const std::exception &) {
        invalid("JACOBIAN_ASSET_MANIFEST_INVALID");
    }
    if (!manifest.is_object()) invalid("JACOBIAN_ASSET_MANIFEST_INVALID");

    JacobianAsset asset;
    asset.path_ = path;
    asset.file_bytes_ = size;

    const auto string_field = [&](const char * key) {
        if (!manifest.contains(key) || !manifest[key].is_string()) invalid("JACOBIAN_ASSET_MANIFEST_INVALID");
        return manifest[key].get<std::string>();
    };
    const auto integer_field = [&](const char * key) -> uint64_t {
        if (!manifest.contains(key) || !manifest[key].is_number_unsigned()) invalid("JACOBIAN_ASSET_MANIFEST_INVALID");
        return manifest[key].get<uint64_t>();
    };

    if (string_field("format") != "MIJLENS") invalid("JACOBIAN_ASSET_FORMAT");
    // sourceModel is an object of model identifiers in the real asset; accept a
    // plain string too so a synthetic or future variant still opens.
    if (!manifest.contains("sourceModel")) invalid("JACOBIAN_ASSET_MANIFEST_INVALID");
    if (manifest["sourceModel"].is_string()) {
        asset.source_model_ = manifest["sourceModel"].get<std::string>();
    } else if (manifest["sourceModel"].is_object()) {
        const auto & model = manifest["sourceModel"];
        if (model.contains("huggingFaceModel") && model["huggingFaceModel"].is_string())
            asset.source_model_ = model["huggingFaceModel"].get<std::string>();
        else if (!model.empty() && model.begin().value().is_string())
            asset.source_model_ = model.begin().value().get<std::string>();
        else
            invalid("JACOBIAN_ASSET_MANIFEST_INVALID");
    } else {
        invalid("JACOBIAN_ASSET_MANIFEST_INVALID");
    }
    asset.source_checkpoint_sha256_ = string_field("sourceCheckpointSha256");
    asset.source_config_sha256_ = string_field("sourceConfigSha256");
    asset.operation_ = string_field("operation");
    // The payload is float16 little-endian, row-major; anything else is a
    // different encoding and must not be read as if it were this one.
    if (manifest.contains("matrixDtype") && manifest["matrixDtype"].is_string() &&
        manifest["matrixDtype"].get<std::string>() != "f16-le")
        invalid("JACOBIAN_ASSET_DTYPE");
    if (manifest.contains("matrixLayout") && manifest["matrixLayout"].is_string() &&
        manifest["matrixLayout"].get<std::string>() != "row-major")
        invalid("JACOBIAN_ASSET_LAYOUT");

    const auto dimension = integer_field("dModel");
    if (dimension == 0 || dimension > kMaximumDimension) invalid("JACOBIAN_ASSET_DIMENSION");
    asset.dimension_ = static_cast<uint32_t>(dimension);

    // The payload begins immediately after the manifest. It is not padded: in the
    // real asset fileBytes - (16 + jsonLength) equals payloadBytes exactly, so
    // assuming alignment would misplace every matrix by the padding length.
    const uint64_t payload_base = 16ull + json_length;
    if (payload_base > size) invalid("JACOBIAN_ASSET_TRUNCATED");
    asset.payload_base_ = payload_base;
    // When the manifest states a payload size, it must match the file exactly.
    if (manifest.contains("payloadBytes") && manifest["payloadBytes"].is_number_unsigned()) {
        const auto declared = manifest["payloadBytes"].get<uint64_t>();
        if (declared != size - payload_base) invalid("JACOBIAN_ASSET_PAYLOAD_SIZE");
    }

    const auto & matrices = manifest["matrices"];
    if (!matrices.is_array() || matrices.empty() || matrices.size() > kMaximumMatrices)
        invalid("JACOBIAN_ASSET_MATRIX_COUNT");
    const uint64_t expected_bytes = static_cast<uint64_t>(dimension) * dimension * 2ull;
    for (const auto & entry : matrices) {
        if (!entry.is_object()) invalid("JACOBIAN_ASSET_MANIFEST_INVALID");
        if (!entry.contains("layer") || !entry["layer"].is_number_integer()) invalid("JACOBIAN_ASSET_MANIFEST_INVALID");
        if (!entry.contains("byteLength") || !entry["byteLength"].is_number_unsigned()) invalid("JACOBIAN_ASSET_MANIFEST_INVALID");
        if (!entry.contains("payloadOffset") || !entry["payloadOffset"].is_number_unsigned()) invalid("JACOBIAN_ASSET_MANIFEST_INVALID");
        MatrixInfo info;
        const auto layer = entry["layer"].get<int64_t>();
        if (layer < 0 || layer > 1024) invalid("JACOBIAN_ASSET_LAYER");
        info.layer = static_cast<int32_t>(layer);
        info.byte_length = entry["byteLength"].get<uint64_t>();
        info.payload_offset = entry["payloadOffset"].get<uint64_t>();
        // Each matrix must be exactly dModel x dModel float16: a different size is
        // a different model's lens, not a tolerable variant.
        if (info.byte_length != expected_bytes || info.byte_length > kMaximumMatrixBytes)
            invalid("JACOBIAN_ASSET_MATRIX_BYTES");
        // payloadOffset is relative to the payload base, which itself follows the
        // manifest. Both the base and the offset must land inside the file.
        if (payload_base > size) invalid("JACOBIAN_ASSET_TRUNCATED");
        const uint64_t available = size - payload_base;
        if (info.payload_offset > available || info.byte_length > available - info.payload_offset)
            invalid("JACOBIAN_ASSET_TRUNCATED");
        for (const auto & seen : asset.matrices_)
            if (seen.layer == info.layer) invalid("JACOBIAN_ASSET_DUPLICATE_LAYER");
        asset.matrices_.push_back(info);
    }
    std::sort(asset.matrices_.begin(), asset.matrices_.end(),
              [](const MatrixInfo & a, const MatrixInfo & b) { return a.layer < b.layer; });
    return asset;
}

std::vector<float> JacobianAsset::read_layer(int32_t layer) const {
    const auto found = std::find_if(matrices_.begin(), matrices_.end(),
                                    [layer](const MatrixInfo & info) { return info.layer == layer; });
    if (found == matrices_.end()) invalid("JACOBIAN_LAYER_MISSING");
    // Read exactly one matrix: peak analysis memory stays at one FP16 layer plus
    // its FP32 expansion, never the whole 413 MiB asset.
    std::ifstream input(path_, std::ios::binary);
    if (!input) invalid("JACOBIAN_ASSET_MISSING");
    input.seekg(static_cast<std::streamoff>(payload_base_ + found->payload_offset), std::ios::beg);
    std::vector<unsigned char> raw(static_cast<size_t>(found->byte_length));
    if (!input.read(reinterpret_cast<char *>(raw.data()), static_cast<std::streamsize>(raw.size())))
        invalid("JACOBIAN_ASSET_TRUNCATED");
    const size_t count = static_cast<size_t>(dimension_) * dimension_;
    std::vector<float> values(count);
    for (size_t i = 0; i < count; ++i) values[i] = half_to_float(read_u16(&raw[i * 2]));
    return values;
}

bool JacobianAsset::has_layer(int32_t layer) const {
    return std::any_of(matrices_.begin(), matrices_.end(),
                       [layer](const MatrixInfo & info) { return info.layer == layer; });
}
} // namespace jacobian
