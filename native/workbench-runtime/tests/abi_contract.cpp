#include "workbench_runtime.h"
#include "tiny_fixture.h"
#include "gguf.h"
#include "llama.h"
#include <cmath>
#include <iostream>
#include <stdexcept>
#include <fstream>
#include <type_traits>

static_assert(std::is_same_v<decltype(&gguf_get_tensor_ne), const int64_t * (*)(const gguf_context *, int64_t)>, "wrong GGUF ABI");

// The two load guards must be proven to FAIL, not only to pass: a guard that has
// never rejected anything is an unverified guard.
static void test_verification_guards_reject() {
    const int64_t shape[4] = {2048, 6144, 1, 1};
    const int64_t other[4] = {2048, 6144, 1, 2};
    // Type identity: same type passes, different type fails.
    if (!modelkiln::loaded_type_matches(GGML_TYPE_Q3_K, GGML_TYPE_Q3_K, shape, shape)) throw std::runtime_error("matching type was rejected");
    if (modelkiln::loaded_type_matches(GGML_TYPE_Q4_K, GGML_TYPE_Q3_K, shape, shape)) throw std::runtime_error("wrong loaded type was accepted");
    // Shape identity: same shape passes, differing shape fails.
    if (modelkiln::loaded_type_matches(GGML_TYPE_Q3_K, GGML_TYPE_Q3_K, other, shape)) throw std::runtime_error("wrong shape was accepted");
    // Byte identity: equal buffers pass, a single flipped byte fails.
    std::vector<unsigned char> a(64, 0x5a), b = a;
    if (!modelkiln::uploaded_bytes_match(a.data(), b.data(), a.size())) throw std::runtime_error("identical bytes were rejected");
    b[37] ^= 0x01;
    if (modelkiln::uploaded_bytes_match(a.data(), b.data(), a.size())) throw std::runtime_error("corrupted byte was accepted");
    // A difference at the last byte must also be caught (off-by-one guard).
    b = a; b[a.size() - 1] ^= 0x80;
    if (modelkiln::uploaded_bytes_match(a.data(), b.data(), a.size())) throw std::runtime_error("trailing byte difference was accepted");
}
int main(int argc, char ** argv) {
    try {
        if (argc != 2) throw std::runtime_error("fixture directory required");
        test_verification_guards_reject();
        const auto directory = std::filesystem::u8path(argv[1]);
        std::filesystem::create_directories(directory);
        const auto file = directory / "tiny.gguf";
        modelkiln::test::write_tiny_fixture(file);
        // Windows paths reach ggml_fopen as UTF-8, including non-ASCII names.
        const auto unicode_file = directory / std::filesystem::u8path(u8"模型-é.gguf");
        std::filesystem::copy_file(file, unicode_file, std::filesystem::copy_options::overwrite_existing);
        modelkiln::Request unicode_request{"unicode-test", unicode_file, modelkiln::sha256_file(unicode_file), false, "", {}};
        auto unicode_model = modelkiln::prepare(unicode_request);
        bool decode_cancelled = false;
        int decode_checks = 0;
        try { unicode_model.decode([&] { return ++decode_checks > 3; }); }
        catch (const std::runtime_error & error) { decode_cancelled = std::string(error.what()) == "CANCELLED"; }
        if (!decode_cancelled || decode_checks < 5) throw std::runtime_error("decode callback cancellation did not settle");
        unicode_model.decode();
        if (unicode_model.receipt().logits.size() != 259) throw std::runtime_error("decode failed after cancellation");
        std::filesystem::remove(unicode_file);
        const auto original_hash = modelkiln::sha256_file(file);
        modelkiln::Request original{"original-test", file, original_hash, false, "", {}};
        auto first = modelkiln::prepare(original);
        if (first.receipt().tensors.size() != 11 || first.receipt().converted != 0 || !first.receipt().logits.empty()) throw std::runtime_error("original receipt mismatch");
        first.decode();
        if (first.receipt().logits.size() != 259) throw std::runtime_error("decode produced no logits");
        for (auto value : first.receipt().logits) if (!std::isfinite(value)) throw std::runtime_error("invalid native logits");
        modelkiln::Request recipe{"recipe-test", file, original_hash, true, "", {{"blk.0.attn_q.weight", "Q8_0"}}};
        recipe.recipe_sha256 = modelkiln::recipe_digest(original_hash, recipe.targets);
        auto second = modelkiln::prepare(recipe);
        if (second.receipt().converted != 1 || second.receipt().tensors.size() != 11) throw std::runtime_error("recipe receipt mismatch");
        bool changed = false;
        for (const auto & row : second.receipt().tensors) {
            if (!row.verified || row.requested_type != row.effective_type) throw std::runtime_error("unverified tensor");
            if (row.name == "blk.0.attn_q.weight") changed = row.source_type == "F32" && row.effective_type == "Q8_0";
        }
        if (!changed || modelkiln::sha256_file(file) != original_hash) throw std::runtime_error("source/effective type mismatch");
        int checks = 0;
        bool cancelled = false;
        try { auto aborted = modelkiln::prepare(recipe, [&] { return ++checks > 4; }); }
        catch (const std::runtime_error & error) { cancelled = std::string(error.what()) == "CANCELLED"; }
        if (!cancelled) throw std::runtime_error("native cancellation did not settle");
        bool loading = false;
        checks = 0; cancelled = false;
        try { auto aborted = modelkiln::prepare(recipe, [&] { return loading && ++checks > 3; }, [&](const char * stage, uint64_t, uint64_t) { loading = std::string(stage) == "loading"; }); }
        catch (const std::runtime_error & error) { cancelled = std::string(error.what()) == "CANCELLED"; }
        if (!cancelled) throw std::runtime_error("load-time cancellation did not settle");
        recipe.targets = {{"output_norm.weight", "Q8_0"}};
        recipe.recipe_sha256 = modelkiln::recipe_digest(original_hash, recipe.targets);
        bool rejected = false;
        try { auto bad = modelkiln::prepare(recipe); }
        catch (const std::runtime_error &) { rejected = true; }
        if (!rejected) throw std::runtime_error("normalization quantization was accepted");
        // A file that is not GGUF at all must still be refused.
        const auto bad_file = directory / "not-gguf.gguf";
        { std::ofstream out(bad_file, std::ios::binary); out << "NOT A GGUF FILE AT ALL, JUST BYTES"; }
        auto unsupported = original;
        unsupported.model = bad_file; unsupported.source_sha256 = modelkiln::sha256_file(bad_file);
        rejected = false;
        try { auto bad = modelkiln::prepare(unsupported); }
        catch (const std::runtime_error &) { rejected = true; }
        if (!rejected) throw std::runtime_error("non-GGUF input was accepted");
        std::filesystem::remove(bad_file);
        // End-to-end: corrupt one uploaded byte and require prepare() to reject it,
        // proving the readback guard is actually reached and its throw propagates.
        {
            auto corrupt = original;
            corrupt.inject_byte_corruption = true;
            bool caught = false;
            try { auto should_fail = modelkiln::prepare(corrupt); }
            catch (const std::runtime_error & error) { caught = std::string(error.what()) == "TENSOR_UPLOAD_FAILED"; }
            if (!caught) throw std::runtime_error("injected byte corruption was not rejected");
        }
        // A clean run after a corrupt one must still succeed (no sticky state).
        if (modelkiln::prepare(original).receipt().tensors.size() != 11) throw std::runtime_error("clean load failed after corruption test");
        std::cout << "PASS original + in-memory Q8_0 + actual tensor types + decode + cancel + unchanged source + guards reject bad input\n";
        return 0;
    } catch (const std::exception & error) {
        std::cerr << "FAIL " << error.what() << '\n';
        return 1;
    }
}
