#include "hex_board.hpp"

#include <cassert>
#include <iostream>

using namespace hexzero;

int main() {
    // 1. Test Player 1 diagonal win on 3x3: (0,2) -> (1,1) -> (2,0)
    //    (Checks the (-1,+1) / (+1,-1) Hex bridge diagonal!)
    HexBoard b1(3);
    assert(b1.play_move(0, 2));  // P1
    assert(b1.play_move(0, 0));  // P2
    assert(b1.play_move(1, 1));  // P1
    assert(b1.play_move(0, 1));  // P2
    assert(b1.winner() == 0);
    assert(b1.play_move(2, 0));  // P1 connects Top to Bottom!
    assert(b1.winner() == 1);
    assert(!b1.play_move(2, 2)); // No moves allowed after win

    // 2. Test that (0,0) -> (1,1) -> (2,2) is NOT connected in Hex
    HexBoard b2(3);
    assert(b2.play_move(0, 0));  // P1
    assert(b2.play_move(2, 0));  // P2
    assert(b2.play_move(1, 1));  // P1
    assert(b2.play_move(2, 1));  // P2
    assert(b2.play_move(2, 2));  // P1
    assert(b2.winner() == 0);    // Must NOT be a win!

    // 3. Test Player 2 Left-Right win + canonical transpose
    HexBoard b3(3);
    assert(b3.play_move(0, 0));  // P1 at (0,0)
    // Now it's P2's turn: P1's stone at (0,0) should be in opp channel at (0,0)
    // Let P2 play (1,0), P1 play (0,1)
    assert(b3.play_move(1, 0));  // P2
    assert(b3.play_move(0, 1));  // P1
    // Now it's P2's turn: P1's (0,1) should appear transposed at (1,0) in channel 1
    auto state = b3.get_canonical_state();
    assert(state[0 * 3 + 1] == 1.0f);       // P2's (1,0) transposed -> (0,1) in ch 0
    assert(state[9 + 1 * 3 + 0] == 1.0f);   // P1's (0,1) transposed -> (1,0) in ch 1

    assert(b3.play_move(1, 1));  // P2
    assert(b3.play_move(2, 2));  // P1
    assert(b3.play_move(1, 2));  // P2 connects Left to Right!
    assert(b3.winner() == 2);

    std::cout << "All HexBoard tests passed!\n";
    return 0;
}