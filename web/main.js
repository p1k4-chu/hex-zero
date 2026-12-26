/* ================= DOM REFS ================= */
const homeScreen = document.getElementById('home-screen');
const homeBgSvg = document.getElementById('home-bg-svg');
const homeSizeGroup = document.getElementById('home-size-group');
const homeDiffGroup = document.getElementById('home-diff-group');
const playCtaBtn = document.getElementById('play-cta-btn');

const homeBtn = document.getElementById('home-btn');
const soundBtn = document.getElementById('sound-btn');
const soundIconOn = document.getElementById('sound-icon-on');
const soundIconOff = document.getElementById('sound-icon-off');
const quickNewBtn = document.getElementById('quick-new-btn');
const settingsBtn = document.getElementById('settings-btn');

const statusEl = document.getElementById('status');
const toastEl = document.getElementById('toast');
const container = document.getElementById('board-container');
const rematchBtn = document.getElementById('rematch-btn');

const victoryOverlay = document.getElementById('victory-overlay');
const victoryCard = document.getElementById('victory-card');
const victoryTitle = document.getElementById('victory-title');
const victorySub = document.getElementById('victory-sub');
const victoryPlayBtn = document.getElementById('victory-play-btn');
const victoryViewBtn = document.getElementById('victory-view-btn');

const botBar = document.getElementById('bot-bar');
const humanBar = document.getElementById('human-bar');
const botNameEl = document.getElementById('bot-name');
const humanNameEl = document.getElementById('human-name');
const botBadge = document.getElementById('bot-badge');
const humanBadge = document.getElementById('human-badge');
const botSub = document.getElementById('bot-sub');
const humanSub = document.getElementById('human-sub');
const botClockEl = document.getElementById('bot-clock');
const humanClockEl = document.getElementById('human-clock');
const botClockText = document.getElementById('bot-clock-text');
const humanClockText = document.getElementById('human-clock-text');

const evalBarWrap = document.getElementById('eval-bar-wrap');
const evalFill = document.getElementById('eval-fill');
const evalP1Pct = document.getElementById('eval-p1-pct');
const evalP2Pct = document.getElementById('eval-p2-pct');

const spectatorBar = document.getElementById('spectator-bar');
const specPlayBtn = document.getElementById('spec-play-btn');
const specStepBtn = document.getElementById('spec-step-btn');
const specSpeedBtn = document.getElementById('spec-speed-btn');
const specExitBtn = document.getElementById('spec-exit-btn');

const settingsModal = document.getElementById('settings-modal');
const closeSettingsBtn = document.getElementById('close-settings-btn');
const applySettingsBtn = document.getElementById('apply-settings-btn');
const sizeGroup = document.getElementById('size-group');
const diffGroup = document.getElementById('diff-group');
const clockGroup = document.getElementById('clock-group');
const colorGroup = document.getElementById('color-group');
const customSimsToggle = document.getElementById('custom-sims-toggle');
const customSimsWrap = document.getElementById('custom-sims-wrap');
const customSimsRange = document.getElementById('custom-sims-range');
const customSimsVal = document.getElementById('custom-sims-val');
const realisticDelayToggle = document.getElementById('realistic-delay-toggle');
const showStatsToggle = document.getElementById('show-stats-toggle');

// Secret Spectator DOM refs
const secretTriggerBtn = document.getElementById('secret-trigger-btn');
const secretPanel = document.getElementById('secret-panel');
const spectatorToggle = document.getElementById('spectator-toggle');
const specP1SimsRange = document.getElementById('spec-p1-sims-range');
const specP1SimsVal = document.getElementById('spec-p1-sims-val');
const specP2SimsRange = document.getElementById('spec-p2-sims-range');
const specP2SimsVal = document.getElementById('spec-p2-sims-val');
const specDelayRange = document.getElementById('spec-delay-range');
const specDelayVal = document.getElementById('spec-delay-val');
const specOpeningGroup = document.getElementById('spec-opening-group');
const specHeatmapToggle = document.getElementById('spec-heatmap-toggle');
const specNumbersToggle = document.getElementById('spec-numbers-toggle');
const specAutorematchToggle = document.getElementById('spec-autorematch-toggle');

const worker = new Worker('./worker.js?v=8', { type: 'module' });

const HEX_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, 1], [1, -1]];
const DIFF_SIMS = { easy: 40, medium: 120, hard: 300 };
const CANDIDATE_SIZES = [5, 7, 9, 11];
const SPEED_PRESETS = [400, 1200, 2400, 3600];
const STORAGE_KEY = 'hex_zero_settings_v2';

let settings = loadSettings();
let draftSettings = { ...settings };
let availableSizes = [9, 11];
let loadedModelSize = null;
let onHomeScreen = true;

let boardSize = settings.size;
let humanPlayer = pickHumanColor();
let busy = true;
let gameOver = false;
let swapUsed = false;
let openingMove = null;
let lastBotStats = null;

// Spectator runtime state
let secretUnlocked = false;
let secretTapCount = 0;
let secretTapTimer = null;
let spectatorPaused = false;
let spectatorThinking = false;
let spectatorLastStats = { 1: null, 2: null };
let moveNumbers = [];
let autoRematchTimer = null;

let cellEls = [];
let cellCenters = [];
let prevCells = [];
let moveNumGroup = null;
let heatmapGroup = null;
let swapOverlayEl = null;
let borderP1Els = [];
let borderP2Els = [];
let winAnimTimers = [];
let toastTimer = null;
let bgAnimTimer = null;

// Fischer clock state
let clockEnabled = true;
let baseMs = 120_000;
let incMs = 2_000;
let clocks = { 1: 120_000, 2: 120_000 };
let activePlayer = 1;
let clockRunning = false;
let lastTickMs = 0;
let clockTimer = null;

/* ================= PROCEDURAL SOUND FX ================= */
let audioCtx = null;

function ensureAudio() {
    if (!settings.sound) return null;
    try {
        if (!audioCtx) {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (Ctx) audioCtx = new Ctx();
        }
        if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
        return audioCtx;
    } catch {
        return null;
    }
}

function playTone(freq, duration = 0.08, type = 'sine', gainVal = 0.12, delay = 0) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
}

function sfxPlace(player) {
    playTone(player === 1 ? 420 : 340, 0.09, 'triangle', 0.13);
}

function sfxSwap() {
    playTone(360, 0.09, 'sine', 0.11, 0);
    playTone(540, 0.12, 'sine', 0.12, 0.07);
}

function sfxWin(youWon) {
    if (youWon) {
        playTone(523.25, 0.16, 'triangle', 0.14, 0);
        playTone(659.25, 0.16, 'triangle', 0.14, 0.11);
        playTone(783.99, 0.28, 'triangle', 0.16, 0.22);
    } else {
        playTone(392.0, 0.18, 'sine', 0.12, 0);
        playTone(329.63, 0.26, 'sine', 0.12, 0.14);
    }
}

/* ================= SETTINGS & AUTO-DETECT ================= */
function loadSettings() {
    const defaults = {
        size: 11,
        difficulty: 'medium',
        clock: '120,2',
        colorPref: 'random',
        useCustomSims: false,
        customSims: 120,
        realisticDelay: true,
        showStats: false,
        sound: true,
        spectatorMode: false,
        specP1Sims: 120,
        specP2Sims: 120,
        specDelayMs: 1200,
        specOpening: 'varied',
        specHeatmap: true,
        specNumbers: true,
        specAutoRematch: false,
    };
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        // Always start in normal Human vs AI mode on fresh page load unless unlocked
        return { ...defaults, ...saved, spectatorMode: false };
    } catch {
        return defaults;
    }
}

function saveSettings() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (_) {}
}

function updateSoundIcon() {
    soundIconOn.style.display = settings.sound ? 'block' : 'none';
    soundIconOff.style.display = settings.sound ? 'none' : 'block';
    soundBtn.classList.toggle('muted', !settings.sound);
}

async function detectAvailableModels() {
    const checks = await Promise.all(
        CANDIDATE_SIZES.map(async (s) => {
            try {
                const res = await fetch(`./models/hex_${s}x${s}.onnx`, { method: 'HEAD' });
                return res.ok ? s : null;
            } catch {
                return null;
            }
        })
    );
    const found = checks.filter((s) => s !== null);
    if (found.length > 0) availableSizes = found;

    if (!availableSizes.includes(settings.size)) {
        settings.size = availableSizes[availableSizes.length - 1];
        saveSettings();
    }
    draftSettings = { ...settings };
    boardSize = settings.size;
    renderSizeGroups();
}

function renderSizeGroups() {
    const html = availableSizes
        .map((s) => `<button class="seg-btn" data-val="${s}">${s}×${s}</button>`)
        .join('');
    homeSizeGroup.innerHTML = html;
    sizeGroup.innerHTML = html;
    setSegActive(homeSizeGroup, settings.size);
    setSegActive(homeDiffGroup, settings.difficulty);
    setSegActive(sizeGroup, draftSettings.size);
}

/* ================= ANIMATED HOME BACKGROUND ================= */
function initHomeBackground() {
    const svgNS = 'http://www.w3.org/2000/svg';
    const R = 30;
    const H = Math.sqrt(3) * R;
    const cols = 14;
    const rows = 14;
    homeBgSvg.setAttribute('viewBox', `0 0 ${cols * R * 1.5} ${rows * H}`);
    homeBgSvg.innerHTML = '';

    const hexes = [];
    for (let r = -1; r < rows; r++) {
        for (let c = -1; c < cols; c++) {
            const cx = c * 1.5 * R + R;
            const cy = r * H + (c % 2 ? H / 2 : 0);
            const pts = hexVertices(cx, cy, R - 2)
                .map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`)
                .join(' ');
            const poly = document.createElementNS(svgNS, 'polygon');
            poly.setAttribute('points', pts);
            poly.setAttribute('class', 'bg-hex');
            homeBgSvg.appendChild(poly);
            hexes.push(poly);
        }
    }

    const pulseRandom = () => {
        if (!onHomeScreen) return;
        const pick = hexes[Math.floor(Math.random() * hexes.length)];
        const cls = Math.random() < 0.5 ? 'lit-p1' : 'lit-p2';
        pick.classList.add(cls);
        setTimeout(() => pick.classList.remove(cls), 1800 + Math.random() * 1400);
    };

    for (let i = 0; i < 10; i++) setTimeout(pulseRandom, i * 160);
    if (bgAnimTimer) clearInterval(bgAnimTimer);
    bgAnimTimer = setInterval(pulseRandom, 320);
}

/* ================= GAME HELPERS ================= */
function pickHumanColor() {
    if (settings.colorPref === '1') return 1;
    if (settings.colorPref === '2') return 2;
    return Math.random() < 0.5 ? 1 : 2;
}

function getActiveSims() {
    return settings.useCustomSims
        ? settings.customSims
        : (DIFF_SIMS[settings.difficulty] || 120);
}

function getBotDelayMs() {
    if (!settings.realisticDelay) return 0;
    const raw = 2000 + Math.random() * 3000;
    if (!clockEnabled) return Math.round(raw);
    const botPlayer = humanPlayer === 1 ? 2 : 1;
    return Math.round(Math.min(raw, Math.max(400, clocks[botPlayer] - 1500)));
}

function showToast(text, duration = 2200) {
    toastEl.textContent = text;
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), duration);
}

function clearWinAnimations() {
    for (const t of winAnimTimers) clearTimeout(t);
    winAnimTimers = [];
    if (autoRematchTimer) {
        clearTimeout(autoRematchTimer);
        autoRematchTimer = null;
    }
}

function hideVictoryOverlay() {
    victoryOverlay.classList.remove('show');
}

function showVictoryOverlay(winnerPlayer, subtitleText) {
    if (settings.spectatorMode) {
        victoryTitle.textContent = winnerPlayer === 1 ? 'GREEN WINS!' : 'PINK WINS!';
    } else {
        const youWon = winnerPlayer === humanPlayer;
        victoryTitle.textContent = youWon ? 'YOU WIN!' : 'HEX-ZERO WINS!';
    }
    victorySub.textContent = subtitleText;

    victoryCard.classList.remove('theme-p1', 'theme-p2');
    victoryTitle.classList.remove('color-p1', 'color-p2');
    victoryPlayBtn.classList.remove('primary-p1', 'primary-p2');

    victoryCard.classList.add(`theme-p${winnerPlayer}`);
    victoryTitle.classList.add(`color-p${winnerPlayer}`);
    victoryPlayBtn.classList.add(`primary-p${winnerPlayer}`);

    victoryOverlay.classList.add('show');
    sfxWin(settings.spectatorMode ? true : winnerPlayer === humanPlayer);
}

function updateEvalBar(actingPlayer, rootValue) {
    const p1Val = actingPlayer === 1 ? rootValue : -rootValue;
    const p1Pct = Math.max(2, Math.min(98, Math.round(((p1Val + 1) / 2) * 100)));
    const p2Pct = 100 - p1Pct;
    evalFill.style.width = `${p1Pct}%`;
    evalP1Pct.textContent = `${p1Pct}%`;
    evalP2Pct.textContent = `${p2Pct}%`;
}

function resetEvalBar() {
    evalFill.style.width = '50%';
    evalP1Pct.textContent = '50%';
    evalP2Pct.textContent = '50%';
}

function clearHeatmap() {
    if (heatmapGroup) heatmapGroup.innerHTML = '';
}

function renderHeatmap(candidates, actingPlayer, chosenIdx = -1) {
    clearHeatmap();
    if (!settings.spectatorMode || !settings.specHeatmap || !heatmapGroup) return;

    const svgNS = 'http://www.w3.org/2000/svg';
    const R = 26;
    const maxProb = candidates?.[0]?.prob || 1;
    const baseRgb = actingPlayer === 1 ? '166, 242, 73' : '244, 63, 142';
    const shown = new Set();

    for (const cand of candidates || []) {
        if (prevCells[cand.idx] !== 0) continue;
        shown.add(cand.idx);
        const [cx, cy] = cellCenters[cand.idx] || [0, 0];
        const isChosen = cand.idx === chosenIdx;
        const alpha = 0.14 + 0.34 * (cand.prob / maxProb);

        const poly = document.createElementNS(svgNS, 'polygon');
        const v = hexVertices(cx, cy, R - 2.2);
        poly.setAttribute('points', v.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '));
        poly.setAttribute('fill', `rgba(${baseRgb}, ${alpha.toFixed(2)})`);
        poly.setAttribute('stroke', isChosen ? '#ffffff' : `rgba(${baseRgb}, 0.85)`);
        poly.setAttribute('stroke-width', isChosen ? '2.8' : '1.6');
        poly.style.pointerEvents = 'none';
        heatmapGroup.appendChild(poly);

        const txt = document.createElementNS(svgNS, 'text');
        txt.setAttribute('x', cx.toFixed(1));
        txt.setAttribute('y', cy.toFixed(1));
        txt.setAttribute('class', 'cand-label');
        txt.textContent = `${Math.round(cand.prob * 100)}%`;
        heatmapGroup.appendChild(txt);
    }

    // If MCTS overruled the NN's top-5, still highlight the chosen hex
    if (chosenIdx >= 0 && prevCells[chosenIdx] === 0 && !shown.has(chosenIdx)) {
        const [cx, cy] = cellCenters[chosenIdx] || [0, 0];
        const poly = document.createElementNS(svgNS, 'polygon');
        const v = hexVertices(cx, cy, R - 2.2);
        poly.setAttribute('points', v.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '));
        poly.setAttribute('fill', `rgba(${baseRgb}, 0.28)`);
        poly.setAttribute('stroke', '#ffffff');
        poly.setAttribute('stroke-width', '2.8');
        poly.style.pointerEvents = 'none';
        heatmapGroup.appendChild(poly);

        const txt = document.createElementNS(svgNS, 'text');
        txt.setAttribute('x', cx.toFixed(1));
        txt.setAttribute('y', cy.toFixed(1));
        txt.setAttribute('class', 'cand-label');
        txt.textContent = '★';
        heatmapGroup.appendChild(txt);
    }
}

function renderMoveNumbers() {
    if (!moveNumGroup) return;
    moveNumGroup.innerHTML = '';
    if (!settings.spectatorMode || !settings.specNumbers) return;

    const svgNS = 'http://www.w3.org/2000/svg';
    for (let i = 0; i < moveNumbers.length; i++) {
        const num = moveNumbers[i];
        if (!num) continue;
        const [cx, cy] = cellCenters[i] || [0, 0];
        const txt = document.createElementNS(svgNS, 'text');
        txt.setAttribute('x', cx.toFixed(1));
        txt.setAttribute('y', cy.toFixed(1));
        txt.setAttribute('class', 'move-num-label');
        txt.textContent = String(num);
        moveNumGroup.appendChild(txt);
    }
}

function updateSpectatorControls() {
    const isSpec = settings.spectatorMode;
    evalBarWrap.classList.toggle('visible', isSpec);
    spectatorBar.classList.toggle('visible', isSpec);

    if (isSpec) {
        specPlayBtn.textContent = spectatorPaused ? '▶ Play' : '⏸ Pause';
        specStepBtn.disabled = !spectatorPaused || gameOver || spectatorThinking;
        specSpeedBtn.textContent = `⏱ ${(settings.specDelayMs / 1000).toFixed(1)}s`;
    }
}

function requestSpectatorStep() {
    if (!settings.spectatorMode || gameOver || spectatorThinking || onHomeScreen) return;
    spectatorThinking = true;
    updateSpectatorControls();
    const sims = activePlayer === 1 ? settings.specP1Sims : settings.specP2Sims;
    worker.postMessage({
        type: 'spectatorStep',
        sims,
        delayMs: settings.specDelayMs,
        openingMode: settings.specOpening,
    });
}

function updateBotSub() {
    if (settings.spectatorMode) {
        const s2 = spectatorLastStats[2];
        const s1 = spectatorLastStats[1];
        botSub.textContent = s2 ? `Left ↔ Right · ${s2.elapsedMs}ms` : 'Left ↔ Right';
        humanSub.textContent = s1
            ? (s1.isRandomOpening ? 'Top ↔ Bottom · Rand opening' : `Top ↔ Bottom · ${s1.elapsedMs}ms`)
            : 'Top ↔ Bottom';
        return;
    }

    const botDir = humanPlayer === 1 ? 'Left ↔ Right' : 'Top ↔ Bottom';
    if (settings.showStats && lastBotStats) {
        const winPct = Math.round(((1 - lastBotStats.rootValue) / 2) * 100);
        botSub.textContent = `${lastBotStats.elapsedMs}ms · Eval ${winPct}%`;
    } else {
        botSub.textContent = botDir;
    }
}

function updateBorderHighlights() {
    const p1Active = !gameOver && activePlayer === 1;
    const p2Active = !gameOver && activePlayer === 2;
    const p1Color = p1Active ? '#a6f249' : '#4a662a';
    const p2Color = p2Active ? '#f43f8e' : '#632842';
    for (const el of borderP1Els) el.setAttribute('stroke', p1Color);
    for (const el of borderP2Els) el.setAttribute('stroke', p2Color);
}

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
    if (settings.spectatorMode) {
        // Bottom = Green (P1), Top = Pink (P2)
        humanNameEl.textContent = 'hex-zero · P1';
        botNameEl.textContent = 'hex-zero · P2';
        humanBadge.classList.remove('p1', 'p2');
        botBadge.classList.remove('p1', 'p2');
        humanBadge.classList.add('p1');
        botBadge.classList.add('p2');

        humanClockEl.querySelector('.clock-icon').style.display = 'none';
        botClockEl.querySelector('.clock-icon').style.display = 'none';
        humanClockText.textContent = `${settings.specP1Sims} sims`;
        botClockText.textContent = `${settings.specP2Sims} sims`;
        updateBotSub();

        humanBar.classList.remove('active-p1', 'active-p2', 'inactive', 'victory-fade');
        botBar.classList.remove('active-p1', 'active-p2', 'inactive', 'victory-fade');
        humanClockEl.classList.remove('ticking-p1', 'ticking-p2', 'low');
        botClockEl.classList.remove('ticking-p1', 'ticking-p2', 'low');

        if (gameOver) {
            humanBar.classList.add('victory-fade');
            botBar.classList.add('victory-fade');
        } else if (activePlayer === 1) {
            humanBar.classList.add('active-p1');
            botBar.classList.add('inactive');
            humanClockEl.classList.add('ticking-p1');
        } else {
            botBar.classList.add('active-p2');
            humanBar.classList.add('inactive');
            botClockEl.classList.add('ticking-p2');
        }
        updateBorderHighlights();
        return;
    }

    humanNameEl.textContent = 'You';
    humanClockEl.querySelector('.clock-icon').style.display = '';
    botClockEl.querySelector('.clock-icon').style.display = '';
    botNameEl.textContent = 'hex-zero';

    const botPlayer = humanPlayer === 1 ? 2 : 1;
    humanBadge.classList.remove('p1', 'p2');
    botBadge.classList.remove('p1', 'p2');
    humanBadge.classList.add(`p${humanPlayer}`);
    botBadge.classList.add(`p${botPlayer}`);

    humanSub.textContent = humanPlayer === 1 ? 'Top ↔ Bottom' : 'Left ↔ Right';
    updateBotSub();

    humanBar.classList.remove('active-p1', 'active-p2', 'inactive', 'victory-fade');
    botBar.classList.remove('active-p1', 'active-p2', 'inactive', 'victory-fade');
    humanClockEl.classList.remove('ticking-p1', 'ticking-p2', 'low');
    botClockEl.classList.remove('ticking-p1', 'ticking-p2', 'low');

    humanClockText.textContent = formatTime(clocks[humanPlayer]);
    botClockText.textContent = formatTime(clocks[botPlayer]);

    if (gameOver) {
        humanBar.classList.add('victory-fade');
        botBar.classList.add('victory-fade');
    } else if (activePlayer === humanPlayer) {
        humanBar.classList.add(`active-p${humanPlayer}`);
        botBar.classList.add('inactive');
        if (clockEnabled && clockRunning) {
            humanClockEl.classList.add(`ticking-p${humanPlayer}`);
            if (clocks[humanPlayer] < 15_000) humanClockEl.classList.add('low');
        }
    } else {
        botBar.classList.add(`active-p${botPlayer}`);
        humanBar.classList.add('inactive');
        if (clockEnabled && clockRunning) {
            botClockEl.classList.add(`ticking-p${botPlayer}`);
            if (clocks[botPlayer] < 15_000) botClockEl.classList.add('low');
        }
    }
    updateBorderHighlights();
}

function triggerSwapAnimation() {
    [humanBadge, botBadge].forEach((b) => {
        b.classList.remove('swapping');
        void b.offsetWidth;
        b.classList.add('swapping');
    });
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
    if (settings.spectatorMode || !clockEnabled || clockRunning || gameOver) return;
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
            hideSwapOverlay();
            worker.postMessage({ type: 'cancel' });
            stopClock();
            const winnerPlayer = activePlayer === 1 ? 2 : 1;
            statusEl.textContent = '';
            showVictoryOverlay(winnerPlayer, 'Won on time');
            return;
        }
        updatePlayerBars();
    }, 100);
    updatePlayerBars();
}

function resetClocks() {
    stopClock();
    const [bSec, iSec] = settings.clock.split(',').map(Number);
    clockEnabled = bSec > 0 && !settings.spectatorMode;
    baseMs = bSec * 1000;
    incMs = iSec * 1000;
    clocks = { 1: baseMs, 2: baseMs };
    activePlayer = 1;
    updatePlayerBars();
}

/* ================= BOARD SVG & WINNING PATH ================= */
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

    const orderedPath = [];
    let curr = endIdx;
    while (curr !== -1 && curr !== undefined) {
        orderedPath.push(curr);
        curr = parent.get(curr);
    }
    orderedPath.reverse();
    return orderedPath;
}

function animateWinningPath(cells, winner, moveCount) {
    clearWinAnimations();
    clearHeatmap();
    const orderedPath = findWinningPath(cells, boardSize, winner);

    for (let i = 0; i < cells.length; i++) {
        if (cells[i] !== 0) {
            cellEls[i].classList.remove('last');
            cellEls[i].classList.add('dim');
        }
    }

    for (const el of borderP1Els) el.setAttribute('stroke', winner === 1 ? '#a6f249' : '#31421d');
    for (const el of borderP2Els) el.setAttribute('stroke', winner === 2 ? '#f43f8e' : '#4a1c31');

    orderedPath.forEach((idx, step) => {
        const timer = setTimeout(() => {
            const el = cellEls[idx];
            if (!el) return;
            el.classList.remove('dim');
            el.classList.add('win-path');
            if (step === orderedPath.length - 1) {
                el.classList.add('win-end');
            }
        }, 120 + step * 75);
        winAnimTimers.push(timer);
    });

    const bannerDelay = 260 + orderedPath.length * 75;
    winAnimTimers.push(
        setTimeout(() => {
            const dirText = winner === 1 ? 'Top ↔ Bottom' : 'Left ↔ Right';
            if (settings.spectatorMode && settings.specAutoRematch) {
                showToast(`${winner === 1 ? 'Green' : 'Pink'} wins in ${moveCount} moves — next game...`, 2800);
                autoRematchTimer = setTimeout(() => startNewGame(false), 3000);
            } else {
                showVictoryOverlay(winner, `${dirText} · ${moveCount} moves`);
            }
        }, bannerDelay)
    );
}

function hexVertices(cx, cy, r) {
    const pts = [];
    for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i;
        pts.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
    }
    return pts;
}

function showSwapOverlay(r, c) {
    if (!swapOverlayEl) return;
    const [cx, cy] = cellCenters[r * boardSize + c] || [0, 0];
    swapOverlayEl.setAttribute('transform', `translate(${cx.toFixed(1)}, ${cy.toFixed(1)})`);
    swapOverlayEl.style.display = 'block';
}

function hideSwapOverlay() {
    if (swapOverlayEl) swapOverlayEl.style.display = 'none';
}

function buildBoardSVG(n) {
    const R = 26;
    const H = Math.sqrt(3) * R;
    const pad = R * 0.22;

    const width = pad * 2 + 1.5 * R * (n - 1) + 2 * R;
    const height = pad * 2 + H * (n - 1 + 0.5 * (n - 1)) + H;

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'hex-board');
    svg.setAttribute('viewBox', `0 0 ${width.toFixed(1)} ${height.toFixed(1)}`);

    const cellsGroup = document.createElementNS(svgNS, 'g');
    heatmapGroup = document.createElementNS(svgNS, 'g');
    moveNumGroup = document.createElementNS(svgNS, 'g');
    const bordersGroup = document.createElementNS(svgNS, 'g');
    bordersGroup.setAttribute('fill', 'none');
    bordersGroup.setAttribute('stroke-width', '3.8');
    bordersGroup.setAttribute('stroke-linecap', 'round');
    bordersGroup.setAttribute('stroke-linejoin', 'round');

    cellEls = new Array(n * n);
    cellCenters = new Array(n * n);
    prevCells = new Array(n * n).fill(0);
    moveNumbers = new Array(n * n).fill(0);
    borderP1Els = [];
    borderP2Els = [];

    const addBorderPath = (points, player) => {
        const poly = document.createElementNS(svgNS, 'polyline');
        poly.setAttribute('points', points.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '));
        poly.setAttribute('class', player === 1 ? 'border-p1' : 'border-p2');
        poly.setAttribute('stroke', player === 1 ? '#a6f249' : '#f43f8e');
        bordersGroup.appendChild(poly);
        if (player === 1) borderP1Els.push(poly);
        else borderP2Els.push(poly);
    };

    for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
            const cx = pad + R + 1.5 * R * c;
            const cy = pad + H * 0.5 + H * (r + 0.5 * c);
            cellCenters[r * n + c] = [cx, cy];

            const v = hexVertices(cx, cy, R - 0.9);
            const poly = document.createElementNS(svgNS, 'polygon');
            poly.setAttribute('points', v.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '));
            poly.setAttribute('class', 'hex-cell');
            poly.addEventListener('click', () => onCellClick(r, c));
            cellsGroup.appendChild(poly);
            cellEls[r * n + c] = poly;

            const vb = hexVertices(cx, cy, R);
            if (r === 0) addBorderPath(c < n - 1 ? [vb[4], vb[5], vb[0]] : [vb[4], vb[5]], 1);
            if (r === n - 1) addBorderPath(c > 0 ? [vb[1], vb[2], vb[3]] : [vb[1], vb[2]], 1);
            if (c === 0) addBorderPath([vb[2], vb[3], vb[4]], 2);
            if (c === n - 1) addBorderPath([vb[5], vb[0], vb[1]], 2);
        }
    }

    swapOverlayEl = document.createElementNS(svgNS, 'g');
    swapOverlayEl.setAttribute('class', 'swap-overlay');
    swapOverlayEl.style.display = 'none';
    swapOverlayEl.innerHTML = `
        <circle r="20" fill="transparent"></circle>
        <g class="swap-spinner" fill="none" stroke="#121214" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M -8 -2 A 9 9 0 0 1 7 -6" />
            <polyline points="4 -10 8 -6 3 -3" />
            <path d="M 8 2 A 9 9 0 0 1 -7 6" />
            <polyline points="-4 10 -8 6 -3 3" />
        </g>
    `;
    swapOverlayEl.addEventListener('click', (e) => {
        e.stopPropagation();
        performHumanSwap();
    });

    svg.appendChild(cellsGroup);
    svg.appendChild(heatmapGroup);
    svg.appendChild(moveNumGroup);
    svg.appendChild(bordersGroup);
    svg.appendChild(swapOverlayEl);
    container.innerHTML = '';
    container.appendChild(svg);
}

/* ================= GAMEPLAY ACTIONS ================= */
function performHumanSwap() {
    if (settings.spectatorMode || busy || gameOver || swapUsed) return;
    swapUsed = true;
    hideSwapOverlay();
    sfxSwap();

    humanPlayer = 1;
    if (clockEnabled && clockRunning) {
        clocks[2] = Math.min(baseMs, clocks[2] + incMs);
    }
    [clocks[1], clocks[2]] = [clocks[2], clocks[1]];

    busy = true;
    activePlayer = 2;
    lastTickMs = performance.now();
    triggerSwapAnimation();
    updatePlayerBars();
    showToast('⇄ Colors Swapped — You are now Green!');
    statusEl.textContent = '';

    worker.postMessage({
        type: 'humanSwap',
        sims: getActiveSims(),
        minDelayMs: getBotDelayMs(),
    });
}

function onCellClick(r, c) {
    if (settings.spectatorMode || busy || gameOver) return;

    if (
        boardSize === 11 &&
        !swapUsed &&
        humanPlayer === 2 &&
        openingMove &&
        openingMove[0] === r &&
        openingMove[1] === c
    ) {
        performHumanSwap();
        return;
    }

    const idx = r * boardSize + c;
    if (prevCells[idx] !== 0) return;

    hideSwapOverlay();
    sfxPlace(humanPlayer);

    if (clockEnabled) {
        if (!clockRunning) startClock();
        else clocks[humanPlayer] = Math.min(baseMs, clocks[humanPlayer] + incMs);
    }

    busy = true;
    activePlayer = humanPlayer === 1 ? 2 : 1;
    lastTickMs = performance.now();
    updatePlayerBars();
    statusEl.textContent = '';

    worker.postMessage({
        type: 'humanMove',
        r,
        c,
        sims: getActiveSims(),
        minDelayMs: getBotDelayMs(),
    });
}

function startNewGame(forceReloadSize = false) {
    clearWinAnimations();
    clearHeatmap();
    hideSwapOverlay();
    hideVictoryOverlay();
    rematchBtn.classList.remove('visible');

    humanPlayer = pickHumanColor();
    gameOver = false;
    swapUsed = false;
    openingMove = null;
    lastBotStats = null;
    spectatorPaused = false;
    spectatorThinking = false;
    spectatorLastStats = { 1: null, 2: null };
    resetEvalBar();
    updateSpectatorControls();

    if (forceReloadSize || settings.size !== loadedModelSize) {
        boardSize = settings.size;
        busy = true;
        stopClock();
        statusEl.textContent = `Loading ${boardSize}×${boardSize}...`;
        worker.postMessage({
            type: 'loadSize',
            size: boardSize,
            humanPlayer,
            sims: getActiveSims(),
            minDelayMs: getBotDelayMs(),
            autoStart: true,
            spectator: settings.spectatorMode,
        });
        return;
    }

    boardSize = settings.size;
    prevCells = new Array(boardSize * boardSize).fill(0);
    moveNumbers = new Array(boardSize * boardSize).fill(0);
    renderMoveNumbers();
    resetClocks();

    busy = settings.spectatorMode || humanPlayer === 2;
    if (!settings.spectatorMode && busy && clockEnabled) startClock();
    statusEl.textContent = '';

    worker.postMessage({
        type: 'newGame',
        humanPlayer,
        sims: getActiveSims(),
        minDelayMs: getBotDelayMs(),
        spectator: settings.spectatorMode,
    });
}

/* ================= HOME & SETTINGS WIRING ================= */
function setSegActive(groupEl, val) {
    groupEl.querySelectorAll('.seg-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.val === String(val));
    });
}

function syncModalFromDraft() {
    setSegActive(sizeGroup, draftSettings.size);
    setSegActive(diffGroup, draftSettings.difficulty);
    setSegActive(clockGroup, draftSettings.clock);
    setSegActive(colorGroup, draftSettings.colorPref);

    customSimsToggle.checked = draftSettings.useCustomSims;
    customSimsWrap.classList.toggle('visible', draftSettings.useCustomSims);
    customSimsRange.value = draftSettings.customSims;
    customSimsVal.textContent = draftSettings.customSims;
    realisticDelayToggle.checked = draftSettings.realisticDelay;
    showStatsToggle.checked = draftSettings.showStats;

    // Secret panel values
    secretPanel.classList.toggle('unlocked', secretUnlocked);
    spectatorToggle.checked = draftSettings.spectatorMode;
    specP1SimsRange.value = draftSettings.specP1Sims;
    specP1SimsVal.textContent = draftSettings.specP1Sims;
    specP2SimsRange.value = draftSettings.specP2Sims;
    specP2SimsVal.textContent = draftSettings.specP2Sims;
    specDelayRange.value = draftSettings.specDelayMs;
    specDelayVal.textContent = `${(draftSettings.specDelayMs / 1000).toFixed(1)}s`;
    setSegActive(specOpeningGroup, draftSettings.specOpening);
    specHeatmapToggle.checked = draftSettings.specHeatmap;
    specNumbersToggle.checked = draftSettings.specNumbers;
    specAutorematchToggle.checked = draftSettings.specAutoRematch;
}

function bindSegGroup(groupEl, targetObjFn, key, isNumber = false, onChange = null) {
    groupEl.addEventListener('click', (e) => {
        const btn = e.target.closest('.seg-btn');
        if (!btn) return;
        const obj = targetObjFn();
        obj[key] = isNumber ? Number(btn.dataset.val) : btn.dataset.val;
        setSegActive(groupEl, obj[key]);
        if (onChange) onChange();
    });
}

// Secret 3-tap unlock listener
secretTriggerBtn.addEventListener('click', () => {
    secretTapCount++;
    if (secretTapTimer) clearTimeout(secretTapTimer);
    if (secretTapCount >= 3) {
        secretTapCount = 0;
        secretUnlocked = !secretUnlocked;
        secretPanel.classList.toggle('unlocked', secretUnlocked);
        if (secretUnlocked) {
            playTone(660, 0.08, 'triangle', 0.12, 0);
            playTone(880, 0.12, 'triangle', 0.12, 0.08);
            secretPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        return;
    }
    secretTapTimer = setTimeout(() => { secretTapCount = 0; }, 1500);
});

// Home quick selectors
bindSegGroup(homeSizeGroup, () => settings, 'size', true, () => {
    draftSettings.size = settings.size;
    saveSettings();
});
bindSegGroup(homeDiffGroup, () => settings, 'difficulty', false, () => {
    draftSettings.difficulty = settings.difficulty;
    saveSettings();
});

playCtaBtn.addEventListener('click', () => {
    ensureAudio();
    onHomeScreen = false;
    homeScreen.classList.add('hidden');
    startNewGame(settings.size !== loadedModelSize);
});

homeBtn.addEventListener('click', () => {
    clearWinAnimations();
    clearHeatmap();
    stopClock();
    hideVictoryOverlay();
    spectatorThinking = false;
    worker.postMessage({ type: 'cancel' });
    onHomeScreen = true;
    renderSizeGroups();
    homeScreen.classList.remove('hidden');
});

soundBtn.addEventListener('click', () => {
    settings.sound = !settings.sound;
    saveSettings();
    updateSoundIcon();
    if (settings.sound) playTone(520, 0.06, 'sine', 0.1);
});

// Settings modal selectors
bindSegGroup(sizeGroup, () => draftSettings, 'size', true);
bindSegGroup(diffGroup, () => draftSettings, 'difficulty', false);
bindSegGroup(clockGroup, () => draftSettings, 'clock', false);
bindSegGroup(colorGroup, () => draftSettings, 'colorPref', false);
bindSegGroup(specOpeningGroup, () => draftSettings, 'specOpening', false);

customSimsToggle.addEventListener('change', () => {
    draftSettings.useCustomSims = customSimsToggle.checked;
    customSimsWrap.classList.toggle('visible', draftSettings.useCustomSims);
});
customSimsRange.addEventListener('input', () => {
    draftSettings.customSims = Number(customSimsRange.value);
    customSimsVal.textContent = draftSettings.customSims;
});
realisticDelayToggle.addEventListener('change', () => {
    draftSettings.realisticDelay = realisticDelayToggle.checked;
});
showStatsToggle.addEventListener('change', () => {
    draftSettings.showStats = showStatsToggle.checked;
});

// Secret spectator settings listeners
spectatorToggle.addEventListener('change', () => {
    draftSettings.spectatorMode = spectatorToggle.checked;
});
specP1SimsRange.addEventListener('input', () => {
    draftSettings.specP1Sims = Number(specP1SimsRange.value);
    specP1SimsVal.textContent = draftSettings.specP1Sims;
});
specP2SimsRange.addEventListener('input', () => {
    draftSettings.specP2Sims = Number(specP2SimsRange.value);
    specP2SimsVal.textContent = draftSettings.specP2Sims;
});
specDelayRange.addEventListener('input', () => {
    draftSettings.specDelayMs = Number(specDelayRange.value);
    specDelayVal.textContent = `${(draftSettings.specDelayMs / 1000).toFixed(1)}s`;
});
specHeatmapToggle.addEventListener('change', () => {
    draftSettings.specHeatmap = specHeatmapToggle.checked;
});
specNumbersToggle.addEventListener('change', () => {
    draftSettings.specNumbers = specNumbersToggle.checked;
});
specAutorematchToggle.addEventListener('change', () => {
    draftSettings.specAutoRematch = specAutorematchToggle.checked;
});

// Spectator live playback buttons
specPlayBtn.addEventListener('click', () => {
    if (!settings.spectatorMode) return;
    spectatorPaused = !spectatorPaused;
    if (spectatorPaused) {
        worker.postMessage({ type: 'cancel' });
        spectatorThinking = false;
        clearHeatmap();
    } else if (!gameOver) {
        requestSpectatorStep();
    }
    updateSpectatorControls();
});

specStepBtn.addEventListener('click', () => {
    if (!settings.spectatorMode || !spectatorPaused || gameOver || spectatorThinking) return;
    requestSpectatorStep();
});

specSpeedBtn.addEventListener('click', () => {
    const idx = SPEED_PRESETS.findIndex((ms) => ms > settings.specDelayMs);
    settings.specDelayMs = idx === -1 ? SPEED_PRESETS[0] : SPEED_PRESETS[idx];
    draftSettings.specDelayMs = settings.specDelayMs;
    saveSettings();
    updateSpectatorControls();
});

specExitBtn.addEventListener('click', () => {
    worker.postMessage({ type: 'cancel' });
    settings.spectatorMode = false;
    draftSettings.spectatorMode = false;
    spectatorPaused = false;
    spectatorThinking = false;
    saveSettings();
    startNewGame(false);
});

settingsBtn.addEventListener('click', () => {
    draftSettings = { ...settings };
    syncModalFromDraft();
    settingsModal.classList.add('open');
});
closeSettingsBtn.addEventListener('click', () => settingsModal.classList.remove('open'));
settingsModal.addEventListener('click', (e) => {
    if (e.target === settingsModal) settingsModal.classList.remove('open');
});

applySettingsBtn.addEventListener('click', () => {
    const sizeChanged = draftSettings.size !== loadedModelSize;
    settings = { ...draftSettings };
    saveSettings();
    settingsModal.classList.remove('open');
    startNewGame(sizeChanged);
});

quickNewBtn.addEventListener('click', () => startNewGame(false));
victoryPlayBtn.addEventListener('click', () => startNewGame(false));
rematchBtn.addEventListener('click', () => startNewGame(false));
victoryViewBtn.addEventListener('click', () => {
    hideVictoryOverlay();
    rematchBtn.classList.add('visible');
});

/* ================= WORKER EVENTS ================= */
worker.onmessage = (e) => {
    const msg = e.data;

    if (msg.type === 'error') {
        statusEl.textContent = msg.message;
        playCtaBtn.textContent = 'Play Game';
        playCtaBtn.disabled = false;
        return;
    }

    if (msg.type === 'ready') {
        boardSize = msg.size;
        loadedModelSize = msg.size;
        buildBoardSVG(boardSize);
        resetClocks();

        if (onHomeScreen) {
            playCtaBtn.textContent = 'Play Game';
            playCtaBtn.disabled = false;
            return;
        }

        busy = settings.spectatorMode || (msg.autoStart ? humanPlayer === 2 : false);
        if (!settings.spectatorMode && busy && clockEnabled) startClock();
        statusEl.textContent = '';
        return;
    }

    if (msg.type === 'spectatorPreview') {
        if (!settings.spectatorMode || onHomeScreen || gameOver) return;
        if (msg.botStats) {
            spectatorLastStats[msg.actingPlayer] = msg.botStats;
            updateEvalBar(msg.actingPlayer, msg.botStats.rootValue);
            updateBotSub();
        }
        renderHeatmap(msg.candidates, msg.actingPlayer, msg.chosenIdx);
        return;
    }

    if (msg.type === 'botSwapped') {
        swapUsed = true;
        hideSwapOverlay();
        sfxSwap();
        lastBotStats = msg.botStats || null;

        humanPlayer = 2;
        if (clockEnabled && clockRunning) {
            clocks[2] = Math.min(baseMs, clocks[2] + incMs);
        }
        [clocks[1], clocks[2]] = [clocks[2], clocks[1]];

        activePlayer = 2;
        busy = false;
        lastTickMs = performance.now();
        triggerSwapAnimation();
        updatePlayerBars();
        showToast('⇄ hex-zero swapped colors! You are now Pink');
        statusEl.textContent = '';
        return;
    }

    if (msg.type === 'state') {
        if (onHomeScreen) return;
        if (gameOver && msg.lastMove) return;

        if (settings.spectatorMode) {
            spectatorThinking = false;
            clearHeatmap();
            if (msg.lastMove && msg.actingPlayer) {
                sfxPlace(msg.actingPlayer);
                const idx = msg.lastMove[0] * boardSize + msg.lastMove[1];
                moveNumbers[idx] = msg.moveCount;
                if (msg.botStats) {
                    spectatorLastStats[msg.actingPlayer] = msg.botStats;
                    if (!msg.botStats.isRandomOpening) {
                        updateEvalBar(msg.actingPlayer, msg.botStats.rootValue);
                    }
                }
            }
        } else {
            const botPlayer = humanPlayer === 1 ? 2 : 1;
            if (msg.botStats) {
                lastBotStats = msg.botStats;
                sfxPlace(botPlayer);
                if (clockEnabled && clockRunning && msg.winner === 0) {
                    clocks[botPlayer] = Math.min(baseMs, clocks[botPlayer] + incMs);
                }
            }
        }

        if (msg.moveCount === 1 && msg.lastMove) {
            openingMove = msg.lastMove;
        }

        for (let i = 0; i < msg.cells.length; i++) {
            const el = cellEls[i];
            if (!el) continue;
            const val = msg.cells[i];
            const justPlaced = prevCells[i] === 0 && val !== 0;

            el.classList.remove('p1', 'p2', 'last', 'dim', 'win-path', 'win-end', 'pop');
            if (val === 1) el.classList.add('p1');
            else if (val === 2) el.classList.add('p2');
            if (justPlaced) {
                void el.offsetWidth;
                el.classList.add('pop');
            }
            prevCells[i] = val;
        }

        if (msg.lastMove) {
            const [lr, lc] = msg.lastMove;
            cellEls[lr * boardSize + lc]?.classList.add('last');
        }
        renderMoveNumbers();

        activePlayer = msg.currentPlayer;

        if (msg.winner !== 0) {
            gameOver = true;
            busy = false;
            spectatorThinking = false;
            hideSwapOverlay();
            stopClock();
            statusEl.textContent = '';
            updateSpectatorControls();
            animateWinningPath(msg.cells, msg.winner, msg.moveCount);
            return;
        }

        if (settings.spectatorMode) {
            busy = true;
            hideSwapOverlay();
            statusEl.textContent = '';
            updatePlayerBars();
            updateSpectatorControls();
            if (!spectatorPaused) {
                requestSpectatorStep();
            }
            return;
        }

        if (msg.currentPlayer === humanPlayer) {
            busy = false;
            lastTickMs = performance.now();

            const canSwap =
                boardSize === 11 &&
                msg.moveCount === 1 &&
                humanPlayer === 2 &&
                !swapUsed &&
                openingMove !== null;

            if (canSwap) {
                showSwapOverlay(openingMove[0], openingMove[1]);
                statusEl.textContent = 'Play a hex, or tap the spinning arrow to swap colors.';
            } else {
                hideSwapOverlay();
                statusEl.textContent = '';
            }
        } else {
            busy = true;
            hideSwapOverlay();
            statusEl.textContent = '';
        }
        updatePlayerBars();
    }
};

/* ================= BOOT ================= */
updateSoundIcon();
initHomeBackground();

const bootSize = settings.size;
worker.postMessage({
    type: 'init',
    size: bootSize,
    autoStart: false,
});

detectAvailableModels().then(() => {
    if (settings.size !== bootSize) {
        worker.postMessage({
            type: 'init',
            size: settings.size,
            autoStart: false,
        });
    }
});