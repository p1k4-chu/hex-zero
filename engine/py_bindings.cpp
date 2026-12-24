#include <pybind11/numpy.h>
#include <pybind11/pybind11.h>

#include <cstring>
#include "hex_board.hpp"

namespace py = pybind11;
using namespace hexzero;

PYBIND11_MODULE(hex_engine, m) {
    m.doc() = "C++ core engine for hex-zero";

    py::class_<HexBoard>(m, "HexBoard")
        .def(py::init<int>(), py::arg("size") = 11)
        .def("size", &HexBoard::size)
        .def("current_player", &HexBoard::current_player)
        .def("winner", &HexBoard::winner)
        .def("is_terminal", &HexBoard::is_terminal)
        .def("move_count", &HexBoard::move_count)
        .def("cell", &HexBoard::cell, py::arg("r"), py::arg("c"))
        .def("play_move", &HexBoard::play_move, py::arg("r"), py::arg("c"))
        .def("play_action", &HexBoard::play_action, py::arg("action"))
        .def("canonical_to_real", &HexBoard::canonical_to_real, py::arg("canonical_action"))
        .def("real_to_canonical", &HexBoard::real_to_canonical, py::arg("real_action"))
        .def("clone", [](const HexBoard& self) { return HexBoard(self); })
        .def("get_canonical_state", [](const HexBoard& self) {
            const int n = self.size();
            auto vec = self.get_canonical_state();
            py::array_t<float> arr({2, n, n});
            std::memcpy(arr.mutable_data(), vec.data(), vec.size() * sizeof(float));
            return arr;
        })
        .def("get_legal_moves_canonical", [](const HexBoard& self) {
            const int n = self.size();
            auto vec = self.get_legal_moves_canonical();
            py::array_t<uint8_t> arr({n * n});
            std::memcpy(arr.mutable_data(), vec.data(), vec.size() * sizeof(uint8_t));
            return arr;
        });
}