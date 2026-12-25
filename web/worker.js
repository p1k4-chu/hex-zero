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

    // 11x11 Pie Rule: if P1's opening gives P2 a losing eval, bot swaps colors
    if (allowSwap && BOARD_SIZE === 11 && board.move_count() === 1 && postSearchValue < -0.05) {
        self.postMessage({
            type: 'botSwapped',
            botStats: { elapsedMs: inferMs, rootValue: -postSearchValue },
        });
        return;
    }

    const realAction = board.canonical_to_real(canonicalAction);
    board.play_action(realAction);

    broadcastState({
        lastMove: [Math.floor(realAction / BOARD_SIZE), realAction % BOARD_SIZE],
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
            self.postMessage({ type: 'ready', size: BOARD_SIZE, autoStart: !!msg.autoStart });
            broadcastState({ lastMove: null, botStats: null });
            if (msg.autoStart && msg.humanPlayer === 2) {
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
        broadcastState({ lastMove: null, botStats: null });

        if (msg.humanPlayer === 2) {
            await runBotMove(msg.sims || 120, false, msg.minDelayMs || 0);
        }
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