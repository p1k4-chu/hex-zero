#pragma once

#include <cstdint>
#include <random>
#include <vector>

#include "hex_board.hpp"

namespace hexzero {

struct MCTSNode {
    int action = -1;        // Canonical action taken from parent to reach this node
    int parent = -1;
    int visits = 0;
    float value_sum = 0.0f; // Accumulated value from parent's perspective
    float prior = 0.0f;
    bool is_expanded = false;
    std::vector<int> children;
};

class MCTS {
public:
    explicit MCTS(int board_size = 11, float c_puct = 1.5f, uint32_t seed = 42);

    // Start a fresh search from the given board position
    void reset(const HexBoard& root_board);

    // Walk from root to an unexpanded leaf using PUCT.
    // Returns true if the leaf needs neural network evaluation (call get_pending_state(),
    // then expand_and_backprop()). Returns false if the leaf was terminal (already backpropagated).
    bool select_leaf();

    // Canonical (2, N, N) state of the currently selected leaf
    std::vector<float> get_pending_state() const;

    // Expand the pending leaf using canonical policy_probs (size N*N) and scalar value in [-1, 1]
    // (from the pending leaf's current player's perspective), then backpropagate.
    void expand_and_backprop(const std::vector<float>& policy_probs, float value);

    // Mix Dirichlet noise into root priors for self-play exploration (call after root is expanded)
    void add_root_dirichlet_noise(float alpha = 0.3f, float epsilon = 0.25f);

    // Search results in canonical coordinates (size N*N)
    std::vector<int> get_root_visits() const;
    std::vector<float> get_policy(float temperature = 1.0f) const;
    int select_action(float temperature = 0.0f);
    float get_action_value(int canonical_action) const;

private:
    int select_child(int node_idx) const;
    void backpropagate(float value_for_leaf_player);

    int board_size_;
    float c_puct_;
    std::mt19937 rng_;

    HexBoard root_board_;
    HexBoard pending_board_;
    std::vector<MCTSNode> nodes_;
    std::vector<int> pending_path_;
    bool has_pending_leaf_ = false;
};

}  // namespace hexzero1