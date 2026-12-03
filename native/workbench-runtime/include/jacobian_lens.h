#pragma once
// Neutral MIJLENS1 reader. The asset is read in place and never copied,
// converted or rewritten; one matrix is resident at a time.
#include <cstdint>
#include <filesystem>
#include <string>
#include <vector>

namespace jacobian {

struct TransportResult {
    std::vector<float> values;
    // Hidden-state coordinate indices, never vocabulary token IDs.
    std::vector<uint32_t> coordinates;
};
TransportResult apply_transport(const std::vector<float> & matrix, uint32_t dimension,
                               const std::vector<float> & residual, size_t top_k = 64);

struct MatrixInfo {
    int32_t layer = 0;
    uint64_t byte_length = 0;
    uint64_t payload_offset = 0;
};

struct JacobianAsset {
    /** Opens and fully validates the manifest. Throws on any mismatch. */
    static JacobianAsset open(const std::filesystem::path & path);

    uint32_t dimension() const { return dimension_; }
    uint64_t file_bytes() const { return file_bytes_; }
    const std::vector<MatrixInfo> & matrices() const { return matrices_; }
    const std::string & source_model() const { return source_model_; }
    const std::string & source_checkpoint_sha256() const { return source_checkpoint_sha256_; }
    const std::string & source_config_sha256() const { return source_config_sha256_; }
    const std::string & operation() const { return operation_; }
    bool has_layer(int32_t layer) const;

    /** Reads one layer, row-major, expanded to float32. Exactly one matrix at a time. */
    std::vector<float> read_layer(int32_t layer) const;

  private:
    std::filesystem::path path_;
    uint32_t dimension_ = 0;
    uint64_t file_bytes_ = 0;
    uint64_t payload_base_ = 0;
    std::string source_model_;
    std::string source_checkpoint_sha256_;
    std::string source_config_sha256_;
    std::string operation_;
    std::vector<MatrixInfo> matrices_;
};

} // namespace jacobian
