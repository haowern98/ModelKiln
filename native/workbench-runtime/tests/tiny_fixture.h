#pragma once

#include <filesystem>

namespace modelkiln::test {

void write_tiny_fixture(const std::filesystem::path& output, bool unsupported_metadata = false);

} // namespace modelkiln::test
