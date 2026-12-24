#include "mcts.hpp"

#include <cassert>
#include <iostream>
#include <vector>

using namespace hexzero;

static void run_dummy_mcts(MCTS& mcts, int sims, int n) {
    std::vector<float> uniform(n * n, 1.0f / (n * n));
    for (int i = 0; i < sims; ++i) {
        if (mcts.select_leaf()) {
            mcts.expand_and_backprop(uniform, 0.0f);
        }
    }
}

int main() {
    // 1. P1 has (0,0) and (1,0) on 3x3; must play (2,0) to win immediately
    HexBoard b1(3);
    b1.play_move(0, 0);  // P1
    b1.play_move(0, 2);  // P2
    b1.play_move(1, 0);  // P1
    b1.play_move(1, 2);  // P2

    MCTS mcts(3, 1.5f, 42);
    mcts.reset(b1);
    run_dummy_mcts(mcts, 100, 3);
    int win_action = mcts.select_action(0.0f);
    int real_win = b1.canonical_to_real(win_action);
    assert(real_win == 2 * 3 + 0);  // (2, 0)

    // 2. P1 threatens (2,0) as the ONLY winning move; it's P2's turn.
    //    MCTS must block at real (2,0) -> canonical (0,2) for P2!
    HexBoard b2(3);
    b2.play_move(0, 0);  // P1
    b2.play_move(0, 2);  // P2
    b2.play_move(1, 0);  // P1 (now threatens (2,0) uniquely)

    mcts.reset(b2);
    run_dummy_mcts(mcts, 200, 3);
    int block_canonical = mcts.select_action(0.0f);
    int block_real = b2.canonical_to_real(block_canonical);
    assert(block_real == 2 * 3 + 0);  // Real (2, 0)

    std::cout << "All MCTS tests passed!\n";
    return 0;
}