#include "workbench_runtime.h"
#include "llama.h"
#include <windows.h>
#include <nlohmann/json.hpp>
#include <fstream>
#include <iostream>
#include <regex>
#include <set>
#include <stdexcept>

namespace {
using Json = nlohmann::json;
volatile LONG stopped = 0;
BOOL WINAPI control(DWORD event) {
    if (event == CTRL_C_EVENT || event == CTRL_BREAK_EVENT || event == CTRL_CLOSE_EVENT) {
        InterlockedExchange(&stopped, 1); return TRUE;
    }
    return FALSE;
}
bool cancelled() { return InterlockedCompareExchange(&stopped, 0, 0) != 0; }
[[noreturn]] void invalid() { throw std::runtime_error("INVALID_WORKBENCH_CONTROL"); }
void keys(const Json & value, std::initializer_list<const char *> expected) {
    if (!value.is_object() || value.size() != expected.size()) invalid();
    for (auto key : expected) if (!value.contains(key)) invalid();
}
std::string text(const Json & value, const std::regex & pattern) {
    if (!value.is_string()) invalid();
    auto result = value.get<std::string>();
    if (result.size() > 1024 || !std::regex_match(result, pattern)) invalid();
    return result;
}
void emit(const Json & value) { std::cout << "WORKBENCH " << value.dump() << std::endl; }
// Native metadata is never allowed to inject a control-protocol line.
void native_log(ggml_log_level, const char * message, void *) {
    std::string line;
    for (size_t i = 0; message[i] && i < 4096; ++i) {
        const auto c = static_cast<unsigned char>(message[i]);
        line += c < 32 || c == 127 ? ' ' : message[i];
    }
    std::cerr << "NATIVE " << line << '\n';
}
modelkiln::Request parse(const std::filesystem::path & file) {
    if (std::filesystem::file_size(file) > 1024 * 1024) invalid();
    std::ifstream input(file, std::ios::binary);
    if (!input) invalid();
    auto value = Json::parse(input);
    std::initializer_list<const char *> required = {"schemaVersion", "operationId", "mode", "modelPath", "sourceSha256", "recipe"};
    // `logitLens` is optional so existing descriptors stay valid; when present it must be a bool.
    if (!value.is_object()) invalid();
    const bool lens = value.contains("logitLens");
    if (lens) {
        if (value.size() != 7 || !value["logitLens"].is_boolean()) invalid();
        keys(value, {"schemaVersion", "operationId", "mode", "modelPath", "sourceSha256", "recipe", "logitLens"});
    } else {
        keys(value, required);
    }
    if (!value["schemaVersion"].is_number_integer() || value["schemaVersion"] != 1) invalid();
    modelkiln::Request result;
    result.logit_lens = lens && value["logitLens"].get<bool>();
    result.operation_id = text(value["operationId"], std::regex("[A-Za-z0-9][A-Za-z0-9._:-]{0,127}"));
    if (result.operation_id == "constructor" || result.operation_id == "prototype" || result.operation_id == "__proto__") invalid();
    const auto path = text(value["modelPath"], std::regex("[A-Za-z]:[\\\\/][^\\x00-\\x1f]*\\.[gG][gG][uU][fF]"));
    if (path.substr(2).find(':') != std::string::npos) invalid();
    result.model = std::filesystem::u8path(path);
    for (const auto & part : result.model) if (part == "." || part == "..") invalid();
    result.source_sha256 = text(value["sourceSha256"], std::regex("[a-f0-9]{64}"));
    if (value["mode"] == "ORIGINAL") { if (!value["recipe"].is_null()) invalid(); }
    else if (value["mode"] == "IN_MEMORY_RECIPE") {
        result.recipe_mode = true;
        const auto & recipe = value["recipe"];
        keys(recipe, {"sha256", "assignments"});
        result.recipe_sha256 = text(recipe["sha256"], std::regex("[a-f0-9]{64}"));
        const auto & targets = recipe["assignments"];
        // No assignment-count cap: the 1 MiB descriptor size above is the bound.
        if (!targets.is_array() || targets.empty()) invalid();
        std::set<std::string> seen;
        for (const auto & target : targets) {
            keys(target, {"name", "type"});
            auto name = text(target["name"], std::regex("[A-Za-z0-9_.-]{1,128}"));
            auto type = text(target["type"], std::regex("F32|BF16|F16|Q8_0|Q6_K|Q5_K|Q5_1|Q5_0|Q4_K|Q4_1|Q4_0|Q3_K|Q2_K"));
            if (!seen.insert(name).second) invalid();
            result.targets.push_back({name, type});
        }
        if (modelkiln::recipe_digest(result.source_sha256, result.targets) != result.recipe_sha256) invalid();
    } else invalid();
    return result;
}
}
int wmain(int argc, wchar_t ** argv) {
    std::string operation;
    try {
        if (argc != 3 || std::wstring(argv[1]) != L"--request") invalid();
        // An ancestor that called SetConsoleCtrlHandler(NULL, TRUE) makes every
        // descendant ignore Ctrl+C, and that flag survives CREATE_NEW_CONSOLE.
        // Clear the inherited state before installing our own handler, or the
        // owning private console's stop request is delivered to nobody.
        SetConsoleCtrlHandler(nullptr, FALSE);
        if (!SetConsoleCtrlHandler(control, TRUE)) invalid();
        const auto descriptor = std::filesystem::path(argv[2]);
        if (!descriptor.is_absolute()) invalid();
        const auto request = parse(descriptor);
        operation = request.operation_id;
        llama_log_set(native_log, nullptr);
        ggml_log_set(native_log, nullptr);
        auto prepared = modelkiln::prepare(request, cancelled, [&](const char * stage, uint64_t done, uint64_t total) {
            emit({{"schemaVersion", 1}, {"event", "progress"}, {"operationId", operation},
                {"stage", stage}, {"done", done}, {"total", total}});
        });
        if (cancelled()) throw std::runtime_error("CANCELLED");
        // Decode before reporting: the receipt must describe work that actually ran.
        emit({{"schemaVersion", 1}, {"event", "progress"}, {"operationId", operation},
            {"stage", "decoding"}, {"done", 0}, {"total", 0}});
        prepared.decode(cancelled);
        if (cancelled()) throw std::runtime_error("CANCELLED");
        const auto & logits = prepared.receipt().logits;
        const bool finite = !logits.empty() &&
            std::all_of(logits.begin(), logits.end(), [](float v) { return std::isfinite(v); });
        auto tensors = Json::array();
        for (const auto & row : prepared.receipt().tensors) tensors.push_back({
            {"name", row.name}, {"sourceType", row.source_type}, {"requestedType", row.requested_type},
            {"effectiveType", row.effective_type}, {"verified", row.verified}});
        // Lens readouts are emitted only when requested; an empty list is a truthful
        // "not supported here" answer, never a fabricated success.
        auto lens = Json::array();
        if (request.logit_lens) {
            for (const auto & layer : prepared.receipt().lens) {
                lens.push_back({{"layer", layer.layer},
                    {"tokenIds", layer.token_ids}, {"logits", layer.logits},
                    {"probabilities", layer.probabilities}});
            }
        }
        emit({{"schemaVersion", 1}, {"event", "prepared"}, {"operationId", operation},
            {"mode", request.recipe_mode ? "IN_MEMORY_RECIPE" : "ORIGINAL"}, {"sourceSha256", request.source_sha256},
            {"recipeSha256", request.recipe_mode ? Json(request.recipe_sha256) : Json(nullptr)},
            {"backend", {{"abi", 1}, {"profile", "cpu-foundation-v1"}, {"upstreamCommit", "4f31296a907d73f3409f720429bcf31111615d77"}}},
            {"tensors", tensors}, {"convertedTensors", prepared.receipt().converted},
            {"decodedTokens", logits.empty() ? 0 : 2}, {"finiteLogits", finite},
            {"lensSupported", prepared.receipt().lens_supported}, {"lens", lens},
            {"sourceUnchanged", true}, {"temporaryGgufWritten", false}});
        // Retain the model/context until the owning private console requests stop.
        while (!cancelled()) Sleep(25);
        emit({{"schemaVersion", 1}, {"event", "stopped"}, {"operationId", operation}});
        return 0;
    } catch (const std::exception & error) {
        std::string code = error.what();
        const std::set<std::string> safe = {"CANCELLED", "INVALID_WORKBENCH_CONTROL", "UNSUPPORTED_FOUNDATION_INPUT", "SOURCE_CHANGED", "SOURCE_READ_FAILED", "HASH_FAILED", "LOAD_FAILED", "CONTEXT_FAILED", "DECODE_FAILED"};
        if (!safe.count(code)) code = "WORKBENCH_FAILED";
        emit({{"schemaVersion", 1}, {"event", "failed"}, {"operationId", operation}, {"code", code}});
        return code == "CANCELLED" ? 0 : 1;
    }
}
