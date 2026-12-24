#pragma once

#include <cstdint>
#include <vector>

namespace hexzero {

struct DSU {
    std::vector<int> parent;
    std::vector<int> rank;

    explicit DSU(int n = 0);
    int find(int x);
    void unite(int a, int b);
};

class HexBoard {
public:
    explicit HexBoard(int size = 11);

    int size() const { return n_; }
    int8_t current_player() const { return current_player_; }
    int8_t winner() const { return winner_; }
    bool is_terminal() const { return winner_ != 0; }
    int move_count() const { return move_count_; }
    int8_t cell(int r, int c) const { return board_[r * n_ + c]; }

    // Play a move in real board coordinates (r, c) or flat index (r * n + c)
    bool play_move(int r, int c);
    bool play_action(int action);

    // Coordinate conversion between real board and canonical (current-player) view
    int canonical_to_real(int canonical_action) const;
    int real_to_canonical(int real_action) const;

    // Returns flattened (2, N, N) tensor:
    //   channel 0: current player's stones (always trying to connect Top <-> Bottom)
    //   channel 1: opponent's stones (always trying to connect Left <-> Right)
    std::vector<float> get_canonical_state() const;

    // Returns size N*N mask (1 = legal, 0 = illegal) in canonical coordinates
    std::vector<uint8_t> get_legal_moves_canonical() const;

private:
    int n_;
    std::vector<int8_t> board_;  // 0 = empty, 1 = P1 (Top-Bottom), 2 = P2 (Left-Right)
    int8_t current_player_;
    int8_t winner_;
    int move_count_;

    DSU dsu1_;  // Player 1: virtual nodes n*n (TOP), n*n+1 (BOTTOM)
    DSU dsu2_;  // Player 2: virtual nodes n*n (LEFT), n*n+1 (RIGHT)
};

}  // namespace hexzero