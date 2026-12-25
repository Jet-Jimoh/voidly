import { getHighScore, updateHighScore } from "../../shared/highscore";
import { $ } from "../../src/dom";
import { bubblyRect, diagonalGradient, shade, canvasFont, bubblyPanel, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { createTouchPad } from "../../shared/touch-pad";
import { createPause } from "../../shared/pause";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";

const COLS = 10;
const ROWS = 20;
const BLOCK = 24;
const CANVAS_W = COLS * BLOCK;
const CANVAS_H = ROWS * BLOCK;
const HIGH_SCORE_KEY = "tetris:best-score";
const LINE_SCORES = [0, 100, 300, 500, 800];

const NEXT_CANVAS_SIZE = 96;
const NEXT_BLOCK = 20;

const SHAPES = {
    I: [
        [0, 0, 0, 0],
        [1, 1, 1, 1],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
    ],
    J: [
        [1, 0, 0],
        [1, 1, 1],
        [0, 0, 0],
    ],
    L: [
        [0, 0, 1],
        [1, 1, 1],
        [0, 0, 0],
    ],
    O: [
        [1, 1],
        [1, 1],
    ],
    S: [
        [0, 1, 1],
        [1, 1, 0],
        [0, 0, 0],
    ],
    T: [
        [0, 1, 0],
        [1, 1, 1],
        [0, 0, 0],
    ],
    Z: [
        [1, 1, 0],
        [0, 1, 1],
        [0, 0, 0],
    ],
} as const;

type PieceType = keyof typeof SHAPES;

const COLORS: Record<PieceType, string> = {
    I: "#22d3ee",
    J: "#3b82f6",
    L: "#60a5fa",
    O: "#b794f6",
    S: "#34e5b0",
    T: "#8b5cf6",
    Z: "#ec4899",
};

type Cell = string | 0;

interface Piece {
    type: PieceType;
    shape: number[][];
    row: number;
    col: number;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Tetris</h1>
    <p>Arrows/WASD to move &amp; rotate, Space to hard drop</p>
    <div class="tetris-layout">
        <div class="canvas-wrap">
            <canvas id="gameCanvas" width="240" height="480"></canvas>
            <div class="game-popup" id="popup">
                <div class="game-popup-card">
                    <p id="popupMessage">Get Ready!</p>
                    <p id="highScore" class="high-score">Best: --</p>
                    <button id="actionBtn" class="btn-danger">Start</button>
                </div>
            </div>
        </div>
        <div class="next-panel">
            <p class="next-label">Next</p>
            <canvas id="nextCanvas" width="${NEXT_CANVAS_SIZE}" height="${NEXT_CANVAS_SIZE}"></canvas>
        </div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render());
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => hasStarted && !gameOver });
    const nextCanvas = $<HTMLCanvasElement>(shadow, "#nextCanvas");
    const { ctx: nextCtx, destroy: destroyNextCanvas } = setupResponsiveCanvas(
        nextCanvas,
        NEXT_CANVAS_SIZE,
        NEXT_CANVAS_SIZE,
        () => drawNextPreview()
    );
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");

    function createEmptyGrid(): Cell[][] {
        return Array.from({ length: ROWS }, () => Array<Cell>(COLS).fill(0));
    }

    function spawnPiece(): Piece {
        const types = Object.keys(SHAPES) as PieceType[];
        const type = types[Math.floor(Math.random() * types.length)];
        const shape = SHAPES[type].map((row) => [...row]);
        const col = Math.floor((COLS - shape[0].length) / 2);
        return { type, shape, row: 0, col };
    }

    // Promotes the previewed "next" piece to "current" and rolls a fresh
    // next one, so the preview always shows what's actually coming up.
    function advancePiece(): Piece {
        const upcoming = next;
        next = spawnPiece();
        drawNextPreview();
        return upcoming;
    }

    let grid: Cell[][] = createEmptyGrid();
    let current: Piece = spawnPiece();
    let next: Piece = spawnPiece();
    let score = 0;
    let level = 1;
    let lines = 0;
    let gameOver = false;
    let hasStarted = false;
    let dropTimer: ReturnType<typeof setTimeout> | null = null;

    function rotateMatrix(matrix: number[][]): number[][] {
        const n = matrix.length;
        const result = Array.from({ length: n }, () => Array(n).fill(0));
        for (let r = 0; r < n; r++) {
            for (let c = 0; c < n; c++) {
                result[c][n - 1 - r] = matrix[r][c];
            }
        }
        return result;
    }

    function collides(shape: number[][], row: number, col: number): boolean {
        for (let r = 0; r < shape.length; r++) {
            for (let c = 0; c < shape[r].length; c++) {
                if (!shape[r][c]) continue;
                const boardRow = row + r;
                const boardCol = col + c;
                if (boardCol < 0 || boardCol >= COLS || boardRow >= ROWS) return true;
                if (boardRow >= 0 && grid[boardRow][boardCol]) return true;
            }
        }
        return false;
    }

    function forEachCell(piece: Piece, cb: (r: number, c: number) => void): void {
        for (let r = 0; r < piece.shape.length; r++) {
            for (let c = 0; c < piece.shape[r].length; c++) {
                if (piece.shape[r][c]) cb(r, c);
            }
        }
    }

    function tryMove(dr: number, dc: number): boolean {
        const newRow = current.row + dr;
        const newCol = current.col + dc;
        if (collides(current.shape, newRow, newCol)) return false;
        current.row = newRow;
        current.col = newCol;
        return true;
    }

    function tryRotate(): void {
        const rotated = rotateMatrix(current.shape);
        const kicks = [0, -1, 1, -2, 2];
        for (const kick of kicks) {
            if (!collides(rotated, current.row, current.col + kick)) {
                current.shape = rotated;
                current.col += kick;
                return;
            }
        }
    }

    function hardDrop(): void {
        while (tryMove(1, 0)) {
            score += 2;
        }
        lockPiece();
    }

    function lockPiece(): void {
        forEachCell(current, (r, c) => {
            const row = current.row + r;
            const col = current.col + c;
            if (row >= 0) grid[row][col] = COLORS[current.type];
        });

        const cleared = clearLines();
        if (cleared > 0) applyScore(cleared);

        current = advancePiece();
        if (collides(current.shape, current.row, current.col)) {
            endGame();
        }
    }

    function clearLines(): number {
        let cleared = 0;
        let r = ROWS - 1;
        while (r >= 0) {
            if (grid[r].every((cell) => cell !== 0)) {
                grid.splice(r, 1);
                grid.unshift(Array<Cell>(COLS).fill(0));
                cleared++;
            } else {
                r--;
            }
        }
        return cleared;
    }

    function applyScore(cleared: number): void {
        lines += cleared;
        const points = LINE_SCORES[cleared] ?? LINE_SCORES[LINE_SCORES.length - 1];
        score += points * level;
        level = Math.floor(lines / 10) + 1;
    }

    function dropInterval(): number {
        return Math.max(120, 800 - (level - 1) * 60);
    }

    function scheduleDrop(): void {
        if (dropTimer) clearTimeout(dropTimer);
        dropTimer = setTimeout(tick, dropInterval());
    }

    function tick(): void {
        if (gameOver) return;
        if (pause.paused) return scheduleDrop();
        if (!tryMove(1, 0)) lockPiece();
        render();
        if (!gameOver) scheduleDrop();
    }

    function showPopup(message: string, buttonLabel: string): void {
        popupMessageEl.textContent = message;
        actionBtn.textContent = buttonLabel;
        popupEl.classList.remove("hidden");
    }

    function hidePopup(): void {
        popupEl.classList.add("hidden");
    }

    function endGame(): void {
        gameOver = true;
        if (dropTimer) clearTimeout(dropTimer);
        render();

        const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, score, "max");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);

        showPopup(`Game Over! Score: ${score}`, "Restart");
    }

    function drawBlock(col: number, row: number, color: string): void {
        const x = col * BLOCK + 2;
        const y = row * BLOCK + 2;
        const size = BLOCK - 4;
        bubblyRect(ctx, x, y, size, size, {
            fill: diagonalGradient(ctx, x, y, size, size, shade(color, 25), shade(color, -20)),
            radius: BLOCK * 0.2,
            lineWidth: Math.max(1.5, BLOCK * 0.08),
        });
    }

    function drawNextPreview(): void {
        nextCtx.clearRect(0, 0, NEXT_CANVAS_SIZE, NEXT_CANVAS_SIZE);
        bubblyPanel(nextCtx, 2, 2, NEXT_CANVAS_SIZE - 4, NEXT_CANVAS_SIZE - 4, {
            fill: "rgba(10, 8, 23, 0.72)",
            outline: CANVAS_COLORS.purple,
            radius: 10,
            lineWidth: 2,
        });

        const shape = SHAPES[next.type];
        let minRow = Infinity, maxRow = -Infinity, minCol = Infinity, maxCol = -Infinity;
        for (let r = 0; r < shape.length; r++) {
            for (let c = 0; c < shape[r].length; c++) {
                if (!shape[r][c]) continue;
                minRow = Math.min(minRow, r);
                maxRow = Math.max(maxRow, r);
                minCol = Math.min(minCol, c);
                maxCol = Math.max(maxCol, c);
            }
        }

        const pieceW = (maxCol - minCol + 1) * NEXT_BLOCK;
        const pieceH = (maxRow - minRow + 1) * NEXT_BLOCK;
        const offsetX = (NEXT_CANVAS_SIZE - pieceW) / 2;
        const offsetY = (NEXT_CANVAS_SIZE - pieceH) / 2;
        const color = COLORS[next.type];

        for (let r = 0; r < shape.length; r++) {
            for (let c = 0; c < shape[r].length; c++) {
                if (!shape[r][c]) continue;
                const x = offsetX + (c - minCol) * NEXT_BLOCK + 2;
                const y = offsetY + (r - minRow) * NEXT_BLOCK + 2;
                const size = NEXT_BLOCK - 4;
                bubblyRect(nextCtx, x, y, size, size, {
                    fill: diagonalGradient(nextCtx, x, y, size, size, shade(color, 25), shade(color, -20)),
                    radius: NEXT_BLOCK * 0.2,
                    lineWidth: Math.max(1.5, NEXT_BLOCK * 0.08),
                });
            }
        }
    }

    function drawHud(): void {
        bubblyPanel(ctx, 2, 2, CANVAS_W - 4, 30, { fill: "rgba(10, 8, 23, 0.72)", outline: CANVAS_COLORS.purple, radius: 8, lineWidth: 2 });
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(10, 600);
        ctx.textBaseline = "top";
        ctx.fillText(`Score: ${score}`, 8, 6);
        ctx.fillText(`Level: ${level}  Lines: ${lines}`, 8, 18);
    }

    function render(): void {
        ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

        for (let r = 0; r < ROWS; r++) {
            for (let c = 0; c < COLS; c++) {
                const cell = grid[r][c];
                if (cell) drawBlock(c, r, cell);
            }
        }

        if (!gameOver) {
            forEachCell(current, (r, c) => {
                drawBlock(current.col + c, current.row + r, COLORS[current.type]);
            });
        }

        ctx.strokeStyle = "rgba(255, 255, 255, 0.04)";
        for (let c = 0; c <= COLS; c++) {
            ctx.beginPath();
            ctx.moveTo(c * BLOCK, 0);
            ctx.lineTo(c * BLOCK, CANVAS_H);
            ctx.stroke();
        }
        for (let r = 0; r <= ROWS; r++) {
            ctx.beginPath();
            ctx.moveTo(0, r * BLOCK);
            ctx.lineTo(CANVAS_W, r * BLOCK);
            ctx.stroke();
        }

        drawHud();
    }

    function setupBoard(): void {
        grid = createEmptyGrid();
        current = spawnPiece();
        next = spawnPiece();
        drawNextPreview();
        score = 0;
        level = 1;
        lines = 0;
        gameOver = false;

        const best = getHighScore(HIGH_SCORE_KEY);
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
        highScoreEl.classList.remove("is-new-record");

        render();
    }

    function beginRun(): void {
        setupBoard();
        hasStarted = true;
        hidePopup();
        scheduleDrop();
    }

    function moveLeft(): void {
        if (!hasStarted || gameOver) return;
        tryMove(0, -1);
        render();
    }

    function moveRight(): void {
        if (!hasStarted || gameOver) return;
        tryMove(0, 1);
        render();
    }

    function softDrop(): void {
        if (!hasStarted || gameOver) return;
        if (!tryMove(1, 0)) lockPiece();
        render();
        scheduleDrop();
    }

    function rotatePiece(): void {
        if (!hasStarted || gameOver) return;
        tryRotate();
        render();
    }

    function doHardDrop(): void {
        if (!hasStarted || gameOver) return;
        hardDrop();
        render();
        scheduleDrop();
    }

    function handleKeydown(event: KeyboardEvent): void {
        if (!hasStarted || gameOver) return;

        switch (event.key) {
            case "ArrowLeft":
            case "a":
                event.preventDefault();
                moveLeft();
                break;
            case "ArrowRight":
            case "d":
                event.preventDefault();
                moveRight();
                break;
            case "ArrowDown":
            case "s":
                event.preventDefault();
                softDrop();
                break;
            case "ArrowUp":
            case "w":
                event.preventDefault();
                rotatePiece();
                break;
            case " ":
                event.preventDefault();
                doHardDrop();
                break;
        }
    }

    document.addEventListener("keydown", handleKeydown);
    actionBtn.addEventListener("click", beginRun);
    // Touch: hold the stick left/right/down to move (with auto-repeat);
    // buttons rotate and hard-drop.
    let stickDir: "left" | "right" | "down" | null = null;
    let repeatTimer: number | null = null;
    function setStickDir(dir: "left" | "right" | "down" | null): void {
        if (dir === stickDir) return;
        stickDir = dir;
        if (repeatTimer !== null) clearTimeout(repeatTimer);
        repeatTimer = null;
        if (!dir) return;
        const act = dir === "left" ? moveLeft : dir === "right" ? moveRight : softDrop;
        act();
        const again = (): void => {
            act();
            repeatTimer = window.setTimeout(again, dir === "down" ? 45 : 85);
        };
        repeatTimer = window.setTimeout(again, dir === "down" ? 120 : 210);
    }
    const pad = createTouchPad(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), {
        left: {
            stick: {
                onMove: (x, y) => {
                    const ax = Math.abs(x), ay = Math.abs(y);
                    setStickDir(ax < 0.4 && ay < 0.4 ? null : ax >= ay ? (x < 0 ? "left" : "right") : y > 0 ? "down" : null);
                },
            },
        },
        right: {
            buttons: [
                { label: "↻", aria: "Rotate", onDown: rotatePiece },
                { label: "⤓", aria: "Hard drop", size: "small", onDown: doHardDrop },
            ],
        },
    });

    setupBoard();

    // Survive a reload: keep the board and pieces, and come back paused.
    interface Saved { grid: Cell[][]; current: Piece; next: Piece; score: number; level: number; lines: number }
    const saved = loadGame<Saved>("tetris");
    if (saved && Array.isArray(saved.grid) && saved.grid.length === ROWS && saved.current && saved.next) {
        ({ grid, current, next, score, level, lines } = saved);
        hasStarted = true;
        hidePopup();
        drawNextPreview();
        render();
        scheduleDrop();
        pause.pause();
    }
    const keeper = autoSave<Saved>("tetris", () => (hasStarted && !gameOver ? { grid, current, next, score, level, lines } : null));

    return () => {
        keeper.stop();
        pause.destroy();
        pad.destroy();
        if (repeatTimer !== null) clearTimeout(repeatTimer);
        if (dropTimer) clearTimeout(dropTimer);
        document.removeEventListener("keydown", handleKeydown);
        destroyCanvas();
        destroyNextCanvas();
    };
}
