// Test-only Logit Lens residual capture.
//
// Built with MODELKILN_TESTING so the runtime exposes the pre-final-norm
// residual for each captured layer. Those residuals feed an independent Float64
// reference, which is what makes a lens comparison meaningful: if the worker
// produced its own expected values, agreement would only prove self-consistency.
//
// This tool is never included in the development package or the application.
#include "workbench_runtime.h"
#include "llama.h"
#include <nlohmann/json.hpp>
#include <fstream>
#include <iostream>
#include <stdexcept>

namespace {
using Json = nlohmann::json;

modelkiln::Request parse(const std::filesystem::path & file) {
    std::ifstream input(file, std::ios::binary);
    if (!input) throw std::runtime_error("INVALID_WORKBENCH_CONTROL");
    auto value = Json::parse(input);
    modelkiln::Request result;
    result.operation_id = value.at("operationId").get<std::string>();
    result.model = std::filesystem::u8path(value.at("modelPath").get<std::string>());
    result.source_sha256 = value.at("sourceSha256").get<std::string>();
    result.recipe_mode = value.at("mode").get<std::string>() == "IN_MEMORY_RECIPE";
    result.logit_lens = true;
    return result;
}
} // namespace

int wmain(int argc, wchar_t ** argv) {
    try {
        if (argc != 3 || std::wstring(argv[1]) != L"--request")
            return 2;
        const auto request = parse(std::filesystem::path(argv[2]));
        llama_log_set([](ggml_log_level, const char *, void *) {}, nullptr);
        ggml_log_set([](ggml_log_level, const char *, void *) {}, nullptr);
        auto prepared = modelkiln::prepare(request, [] { return false; }, {});
        prepared.decode();
        const auto & receipt = prepared.receipt();
        auto layers = Json::array();
        for (const auto & layer : receipt.lens) {
            layers.push_back({{"layer", layer.layer},
                {"tokenIds", layer.token_ids},
                {"logits", layer.logits},
                {"probabilities", layer.probabilities},
                {"residual", layer.residual}});
        }
        Json out = {{"lensSupported", receipt.lens_supported}, {"layers", layers}};
        std::cout << out.dump() << std::endl;
        return 0;
    } catch (const std::exception & error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
