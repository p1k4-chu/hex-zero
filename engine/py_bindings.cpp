#include <pybind11/numpy.h>
#include <pybind11/pybind11.h>

#include <cmath>
#include <cstring>
#include "hex_board.hpp"

#include <pybind11/stl.h>
#include "mcts.hpp"

namespace py = pybind11;
using namespace hexzero;

class BatchMCTS {
public:
    BatchMCTS(int num_games, int board_size, float c_puct, uint32_t seed_base)
        : board_size_(board_size) {
        mctss_.reserve(num_games);
        for (int i = 0; i < num_games; ++i) {
            mctss_.emplace_back(board_size, c_puct, seed_base + static_cast<uint32_t>(i));
        }
    }

    void reset(int idx, const HexBoard& board) { mctss_[idx].reset(board); }

    py::tuple select_leaves(const std::vector<int>& active_indices) {
        const int state_size = 2 * board_size_ * board_size_;
        std::vector<int> eval_indices;
        std::vector<float> flat_states;
        eval_indices.reserve(active_indices.size());
        flat_states.reserve(active_indices.size() * state_size);

        for (int idx : active_indices) {
            if (mctss_[idx].select_leaf()) {
                eval_indices.push_back(idx);
                auto s = mctss_[idx].get_pending_state();
                flat_states.insert(flat_states.end(), s.begin(), s.end());
            }
        }

        const py::ssize_t k = static_cast<py::ssize_t>(eval_indices.size());
        py::array_t<float> arr({k, static_cast<py::ssize_t>(2),
                                static_cast<py::ssize_t>(board_size_),
                                static_cast<py::ssize_t>(board_size_)});
        if (k > 0) {
            std::memcpy(arr.mutable_data(), flat_states.data(), flat_states.size() * sizeof(float));
        }
        return py::make_tuple(eval_indices, arr);
    }

    void expand_batch(const std::vector<int>& eval_indices,
                      py::array_t<float, py::array::c_style | py::array::forcecast> probs,
                      py::array_t<float, py::array::c_style | py::array::forcecast> vals,
                      bool add_noise, float alpha, float epsilon) {
        const int num_actions = board_size_ * board_size_;
        const float* p_ptr = probs.data();
        const float* v_ptr = vals.data();

        for (size_t k = 0; k < eval_indices.size(); ++k) {
            const int idx = eval_indices[k];
            std::vector<float> p(p_ptr + k * num_actions, p_ptr + (k + 1) * num_actions);
            mctss_[idx].expand_and_backprop(p, v_ptr[k]);
            if (add_noise) {
                mctss_[idx].add_root_dirichlet_noise(alpha, epsilon);
            }
        }
    }

    std::vector<float> get_policy(int idx, float temperature) const {
        return mctss_[idx].get_policy(temperature);
    }

    int select_action(int idx, float temperature) {
        return mctss_[idx].select_action(temperature);
    }

private:
    int board_size_;
    std::vector<MCTS> mctss_;
};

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

    py::class_<BatchMCTS>(m, "BatchMCTS")
        .def(py::init<int, int, float, uint32_t>(),
             py::arg("num_games"), py::arg("board_size") = 11,
             py::arg("c_puct") = 1.5f, py::arg("seed_base") = 42)
        .def("reset", &BatchMCTS::reset)
        .def("select_leaves", &BatchMCTS::select_leaves)
        .def("expand_batch", &BatchMCTS::expand_batch,
             py::arg("eval_indices"), py::arg("probs"), py::arg("vals"),
             py::arg("add_noise") = false, py::arg("alpha") = 0.3f, py::arg("epsilon") = 0.25f)
        .def("get_policy", &BatchMCTS::get_policy, py::arg("idx"), py::arg("temperature") = 1.0f)
        .def("select_action", &BatchMCTS::select_action, py::arg("idx"), py::arg("temperature") = 0.0f);
}