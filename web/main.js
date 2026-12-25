const statusEl = document.getElementById('status');
const container = document.getElementById('board-container');
const sideSelect = document.getElementById('side-select');
const clockSelect = document.getElementById('clock-select');
const simsRange = document.getElementById('sims-range');
const simsVal = document.getElementById('sims-val');
const newGameBtn = document.getElementById('new-game-btn');

const botBar = document.getElementById('bot-bar');
const humanBar = document.getElementById('human-bar');
const botBadge = document.getElementById('bot-badge');
const humanBadge = document.getElementById('human-badge');
const botSub = document.getElementById('bot-sub');
const humanSub = document.getElementById('human-sub');
const botClockEl = document.getElementById('bot-clock');
const humanClockEl = document.getElementById('human-clock');

const worker = new Worker('./worker.js', { type: 'module' });

const HEX_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, 1], [1, -1]];

let boardSize = 5;
let humanPlayer = 1;
let busy = true;
let gameOver = false;
let cellEls = [];
let prevCells = [];

// Fischer clock state (milliseconds)
let clockEnabled = true;
let baseMs = 120_000;
let incMs = 2_000;
let clocks = { 1: 120_000, 2: 120_000 };
let activePlayer = 1;
let clockRunning = false;
let lastTickMs = 0;
let clockTimer = null;

simsRange.addEventListener('input', () => {
    simsVal.textContent = simsRange.value;
});

function formatTime(ms) {
    if (!clockEnabled) return '∞';
    const clamped = Math.max(0, ms);
    const totalSec = Math.ceil(clamped / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    if (clamped > 0 && clamped < 10_000) {
        return `0:${(clamped / 1000).toFixed(1)}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function updatePlayerBars() {
    const botPlayer = humanPlayer === 1 ? 2 : 1;
    humanBadge.className = `hex-badge p${humanPlayer}`;
    botBadge.className = `hex-badge p${botPlayer}`;
    humanSub.textContent = humanPlayer === 1 ? 'Top ↔ Bottom' : 'Left ↔ Right';

    humanBar.classList.remove('active-p1', 'active-p2');
    botBar.classList.remove('active-p1', 'active-p2');
    humanClockEl.classList.remove('ticking-p1', 'ticking-p2', 'low');
    botClockEl.classList.remove('ticking-p1', 'ticking-p2', 'low');

    humanClockEl.textContent = formatTime(clocks[humanPlayer]);
    botClockEl.textContent = formatTime(clocks[botPlayer]);

    if (!gameOver) {
        if (activePlayer === humanPlayer) {
            humanBar.classList.add(`active-p${humanPlayer}`);
            if (clockEnabled && clockRunning) {
                humanClockEl.classList.add(`ticking-p${humanPlayer}`);
                if (clocks[humanPlayer] < 15_000) humanClockEl.classList.add('low');
            }
        } else {
            botBar.classList.add(`active-p${botPlayer}`);
            if (clockEnabled && clockRunning) {
                botClockEl.classList.add(`ticking-p${botPlayer}`);
                if (clocks[botPlayer] < 15_000) botClockEl.classList.add('low');
            }
        }
    }
}

function stopClock() {
    clockRunning = false;
    if (clockTimer) {
        clearInterval(clockTimer);
        clockTimer = null;
    }
    updatePlayerBars();
}

function startClock() {
    if (!clockEnabled || clockRunning || gameOver) return;
    clockRunning = true;
    lastTickMs = performance.now();
    clockTimer = setInterval(() => {
        if (!clockRunning || gameOver) return;
        const now = performance.now();
        clocks[activePlayer] -= (now - lastTickMs);
        lastTickMs = now;

        if (clocks[activePlayer] <= 0) {
            clocks[activePlayer] = 0;
            gameOver = true;
            busy = false;
            stopClock();
            const youWon = activePlayer !== humanPlayer;
            statusEl.textContent = youWon
                ? "Time's up — You win!"
                : "Time's up — hex-zero wins!";
            return;
        }
        updatePlayerBars();
    }, 100);
    updatePlayerBars();
}

function resetClocks() {
    stopClock();
    const [bSec, iSec] = clockSelect.value.split(',').map(Number);
    clockEnabled = bSec > 0;
    baseMs = bSec * 1000;
    incMs = iSec * 1000;
    clocks = { 1: baseMs, 2: baseMs };
    activePlayer = 1;
    updatePlayerBars();
}

function findWinningPath(cells, n, winner) {
    const queue = [];
    const parent = new Map();
    const visited = new Set();

    for (let i = 0; i < n; i++) {
        const r = winner === 1 ? 0 : i;
        const c = winner === 1 ? i : 0;
        const idx = r * n + c;
        if (cells[idx] === winner) {
            queue.push(idx);
            visited.add(idx);
            parent.set(idx, -1);
        }
    }

    let endIdx = -1;
    let head = 0;
    while (head < queue.length) {
        const curr = queue[head++];
        const r = Math.floor(curr / n);
        const c = curr % n;

        if ((winner === 1 && r === n - 1) || (winner === 2 && c === n - 1)) {
            endIdx = curr;
            break;
        }

        for (const [dr, dc] of HEX_DIRS) {
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < n && nc >= 0 && nc < n) {
                const nidx = nr * n + nc;
                if (cells[nidx] === winner && !visited.has(nidx)) {
                    visited.add(nidx);
                    parent.set(nidx, curr);
                    queue.push(nidx);
                }
            }
        }
    }

    const path = new Set();
    let curr = endIdx;
    while (curr !== -1 && curr !== undefined) {
        path.add(curr);
        curr = parent.get(curr);
    }
    return path;
}

function hexVertices(cx, cy, r) {
    const pts = [];
    for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i;
        pts.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
    }
    return pts;
}

function buildBoardSVG(n) {
    const R = 26;
    const H = Math.sqrt(3) * R;
    const pad = R * 1.1;

    const width = pad * 2 + 1.5 * R * (n - 1) + 2 * R;
    const height = pad * 2 + H * (n - 1 + 0.5 * (n - 1)) + H;

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width.toFixed(1)} ${height.toFixed(1)}`);

    const cellsGroup = document.createElementNS(svgNS, 'g');
    const bordersGroup = document.createElementNS(svgNS, 'g');
    bordersGroup.setAttribute('fill', 'none');
    bordersGroup.setAttribute('stroke-width', '4.2');
    bordersGroup.setAttribute('stroke-linecap', 'round');
    bordersGroup.setAttribute('stroke-linejoin', 'round');

    cellEls = new Array(n * n);
    prevCells = new Array(n * n).fill(0);

    const addBorderPath = (points, color) => {
        const poly = document.createElementNS(svgNS, 'polyline');
        poly.setAttribute('points', points.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '));
        poly.setAttribute('stroke', color);
        bordersGroup.appendChild(poly);
    };

    for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
            const cx = pad + R + 1.5 * R * c;
            const cy = pad + H * 0.5 + H * (r + 0.5 * c);
            const v = hexVertices(cx, cy, R - 0.9);

            const poly = document.createElementNS(svgNS, 'polygon');
            poly.setAttribute('points', v.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '));
            poly.setAttribute('class', 'hex-cell');
            poly.addEventListener('click', () => onCellClick(r, c));
            cellsGroup.appendChild(poly);
            cellEls[r * n + c] = poly;

            const vb = hexVertices(cx, cy, R);
            if (r === 0) {
                addBorderPath(c < n - 1 ? [vb[4], vb[5], vb[0]] : [vb[4], vb[5]], '#a3e635');
            }
            if (r === n - 1) {
                addBorderPath(c > 0 ? [vb[1], vb[2], vb[3]] : [vb[1], vb[2]], '#a3e635');
            }
            if (c === 0) {
                addBorderPath([vb[2], vb[3], vb[4]], '#9f3e4e');
            }
            if (c === n - 1) {
                addBorderPath([vb[5], vb[0], vb[1]], '#9f3e4e');
            }
        }
    }

    svg.appendChild(cellsGroup);
    svg.appendChild(bordersGroup);
    container.innerHTML = '';
    container.appendChild(svg);
}

function onCellClick(r, c) {
    if (busy || gameOver) return;
    const idx = r * boardSize + c;
    if (prevCells[idx] !== 0) return;

    if (clockEnabled) {
        if (!clockRunning) startClock();
        else clocks[humanPlayer] = Math.min(baseMs, clocks[humanPlayer] + incMs);
    }

    busy = true;
    activePlayer = humanPlayer === 1 ? 2 : 1;
    lastTickMs = performance.now();
    updatePlayerBars();
    statusEl.textContent = 'hex-zero is thinking...';
    worker.postMessage({ type: 'humanMove', r, c, sims: Number(simsRange.value) });
}

function startNewGame() {
    humanPlayer = Number(sideSelect.value);
    gameOver = false;
    prevCells = new Array(boardSize * boardSize).fill(0);
    resetClocks();

    busy = humanPlayer === 2;
    if (busy && clockEnabled) startClock();
    statusEl.textContent = busy ? 'hex-zero is thinking...' : 'Your turn!';
    const botDir = humanPlayer === 1 ? 'Left ↔ Right' : 'Top ↔ Bottom';
    botSub.textContent = `${boardSize}×${boardSize} · ${botDir}`;
    worker.postMessage({ type: 'newGame', humanPlayer, sims: Number(simsRange.value) });
}

newGameBtn.addEventListener('click', startNewGame);
sideSelect.addEventListener('change', startNewGame);
clockSelect.addEventListener('change', startNewGame);

worker.onmessage = (e) => {
    const msg = e.data;

    if (msg.type === 'error') {
        statusEl.textContent = `Error: ${msg.message}`;
        return;
    }

    if (msg.type === 'ready') {
        boardSize = msg.size;
        buildBoardSVG(boardSize);
        resetClocks();
        busy = false;
        const botDir = humanPlayer === 1 ? 'Left ↔ Right' : 'Top ↔ Bottom';
        botSub.textContent = `${boardSize}×${boardSize} · ${botDir}`;
        statusEl.textContent = 'Your turn! Tap any hex to start the clock.';
        return;
    }

    if (msg.type === 'state') {
        if (gameOver && msg.lastMove) return; // Ignore late move after flag

        const botPlayer = humanPlayer === 1 ? 2 : 1;
        if (msg.botStats && clockEnabled && clockRunning && msg.winner === 0) {
            clocks[botPlayer] = Math.min(baseMs, clocks[botPlayer] + incMs);
        }

        for (let i = 0; i < msg.cells.length; i++) {
            const el = cellEls[i];
            if (!el) continue;
            const val = msg.cells[i];
            const justPlaced = prevCells[i] === 0 && val !== 0;

            el.classList.remove('p1', 'p2', 'last', 'dim', 'win-path', 'pop');
            if (val === 1) el.classList.add('p1');
            else if (val === 2) el.classList.add('p2');
            if (justPlaced) {
                void el.offsetWidth; // Force reflow to restart pop animation
                el.classList.add('pop');
            }
            prevCells[i] = val;
        }

        if (msg.lastMove) {
            const [lr, lc] = msg.lastMove;
            cellEls[lr * boardSize + lc]?.classList.add('last');
        }

        activePlayer = msg.currentPlayer;

        if (msg.winner !== 0) {
            gameOver = true;
            busy = false;
            stopClock();

            const winPath = findWinningPath(msg.cells, boardSize, msg.winner);
            for (let i = 0; i < msg.cells.length; i++) {
                if (winPath.has(i)) {
                    cellEls[i].classList.remove('last');
                    cellEls[i].classList.add('win-path');
                } else if (msg.cells[i] !== 0) {
                    cellEls[i].classList.add('dim');
                }
            }

            const youWon = msg.winner === humanPlayer;
            statusEl.textContent = youWon ? 'You win!' : 'hex-zero wins!';
            return;
        }

        if (msg.currentPlayer === humanPlayer) {
            busy = false;
            lastTickMs = performance.now();
            if (msg.botStats) {
                const winPct = Math.round(((1 - msg.botStats.rootValue) / 2) * 100);
                botSub.textContent = `${msg.botStats.elapsedMs}ms · Your eval: ${winPct}%`;
            }
            statusEl.textContent = 'Your turn!';
        } else {
            busy = true;
            statusEl.textContent = 'hex-zero is thinking...';
        }
        updatePlayerBars();
    }
};

worker.postMessage({ type: 'init' });