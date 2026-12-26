import * as ort from 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.wasm.min.mjs';
import createHexModule from './hex_engine.js';

ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
ort.env.wasm.numThreads = 1;
const CACHE_BUCKET = Math.floor(Date.now() / (3 * 24 * 60 * 60 * 1000));

let BOARD_SIZE = 9;
let Module = null;
let sessions = {};
let session = null;
let board = null;
let mcts = null;
let searchToken = 0;

function readCells() {
    const cells = [];
    for (let r = 0; r < BOARD_SIZE; r++) {
        for (let c = 0; c < BOARD_SIZE; c++) {
            cells.push(board.cell(r, c));
        }
    }
    return cells;
}

function broadcastState(extra = {}) {
    self.postMessage({
        type: 'state',
        size: BOARD_SIZE,
        cells: readCells(),
        currentPlayer: board.current_player(),
        winner: board.winner(),
        moveCount: board.move_count(),
        ...extra,
    });
}

function extractTopCandidates(policyArr, topK = 5) {
    if (!policyArr) return [];
    const cells = readCells();
    const items = [];
    let total = 0;

    for (let a = 0; a < policyArr.length; a++) {
        const real = board.canonical_to_real(a);
        if (cells[real] === 0 && policyArr[a] > 0) {
            total += policyArr[a];
            items.push({ real, prob: policyArr[a] });
        }
    }
    if (total <= 0) return [];
    items.sort((x, y) => y.prob - x.prob);
    return items.slice(0, topK).map((it) => ({
        r: Math.floor(it.real / BOARD_SIZE),
        c: it.real % BOARD_SIZE,
        idx: it.real,
        prob: it.prob / total,
    }));
}

async function loadBoardSize(size) {
    const modelUrl = `./models/hex_${size}x${size}.onnx?v=${CACHE_BUCKET}`;

    const [mod, sess] = await Promise.all([
        Module ? Promise.resolve(Module) : createHexModule(),
        sessions[size]
            ? Promise.resolve(sessions[size])
            : ort.InferenceSession.create(modelUrl, { executionProviders: ['wasm'] }),
    ]);

    Module = mod;
    sessions[size] = sess;
    BOARD_SIZE = size;
    session = sess;

    if (board) board.delete();
    if (mcts) mcts.delete();
    board = new Module.HexBoard(BOARD_SIZE);
    mcts = new Module.MCTS(BOARD_SIZE, 1.5, Date.now() >>> 0);
}

async function runBotMove(sims, allowSwap = false, minDelayMs = 0) {
    const myToken = ++searchToken;
    const t0 = performance.now();
    mcts.reset(board);

    for (let i = 0; i < sims; i++) {
        if (myToken !== searchToken) return;
        if (mcts.select_leaf()) {
            const stateArr = mcts.get_pending_state();
            const tensor = new ort.Tensor('float32', stateArr, [1, 2, BOARD_SIZE, BOARD_SIZE]);
            const results = await session.run({ board: tensor });
            if (myToken !== searchToken) return;
            mcts.expand_and_backprop(results.policy.data, results.value.data[0]);
        }
    }

    const canonicalAction = mcts.select_action(0.0);
    const postSearchValue = mcts.get_action_value(canonicalAction);
    const inferMs = Math.round(performance.now() - t0);

    const remainingDelay = Math.max(0, minDelayMs - inferMs);
    if (remainingDelay > 0) {
        await new Promise((resolve) => setTimeout(resolve, remainingDelay));
    }
    if (myToken !== searchToken) return;

    if (allowSwap && BOARD_SIZE === 11 && board.move_count() === 1 && postSearchValue < -0.05) {
        self.postMessage({
            type: 'botSwapped',
            botStats: { elapsedMs: inferMs, rootValue: -postSearchValue },
        });
        return;
    }

    const actingPlayer = board.current_player();
    const realAction = board.canonical_to_real(canonicalAction);
    board.play_action(realAction);

    broadcastState({
        lastMove: [Math.floor(realAction / BOARD_SIZE), realAction % BOARD_SIZE],
        actingPlayer,
        botStats: { elapsedMs: inferMs, rootValue: postSearchValue },
    });
}

async function runSpectatorMove(sims, delayMs = 1200, openingMode = 'varied') {
    if (!board || board.is_terminal()) return;
    const myToken = ++searchToken;
    const actingPlayer = board.current_player();

    // Optional Random P1 opening (mirrors Kaggle uncollapse training)
    if (openingMode === 'random_p1' && board.move_count() === 0) {
        const realAction = Math.floor(Math.random() * BOARD_SIZE * BOARD_SIZE);
        if (delayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, Math.min(delayMs, 500)));
        }
        if (myToken !== searchToken) return;
        board.play_action(realAction);
        broadcastState({
            lastMove: [Math.floor(realAction / BOARD_SIZE), realAction % BOARD_SIZE],
            actingPlayer,
            spectator: true,
            botStats: { elapsedMs: 0, rootValue: 0, isRandomOpening: true },
        });
        return;
    }

    const t0 = performance.now();
    mcts.reset(board);
    let rootPrior = null;

    for (let i = 0; i < sims; i++) {
        if (myToken !== searchToken) return;
        if (mcts.select_leaf()) {
            const stateArr = mcts.get_pending_state();
            const tensor = new ort.Tensor('float32', stateArr, [1, 2, BOARD_SIZE, BOARD_SIZE]);
            const results = await session.run({ board: tensor });
            if (myToken !== searchToken) return;
            if (i === 0) rootPrior = Float32Array.from(results.policy.data);
            mcts.expand_and_backprop(results.policy.data, results.value.data[0]);
        }
    }

    const temp = (openingMode === 'varied' && board.move_count() < 4) ? 1.0 : 0.0;
    const canonicalAction = mcts.select_action(temp);
    const postSearchValue = mcts.get_action_value(canonicalAction);
    const inferMs = Math.round(performance.now() - t0);

    // Prefer MCTS visit policy if exposed by WASM; fall back to root NN prior
    const dist = typeof mcts.get_policy === 'function' ? mcts.get_policy(1.0) : rootPrior;
    const candidates = extractTopCandidates(dist, 5);

    const realAction = board.canonical_to_real(canonicalAction);

    // Emit live thinking preview BEFORE waiting for the visual delay
    self.postMessage({
        type: 'spectatorPreview',
        actingPlayer,
        candidates,
        chosenIdx: realAction,
        botStats: { elapsedMs: inferMs, rootValue: postSearchValue },
    });

    const remainingDelay = Math.max(120, delayMs - inferMs);
    await new Promise((resolve) => setTimeout(resolve, remainingDelay));
    if (myToken !== searchToken) return;

    board.play_action(realAction);

    broadcastState({
        lastMove: [Math.floor(realAction / BOARD_SIZE), realAction % BOARD_SIZE],
        actingPlayer,
        spectator: true,
        candidates,
        botStats: { elapsedMs: inferMs, rootValue: postSearchValue },
    });
}

self.onmessage = async (e) => {
    const msg = e.data;

    if (msg.type === 'cancel') {
        searchToken++;
        return;
    }

    if (msg.type === 'init' || msg.type === 'loadSize') {
        searchToken++;
        const targetSize = msg.size || 9;
        try {
            await loadBoardSize(targetSize);
            self.postMessage({
                type: 'ready',
                size: BOARD_SIZE,
                autoStart: !!msg.autoStart,
                spectator: !!msg.spectator,
            });
            broadcastState({ lastMove: null, botStats: null, spectator: !!msg.spectator });
            if (msg.autoStart && !msg.spectator && msg.humanPlayer === 2) {
                await runBotMove(msg.sims || 120, false, msg.minDelayMs || 0);
            }
        } catch (err) {
            self.postMessage({
                type: 'error',
                message: `Could not load ${targetSize}×${targetSize} model (web/models/hex_${targetSize}x${targetSize}.onnx missing?)`,
            });
        }
        return;
    }

    if (msg.type === 'newGame') {
        searchToken++;
        if (board) board.delete();
        if (mcts) mcts.delete();
        board = new Module.HexBoard(BOARD_SIZE);
        mcts = new Module.MCTS(BOARD_SIZE, 1.5, Date.now() >>> 0);
        broadcastState({ lastMove: null, botStats: null, spectator: !!msg.spectator });

        if (!msg.spectator && msg.humanPlayer === 2) {
            await runBotMove(msg.sims || 120, false, msg.minDelayMs || 0);
        }
        return;
    }

    if (msg.type === 'spectatorStep') {
        await runSpectatorMove(msg.sims || 120, msg.delayMs ?? 1200, msg.openingMode || 'varied');
        return;
    }

    if (msg.type === 'humanSwap') {
        if (BOARD_SIZE === 11 && board.move_count() === 1) {
            await runBotMove(msg.sims || 120, false, msg.minDelayMs || 0);
        }
        return;
    }

    if (msg.type === 'humanMove') {
        if (board.is_terminal()) return;
        const ok = board.play_move(msg.r, msg.c);
        if (!ok) return;

        broadcastState({ lastMove: [msg.r, msg.c] });
        if (!board.is_terminal()) {
            const allowSwap = BOARD_SIZE === 11 && board.move_count() === 1;
            await runBotMove(msg.sims || 120, allowSwap, msg.minDelayMs || 0);
        }
    }
};