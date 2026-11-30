#include "tiny_fixture.h"

#include "ggml.h"
#include "gguf.h"

#include <array>
#include <cstdint>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

namespace modelkiln::test {
namespace {

struct ggml_context_deleter {
    void operator()(ggml_context* context) const noexcept {
        ggml_free(context);
    }
};

struct gguf_context_deleter {
    void operator()(gguf_context* context) const noexcept {
        gguf_free(context);
    }
};

using ggml_context_ptr = std::unique_ptr<ggml_context, ggml_context_deleter>;
using gguf_context_ptr = std::unique_ptr<gguf_context, gguf_context_deleter>;

void set_model_metadata(gguf_context* gguf) {
    gguf_set_val_str(gguf, "general.architecture", "llama");
    gguf_set_val_str(gguf, "general.name", "ModelKiln CPU test fixture");

    gguf_set_val_u32(gguf, "llama.context_length", 128);
    gguf_set_val_u32(gguf, "llama.embedding_length", 32);
    gguf_set_val_u32(gguf, "llama.block_count", 1);
    gguf_set_val_u32(gguf, "llama.feed_forward_length", 64);
    gguf_set_val_u32(gguf, "llama.attention.head_count", 4);
    gguf_set_val_u32(gguf, "llama.attention.head_count_kv", 4);
    gguf_set_val_u32(gguf, "llama.rope.dimension_count", 8);
    gguf_set_val_f32(gguf, "llama.attention.layer_norm_rms_epsilon", 1.0e-5f);

    gguf_set_val_str(gguf, "tokenizer.ggml.model", "llama");

    std::vector<std::string> token_storage;
    token_storage.reserve(259);
    token_storage.emplace_back("<unk>");
    token_storage.emplace_back("<s>");
    token_storage.emplace_back("</s>");
    for (unsigned value = 0; value < 256; ++value) {
        constexpr char hex[] = "0123456789ABCDEF";
        std::string token = "<0x00>";
        token[3] = hex[(value >> 4) & 0xF];
        token[4] = hex[value & 0xF];
        token_storage.emplace_back(std::move(token));
    }

    std::vector<const char*> tokens;
    tokens.reserve(token_storage.size());
    for (const auto& token : token_storage) {
        tokens.push_back(token.c_str());
    }
    gguf_set_arr_str(gguf, "tokenizer.ggml.tokens", tokens.data(), tokens.size());

    std::vector<float> scores(259, 0.0f);
    gguf_set_arr_data(gguf, "tokenizer.ggml.scores", GGUF_TYPE_FLOAT32, scores.data(), scores.size());
    gguf_set_val_u32(gguf, "tokenizer.ggml.unknown_token_id", 0);
    gguf_set_val_u32(gguf, "tokenizer.ggml.bos_token_id", 1);
    gguf_set_val_u32(gguf, "tokenizer.ggml.eos_token_id", 2);
    gguf_set_val_bool(gguf, "tokenizer.ggml.add_bos_token", true);
}

void add_tensor(gguf_context* gguf, ggml_context* ggml, const char* name,
                const std::array<int64_t, 2>& shape, int dimensions, bool unit_weights) {
    ggml_tensor* tensor = nullptr;
    if (dimensions == 1) {
        tensor = ggml_new_tensor_1d(ggml, GGML_TYPE_F32, shape[0]);
    } else {
        tensor = ggml_new_tensor_2d(ggml, GGML_TYPE_F32, shape[0], shape[1]);
    }
    if (tensor == nullptr) {
        throw std::runtime_error(std::string("failed to allocate fixture tensor: ") + name);
    }

    ggml_set_name(tensor, name);
    float* values = ggml_get_data_f32(tensor);
    if (values == nullptr) {
        throw std::runtime_error(std::string("fixture tensor has no data: ") + name);
    }
    const auto count = static_cast<size_t>(ggml_nelements(tensor));
    for (size_t index = 0; index < count; ++index) {
        values[index] = unit_weights
            ? 1.0f
            : static_cast<float>(static_cast<int>(index % 31) - 15) * 0.001f;
    }

    gguf_add_tensor(gguf, tensor);
}

} // namespace

void write_tiny_fixture(const std::filesystem::path& output, bool unsupported_metadata) {
    ggml_init_params params{};
    params.mem_size = 1024 * 1024;
    params.mem_buffer = nullptr;
    params.no_alloc = false;
    ggml_context_ptr ggml(ggml_init(params));
    if (!ggml) {
        throw std::runtime_error("failed to initialize ggml for tiny fixture");
    }

    gguf_context_ptr gguf(gguf_init_empty());
    if (!gguf) {
        throw std::runtime_error("failed to initialize GGUF for tiny fixture");
    }

    set_model_metadata(gguf.get());
    if (unsupported_metadata) gguf_set_val_u32(gguf.get(), "llama.expert_count", 0xffffffff);

    add_tensor(gguf.get(), ggml.get(), "token_embd.weight", {32, 259}, 2, false);
    add_tensor(gguf.get(), ggml.get(), "output_norm.weight", {32, 1}, 1, true);
    add_tensor(gguf.get(), ggml.get(), "blk.0.attn_norm.weight", {32, 1}, 1, true);
    add_tensor(gguf.get(), ggml.get(), "blk.0.ffn_norm.weight", {32, 1}, 1, true);
    add_tensor(gguf.get(), ggml.get(), "blk.0.attn_q.weight", {32, 32}, 2, false);
    add_tensor(gguf.get(), ggml.get(), "blk.0.attn_k.weight", {32, 32}, 2, false);
    add_tensor(gguf.get(), ggml.get(), "blk.0.attn_v.weight", {32, 32}, 2, false);
    add_tensor(gguf.get(), ggml.get(), "blk.0.attn_output.weight", {32, 32}, 2, false);
    add_tensor(gguf.get(), ggml.get(), "blk.0.ffn_gate.weight", {32, 64}, 2, false);
    add_tensor(gguf.get(), ggml.get(), "blk.0.ffn_up.weight", {32, 64}, 2, false);
    add_tensor(gguf.get(), ggml.get(), "blk.0.ffn_down.weight", {64, 32}, 2, false);

    if (!output.parent_path().empty()) {
        std::filesystem::create_directories(output.parent_path());
    }
    if (!gguf_write_to_file(gguf.get(), output.string().c_str(), false)) {
        throw std::runtime_error("failed to write tiny GGUF fixture");
    }
}

} // namespace modelkiln::test
