#include "workbench_runtime.h"
#include "gguf.h"
#include "ggml-backend.h"
#include "llama.h"
#include <windows.h>
#include <bcrypt.h>
#include <nlohmann/json.hpp>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstring>
#include <exception>
#include <fstream>
#include <map>
#include <limits>
#include <set>
#include <stdexcept>

namespace modelkiln {
namespace {
constexpr size_t minimum_file = 24;
[[noreturn]] void invalid() { throw std::runtime_error("UNSUPPORTED_FOUNDATION_INPUT"); }
void check_cancel(const Cancelled & cancelled) {
    if (cancelled && cancelled()) throw std::runtime_error("CANCELLED");
}
struct Hash {
    BCRYPT_ALG_HANDLE algorithm = nullptr;
    BCRYPT_HASH_HANDLE hash = nullptr;
    std::vector<unsigned char> object;
    Hash() {
        try {
            DWORD bytes = 0, size = 0;
            if (BCryptOpenAlgorithmProvider(&algorithm, BCRYPT_SHA256_ALGORITHM, nullptr, 0) < 0 ||
                BCryptGetProperty(algorithm, BCRYPT_OBJECT_LENGTH, reinterpret_cast<PUCHAR>(&size), sizeof(size), &bytes, 0) < 0) throw std::runtime_error("HASH_FAILED");
            object.resize(size);
            if (BCryptCreateHash(algorithm, &hash, object.data(), size, nullptr, 0, 0) < 0) throw std::runtime_error("HASH_FAILED");
        } catch (...) { if (algorithm) BCryptCloseAlgorithmProvider(algorithm, 0); throw; }
    }
    ~Hash() { if (hash) BCryptDestroyHash(hash); if (algorithm) BCryptCloseAlgorithmProvider(algorithm, 0); }
    void add(const void * data, size_t bytes) {
        if (bytes > std::numeric_limits<ULONG>::max() || BCryptHashData(hash, reinterpret_cast<PUCHAR>(const_cast<void *>(data)), static_cast<ULONG>(bytes), 0) < 0) throw std::runtime_error("HASH_FAILED");
    }
    std::string finish() {
        std::array<unsigned char, 32> result{};
        if (BCryptFinishHash(hash, result.data(), static_cast<ULONG>(result.size()), 0) < 0) throw std::runtime_error("HASH_FAILED");
        constexpr char hex[] = "0123456789abcdef";
        std::string text;
        for (auto byte : result) { text += hex[byte >> 4]; text += hex[byte & 15]; }
        return text;
    }
};
using Metadata = std::unique_ptr<gguf_context, decltype(&gguf_free)>;
using Model = std::unique_ptr<llama_model, decltype(&llama_model_free)>;
using Context = std::unique_ptr<llama_context, decltype(&llama_free)>;
// Target types a recipe may request. Mirrors the PTSS display_quant_type list.
ggml_type type(const std::string & name) {
    if (name == "F32") return GGML_TYPE_F32;
    if (name == "BF16") return GGML_TYPE_BF16;
    if (name == "F16") return GGML_TYPE_F16;
    if (name == "Q8_0") return GGML_TYPE_Q8_0;
    if (name == "Q6_K") return GGML_TYPE_Q6_K;
    if (name == "Q5_K") return GGML_TYPE_Q5_K;
    if (name == "Q5_1") return GGML_TYPE_Q5_1;
    if (name == "Q5_0") return GGML_TYPE_Q5_0;
    if (name == "Q4_K") return GGML_TYPE_Q4_K;
    if (name == "Q4_1") return GGML_TYPE_Q4_1;
    if (name == "Q4_0") return GGML_TYPE_Q4_0;
    if (name == "Q3_K") return GGML_TYPE_Q3_K;
    if (name == "Q2_K") return GGML_TYPE_Q2_K;
    invalid();
}
// Source tensors may be any type the engine can decode; unknown types pass
// through by name rather than being rejected, matching PTSS.
std::string type_name(ggml_type value) {
    if (value == GGML_TYPE_F32) return "F32";
    if (value == GGML_TYPE_BF16) return "BF16";
    if (value == GGML_TYPE_F16) return "F16";
    if (value == GGML_TYPE_Q8_0) return "Q8_0";
    if (value == GGML_TYPE_Q6_K) return "Q6_K";
    if (value == GGML_TYPE_Q5_K) return "Q5_K";
    if (value == GGML_TYPE_Q5_1) return "Q5_1";
    if (value == GGML_TYPE_Q5_0) return "Q5_0";
    if (value == GGML_TYPE_Q4_K) return "Q4_K";
    if (value == GGML_TYPE_Q4_1) return "Q4_1";
    if (value == GGML_TYPE_Q4_0) return "Q4_0";
    if (value == GGML_TYPE_Q3_K) return "Q3_K";
    if (value == GGML_TYPE_Q2_K) return "Q2_K";
    return ggml_type_name(value);
}
bool valid_name(const std::string & value) {
    return !value.empty() && value.size() <= 128 && std::all_of(value.begin(), value.end(), [](unsigned char c) {
        return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '.' || c == '-';
    });
}
struct SourceTensor {
    ggml_type source, target;
    std::array<int64_t, GGML_MAX_DIMS> shape;
    size_t offset, bytes;
};
struct Loader {
    std::ifstream & file;
    const Cancelled & cancelled;
    const Progress & progress;
#ifdef MODELKILN_TESTING
    mutable bool corrupt_next_upload = false;
#endif
    std::map<std::string, SourceTensor> tensors;
    std::set<std::string> seen;
    bool tied_embedding_seen = false;
    Receipt result;
    std::exception_ptr failure;
    // Reused across tensors so raw loading does not allocate per tensor.
    std::vector<unsigned char> scratch;
    static void upload(ggml_tensor * tensor, void * opaque) noexcept {
        auto & self = *static_cast<Loader *>(opaque);
        if (self.failure) return;
        try { self.load(tensor); } catch (...) { self.failure = std::current_exception(); }
    }
    void read_exact(size_t offset, void * destination, size_t bytes, const std::string & name) {
        file.clear();
        file.seekg(static_cast<std::streamoff>(offset), std::ios::beg);
        if (!file.good()) throw std::runtime_error("SOURCE_READ_FAILED:" + name);
        file.read(static_cast<char *>(destination), static_cast<std::streamsize>(bytes));
        if (static_cast<size_t>(file.gcount()) != bytes) throw std::runtime_error("SOURCE_READ_FAILED:" + name);
    }
    void load(ggml_tensor * tensor) {
        check_cancel(cancelled);
        const std::string name = ggml_get_name(tensor);
        auto entry = tensors.find(name);
        if (entry == tensors.end()) throw std::runtime_error("TENSOR_SOURCE_MISSING:" + name);
        const bool first = seen.insert(name).second;
        // llama.cpp allocates a second tensor for a tied output head. Both instances
        // must receive and verify the same bytes; the source receipt remains unique.
        if (!first && (name != "token_embd.weight" || tied_embedding_seen)) throw std::runtime_error("TENSOR_DUPLICATED:" + name);
        if (!first) tied_embedding_seen = true;
        const auto & source = entry->second;
        if (!loaded_type_matches(tensor->type, source.target, tensor->ne, source.shape.data()))
            throw std::runtime_error("TENSOR_TYPE_OR_SHAPE_MISMATCH:" + name);
        if (source.source == source.target) {
            if (ggml_nbytes(tensor) != source.bytes) invalid();
            // Chunked, like PTSS: one reused buffer capped at 64 MiB, so transient
            // memory does not scale with the largest tensor. Each chunk is still
            // read back and compared before moving on.
            constexpr size_t max_chunk = 64ull * 1024ull * 1024ull;
            scratch.resize(std::min<size_t>(source.bytes, max_chunk));
            for (size_t copied = 0; copied < source.bytes;) {
                check_cancel(cancelled);
                const size_t size = std::min(scratch.size(), source.bytes - copied);
                read_exact(source.offset + copied, scratch.data(), size, name);
                ggml_backend_tensor_set(tensor, scratch.data(), copied, size);
#ifdef MODELKILN_TESTING
                if (corrupt_next_upload) {
                    corrupt_next_upload = false;
                    // Corrupt the last byte of the final chunk, wherever that lands.
                    const bool last = copied + size >= source.bytes;
                    const size_t at = last ? source.bytes - 1 : copied + size / 2;
                    ggml_backend_tensor_set(tensor, "\x01", at, 1);
                }
#endif
                std::vector<unsigned char> actual(size);
                ggml_backend_tensor_get(tensor, actual.data(), copied, size);
                if (!uploaded_bytes_match(actual.data(), scratch.data(), size)) throw std::runtime_error("TENSOR_UPLOAD_FAILED");
                copied += size;
            }
        } else {
            const auto width = source.shape[0];
            const auto source_row = ggml_row_size(source.source, width);
            const auto target_row = ggml_row_size(source.target, width);
            std::vector<unsigned char> raw(source_row);
            std::vector<float> row(static_cast<size_t>(width));
            std::vector<unsigned char> packed(target_row);
            std::vector<unsigned char> actual(target_row);
            const auto traits = ggml_get_type_traits(source.source);
            for (int64_t i = 0; i < ggml_nrows(tensor); ++i) {
                check_cancel(cancelled);
                read_exact(source.offset + static_cast<size_t>(i) * source_row, raw.data(), source_row, name);
                if (source.source == GGML_TYPE_F32) std::memcpy(row.data(), raw.data(), source_row);
                else if (traits->to_float) traits->to_float(raw.data(), row.data(), width);
                else invalid();
                if (!std::all_of(row.begin(), row.end(), [](float f) { return std::isfinite(f); })) invalid();
                if (ggml_quantize_chunk(source.target, row.data(), packed.data(), 0, 1, width, nullptr) != target_row) invalid();
                ggml_backend_tensor_set(tensor, packed.data(), static_cast<size_t>(i) * target_row, target_row);
                ggml_backend_tensor_get(tensor, actual.data(), static_cast<size_t>(i) * target_row, target_row);
                if (!uploaded_bytes_match(actual.data(), packed.data(), target_row)) throw std::runtime_error("TENSOR_UPLOAD_FAILED");
            }
            if (first) ++result.converted;
        }
        if (first) {
            result.tensors.push_back({name, type_name(source.source), type_name(source.target), type_name(tensor->type), true});
            if (progress) progress("loading", result.tensors.size(), tensors.size());
        }
    }
};
}
struct PreparedModel::Impl {
    Model model{nullptr, llama_model_free};
    Context context{nullptr, llama_free};
    // The model keeps pointers into the GGUF metadata it was initialised from, so
    // it must outlive deferred decode.
    Metadata metadata{nullptr, gguf_free};
    Receipt result;
    uint32_t context_tokens = 128;
    bool logit_lens = false;
    bool decoded = false;
};
PreparedModel::PreparedModel(std::unique_ptr<Impl> value) : impl(std::move(value)) {}
PreparedModel::~PreparedModel() = default;
PreparedModel::PreparedModel(PreparedModel &&) noexcept = default;
PreparedModel & PreparedModel::operator=(PreparedModel &&) noexcept = default;
const Receipt & PreparedModel::receipt() const { return impl->result; }
bool loaded_type_matches(int32_t loadType, int32_t requestedType,
                         const int64_t * loadShape, const int64_t * expectedShape) {
    if (loadType != requestedType) return false;
    if (!loadShape || !expectedShape) return false;
    for (size_t i = 0; i < 4; ++i) if (loadShape[i] != expectedShape[i]) return false;
    return true;
}
bool uploaded_bytes_match(const void * uploaded, const void * source, uint64_t bytes) {
    if (!uploaded || !source) return false;
    return std::memcmp(uploaded, source, static_cast<size_t>(bytes)) == 0;
}
std::string sha256_file(const std::filesystem::path & path, const Cancelled & cancelled, const Progress & progress) {
    const auto total = static_cast<uint64_t>(std::filesystem::file_size(path));
    if (!total) throw std::runtime_error("SOURCE_READ_FAILED");

    // A standard, sequential SHA-256 over the whole file. This must stay byte-for-byte
    // compatible with the `sha256` that the core derives from the model file: source
    // identity is compared across the two, so any other construction (chunked,
    // salted, per-thread) would reject valid models as SOURCE_CHANGED.
    //
    // SHA-256 is inherently sequential - each block chains into the next - so the
    // digest cannot be computed in parallel without changing it. The file is read
    // in 1 MiB blocks and each block is fed to the hash in order.
    std::ifstream input(path, std::ios::binary);
    if (!input) throw std::runtime_error("SOURCE_READ_FAILED");

    Hash hash;
    uint64_t done = 0;
    uint32_t lastPercent = 0;
    // Heap, not stack: the default Windows thread stack is 1 MiB in total.
    std::vector<char> buffer(1 << 20);
    while (input) {
        input.read(buffer.data(), static_cast<std::streamsize>(buffer.size()));
        const auto read = static_cast<uint64_t>(input.gcount());
        if (!read) break;
        hash.add(buffer.data(), static_cast<size_t>(read));
        done += read;
        check_cancel(cancelled);
        const auto percent = static_cast<uint32_t>((done * 100) / total);
        if (progress && percent != lastPercent) { lastPercent = percent; progress("hashing", done, total); }
    }
    if (!input.eof()) throw std::runtime_error("SOURCE_READ_FAILED");
    return hash.finish();
}
// --- Recipe conversion rules, ported from model-quant/PTSS -------------------
// Rule 1: only these types may be requested as a conversion target.
bool supported_target(ggml_type type) {
    switch (type) {
        case GGML_TYPE_BF16: case GGML_TYPE_F16:
        case GGML_TYPE_Q8_0:
        case GGML_TYPE_Q6_K: case GGML_TYPE_Q5_K: case GGML_TYPE_Q4_K:
        case GGML_TYPE_Q3_K: case GGML_TYPE_Q2_K:
        case GGML_TYPE_Q5_1: case GGML_TYPE_Q5_0:
        case GGML_TYPE_Q4_1: case GGML_TYPE_Q4_0:
            return true;
        default:
            return false;
    }
}
// Rule 2: never grow the encoded size of a tensor.
bool not_larger(ggml_type current, ggml_type target) {
    const auto current_bpw = static_cast<double>(ggml_type_size(current)) / static_cast<double>(ggml_blck_size(current));
    const auto target_bpw = static_cast<double>(ggml_type_size(target)) / static_cast<double>(ggml_blck_size(target));
    if (current_bpw <= 0.0 || target_bpw <= 0.0) return true;
    return target_bpw <= current_bpw;
}
enum class QuantFamily { Full, Q8, Legacy, K, Other };
QuantFamily quant_family(ggml_type type) {
    switch (type) {
        case GGML_TYPE_F32: case GGML_TYPE_BF16: case GGML_TYPE_F16:
            return QuantFamily::Full;
        case GGML_TYPE_Q8_0:
            return QuantFamily::Q8;
        case GGML_TYPE_Q5_1: case GGML_TYPE_Q5_0: case GGML_TYPE_Q4_1: case GGML_TYPE_Q4_0:
            return QuantFamily::Legacy;
        case GGML_TYPE_Q6_K: case GGML_TYPE_Q5_K: case GGML_TYPE_Q4_K:
        case GGML_TYPE_Q3_K: case GGML_TYPE_Q2_K:
            return QuantFamily::K;
        default:
            return QuantFamily::Other;
    }
}
// Rule 3: stay within a family, or step down from a higher-precision family.
bool family_allows(ggml_type current, ggml_type target) {
    switch (quant_family(current)) {
        case QuantFamily::Full:   return quant_family(target) != QuantFamily::Other;
        case QuantFamily::Q8:     return quant_family(target) == QuantFamily::Q8
                                      || quant_family(target) == QuantFamily::Legacy
                                      || quant_family(target) == QuantFamily::K;
        case QuantFamily::Legacy: return quant_family(target) == QuantFamily::Legacy;
        case QuantFamily::K:      return quant_family(target) == QuantFamily::K;
        case QuantFamily::Other:  return false;
    }
    return false;
}
// Rule 4: normalization/bias/rope/scale tensors keep their original type.
bool quantizable_tensor(std::string_view name) {
    return name.find("bias") == std::string_view::npos
        && name.find("norm") == std::string_view::npos
        && name.find("rope") == std::string_view::npos
        && name.find("scale") == std::string_view::npos;
}
// Rule 5: the source type must be decodable back to F32.
bool decodable_source(ggml_type type) {
    if (type == GGML_TYPE_F32) return true;
    const auto * traits = ggml_get_type_traits(type);
    return traits != nullptr && traits->to_float != nullptr;
}
bool supports_conversion(std::string_view name, ggml_type current, ggml_type target) {
    return supported_target(target)
        && not_larger(current, target)
        && family_allows(current, target)
        && quantizable_tensor(name)
        && decodable_source(current);
}
std::string recipe_digest(const std::string & source, const std::vector<Target> & targets) {
    auto sorted = targets;
    std::sort(sorted.begin(), sorted.end(), [](const Target & a, const Target & b) { return a.name < b.name; });
    auto rows = nlohmann::json::array();
    for (const auto & target : sorted) rows.push_back({{"name", target.name}, {"type", target.type}});
    const auto text = nlohmann::json{{"assignments", rows}, {"sourceSha256", source}}.dump();
    Hash hash; hash.add(text.data(), text.size()); return hash.finish();
}
PreparedModel prepare(const Request & request, const Cancelled & cancelled, const Progress & progress) {
    check_cancel(cancelled);
    const auto size = std::filesystem::file_size(request.model);
    if (size < minimum_file) invalid();
    if ((!request.recipe_mode && (!request.targets.empty() || !request.recipe_sha256.empty())) ||
        (request.recipe_mode && (request.targets.empty() || recipe_digest(request.source_sha256, request.targets) != request.recipe_sha256))) invalid();
    if (sha256_file(request.model, cancelled, progress) != request.source_sha256) throw std::runtime_error("SOURCE_CHANGED");
    std::ifstream input(request.model, std::ios::binary);
    if (!input) throw std::runtime_error("SOURCE_READ_FAILED");
    check_cancel(cancelled);
    // Metadata only: tensor data is streamed per row on demand so that model
    // size is not bounded by available RAM.
    gguf_init_params params = {};
    params.no_alloc = true;
    params.ctx = nullptr;
    Metadata source(gguf_init_from_file(request.model.u8string().c_str(), params), gguf_free);
    Metadata effective(gguf_init_from_file(request.model.u8string().c_str(), params), gguf_free);
    if (!source || !effective) invalid();
    if (gguf_get_version(source.get()) != 3) invalid();
    const auto count = gguf_get_n_tensors(source.get());
    if (count < 1) invalid();
    Loader loader{input, cancelled, progress};
#ifdef MODELKILN_TESTING
    loader.corrupt_next_upload = request.inject_byte_corruption;
#endif
    for (int64_t i = 0; i < count; ++i) {
        check_cancel(cancelled);
        const std::string name = gguf_get_tensor_name(source.get(), i);
        if (!valid_name(name)) invalid();
        SourceTensor tensor{};
        tensor.source = tensor.target = gguf_get_tensor_type(source.get(), i);
        type_name(tensor.source);
        const auto shape = gguf_get_tensor_ne(source.get(), i);
        size_t elements = 1;
        for (size_t d = 0; d < GGML_MAX_DIMS; ++d) {
            if (shape[d] < 1) invalid();
            tensor.shape[d] = shape[d]; elements *= static_cast<size_t>(shape[d]);
        }
        tensor.offset = gguf_get_data_offset(source.get()) + gguf_get_tensor_offset(source.get(), i);
        tensor.bytes = gguf_get_tensor_size(source.get(), i);
        if (tensor.offset > size || tensor.bytes > size - tensor.offset || !loader.tensors.emplace(name, tensor).second) invalid();
    }
    std::set<std::string> assigned;
    for (const auto & target : request.targets) {
        auto entry = loader.tensors.find(target.name);
        if (entry == loader.tensors.end() || !assigned.insert(target.name).second) invalid();
        auto & tensor = entry->second;
        tensor.target = type(target.type);
        if (tensor.source != tensor.target) {
            // Rules 1-5 decide whether this conversion is allowed at all.
            if (!supports_conversion(target.name, tensor.source, tensor.target)) invalid();
            // Structural requirements for actually running the converter.
            if (tensor.shape[1] <= 1 || tensor.shape[2] != 1 || tensor.shape[3] != 1 ||
                tensor.shape[0] % ggml_blck_size(tensor.target) != 0) invalid();
            gguf_set_tensor_type(effective.get(), target.name.c_str(), tensor.target);
        }
    }
    check_cancel(cancelled);
    if (progress) progress("loading", 0, loader.tensors.size());
    llama_backend_init();
    auto result = std::make_unique<PreparedModel::Impl>();
    auto parameters = llama_model_default_params();
    parameters.n_gpu_layers = 0;
    parameters.load_mode = LLAMA_LOAD_MODE_NONE;
    result->model.reset(llama_model_init_from_user(effective.get(), Loader::upload, &loader, parameters));
    if (loader.failure) std::rethrow_exception(loader.failure);
    check_cancel(cancelled);
    if (!result->model || loader.seen.size() != loader.tensors.size()) throw std::runtime_error("LOAD_FAILED");
    result->metadata = std::move(effective);
    result->context_tokens = request.context_tokens;
    result->logit_lens = request.logit_lens;
    // The source was hashed once at entry; the caller seals the file, so a second
    // full pass over a multi-gigabyte model only costs seconds without adding safety.
    // Decoding is deferred to decode() so opening stays responsive.
    result->result = std::move(loader.result);
    return PreparedModel(std::move(result));
}
void PreparedModel::decode(const Cancelled & cancelled) {
    check_cancel(cancelled);
    auto & result = impl;
    if (result->decoded) return;
    if (!result->context) {
        auto context_parameters = llama_context_default_params();
        context_parameters.n_ctx = result->context_tokens;
        context_parameters.n_batch = 2; context_parameters.n_ubatch = 2;
        context_parameters.n_threads = 2; context_parameters.n_threads_batch = 2;
        check_cancel(cancelled);
        result->context.reset(llama_init_from_model(result->model.get(), context_parameters));
        if (!result->context) throw std::runtime_error("CONTEXT_FAILED");
    }
    const auto vocab = llama_vocab_n_tokens(llama_model_get_vocab(result->model.get()));
    if (vocab < 2) throw std::runtime_error("DECODE_FAILED");
    if (result->logit_lens) llama_set_logit_lens_enabled(result->context.get(), true);
    llama_token ids[] = {1, vocab > 68 ? 68 : vocab - 1};
    // The callback is scoped to this call, never retained into a later decode.
    struct AbortScope {
        llama_context * context;
        ~AbortScope() { llama_set_abort_callback(context, nullptr, nullptr); }
    } abort_scope{result->context.get()};
    llama_set_abort_callback(result->context.get(), [](void * opaque) {
        const auto & callback = *static_cast<const Cancelled *>(opaque);
        return callback && callback();
    }, const_cast<Cancelled *>(&cancelled));
    check_cancel(cancelled);
    const auto status = llama_decode(result->context.get(), llama_batch_get_one(ids, 2));
    check_cancel(cancelled);
    if (status != 0) throw std::runtime_error("DECODE_FAILED");
    auto logits = llama_get_logits_ith(result->context.get(), -1);
    if (!logits) throw std::runtime_error("DECODE_FAILED");
    result->result.logits.assign(logits, logits + vocab);
    if (!std::all_of(result->result.logits.begin(), result->result.logits.end(), [](float f) { return std::isfinite(f); })) throw std::runtime_error("DECODE_FAILED");
    if (result->logit_lens) {
        result->result.lens_supported = llama_logit_lens_is_supported(result->context.get());
        const auto layers = llama_get_logit_lens_layer_count(result->context.get());
        for (int32_t i = 0; i < layers; ++i) {
            const auto * layer = llama_get_logit_lens_layer(result->context.get(), i);
            if (!layer || !layer->token_ids || !layer->logits || !layer->probabilities) continue;
            LensLayer captured;
            captured.layer = layer->layer;
            captured.token_ids.assign(layer->token_ids, layer->token_ids + layer->candidate_count);
            captured.logits.assign(layer->logits, layer->logits + layer->candidate_count);
            captured.probabilities.assign(layer->probabilities, layer->probabilities + layer->candidate_count);
#ifdef MODELKILN_TESTING
            // Test-only: expose the pre-norm residual of each captured layer so an
            // independent Float64 reference can recompute the same readout.
            if (layer->residual && layer->residual_count)
                captured.residual.assign(layer->residual, layer->residual + layer->residual_count);
#endif
            result->result.lens.push_back(std::move(captured));
        }
    }
    result->decoded = true;
}
} // namespace modelkiln
