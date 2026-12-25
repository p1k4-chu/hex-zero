#include "mcts.hpp"

#include <algorithm>
#include <cmath>
#include <limits>
#include <numeric>

namespace hexzero {

MCTS::MCTS(int board_size, float c_puct, uint32_t seed)
    : board_size_(board_size),
      c_puct_(c_puct),
      rng_(seed),
      root_board_(board_size),
      pending_board_(board_size) {}

void MCTS::reset(const HexBoard& root_board) {
    root_board_ = root_board;
    board_size_ = root_board.size();
    nodes_.clear();
    nodes_.reserve(1024);
    nodes_.emplace_back();  // Root node at index 0
    pending_path_.clear();
    has_pending_leaf_ = false;
}

int MCTS::select_child(int node_idx) const {
    const MCTSNode& node = nodes_[node_idx];
    const float sqrt_parent = std::sqrt(static_cast<float>(std::max(1, node.visits)));

    int best_child = -1;
    float best_score = -std::numeric_limits<float>::infinity();

    for (int child_idx : node.children) {
        const MCTSNode& child = nodes_[child_idx];
        const float q = (child.visits > 0) ? (child.value_sum / child.visits) : 0.0f;
        const float u = c_puct_ * child.prior * sqrt_parent / (1.0f + child.visits);
        const float score = q + u;

        if (score > best_score) {
            best_score = score;
            best_child = child_idx;
        }
    }
    return best_child;
}

bool MCTS::select_leaf() {
    pending_board_ = root_board_;
    pending_path_.clear();

    int curr = 0;
    pending_path_.push_back(curr);

    while (nodes_[curr].is_expanded && !nodes_[curr].children.empty()) {
        curr = select_child(curr);
        pending_path_.push_back(curr);
        const int real_action = pending_board_.canonical_to_real(nodes_[curr].action);
        pending_board_.play_action(real_action);
    }

    if (pending_board_.is_terminal()) {
        // The player who just moved won, so from the current player's view this is -1.0
        backpropagate(-1.0f);
        has_pending_leaf_ = false;
        return false;
    }

    has_pending_leaf_ = true;
    return true;
}

std::vector<float> MCTS::get_pending_state() const {
    return pending_board_.get_canonical_state();
}

void MCTS::expand_and_backprop(const std::vector<float>& policy_probs, float value) {
    if (!has_pending_leaf_ || pending_path_.empty()) return;

    const int leaf_idx = pending_path_.back();
    const auto legal = pending_board_.get_legal_moves_canonical();
    const int num_actions = board_size_ * board_size_;

    float prior_sum = 0.0f;
    int legal_count = 0;
    for (int a = 0; a < num_actions; ++a) {
        if (legal[a]) {
            ++legal_count;
            if (a < static_cast<int>(policy_probs.size()) && policy_probs[a] > 0.0f) {
                prior_sum += policy_probs[a];
            }
        }
    }

    // Collect child indices locally so nodes_.push_back() reallocations never invalidate references
    std::vector<int> child_indices;
    child_indices.reserve(legal_count);

    for (int a = 0; a < num_actions; ++a) {
        if (!legal[a]) continue;

        float p = 0.0f;
        if (prior_sum > 0.0f) {
            p = (a < static_cast<int>(policy_probs.size()) && policy_probs[a] > 0.0f)
                    ? (policy_probs[a] / prior_sum)
                    : 0.0f;
        } else {
            p = 1.0f / static_cast<float>(legal_count);
        }

        const int child_idx = static_cast<int>(nodes_.size());
        MCTSNode child;
        child.action = a;
        child.parent = leaf_idx;
        child.prior = p;
        nodes_.push_back(std::move(child));
        child_indices.push_back(child_idx);
    }

    nodes_[leaf_idx].children = std::move(child_indices);
    nodes_[leaf_idx].is_expanded = true;

    backpropagate(value);
    has_pending_leaf_ = false;
}

void MCTS::backpropagate(float value_for_leaf_player) {
    float v = value_for_leaf_player;
    for (int i = static_cast<int>(pending_path_.size()) - 1; i >= 0; --i) {
        v = -v;  // Flip to parent's perspective (the player who moved into pending_path_[i])
        MCTSNode& node = nodes_[pending_path_[i]];
        node.visits += 1;
        node.value_sum += v;
    }
}

void MCTS::add_root_dirichlet_noise(float alpha, float epsilon) {
    if (nodes_.empty() || !nodes_[0].is_expanded || nodes_[0].children.empty()) return;

    const auto& children = nodes_[0].children;
    std::gamma_distribution<float> gamma(alpha, 1.0f);
    std::vector<float> noise(children.size());

    float sum = 0.0f;
    for (float& x : noise) {
        x = gamma(rng_);
        sum += x;
    }

    if (sum <= 0.0f) return;
    for (size_t i = 0; i < children.size(); ++i) {
        MCTSNode& child = nodes_[children[i]];
        child.prior = (1.0f - epsilon) * child.prior + epsilon * (noise[i] / sum);
    }
}

std::vector<int> MCTS::get_root_visits() const {
    std::vector<int> visits(board_size_ * board_size_, 0);
    if (nodes_.empty()) return visits;

    for (int child_idx : nodes_[0].children) {
        const MCTSNode& child = nodes_[child_idx];
        visits[child.action] = child.visits;
    }
    return visits;
}

std::vector<float> MCTS::get_policy(float temperature) const {
    const int num_actions = board_size_ * board_size_;
    std::vector<float> policy(num_actions, 0.0f);
    if (nodes_.empty() || nodes_[0].children.empty()) return policy;

    const auto& children = nodes_[0].children;

    if (temperature <= 1e-3f) {
        int best_visits = -1;
        std::vector<int> best_actions;
        for (int child_idx : children) {
            const MCTSNode& c = nodes_[child_idx];
            if (c.visits > best_visits) {
                best_visits = c.visits;
                best_actions = {c.action};
            } else if (c.visits == best_visits) {
                best_actions.push_back(c.action);
            }
        }
        const float prob = 1.0f / static_cast<float>(best_actions.size());
        for (int a : best_actions) policy[a] = prob;
        return policy;
    }

    const float inv_temp = 1.0f / temperature;
    double sum = 0.0;
    std::vector<double> weights(children.size(), 0.0);

    for (size_t i = 0; i < children.size(); ++i) {
        const int v = nodes_[children[i]].visits;
        if (v > 0) {
            weights[i] = std::pow(static_cast<double>(v), inv_temp);
            sum += weights[i];
        }
    }

    if (sum > 0.0) {
        for (size_t i = 0; i < children.size(); ++i) {
            policy[nodes_[children[i]].action] = static_cast<float>(weights[i] / sum);
        }
    } else {
        const float uniform = 1.0f / static_cast<float>(children.size());
        for (int child_idx : children) {
            policy[nodes_[child_idx].action] = uniform;
        }
    }
    return policy;
}

int MCTS::select_action(float temperature) {
    const auto policy = get_policy(temperature);
    if (temperature <= 1e-3f) {
        // Tie-break uniformly among best actions
        float max_p = *std::max_element(policy.begin(), policy.end());
        std::vector<int> best;
        for (int a = 0; a < static_cast<int>(policy.size()); ++a) {
            if (policy[a] >= max_p - 1e-6f && max_p > 0.0f) best.push_back(a);
        }
        std::uniform_int_distribution<size_t> dist(0, best.size() - 1);
        return best[dist(rng_)];
    }

    std::discrete_distribution<int> dist(policy.begin(), policy.end());
    return dist(rng_);
}
float MCTS::get_action_value(int canonical_action) const {
    if (nodes_.empty()) return 0.0f;
    for (int child_idx : nodes_[0].children) {
        const MCTSNode& c = nodes_[child_idx];
        if (c.action == canonical_action && c.visits > 0) {
            return c.value_sum / static_cast<float>(c.visits);
        }
    }
    return 0.0f;
}
}  // namespace hexzero