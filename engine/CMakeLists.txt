cmake_minimum_required(VERSION 3.18)
project(hex_zero_engine LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

find_package(Python COMPONENTS Interpreter Development.Module REQUIRED)
find_package(pybind11 CONFIG REQUIRED)

pybind11_add_module(hex_engine
    hex_board.cpp
    mcts.cpp
    py_bindings.cpp
)

target_compile_options(hex_engine PRIVATE -O3 -Wall -Wextra)

set_target_properties(hex_engine PROPERTIES
    LIBRARY_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/../train"
)