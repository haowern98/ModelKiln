cmake_minimum_required(VERSION 3.25)

cmake_policy(SET CMP0091 NEW)

project(ModelKilnWorkbench LANGUAGES C CXX)

if(NOT WIN32 OR NOT MSVC)
    message(FATAL_ERROR "ModelKiln Workbench requires the Windows MSVC toolchain.")
endif()

if(NOT CMAKE_SIZEOF_VOID_P EQUAL 8)
    message(FATAL_ERROR "ModelKiln Workbench requires a 64-bit toolchain.")
endif()

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>" CACHE STRING "" FORCE)

add_compile_definitions(NOMINMAX)
add_compile_options($<$<COMPILE_LANGUAGE:CXX>:/utf-8>)

set(CMAKE_RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/runtime")
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY_DEBUG "${CMAKE_BINARY_DIR}/runtime")
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY_RELEASE "${CMAKE_BINARY_DIR}/runtime")
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY_RELWITHDEBINFO "${CMAKE_BINARY_DIR}/runtime")
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY_MINSIZEREL "${CMAKE_BINARY_DIR}/runtime")

set(WORKBENCH_LLAMA_SOURCE "" CACHE PATH "Path to the separately extracted llama.cpp source tree")
if(NOT WORKBENCH_LLAMA_SOURCE)
    message(FATAL_ERROR "Set WORKBENCH_LLAMA_SOURCE to the separately extracted llama.cpp source tree.")
endif()
if(NOT EXISTS "${WORKBENCH_LLAMA_SOURCE}/include/llama.h")
    message(FATAL_ERROR "WORKBENCH_LLAMA_SOURCE must contain include/llama.h: ${WORKBENCH_LLAMA_SOURCE}")
endif()
if(NOT EXISTS "${WORKBENCH_LLAMA_SOURCE}/vendor/nlohmann/json.hpp")
    message(FATAL_ERROR "WORKBENCH_LLAMA_SOURCE must contain vendor/nlohmann/json.hpp.")
endif()

set(BUILD_SHARED_LIBS ON CACHE BOOL "Build llama.cpp shared libraries" FORCE)
set(GGML_CUDA OFF CACHE BOOL "" FORCE)
set(GGML_VULKAN OFF CACHE BOOL "" FORCE)
set(GGML_RPC OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
set(GGML_BACKEND_DL OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TOOLS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_COMMON OFF CACHE BOOL "" FORCE)
set(LLAMA_CURL OFF CACHE BOOL "" FORCE)
set(LLAMA_OPENSSL OFF CACHE BOOL "" FORCE)
set(GGML_CCACHE OFF CACHE BOOL "" FORCE)

add_subdirectory("${WORKBENCH_LLAMA_SOURCE}" "${CMAKE_BINARY_DIR}/llama" EXCLUDE_FROM_ALL)

add_library(workbench_runtime STATIC
    src/workbench_runtime.cpp
)
target_include_directories(workbench_runtime
    PUBLIC
        "${CMAKE_CURRENT_SOURCE_DIR}/include"
        "${WORKBENCH_LLAMA_SOURCE}/vendor"
)
target_link_libraries(workbench_runtime
    PUBLIC
        llama
        ggml
        ggml-base
        bcrypt
)

add_executable(workbench_control
    "${CMAKE_CURRENT_SOURCE_DIR}/../../packages/core/native/runtime-control.cc"
)

add_executable(workbench_abi_contract
    tests/abi_contract.cpp
    tests/tiny_fixture.cpp
)
target_include_directories(workbench_abi_contract PRIVATE
    tests
    "${CMAKE_CURRENT_SOURCE_DIR}/include"
    "${WORKBENCH_LLAMA_SOURCE}/vendor"
)
# The test target compiles its own copy of the runtime with the fault-injection
# hook enabled; the production library above stays free of it.
target_sources(workbench_abi_contract PRIVATE src/workbench_runtime.cpp)
target_compile_definitions(workbench_abi_contract PRIVATE MODELKILN_TESTING)
target_link_libraries(workbench_abi_contract PRIVATE llama ggml ggml-base bcrypt)

# Test-only lens residual capture. Compiled with MODELKILN_TESTING so residuals
# are exposed; never packaged into the development package or the application.
add_executable(workbench_lens_capture tests/lens_capture.cpp)
target_include_directories(workbench_lens_capture PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/include"
    "${WORKBENCH_LLAMA_SOURCE}/vendor"
)
target_sources(workbench_lens_capture PRIVATE src/workbench_runtime.cpp)
target_compile_definitions(workbench_lens_capture PRIVATE MODELKILN_TESTING)
target_link_libraries(workbench_lens_capture PRIVATE llama ggml ggml-base bcrypt)

add_executable(workbench_lifecycle_fixture
    tests/lifecycle_fixture.cpp
)
target_include_directories(workbench_lifecycle_fixture PRIVATE
    "${WORKBENCH_LLAMA_SOURCE}/vendor"
)

# MIJLENS1 reader contract. Synthetic assets only; the real 433 MB asset is
# checked by the probe, never committed or copied into the build output.
add_executable(workbench_jacobian_reader
    tests/jacobian_reader.cpp
    src/jacobian_lens.cpp
)
target_include_directories(workbench_jacobian_reader PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/include"
    "${WORKBENCH_LLAMA_SOURCE}/vendor"
)

# Applies one asset layer to a residual: result = J . r. One matrix resident.
add_executable(workbench_jacobian_apply tests/jacobian_apply.cpp src/jacobian_lens.cpp)
target_include_directories(workbench_jacobian_apply PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/include"
    "${WORKBENCH_LLAMA_SOURCE}/vendor"
)

# Reads the real external asset only when a path is supplied; never bundled.
add_executable(workbench_jacobian_real tests/jacobian_real_asset.cpp src/jacobian_lens.cpp)
target_include_directories(workbench_jacobian_real PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/include"
    "${WORKBENCH_LLAMA_SOURCE}/vendor"
)

enable_testing()
add_test(
    NAME workbench_abi_contract
    COMMAND workbench_abi_contract "${CMAKE_BINARY_DIR}/fixtures"
)
add_test(
    NAME workbench_jacobian_reader
    COMMAND workbench_jacobian_reader
)
set_tests_properties(workbench_abi_contract PROPERTIES TIMEOUT 30)

add_subdirectory("${CMAKE_CURRENT_SOURCE_DIR}/../workbench-host" "${CMAKE_BINARY_DIR}/host")
