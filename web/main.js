const statusEl = document.getElementById('status');
const container = document.getElementById('board-container');
const sideSelect = document.getElementById('side-select');
const simsRange = document.getElementById('sims-range');
const simsVal = document.getElementById('sims-val');
const newGameBtn = document.getElementById('new-game-btn');

const worker = new Worker('./worker.js', { type: 'module' });

let boardSize = 5;
let humanPlayer = 1;
let busy = true;
let gameOver = false;
let cellEls = [];

simsRange.addEventListener('input', () => {
    simsVal.textContent = simsRange.value;
});

function hexVertices(cx, cy, r) {
    const pts = [];
    for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i;
        pts.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
    }
    return pts;
}

function buildBoardSVG(n) {
    const R = 28;
    const H = Math.sqrt(3) * R;
    const pad = R * 1.4;

    const width = pad * 2 + 1.5 * R * (n - 1) + 2 * R;
    const height = pad * 2 + H * (n - 1 + 0.5 * (n - 1)) + H;

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width.toFixed(1)} ${height.toFixed(1)}`);

    const cellsGroup = document.createElementNS(svgNS, 'g');
    const bordersGroup = document.createElementNS(svgNS, 'g');
    bordersGroup.setAttribute('fill', 'none');
    bordersGroup.setAttribute('stroke-width', '4.5');
    bordersGroup.setAttribute('stroke-linecap', 'round');
    bordersGroup.setAttribute('stroke-linejoin', 'round');

    cellEls = new Array(n * n);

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
            const v = hexVertices(cx, cy, R - 0.8);

            const poly = document.createElementNS(svgNS, 'polygon');
            poly.setAttribute('points', v.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '));
            poly.setAttribute('class', 'hex-cell');
            poly.addEventListener('click', () => onCellClick(r, c));
            cellsGroup.appendChild(poly);
            cellEls[r * n + c] = poly;

            // Colored outer edges matching the Hex board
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
    if (cellEls[r * boardSize + c].classList.contains('p1') ||
        cellEls[r * boardSize + c].classList.contains('p2')) return;

    busy = true;
    statusEl.textContent = 'Bot is thinking...';
    worker.postMessage({ type: 'humanMove', r, c, sims: Number(simsRange.value) });
}

function startNewGame() {
    humanPlayer = Number(sideSelect.value);
    gameOver = false;
    busy = humanPlayer === 2;
    statusEl.textContent = busy ? 'Bot is thinking...' : 'Your turn!';
    worker.postMessage({ type: 'newGame', humanPlayer, sims: Number(simsRange.value) });
}

newGameBtn.addEventListener('click', startNewGame);
sideSelect.addEventListener('change', startNewGame);

worker.onmessage = (e) => {
    const msg = e.data;

    if (msg.type === 'error') {
        statusEl.textContent = `Error: ${msg.message}`;
        return;
    }

    if (msg.type === 'ready') {
        boardSize = msg.size;
        buildBoardSVG(boardSize);
        busy = false;
        statusEl.textContent = 'Your turn! Connect Green Top to Bottom.';
        return;
    }

    if (msg.type === 'state') {
        for (let i = 0; i < msg.cells.length; i++) {
            const el = cellEls[i];
            if (!el) continue;
            el.classList.remove('p1', 'p2', 'last');
            if (msg.cells[i] === 1) el.classList.add('p1');
            else if (msg.cells[i] === 2) el.classList.add('p2');
        }
        if (msg.lastMove) {
            const [lr, lc] = msg.lastMove;
            cellEls[lr * boardSize + lc]?.classList.add('last');
        }

        if (msg.winner !== 0) {
            gameOver = true;
            busy = false;
            const youWon = msg.winner === humanPlayer;
            statusEl.textContent = youWon ? 'You win!' : 'hex-zero wins!';
            return;
        }

        if (msg.currentPlayer === humanPlayer) {
            busy = false;
            let extra = '';
            if (msg.botStats) {
                const winPct = Math.round(((1 - msg.botStats.rootValue) / 2) * 100);
                extra = ` (bot: ${msg.botStats.elapsedMs}ms | your eval: ${winPct}%)`;
            }
            statusEl.textContent = `Your turn!${extra}`;
        } else {
            busy = true;
            statusEl.textContent = 'Bot is thinking...';
        }
    }
};

worker.postMessage({ type: 'init' });