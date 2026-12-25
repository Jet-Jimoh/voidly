import { getHighScore, updateHighScore } from "../../shared/highscore";
import { perfFrom, reportSolve } from "../../shared/ranks";
import { $ } from "../../src/dom";
import { wireDifficultyButtons } from "../../shared/difficulty";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";

type Difficulty = "easy" | "medium" | "hard" | "expert";

// Grid size and mine count both scale with difficulty (classic Minesweeper
// style) — kept square so the existing responsive board CSS (aspect-ratio: 1)
// doesn't need a rectangular-grid special case.
const BOARD_CONFIG: Record<Difficulty, { size: number; mines: number }> = {
    easy: { size: 9, mines: 10 },
    medium: { size: 12, mines: 24 },
    hard: { size: 15, mines: 45 },
    expert: { size: 18, mines: 72 },
};
/** What clearing the field is worth, and the time in seconds that earns exactly that. */
const WORTH: Record<Difficulty, [number, number]> = { easy: [700, 60], medium: [1100, 170], hard: [1500, 330], expert: [1900, 600] };

interface MineCell {
    mine: boolean;
    revealed: boolean;
    flagged: boolean;
    adjacent: number;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Minesweeper</h1>
    <p>Click to reveal, right-click to flag — or toggle Flag Mode for touch</p>
    <div class="controls-row">
        <p id="timer">Time: 0s</p>
    </div>
    <div class="board-wrap" id="boardWrap">
        <div class="ms-board" id="board"></div>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready?</p>
                <p id="highScore" class="high-score">Best: --</p>
                <div class="controls-row" id="difficultyRow">
                    <button id="diffEasyBtn" class="mode-btn">Easy</button>
                    <button id="diffMediumBtn" class="mode-btn">Medium</button>
                    <button id="diffHardBtn" class="mode-btn">Hard</button>
                    <button id="diffExpertBtn" class="mode-btn">Expert</button>
                </div>
                <button id="actionBtn" class="btn-danger">Start</button>
            </div>
        </div>
    </div>
    <div class="controls-row">
        <button id="flagModeBtn" class="mode-btn">🚩 Flag Mode</button>
        <button id="restartBtn" class="btn-danger">New Game</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const boardEl = $<HTMLDivElement>(shadow, "#board");
    const timerEl = $<HTMLParagraphElement>(shadow, "#timer");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const flagModeBtn = $<HTMLButtonElement>(shadow, "#flagModeBtn");
    const restartBtn = $<HTMLButtonElement>(shadow, "#restartBtn");

    let difficulty: Difficulty = "easy";
    let size = BOARD_CONFIG[difficulty].size;
    let mines = BOARD_CONFIG[difficulty].mines;
    let board: MineCell[][] = createEmptyBoard();
    let minesPlaced = false;
    let gameOver = false;
    let hasStarted = false;
    let revealedCount = 0;
    let flagMode = false;
    let startTime = 0;
    let timerInterval: ReturnType<typeof setInterval> | null = null;

    const highlightDifficulty = wireDifficultyButtons(
        {
            easy: $<HTMLButtonElement>(shadow, "#diffEasyBtn"),
            medium: $<HTMLButtonElement>(shadow, "#diffMediumBtn"),
            hard: $<HTMLButtonElement>(shadow, "#diffHardBtn"),
            expert: $<HTMLButtonElement>(shadow, "#diffExpertBtn"),
        },
        (next) => {
            difficulty = next;
            highlightDifficulty(difficulty);
            size = BOARD_CONFIG[difficulty].size;
            mines = BOARD_CONFIG[difficulty].mines;
            prepareRound();
        }
    );

    function createEmptyBoard(): MineCell[][] {
        return Array.from({ length: size }, () =>
            Array.from({ length: size }, () => ({ mine: false, revealed: false, flagged: false, adjacent: 0 }))
        );
    }

    function inBounds(r: number, c: number): boolean {
        return r >= 0 && r < size && c >= 0 && c < size;
    }

    function neighbors(r: number, c: number): [number, number][] {
        const result: [number, number][] = [];
        for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
                if (dr === 0 && dc === 0) continue;
                const nr = r + dr;
                const nc = c + dc;
                if (inBounds(nr, nc)) result.push([nr, nc]);
            }
        }
        return result;
    }

    function placeMines(excludeR: number, excludeC: number): void {
        const excluded = new Set(neighbors(excludeR, excludeC).map(([r, c]) => `${r},${c}`));
        excluded.add(`${excludeR},${excludeC}`);

        let placed = 0;
        while (placed < mines) {
            const r = Math.floor(Math.random() * size);
            const c = Math.floor(Math.random() * size);
            const key = `${r},${c}`;
            if (excluded.has(key) || board[r][c].mine) continue;
            board[r][c].mine = true;
            placed++;
        }

        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                board[r][c].adjacent = neighbors(r, c).filter(([nr, nc]) => board[nr][nc].mine).length;
            }
        }
    }

    function revealCell(r: number, c: number): void {
        const cell = board[r][c];
        if (cell.revealed || cell.flagged) return;

        cell.revealed = true;
        revealedCount++;

        if (cell.adjacent === 0 && !cell.mine) {
            neighbors(r, c).forEach(([nr, nc]) => revealCell(nr, nc));
        }
    }

    // Time already spent on a resumed field.
    let carriedSeconds = 0;

    // A field in progress (mines placed, not finished) survives a reload.
    const SAVE_ID = "minesweeper";
    interface Saved { difficulty: Difficulty; board: MineCell[][]; revealedCount: number; seconds: number }
    function persist(): void {
        if (gameOver || !minesPlaced) return clearGame(SAVE_ID);
        saveGame<Saved>(SAVE_ID, { difficulty, board, revealedCount, seconds: timerInterval ? Math.floor((Date.now() - startTime) / 1000) : carriedSeconds });
    }

    function startTimer(): void {
        startTime = Date.now() - carriedSeconds * 1000;
        timerEl.textContent = `Time: ${carriedSeconds}s`;
        timerInterval = setInterval(() => {
            const elapsed = Math.floor((Date.now() - startTime) / 1000);
            timerEl.textContent = `Time: ${elapsed}s`;
        }, 1000);
    }

    function stopTimer(): void {
        if (timerInterval) clearInterval(timerInterval);
        timerInterval = null;
    }

    function highScoreKey(): string {
        return `minesweeper:best-time-sec:${difficulty}`;
    }

    function showHighScore(): void {
        const best = getHighScore(highScoreKey());
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}s`;
        highScoreEl.classList.remove("is-new-record");
    }

    function toggleFlag(r: number, c: number): void {
        if (!hasStarted || gameOver) return;
        const cell = board[r][c];
        if (cell.revealed) return;
        cell.flagged = !cell.flagged;
        renderBoard();
        persist();
    }

    function loseGame(explodedR: number, explodedC: number): void {
        gameOver = true;
        stopTimer();

        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                if (board[r][c].mine) board[r][c].revealed = true;
            }
        }

        renderBoard(explodedR, explodedC);
        persist();
        reportSolve("puzzlemania", "minesweeper", WORTH[difficulty][0], false);
        showPopup("💥 Boom! Game Over.", "Try Again");
    }

    function winGame(): void {
        gameOver = true;
        stopTimer();

        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                if (board[r][c].mine) board[r][c].flagged = true;
            }
        }

        renderBoard();
        persist();

        const elapsedSec = Math.floor((Date.now() - startTime) / 1000);
        const { best, isNewRecord } = updateHighScore(highScoreKey(), elapsedSec, "min");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}s!` : `Best: ${best}s`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);

        reportSolve("puzzlemania", "minesweeper", perfFrom(...WORTH[difficulty], elapsedSec), true);
        showPopup(`🎉 You cleared the field in ${elapsedSec}s!`, "Play Again");
    }

    function onCellClick(r: number, c: number): void {
        if (!hasStarted || gameOver) return;

        if (flagMode) {
            toggleFlag(r, c);
            return;
        }

        const cell = board[r][c];
        if (cell.flagged || cell.revealed) return;

        if (!minesPlaced) {
            placeMines(r, c);
            minesPlaced = true;
            startTimer();
        }

        if (cell.mine) {
            cell.revealed = true;
            loseGame(r, c);
            return;
        }

        revealCell(r, c);
        renderBoard();

        if (revealedCount === size * size - mines) {
            winGame();
        } else persist();
    }

    function buildBoard(): void {
        boardEl.style.setProperty("--size", String(size));
        boardEl.innerHTML = "";
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                const cellEl = document.createElement("div");
                cellEl.classList.add("ms-cell");
                cellEl.dataset.row = String(r);
                cellEl.dataset.col = String(c);
                cellEl.addEventListener("click", () => onCellClick(r, c));
                cellEl.addEventListener("contextmenu", (event) => {
                    event.preventDefault();
                    toggleFlag(r, c);
                });
                boardEl.appendChild(cellEl);
            }
        }
    }

    function renderBoard(explodedR?: number, explodedC?: number): void {
        boardEl.querySelectorAll<HTMLDivElement>(".ms-cell").forEach((cellEl) => {
            const r = Number(cellEl.dataset.row);
            const c = Number(cellEl.dataset.col);
            const cell = board[r][c];

            cellEl.className = "ms-cell";
            cellEl.textContent = "";

            if (cell.revealed) {
                cellEl.classList.add("revealed");
                if (cell.mine) {
                    cellEl.classList.add("mine");
                    cellEl.textContent = "💣";
                    if (r === explodedR && c === explodedC) cellEl.classList.add("exploded");
                } else if (cell.adjacent > 0) {
                    cellEl.textContent = String(cell.adjacent);
                    cellEl.classList.add(`n${cell.adjacent}`);
                }
            } else if (cell.flagged) {
                cellEl.textContent = "🚩";
            }
        });
    }

    function toggleFlagMode(): void {
        flagMode = !flagMode;
        flagModeBtn.classList.toggle("active", flagMode);
        flagModeBtn.textContent = flagMode ? "🚩 Flag Mode: ON" : "🚩 Flag Mode";
    }

    function showPopup(message: string, buttonLabel: string): void {
        popupMessageEl.textContent = message;
        actionBtn.textContent = buttonLabel;
        popupEl.classList.remove("hidden");
    }

    function hidePopup(): void {
        popupEl.classList.add("hidden");
    }

    // Rebuilds an empty field for the current difficulty and shows it behind
    // the Ready popup — mines aren't placed and the clock doesn't start
    // until the first cell click after Start (same as before), it just
    // can't happen at all until Start is clicked.
    function prepareRound(): void {
        hasStarted = false;
        carriedSeconds = 0;
        board = createEmptyBoard();
        minesPlaced = false;
        gameOver = false;
        revealedCount = 0;
        stopTimer();
        timerEl.textContent = "Time: 0s";
        showHighScore();
        buildBoard();
        renderBoard();
        showPopup("Ready?", "Start");
        persist();
    }

    function beginRun(): void {
        hasStarted = true;
        hidePopup();
        // A resumed field picks its clock back up.
        if (minesPlaced && !gameOver && !timerInterval) startTimer();
    }

    restartBtn.addEventListener("click", prepareRound);
    actionBtn.addEventListener("click", beginRun);
    flagModeBtn.addEventListener("click", toggleFlagMode);

    const saved = loadGame<Saved>(SAVE_ID);
    if (saved && saved.board?.length && saved.difficulty in BOARD_CONFIG) {
        difficulty = saved.difficulty;
        size = BOARD_CONFIG[difficulty].size;
        mines = BOARD_CONFIG[difficulty].mines;
        board = saved.board;
        revealedCount = saved.revealedCount;
        minesPlaced = true;
        gameOver = false;
        hasStarted = false;
        carriedSeconds = saved.seconds;
        timerEl.textContent = `Time: ${carriedSeconds}s`;
        highlightDifficulty(difficulty);
        showHighScore();
        buildBoard();
        renderBoard();
        showPopup("Resume your game?", "Resume");
    } else {
        highlightDifficulty(difficulty);
        prepareRound();
    }

    const onHide = (): void => { if (timerInterval) persist(); };
    window.addEventListener("pagehide", onHide);

    return () => {
        onHide();
        window.removeEventListener("pagehide", onHide);
        stopTimer();
    };
}
