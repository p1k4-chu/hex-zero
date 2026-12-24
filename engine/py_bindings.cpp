#include <pybind11/numpy.h>
#include <pybind11/pybind11.h>

#include <cmath>
#include <cstring>
#include "hex_board.hpp"

#include <pybind11/stl.h>
#include "mcts.hpp"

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

    py::class_<MCTS>(m, "MCTS")
        .def(py::init<int, float, uint32_t>(),
             py::arg("board_size") = 11,
             py::arg("c_puct") = 1.5f,
             py::arg("seed") = 42)
        .def("reset", &MCTS::reset, py::arg("root_board"))
        .def("select_leaf", &MCTS::select_leaf)
        .def("get_pending_state", [](const MCTS& self) {
            auto vec = self.get_pending_state();
            const int n = static_cast<int>(std::sqrt(vec.size() / 2));
            py::array_t<float> arr({2, n, n});
            std::memcpy(arr.mutable_data(), vec.data(), vec.size() * sizeof(float));
            return arr;
        })
        .def("expand_and_backprop", [](MCTS& self, py::array_t<float> policy, float value) {
            auto buf = policy.request();
            const float* ptr = static_cast<const float*>(buf.ptr);
            std::vector<float> vec(ptr, ptr + buf.size);
            self.expand_and_backprop(vec, value);
        }, py::arg("policy_probs"), py::arg("value"))
        .def("add_root_dirichlet_noise", &MCTS::add_root_dirichlet_noise,
             py::arg("alpha") = 0.3f, py::arg("epsilon") = 0.25f)
        .def("get_root_visits", &MCTS::get_root_visits)
        .def("get_policy", &MCTS::get_policy, py::arg("temperature") = 1.0f)
        .def("select_action", &MCTS::select_action, py::arg("temperature") = 0.0f);
}