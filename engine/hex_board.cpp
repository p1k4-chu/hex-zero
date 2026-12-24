#include "hex_board.hpp"

#include <numeric>
#include <utility>

namespace hexzero {

namespace {
constexpr int kDirs[6][2] = {
    {-1, 0}, {1, 0}, {0, -1}, {0, 1}, {-1, 1}, {1, -1}
};
}  // namespace

DSU::DSU(int n) : parent(n), rank(n, 0) {
    std::iota(parent.begin(), parent.end(), 0);
}

int DSU::find(int x) {
    while (parent[x] != x) {
        parent[x] = parent[parent[x]];  // Path halving
        x = parent[x];
    }
    return x;
}

void DSU::unite(int a, int b) {
    a = find(a);
    b = find(b);
    if (a == b) return;
    if (rank[a] < rank[b]) std::swap(a, b);
    parent[b] = a;
    if (rank[a] == rank[b]) ++rank[a];
}

HexBoard::HexBoard(int size)
    : n_(size),
      board_(size * size, 0),
      current_player_(1),
      winner_(0),
      move_count_(0),
      dsu1_(size * size + 2),
      dsu2_(size * size + 2) {}

bool HexBoard::play_action(int action) {
    if (action < 0 || action >= n_ * n_) return false;
    return play_move(action / n_, action % n_);
}

bool HexBoard::play_move(int r, int c) {
    if (winner_ != 0) return false;
    if (r < 0 || r >= n_ || c < 0 || c >= n_) return false;

    const int idx = r * n_ + c;
    if (board_[idx] != 0) return false;

    const int8_t p = current_player_;
    board_[idx] = p;
    ++move_count_;

    const int edge_a = n_ * n_;
    const int edge_b = n_ * n_ + 1;
    DSU& dsu = (p == 1) ? dsu1_ : dsu2_;

    if (p == 1) {
        if (r == 0) dsu.unite(idx, edge_a);
        if (r == n_ - 1) dsu.unite(idx, edge_b);
    } else {
        if (c == 0) dsu.unite(idx, edge_a);
        if (c == n_ - 1) dsu.unite(idx, edge_b);
    }

    for (const auto& d : kDirs) {
        const int nr = r + d[0];
        const int nc = c + d[1];
        if (nr >= 0 && nr < n_ && nc >= 0 && nc < n_) {
            const int nidx = nr * n_ + nc;
            if (board_[nidx] == p) {
                dsu.unite(idx, nidx);
            }
        }
    }

    if (dsu.find(edge_a) == dsu.find(edge_b)) {
        winner_ = p;
    }

    current_player_ = (p == 1) ? 2 : 1;
    return true;
}

int HexBoard::canonical_to_real(int canonical_action) const {
    if (current_player_ == 1) return canonical_action;
    const int r = canonical_action / n_;
    const int c = canonical_action % n_;
    return c * n_ + r;
}

int HexBoard::real_to_canonical(int real_action) const {
    if (current_player_ == 1) return real_action;
    const int r = real_action / n_;
    const int c = real_action % n_;
    return c * n_ + r;
}

std::vector<float> HexBoard::get_canonical_state() const {
    const int plane_size = n_ * n_;
    std::vector<float> state(2 * plane_size, 0.0f);

    const int8_t me = current_player_;
    const int8_t opp = (me == 1) ? 2 : 1;

    for (int r = 0; r < n_; ++r) {
        for (int c = 0; c < n_; ++c) {
            const int8_t val = board_[r * n_ + c];
            if (val == 0) continue;

            // Transpose coordinates when it is Player 2's turn
            const int cr = (me == 1) ? r : c;
            const int cc = (me == 1) ? c : r;
            const int cidx = cr * n_ + cc;

            if (val == me) {
                state[cidx] = 1.0f;
            } else if (val == opp) {
                state[plane_size + cidx] = 1.0f;
            }
        }
    }
    return state;
}

std::vector<uint8_t> HexBoard::get_legal_moves_canonical() const {
    std::vector<uint8_t> mask(n_ * n_, 0);
    if (winner_ != 0) return mask;

    for (int r = 0; r < n_; ++r) {
        for (int c = 0; c < n_; ++c) {
            if (board_[r * n_ + c] == 0) {
                const int cr = (current_player_ == 1) ? r : c;
                const int cc = (current_player_ == 1) ? c : r;
                mask[cr * n_ + cc] = 1;
            }
        }
    }
    return mask;
}

}  // namespace hexzero