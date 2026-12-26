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
def evaluate_batch(model: HexNet, states_np: np.ndarray, device: torch.device):
    x = torch.from_numpy(states_np).to(device, non_blocking=True)
    with torch.autocast(device_type=device.type, dtype=torch.float16, enabled=(device.type == "cuda")):
        logits, values = model(x)
    logits = logits.float()
    values = values.float().squeeze(-1)
    if not (torch.isfinite(logits).all() and torch.isfinite(values).all()):
        logits = torch.nan_to_num(logits, nan=0.0, posinf=0.0, neginf=0.0)
        values = torch.nan_to_num(values, nan=0.0, posinf=0.0, neginf=0.0)
    probs = F.softmax(logits, dim=-1).cpu().numpy()
    vals = values.cpu().numpy()
    return probs, vals


def play_parallel_games(
    board_size: int,
    model: HexNet,
    device: torch.device,
    num_games: int,
    num_sims: int,
    temp_moves: int,
    seed_base: int,
    rand_p1_prob: float = 0.5,
):
    boards = [hex_engine.HexBoard(board_size) for _ in range(num_games)]
    batch_mcts = hex_engine.BatchMCTS(num_games, board_size, 1.5, seed_base)
    trajectories = [[] for _ in range(num_games)]
    active = list(range(num_games))
    dir_alpha = max(0.08, 10.0 / (board_size * board_size))

    # Break P1 dominance: give P1 a random first stone in 50% of games (unrecorded)
    for i in range(num_games):
        if random.random() < rand_p1_prob:
            boards[i].play_action(random.randrange(board_size * board_size))

    max_steps = board_size * board_size + 2
    step = 0
    while active and step < max_steps:
        step += 1
        for i in active:
            batch_mcts.reset(i, boards[i])

        for sim in range(num_sims):
            eval_indices, states_np = batch_mcts.select_leaves(active)
            if eval_indices:
                probs_batch, vals_batch = evaluate_batch(model, states_np, device)
                batch_mcts.expand_batch(
                    eval_indices,
                    probs_batch,
                    vals_batch,
                    add_noise=(sim == 0),
                    alpha=dir_alpha,
                    epsilon=0.25,
                )

        still_active = []
        for i in active:
            pi = np.array(batch_mcts.get_policy(i, 1.0), dtype=np.float32)
            state = boards[i].get_canonical_state()
            trajectories[i].append((state, pi, boards[i].current_player()))

            prev_moves = boards[i].move_count()
            temp = 1.0 if prev_moves < temp_moves else 0.0
            canonical_action = batch_mcts.select_action(i, temp)
            boards[i].play_action(boards[i].canonical_to_real(canonical_action))

            if boards[i].move_count() == prev_moves and not boards[i].is_terminal():
                legal = np.flatnonzero(boards[i].get_legal_moves_canonical())
                if len(legal) > 0:
                    boards[i].play_action(boards[i].canonical_to_real(int(random.choice(legal))))

            if not boards[i].is_terminal():
                still_active.append(i)
        active = still_active

    samples = []
    for i in range(num_games):
        winner = boards[i].winner()
        if winner == 0:
            continue
        for state, pi, player in trajectories[i]:
            z = 1.0 if player == winner else -1.0
            samples.append((state, pi, z))
            samples.append((np.flip(state, axis=(1, 2)).copy(), pi[::-1].copy(), z))

    finished = [b for b in boards if b.winner() != 0]
    p1_win = sum(1 for b in finished if b.winner() == 1) / max(1, len(finished))
    avg_moves = sum(b.move_count() for b in boards) / num_games
    return samples, boards[-1], p1_win, avg_moves


def eval_vs_random_batched(
    board_size: int,
    model: HexNet,
    device: torch.device,
    num_games: int = 20,
    num_sims: int = 40,
):
    model.eval()
    boards = [hex_engine.HexBoard(board_size) for _ in range(num_games)]
    mctss = [hex_engine.MCTS(board_size, 1.5, 10000 + g) for g in range(num_games)]
    bot_players = [1 if g % 2 == 0 else 2 for g in range(num_games)]
    active = list(range(num_games))

    max_steps = board_size * board_size + 2
    step = 0
    while active and step < max_steps:
        step += 1
        bot_turn = [i for i in active if boards[i].current_player() == bot_players[i]]
        rand_turn = [i for i in active if boards[i].current_player() != bot_players[i]]

        for i in rand_turn:
            legal = np.flatnonzero(boards[i].get_legal_moves_canonical())
            if len(legal) > 0:
                action = int(random.choice(legal))
                boards[i].play_action(boards[i].canonical_to_real(action))

        if bot_turn:
            for i in bot_turn:
                mctss[i].reset(boards[i])

            for _ in range(num_sims):
                eval_indices = []
                eval_states = []
                for i in bot_turn:
                    if mctss[i].select_leaf():
                        eval_indices.append(i)
                        eval_states.append(mctss[i].get_pending_state())
                if eval_states:
                    probs_batch, vals_batch = evaluate_batch(model, np.stack(eval_states), device)
                    for idx, probs, val in zip(eval_indices, probs_batch, vals_batch):
                        mctss[idx].expand_and_backprop(probs, float(val))

            for i in bot_turn:
                prev_moves = boards[i].move_count()
                action = mctss[i].select_action(0.0)
                boards[i].play_action(boards[i].canonical_to_real(action))
                if boards[i].move_count() == prev_moves and not boards[i].is_terminal():
                    legal = np.flatnonzero(boards[i].get_legal_moves_canonical())
                    if len(legal) > 0:
                        boards[i].play_action(boards[i].canonical_to_real(int(random.choice(legal))))

        active = [i for i in active if not boards[i].is_terminal()]

    wins = sum(1 for i in range(num_games) if boards[i].winner() == bot_players[i])
    return wins / num_games


def train_epoch(model, optimizer, buffer, batch_size, steps, device):
    model.train()
    total_p_loss = 0.0
    total_kl = 0.0
    total_v_loss = 0.0

    for _ in range(steps):
        batch = random.sample(buffer, min(batch_size, len(buffer)))
        states = torch.from_numpy(np.stack([b[0] for b in batch])).to(device)
        target_pis = torch.from_numpy(np.stack([b[1] for b in batch])).to(device)
        target_vs = torch.tensor([b[2] for b in batch], dtype=torch.float32, device=device).unsqueeze(1)

        logits, values = model(states)
        log_probs = F.log_softmax(logits, dim=-1)
        p_loss = -(target_pis * log_probs).sum(dim=-1).mean()
        pi_ent = -(target_pis * torch.log(target_pis.clamp_min(1e-8))).sum(dim=-1).mean()
        v_loss = F.mse_loss(values, target_vs)
        loss = p_loss + v_loss

        optimizer.zero_grad()
        loss.backward()
        if torch.isfinite(loss):
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()

        total_p_loss += p_loss.item()
        total_kl += (p_loss - pi_ent).item()
        total_v_loss += v_loss.item()

    return total_p_loss / steps, total_kl / steps, total_v_loss / steps


def main():
    parser = argparse.ArgumentParser(description="Train hex-zero via batched AlphaZero self-play")
    parser.add_argument("--size", type=int, default=7, help="Hex board size (e.g. 5, 7, 11)")
    parser.add_argument("--iters", type=int, default=40, help="Total training iterations")
    parser.add_argument("--games", type=int, default=64, help="Parallel self-play games per iteration")
    parser.add_argument("--sims", type=int, default=100, help="MCTS simulations per move")
    parser.add_argument("--blocks", type=int, default=4, help="ResNet blocks")
    parser.add_argument("--channels", type=int, default=64, help="ResNet channels")
    parser.add_argument("--batch-size", type=int, default=128)
    parser.add_argument("--buffer-size", type=int, default=60000)
    parser.add_argument("--lr", type=float, default=1e-3)
    parser.add_argument("--save-dir", type=str, default="checkpoints")
    parser.add_argument("--resume", type=str, default=None, help="Path to .pt checkpoint to resume from")
    parser.add_argument("--temp-moves", type=int, default=8, help="Stochastic opening moves before greedy play")
    parser.add_argument("--rand-p1-prob", type=float, default=0.5, help="Probability of a random unrecorded P1 opening")
    args = parser.parse_args()

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    if device.type == "cuda":
        torch.backends.cudnn.benchmark = True

    start_iter = 1
    if args.resume:
        ckpt = torch.load(args.resume, map_location=device, weights_only=True)
        args.size = ckpt["board_size"]
        args.blocks = ckpt["blocks"]
        args.channels = ckpt["channels"]
        start_iter = ckpt.get("iter", 0) + 1
        model = HexNet(args.size, args.blocks, args.channels).to(device)
        model.load_state_dict(ckpt["model_state"])
        optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
        if "optimizer_state" in ckpt:
            optimizer.load_state_dict(ckpt["optimizer_state"])
            for g in optimizer.param_groups:
                g["lr"] = args.lr
        print(f"Resumed {args.resume} at iter {start_iter} ({args.size}x{args.size}) on {device}", flush=True)
    else:
        model = HexNet(args.size, args.blocks, args.channels).to(device)
        optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
        print(f"Training hex-zero ({args.size}x{args.size}, {args.blocks}b/{args.channels}c) on {device}", flush=True)

    replay_buffer = deque(maxlen=args.buffer_size)
    os.makedirs(args.save_dir, exist_ok=True)
    temp_moves = args.temp_moves

    for it in range(start_iter, args.iters + 1):
        t0 = time.time()
        model.eval()

        samples, last_board, p1_win, avg_moves = play_parallel_games(
            args.size, model, device, args.games, args.sims, temp_moves, seed_base=it * 10000, rand_p1_prob=args.rand_p1_prob
        )
        replay_buffer.extend(samples)

        train_steps = max(20, len(samples) // args.batch_size * 4)
        p_loss, kl_loss, v_loss = train_epoch(
            model, optimizer, replay_buffer, args.batch_size, train_steps, device
        )
        win_rate = eval_vs_random_batched(
            args.size, model, device, num_games=20, num_sims=max(30, args.sims // 2)
        )
        dt = time.time() - t0

        print(
            f"\n[Iter {it:03d}/{args.iters}] "
            f"p_loss={p_loss:.3f} | kl={kl_loss:.3f} | v_loss={v_loss:.3f} | "
            f"vs_random={win_rate * 100:5.1f}% | p1={p1_win * 100:4.1f}% | moves={avg_moves:4.1f} | "
            f"buf={len(replay_buffer)} | {dt:.1f}s",
            flush=True,
        )
        print(render_board(last_board), flush=True)

        ckpt_data = {
            "iter": it,
            "board_size": args.size,
            "blocks": args.blocks,
            "channels": args.channels,
            "model_state": model.state_dict(),
            "optimizer_state": optimizer.state_dict(),
        }
        torch.save(ckpt_data, os.path.join(args.save_dir, f"hex_{args.size}x{args.size}_latest.pt"))
        if it % 10 == 0:
            torch.save(ckpt_data, os.path.join(args.save_dir, f"hex_{args.size}x{args.size}_iter{it:03d}.pt"))


if __name__ == "__main__":
    main()