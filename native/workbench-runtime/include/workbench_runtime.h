#pragma once
#include <filesystem>
#include <functional>
#include <memory>
#include <string>
#include <vector>

namespace modelkiln {
struct Target { std::string name; std::string type; };
struct Request {
    std::string operation_id;
    std::filesystem::path model;
    std::string source_sha256;
    bool recipe_mode = false;
    std::string recipe_sha256;
    std::vector<Target> targets;
    uint32_t context_tokens = 128;
    /** Capture per-layer Logit Lens readouts during decode. */
    bool logit_lens = false;
#ifdef MODELKILN_TESTING
    /** Test-only: corrupt one uploaded byte so the readback guard must reject it.
     *  Compiled out of production builds. */
    bool inject_byte_corruption = false;
#endif
};
struct TensorReceipt {
    std::string name, source_type, requested_type, effective_type;
    bool verified = false;
};
/** One Logit Lens readout: the top candidates for a single layer's residual. */
struct LensLayer {
    int32_t layer = 0;
    std::vector<int32_t> token_ids;
    std::vector<float> logits;
    std::vector<float> probabilities;
#ifdef MODELKILN_TESTING
    /** Test-only pre-norm residual, so an independent reference can recompute it. */
    std::vector<float> residual;
#endif
};
struct Receipt {
    std::vector<TensorReceipt> tensors;
    size_t converted = 0;
    std::vector<float> logits;
    /** Empty unless lens capture was requested and the graph supported it. */
    std::vector<LensLayer> lens;
    /** True only when the engine reported the lens path as supported. */
    bool lens_supported = false;
};
using Cancelled = std::function<bool()>;
/** stage, completed units, total units. total == 0 means the stage has no
 *  measurable length and the caller should show indeterminate progress. */
using Progress = std::function<void(const char * stage, uint64_t done, uint64_t total)>;
/** Verification predicates, exposed so their failing behaviour can be tested.
 *  `loadType` must be the type the engine actually allocated, not the request. */
bool loaded_type_matches(int32_t loadType, int32_t requestedType,
                         const int64_t * loadShape, const int64_t * expectedShape);
bool uploaded_bytes_match(const void * uploaded, const void * source, uint64_t bytes);
std::string sha256_file(const std::filesystem::path & path, const Cancelled & cancelled = {}, const Progress & progress = {});
std::string recipe_digest(const std::string & source, const std::vector<Target> & targets);
class PreparedModel {
public:
    ~PreparedModel();
    PreparedModel(PreparedModel &&) noexcept;
    PreparedModel & operator=(PreparedModel &&) noexcept;
    PreparedModel(const PreparedModel &) = delete;
    /** Loads the model and runs the fixed two-token decode. */
    void decode(const Cancelled & cancelled = {});
    const Receipt & receipt() const;
private:
    struct Impl;
    std::unique_ptr<Impl> impl;
    explicit PreparedModel(std::unique_ptr<Impl> value);
    friend PreparedModel prepare(const Request &, const Cancelled &, const Progress &);
};
PreparedModel prepare(const Request &, const Cancelled & cancelled = {}, const Progress & progress = {});
} // namespace modelkiln
