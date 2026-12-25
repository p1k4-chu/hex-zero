#include <emscripten/bind.h>
#include <emscripten/val.h>

#include "hex_board.hpp"
#include "mcts.hpp"

using namespace emscripten;
using namespace hexzero;

EMSCRIPTEN_BINDINGS(hex_zero_wasm) {
    class_<HexBoard>("HexBoard")
        .constructor<int>()
        .function("size", &HexBoard::size)
        .function("current_player", &HexBoard::current_player)
        .function("winner", &HexBoard::winner)
        .function("is_terminal", &HexBoard::is_terminal)
        .function("move_count", &HexBoard::move_count)
        .function("cell", &HexBoard::cell)
        .function("play_move", &HexBoard::play_move)
        .function("play_action", &HexBoard::play_action)
        .function("canonical_to_real", &HexBoard::canonical_to_real)
        .function("real_to_canonical", &HexBoard::real_to_canonical);

    class_<MCTS>("MCTS")
        .constructor<int, float, uint32_t>()
        .function("reset", &MCTS::reset)
        .function("select_leaf", &MCTS::select_leaf)
        .function("get_pending_state", optional_override([](const MCTS& self) {
            auto vec = self.get_pending_state();
            return val::global("Float32Array").new_(typed_memory_view(vec.size(), vec.data()));
        }))
        .function("expand_and_backprop", optional_override([](MCTS& self, const val& js_policy, float value) {
            auto vec = convertJSArrayToNumberVector<float>(js_policy);
            self.expand_and_backprop(vec, value);
        }))
        .function("select_action", &MCTS::select_action)
        .function("get_action_value", &MCTS::get_action_value);
}