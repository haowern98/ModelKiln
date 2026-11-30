#include <nlohmann/json.hpp>

#define WIN32_LEAN_AND_MEAN
#include <windows.h>

#include <vector>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>

namespace {
using Json = nlohmann::json;
constexpr std::size_t kMaximumRequestBytes = 1024 * 1024;

BOOL WINAPI ignore_console_stop(DWORD event) {
    return event == CTRL_C_EVENT || event == CTRL_BREAK_EVENT ? TRUE : FALSE;
}

Json read_request(const std::filesystem::path & path) {
    if (!path.is_absolute()) {
        throw std::runtime_error("request path must be absolute");
    }

    std::ifstream input(path, std::ios::binary);
    if (!input) {
        throw std::runtime_error("request file could not be opened");
    }

    std::vector<char> bytes(kMaximumRequestBytes + 1);
    input.read(bytes.data(), static_cast<std::streamsize>(bytes.size()));
    const auto count = input.gcount();
    if (input.bad() || count > static_cast<std::streamsize>(kMaximumRequestBytes)) {
        throw std::runtime_error("request file is invalid or too large");
    }

    return Json::parse(bytes.data(), bytes.data() + count);
}

void emit_loading(const std::string & operation_id) {
    std::cout << "WORKBENCH "
              << Json{{"schemaVersion", 1},
                      {"event", "progress"},
                      {"operationId", operation_id},
                      {"stage", "loading"},
                      {"done", 0},
                      {"total", 1}}
                     .dump()
              << std::endl;
}
} // namespace

int wmain(int argc, wchar_t ** argv) {
    if (argc != 3 || std::wstring(argv[1]) != L"--request") {
        return 2;
    }

    try {
        const auto request = read_request(std::filesystem::path(argv[2]));
        if (!request.is_object() || !request.contains("operationId") ||
            !request["operationId"].is_string() || !request.contains("fixtureScenario") ||
            !request["fixtureScenario"].is_string()) {
            return 2;
        }

        const auto operation_id = request["operationId"].get<std::string>();
        const auto scenario = request["fixtureScenario"].get<std::string>();
        if (operation_id.empty() || (scenario != "crash" && scenario != "ignore-stop")) {
            return 2;
        }

        if (scenario == "ignore-stop" && !SetConsoleCtrlHandler(ignore_console_stop, TRUE)) {
            return 3;
        }

        emit_loading(operation_id);

        if (scenario == "crash") {
            SetErrorMode(SEM_NOGPFAULTERRORBOX | SEM_FAILCRITICALERRORS);
            Sleep(100);
            RaiseException(0xC0000005, EXCEPTION_NONCONTINUABLE, 0, nullptr);
            return 4;
        }

        for (;;) {
            Sleep(INFINITE);
        }
    } catch (const std::exception &) {
        return 2;
    }
}
