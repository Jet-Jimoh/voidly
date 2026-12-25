import { $ } from "../../src/dom";
import {
    bubblyRect,
    diagonalGradient,
    canvasFont,
    setupResponsiveCanvas,
    CANVAS_COLORS,
} from "../../shared/canvas-theme";
import { getRecord, reportSolve } from "../../shared/ranks";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";

// Block placement puzzle: drag pieces from the tray onto an 8x8 grid.
// Filling a whole row or column clears it. Clearing several lines at once,
// or clearing on back-to-back placements (a streak), scores bonus points.
// The game ends when none of the pieces in the tray fits anywhere.

const CANVAS_W = 400;
const CANVAS_H = 600;
export const GRID = 8;
const CELL = 44;
const GRID_X = (CANVAS_W - GRID * CELL) / 2;
const GRID_Y = 56;
const TRAY_Y = GRID_Y + GRID * CELL + 34;
const TRAY_SLOT_W = CANVAS_W / 3;
const TRAY_CELL = 20;
const DRAG_LIFT = 70; // the dragged piece floats above the finger so you can see it
const HIGH_SCORE_KEY = "block-fit:best-score";

export type Shape = [number, number][]; // [row, col] cells

// Each shape once; rotations/reflections are listed explicitly where they
// matter so the tray shows varied orientations.
export const SHAPES: Shape[] = [
    [[0, 0]],
    [[0, 0], [0, 1]], [[0, 0], [1, 0]],
    [[0, 0], [0, 1], [0, 2]], [[0, 0], [1, 0], [2, 0]],
    [[0, 0], [0, 1], [1, 0]], [[0, 0], [0, 1], [1, 1]], [[0, 0], [1, 0], [1, 1]], [[0, 1], [1, 0], [1, 1]],
    [[0, 0], [0, 1], [0, 2], [0, 3]], [[0, 0], [1, 0], [2, 0], [3, 0]],
    [[0, 0], [0, 1], [1, 0], [1, 1]],
    [[0, 0], [0, 1], [0, 2], [1, 1]], [[1, 0], [1, 1], [1, 2], [0, 1]], [[0, 0], [1, 0], [2, 0], [1, 1]], [[0, 1], [1, 1], [2, 1], [1, 0]],
    [[0, 1], [0, 2], [1, 0], [1, 1]], [[0, 0], [0, 1], [1, 1], [1, 2]], [[0, 0], [1, 0], [1, 1], [2, 1]], [[0, 1], [1, 1], [1, 0], [2, 0]],
    [[0, 0], [1, 0], [2, 0], [2, 1]], [[0, 1], [1, 1], [2, 1], [2, 0]], [[0, 0], [0, 1], [0, 2], [1, 0]], [[0, 0], [0, 1], [0, 2], [1, 2]],
    [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]], [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]],
    [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]], [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]],
    [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [2, 0], [2, 1], [2, 2]],
    [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]], [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]],
    [[0, 0], [0, 1], [0, 2], [1, 0], [2, 0]], [[0, 2], [1, 2], [2, 2], [2, 1], [2, 0]],
];

const COLORS: [string, string][] = [
    [CANVAS_COLORS.blueLight, CANVAS_COLORS.blue],
    [CANVAS_COLORS.purpleLight, CANVAS_COLORS.purple],
    ["#f9a8d4", CANVAS_COLORS.pink],
    ["#67e8f9", "#0891b2"],
    ["#fde68a", "#d97706"],
    ["#6ee7b7", "#059669"],
];

interface Piece {
    shape: Shape;
    color: number;
    rows: number;
    cols: number;
}

type Board = (number | null)[][]; // color index per cell

export function canPlace(board: Board, shape: Shape, row: number, col: number): boolean {
    return shape.every(([r, c]) => {
        const rr = row + r, cc = col + c;
        return rr >= 0 && rr < GRID && cc >= 0 && cc < GRID && board[rr][cc] === null;
    });
}

export function fitsAnywhere(board: Board, shape: Shape): boolean {
    for (let r = 0; r < GRID; r++) for (let c = 0; c < GRID; c++) if (canPlace(board, shape, r, c)) return true;
    return false;
}

/** Places a piece and clears full lines. Returns the number of lines cleared. Exported for tests. */
export function placeAndClear(board: Board, shape: Shape, row: number, col: number, color: number): { lines: number; cleared: [number, number][] } {
    for (const [r, c] of shape) board[row + r][col + c] = color;
    const fullRows: number[] = [];
    const fullCols: number[] = [];
    for (let i = 0; i < GRID; i++) {
        if (board[i].every((v) => v !== null)) fullRows.push(i);
        if (board.every((rowArr) => rowArr[i] !== null)) fullCols.push(i);
    }
    const cleared: [number, number][] = [];
    for (const r of fullRows) for (let c = 0; c < GRID; c++) cleared.push([r, c]);
    for (const c of fullCols) for (let r = 0; r < GRID; r++) if (!fullRows.includes(r)) cleared.push([r, c]);
    for (const [r, c] of cleared) board[r][c] = null;
    return { lines: fullRows.length + fullCols.length, cleared };
}

// How often each piece size shows up: mostly small and medium pieces, with
// the big 5-long bars, 2x3 slabs and 3x3 squares as occasional challenges.
const SIZE_WEIGHT: Record<number, number> = { 1: 2, 2: 4, 3: 5, 4: 3.2, 5: 1.4, 6: 1, 9: 0.6 };
const SHAPE_WEIGHTS = SHAPES.map((shape) => (SIZE_WEIGHT[shape.length] ?? 1) / SHAPES.filter((s) => s.length === shape.length).length);
const TOTAL_WEIGHT = SHAPE_WEIGHTS.reduce((a, b) => a + b, 0);

export function randomShape(): Shape {
    let roll = Math.random() * TOTAL_WEIGHT;
    for (let i = 0; i < SHAPES.length; i++) {
        roll -= SHAPE_WEIGHTS[i];
        if (roll <= 0) return SHAPES[i];
    }
    return SHAPES[0];
}

function makePiece(shape: Shape): Piece {
    return {
        shape,
        color: Math.floor(Math.random() * COLORS.length),
        rows: Math.max(...shape.map(([r]) => r)) + 1,
        cols: Math.max(...shape.map(([, c]) => c)) + 1,
    };
}

/** Played for score, so the score itself sets what the game was worth. */
const worthOf = (score: number): number => Math.round(1000 + 280 * Math.log2(Math.max(100, score) / 1200));

const TEMPLATE = `
<div class="page-shell">
    <h1>Block Fit</h1>
    <p id="hint">Drag pieces onto the grid. Fill a row or column to clear it.</p>
    <p id="scoreLine">Score: 0</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready?</p>
                <p id="highScore" class="high-score">Best: --</p>
                <button id="actionBtn" class="btn-danger">Start</button>
            </div>
        </div>
    </div>
    <div class="controls-row">
        <button id="restartBtn" class="btn-danger">New Game</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render());
    const scoreLineEl = $<HTMLParagraphElement>(shadow, "#scoreLine");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const restartBtn = $<HTMLButtonElement>(shadow, "#restartBtn");

    let board: Board = emptyBoard();
    let tray: (Piece | null)[] = [null, null, null];
    let score = 0;
    let streak = 0; // consecutive placements that cleared at least one line
    let playing = false;
    let drag: { slot: number; x: number; y: number } | null = null;
    let flashes: { r: number; c: number; color: number; t: number }[] = [];
    let popText: { text: string; t: number } | null = null;
    let rafId: number | null = null;

    function emptyBoard(): Board {
        return Array.from({ length: GRID }, () => Array<number | null>(GRID).fill(null));
    }

    // Deal three pieces, re-rolling a few times if none of them fit so a
    // fresh tray is never dead on arrival (when the board still has room).
    function dealTray(): void {
        for (let attempt = 0; attempt < 30; attempt++) {
            tray = [0, 1, 2].map(() => makePiece(randomShape()));
            if (tray.some((p) => p && fitsAnywhere(board, p.shape))) return;
        }
    }

    function updateScore(): void {
        scoreLineEl.textContent = `Score: ${score}${streak >= 2 ? `  ·  Streak x${streak}` : ""}`;
    }

    function newGame(): void {
        board = emptyBoard();
        score = 0;
        streak = 0;
        flashes = [];
        popText = null;
        drag = null;
        dealTray();
        updateScore();
        playing = true;
        popupEl.classList.add("hidden");
        highScoreEl.classList.remove("is-new-record");
        startAnim();
        persist();
    }

    // A board in progress survives a reload: grid, tray, score, streak.
    const SAVE_ID = "block-fit";
    interface Saved { board: Board; tray: (Piece | null)[]; score: number; streak: number }
    function persist(): void {
        if (playing) saveGame<Saved>(SAVE_ID, { board, tray, score, streak });
        else clearGame(SAVE_ID);
    }

    function gameOver(): void {
        playing = false;
        drag = null;
        reportSolve("puzzlemania", "block-fit", worthOf(score), worthOf(score) >= getRecord("puzzlemania", "block-fit").r - 60);
        const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, score, "max");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);
        popupMessageEl.textContent = `No more moves! Score: ${score}`;
        actionBtn.textContent = "Play Again";
        popupEl.classList.remove("hidden");
        playFail();
        render();
    }

    function checkGameOver(): void {
        const remaining = tray.filter((p): p is Piece => p !== null);
        if (remaining.length > 0 && !remaining.some((p) => fitsAnywhere(board, p.shape))) gameOver();
    }

    // --- Placement --------------------------------------------------------

    // Top-left grid cell the dragged piece would snap to.
    function dropCell(piece: Piece, x: number, y: number): { row: number; col: number } {
        const left = x - (piece.cols * CELL) / 2;
        const top = y - DRAG_LIFT - (piece.rows * CELL) / 2;
        return {
            row: Math.round((top - GRID_Y) / CELL),
            col: Math.round((left - GRID_X) / CELL),
        };
    }

    function tryPlace(slot: number, x: number, y: number): void {
        const piece = tray[slot];
        if (!piece) return;
        const { row, col } = dropCell(piece, x, y);
        if (!canPlace(board, piece.shape, row, col)) return;

        const before = board.map((r) => r.slice());
        const { lines, cleared } = placeAndClear(board, piece.shape, row, col, piece.color);
        tray[slot] = null;
        score += piece.shape.length;
        if (lines > 0) {
            streak++;
            // 16 for one line, 48 for two, 96 for three…, plus 10 per line
            // for every step of an ongoing clear streak.
            const gained = lines * GRID * (lines + 1) / 2 * 2 + (streak - 1) * 10 * lines;
            score += gained;
            flashes = cleared.map(([r, c]) => ({ r, c, color: before[r][c] ?? piece.color, t: 0 }));
            popText = { text: `${lines > 1 ? `${lines} lines! ` : ""}+${gained}${streak > 1 ? `  streak x${streak}` : ""}`, t: 0 };
            playSuccess();
        } else {
            streak = 0;
            playPop();
        }
        if (tray.every((p) => p === null)) dealTray();
        updateScore();
        checkGameOver();
        persist();
    }

    // --- Rendering --------------------------------------------------------

    function drawCell(x: number, y: number, size: number, color: number, alpha = 1): void {
        const [light, dark] = COLORS[color];
        ctx.globalAlpha = alpha;
        bubblyRect(ctx, x + 1.5, y + 1.5, size - 3, size - 3, {
            fill: diagonalGradient(ctx, x, y, size, size, light, dark),
            radius: size * 0.22,
            lineWidth: Math.max(1.5, size * 0.07),
        });
        ctx.globalAlpha = 1;
    }

    function trayPieceOrigin(slot: number, piece: Piece): { x: number; y: number } {
        const cx = TRAY_SLOT_W * slot + TRAY_SLOT_W / 2;
        const cy = TRAY_Y + 60;
        return { x: cx - (piece.cols * TRAY_CELL) / 2, y: cy - (piece.rows * TRAY_CELL) / 2 };
    }

    function render(): void {
        ctx.fillStyle = "#120f2b";
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        // Grid
        bubblyRect(ctx, GRID_X - 6, GRID_Y - 6, GRID * CELL + 12, GRID * CELL + 12, { fill: "#0b0920", radius: 12, lineWidth: 3 });
        for (let r = 0; r < GRID; r++) {
            for (let c = 0; c < GRID; c++) {
                const x = GRID_X + c * CELL, y = GRID_Y + r * CELL;
                const v = board[r][c];
                if (v === null) {
                    ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
                    ctx.fillRect(x + 2, y + 2, CELL - 4, CELL - 4);
                } else {
                    drawCell(x, y, CELL, v);
                }
            }
        }

        // Clearing flash
        for (const f of flashes) {
            const k = f.t / 18;
            drawCell(GRID_X + f.c * CELL, GRID_Y + f.r * CELL, CELL, f.color, 1 - k);
            ctx.fillStyle = `rgba(255, 255, 255, ${0.6 * (1 - k)})`;
            ctx.fillRect(GRID_X + f.c * CELL + 2, GRID_Y + f.r * CELL + 2, CELL - 4, CELL - 4);
        }

        // Ghost preview + highlight of lines the drop would complete.
        if (drag) {
            const piece = tray[drag.slot];
            if (piece) {
                const { row, col } = dropCell(piece, drag.x, drag.y);
                if (canPlace(board, piece.shape, row, col)) {
                    const trial = board.map((r) => r.slice());
                    const { cleared } = placeAndClear(trial, piece.shape, row, col, piece.color);
                    for (const [r, c] of cleared) {
                        ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
                        ctx.fillRect(GRID_X + c * CELL + 2, GRID_Y + r * CELL + 2, CELL - 4, CELL - 4);
                    }
                    for (const [r, c] of piece.shape) drawCell(GRID_X + (col + c) * CELL, GRID_Y + (row + r) * CELL, CELL, piece.color, 0.4);
                }
            }
        }

        // Tray
        ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
        ctx.fillRect(0, TRAY_Y, CANVAS_W, 120);
        tray.forEach((piece, slot) => {
            if (!piece || drag?.slot === slot) return;
            const o = trayPieceOrigin(slot, piece);
            const fits = fitsAnywhere(board, piece.shape);
            for (const [r, c] of piece.shape) drawCell(o.x + c * TRAY_CELL, o.y + r * TRAY_CELL, TRAY_CELL, piece.color, fits ? 1 : 0.35);
        });

        // The piece being dragged, full size, lifted above the pointer.
        if (drag) {
            const piece = tray[drag.slot];
            if (piece) {
                const left = drag.x - (piece.cols * CELL) / 2;
                const top = drag.y - DRAG_LIFT - (piece.rows * CELL) / 2;
                for (const [r, c] of piece.shape) drawCell(left + c * CELL, top + r * CELL, CELL, piece.color, 0.95);
            }
        }

        if (popText) {
            ctx.globalAlpha = Math.max(0, 1 - popText.t / 60);
            ctx.fillStyle = CANVAS_COLORS.warning;
            ctx.font = canvasFont(22, 700);
            ctx.textAlign = "center";
            ctx.fillText(popText.text, CANVAS_W / 2, GRID_Y - 18 - popText.t * 0.2);
            ctx.textAlign = "left";
            ctx.globalAlpha = 1;
        }
    }

    // Tiny animation loop just for flashes / score pop; idles otherwise.
    function startAnim(): void {
        if (rafId !== null) return;
        const tick = (): void => {
            rafId = null;
            flashes.forEach((f) => f.t++);
            flashes = flashes.filter((f) => f.t < 18);
            if (popText) {
                popText.t++;
                if (popText.t > 60) popText = null;
            }
            render();
            if (flashes.length || popText || drag) rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
    }

    // --- Input ------------------------------------------------------------

    function toLogical(event: PointerEvent): { x: number; y: number } {
        const rect = canvas.getBoundingClientRect();
        return {
            x: ((event.clientX - rect.left) / rect.width) * CANVAS_W,
            y: ((event.clientY - rect.top) / rect.height) * CANVAS_H,
        };
    }

    function onPointerDown(event: PointerEvent): void {
        if (!playing) return;
        const p = toLogical(event);
        if (p.y < TRAY_Y) return;
        const slot = Math.min(2, Math.max(0, Math.floor(p.x / TRAY_SLOT_W)));
        if (!tray[slot]) return;
        canvas.setPointerCapture(event.pointerId);
        drag = { slot, x: p.x, y: p.y };
        playPop();
        startAnim();
    }

    function onPointerMove(event: PointerEvent): void {
        if (!drag) return;
        const p = toLogical(event);
        drag.x = p.x;
        drag.y = p.y;
        startAnim();
    }

    function onPointerUp(): void {
        if (!drag) return;
        const { slot, x, y } = drag;
        drag = null;
        tryPlace(slot, x, y);
        startAnim();
    }

    function onPointerCancel(): void {
        drag = null;
        startAnim();
    }

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerCancel);
    actionBtn.addEventListener("click", newGame);
    restartBtn.addEventListener("click", newGame);

    const best = getHighScore(HIGH_SCORE_KEY);
    highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
    const saved = loadGame<Saved>(SAVE_ID);
    if (saved && saved.board?.length === GRID) {
        // Jump straight back into the saved board.
        board = saved.board;
        tray = saved.tray;
        score = saved.score;
        streak = saved.streak;
        flashes = [];
        popText = null;
        drag = null;
        playing = true;
        updateScore();
        popupEl.classList.add("hidden");
        startAnim();
    } else {
        dealTray();
        render();
    }

    return () => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        destroyCanvas();
    };
}
