add_executable(workbench_host
    src/main.cpp
)
target_link_libraries(workbench_host PRIVATE workbench_runtime)
