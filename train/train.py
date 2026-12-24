import argparse
import os
import random
import time
from collections import deque

import numpy as np
import torch
import torch.nn.functional as F

import hex_engine
from model import HexNet


def render_board(board: hex_engine.HexBoard) -> str:
    n = board.size()
    lines = ["  " + "\033[92m" + " ".join(["="] * n) + "\033[0m  (P1: Green Top-Bottom)"]
    for r in range(n):
        row_cells = []
        for c in range(n):
            v = board.cell(r, c)
            if v == 1:
                row_cells.append("\033[92m●\033[0m")
            elif v == 2:
                row_cells.append("\033[91m●\033[0m")
            else:
                row_cells.append("·")
        indent = " " * r
        lines.append(f"{indent}\033[91m\\\033[0m " + " ".join(row_cells) + " \033[91m\\\033[0m")
    lines.append(" " * (n + 1) + "\033[92m" + " ".join(["="] * n) + "\033[0m  (P2: Red Left-Right)")
    return "\n".join(lines)


@torch.no_grad()
def evaluate_state(model: HexNet, state: np.ndarray, device: torch.device):
    x = torch.from_numpy(state).unsqueeze(0).to(device)
    logits, value = model(x)
    probs = F.softmax(logits, dim=-1).squeeze(0).cpu().numpy()
    return probs, float(value.item())


def run_mcts(
    mcts: hex_engine.MCTS,
    board: hex_engine.HexBoard,
    model: HexNet,
    device: torch.device,
    num_sims: int,
    add_noise: bool = False,
):
    mcts.reset(board)
    for sim in range(num_sims):
        if mcts.select_leaf():
            state = mcts.get_pending_state()
            probs, val = evaluate_state(model, state, device)
            mcts.expand_and_backprop(probs, val)
            if sim == 0 and add_noise:
                mcts.add_root_dirichlet_noise(alpha=0.3, epsilon=0.25)


def play_self_play_game(
    board_size: int,
    model: HexNet,
    device: torch.device,
    num_sims: int,
    temp_moves: int,
    seed: int,
):
    board = hex_engine.HexBoard(board_size)
    mcts = hex_engine.MCTS(board_size, 1.5, seed)
    trajectory = []

    while not board.is_terminal():
        run_mcts(mcts, board, model, device, num_sims, add_noise=True)

        # Training target is always the normalized visit distribution (temp = 1.0)
        pi = np.array(mcts.get_policy(1.0), dtype=np.float32)
        state = board.get_canonical_state()
        trajectory.append((state, pi, board.current_player()))

        # Exploration early, greedy late
        temp = 1.0 if board.move_count() < temp_moves else 0.0
        canonical_action = mcts.select_action(temp)
        board.play_action(board.canonical_to_real(canonical_action))

    winner = board.winner()
    samples = []
    for state, pi, player in trajectory:
        z = 1.0 if player == winner else -1.0
        samples.append((state, pi, z))
        # Exact 180-degree Hex symmetry augmentation
        state_rot = np.flip(state, axis=(1, 2)).copy()
        pi_rot = pi[::-1].copy()
        samples.append((state_rot, pi_rot, z))

    return samples, board


def eval_vs_random(
    board_size: int,
    model: HexNet,
    device: torch.device,
    num_games: int = 20,
    num_sims: int = 40,
):
    model.eval()
    wins = 0
    for g in range(num_games):
        board = hex_engine.HexBoard(board_size)
        mcts = hex_engine.MCTS(board_size, 1.5, 10000 + g)
        bot_player = 1 if g % 2 == 0 else 2

        while not board.is_terminal():
            if board.current_player() == bot_player:
                run_mcts(mcts, board, model, device, num_sims, add_noise=False)
                action = mcts.select_action(0.0)
                board.play_action(board.canonical_to_real(action))
            else:
                legal = np.flatnonzero(board.get_legal_moves_canonical())
                action = int(random.choice(legal))
                board.play_action(board.canonical_to_real(action))

        if board.winner() == bot_player:
            wins += 1
    return wins / num_games


def train_epoch(model, optimizer, buffer, batch_size, steps, device):
    model.train()
    total_p_loss = 0.0
    total_v_loss = 0.0

    for _ in range(steps):
        batch = random.sample(buffer, min(batch_size, len(buffer)))
        states = torch.from_numpy(np.stack([b[0] for b in batch])).to(device)
        target_pis = torch.from_numpy(np.stack([b[1] for b in batch])).to(device)
        target_vs = torch.tensor([b[2] for b in batch], dtype=torch.float32, device=device).unsqueeze(1)

        logits, values = model(states)
        log_probs = F.log_softmax(logits, dim=-1)
        p_loss = -(target_pis * log_probs).sum(dim=-1).mean()
        v_loss = F.mse_loss(values, target_vs)
        loss = p_loss + v_loss

        optimizer.zero_grad()
        loss.backward()
        optimizer.step()

        total_p_loss += p_loss.item()
        total_v_loss += v_loss.item()

    return total_p_loss / steps, total_v_loss / steps


def main():
    parser = argparse.ArgumentParser(description="Train hex-zero via AlphaZero self-play")
    parser.add_argument("--size", type=int, default=5, help="Hex board size (e.g. 5, 7, 11)")
    parser.add_argument("--iters", type=int, default=15, help="Training iterations")
    parser.add_argument("--games", type=int, default=20, help="Self-play games per iteration")
    parser.add_argument("--sims", type=int, default=60, help="MCTS simulations per move")
    parser.add_argument("--blocks", type=int, default=4, help="ResNet blocks")
    parser.add_argument("--channels", type=int, default=64, help="ResNet channels")
    parser.add_argument("--batch-size", type=int, default=64)
    parser.add_argument("--lr", type=float, default=1e-3)
    args = parser.parse_args()

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Training hex-zero ({args.size}x{args.size}) on {device}")

    model = HexNet(args.size, args.blocks, args.channels).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    replay_buffer = deque(maxlen=20000)

    os.makedirs("checkpoints", exist_ok=True)
    temp_moves = max(4, args.size)

    for it in range(1, args.iters + 1):
        t0 = time.time()
        model.eval()
        last_board = None
        new_samples = 0

        for g in range(args.games):
            samples, last_board = play_self_play_game(
                args.size, model, device, args.sims, temp_moves, seed=it * 1000 + g
            )
            replay_buffer.extend(samples)
            new_samples += len(samples)

        train_steps = max(10, new_samples // args.batch_size * 4)
        p_loss, v_loss = train_epoch(model, optimizer, replay_buffer, args.batch_size, train_steps, device)
        win_rate = eval_vs_random(args.size, model, device, num_games=16, num_sims=max(25, args.sims // 2))
        dt = time.time() - t0

        print(
            f"\n[Iter {it:02d}/{args.iters}] "
            f"p_loss={p_loss:.3f} | v_loss={v_loss:.3f} | "
            f"vs_random={win_rate * 100:5.1f}% | "
            f"buf={len(replay_buffer)} | {dt:.1f}s"
        )
        print(render_board(last_board))

        ckpt_path = f"checkpoints/hex_{args.size}x{args.size}_latest.pt"
        torch.save(
            {
                "board_size": args.size,
                "blocks": args.blocks,
                "channels": args.channels,
                "model_state": model.state_dict(),
            },
            ckpt_path,
        )


if __name__ == "__main__":
    main()