import * as ort from 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.min.mjs';
import createHexModule from './hex_engine.js';

let BOARD_SIZE = 5;

ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
ort.env.wasm.numThreads = 1;

let Module = null;
let session = null;
let board = null;
let mcts = null;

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
        ...extra,
    });
}

async function runBotMove(sims) {
    const t0 = performance.now();
    mcts.reset(board);
    let rootValue = null;

    for (let i = 0; i < sims; i++) {
        if (mcts.select_leaf()) {
            const stateArr = mcts.get_pending_state();
            const tensor = new ort.Tensor('float32', stateArr, [1, 2, BOARD_SIZE, BOARD_SIZE]);
            const results = await session.run({ board: tensor });
            const policy = results.policy.data;
            const value = results.value.data[0];
            if (i === 0) rootValue = value;
            mcts.expand_and_backprop(policy, value);
        }
    }

    const canonicalAction = mcts.select_action(0.0);
    const realAction = board.canonical_to_real(canonicalAction);
    board.play_action(realAction);

    const elapsedMs = Math.round(performance.now() - t0);
    broadcastState({
        lastMove: [Math.floor(realAction / BOARD_SIZE), realAction % BOARD_SIZE],
        botStats: { elapsedMs, rootValue },
    });
}

self.onmessage = async (e) => {
    const msg = e.data;

    if (msg.type === 'init') {
        try {
            let modelUrl = './model.onnx';
            try {
                const metaRes = await fetch(`./model_meta.json?t=${Date.now()}`, { cache: 'no-store' });
                if (metaRes.ok) {
                    const meta = await metaRes.json();
                    if (meta.board_size) BOARD_SIZE = meta.board_size;
                    modelUrl = `./model.onnx?v=${BOARD_SIZE}-${meta.iter ?? 0}`;
                }
            } catch (_) {}

            Module = await createHexModule();
            session = await ort.InferenceSession.create(modelUrl, {
                executionProviders: ['wasm'],
            });
            board = new Module.HexBoard(BOARD_SIZE);
            mcts = new Module.MCTS(BOARD_SIZE, 1.5, Date.now() >>> 0);
            self.postMessage({ type: 'ready', size: BOARD_SIZE });
            broadcastState();
        } catch (err) {
            self.postMessage({ type: 'error', message: String(err) });
        }
        return;
    }

    if (msg.type === 'newGame') {
        if (board) board.delete();
        if (mcts) mcts.delete();
        board = new Module.HexBoard(BOARD_SIZE);
        mcts = new Module.MCTS(BOARD_SIZE, 1.5, Date.now() >>> 0);
        broadcastState({ lastMove: null, botStats: null });

        if (msg.humanPlayer === 2) {
            await runBotMove(msg.sims);
        }
        return;
    }

    if (msg.type === 'humanMove') {
        if (board.is_terminal()) return;
        const ok = board.play_move(msg.r, msg.c);
        if (!ok) return;

        broadcastState({ lastMove: [msg.r, msg.c] });
        if (!board.is_terminal()) {
            await runBotMove(msg.sims);
        }
    }
};