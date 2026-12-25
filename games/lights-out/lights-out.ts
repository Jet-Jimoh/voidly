import { getHighScore, updateHighScore } from "../../shared/highscore";
import { perfFrom, reportSolve } from "../../shared/ranks";
import { $ } from "../../src/dom";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";

const SIZES = [3, 5, 6, 7];
/** What each size is worth, and the number of moves that earns exactly that. */
const WORTH: Record<number, [number, number]> = { 3: [600, 8], 5: [1050, 24], 6: [1400, 42], 7: [1750, 70] };

const TEMPLATE = `
<div class="page-shell">
    <h1>Lights Out</h1>
    <p>Click a light to toggle it and its neighbors — turn them all off</p>
    <p id="moves">Moves: 0</p>
    <p id="highScore" class="high-score">Best: --</p>
    <div class="lo-board" id="board"></div>
    <p id="message"></p>
    <div class="controls-row" id="sizes"><button class="mode-btn" data-size="3">3×3</button><button class="mode-btn" data-size="5">5×5</button><button class="mode-btn" data-size="6">6×6</button><button class="mode-btn" data-size="7">7×7</button></div>
    <div class="controls-row">
        <button id="restartBtn" class="btn-danger">New Puzzle</button>
    </div>
</div>
`;

const SAVE_ID = "lights-out";

export function mount(shadow: ShadowRoot): void {
    shadow.innerHTML += TEMPLATE;

    const boardEl = $<HTMLDivElement>(shadow, "#board");
    const movesEl = $<HTMLParagraphElement>(shadow, "#moves");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const messageEl = $<HTMLParagraphElement>(shadow, "#message");
    const restartBtn = $<HTMLButtonElement>(shadow, "#restartBtn");

    let size = 5;
    // 5×5 keeps the record it always had.
    const highScoreKey = (): string => (size === 5 ? "lights-out:best-moves" : `lights-out:best-moves:${size}`);
    let board: boolean[][] = createEmptyBoard();
    let moves = 0;
    let won = false;

    function createEmptyBoard(): boolean[][] {
        return Array.from({ length: size }, () => Array(size).fill(false));
    }

    function toggle(b: boolean[][], r: number, c: number): void {
        const cells: [number, number][] = [
            [r, c],
            [r - 1, c],
            [r + 1, c],
            [r, c - 1],
            [r, c + 1],
        ];
        for (const [nr, nc] of cells) {
            if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
                b[nr][nc] = !b[nr][nc];
            }
        }
    }

    function isSolved(b: boolean[][]): boolean {
        return b.every((row) => row.every((v) => !v));
    }

    function generatePuzzle(): boolean[][] {
        const b = createEmptyBoard();
        const shuffleClicks = Math.round(size * size * (0.8 + Math.random() * 0.4));
        for (let i = 0; i < shuffleClicks; i++) {
            const r = Math.floor(Math.random() * size);
            const c = Math.floor(Math.random() * size);
            toggle(b, r, c);
        }
        return isSolved(b) ? generatePuzzle() : b;
    }

    function buildBoard(): void {
        boardEl.innerHTML = "";
        boardEl.style.setProperty("--n", String(size));
        shadow.querySelectorAll<HTMLElement>("[data-size]").forEach((b) => b.classList.toggle("active", Number(b.dataset.size) === size));
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                const cell = document.createElement("div");
                cell.classList.add("lo-cell");
                cell.dataset.row = String(r);
                cell.dataset.col = String(c);
                cell.addEventListener("click", () => onCellClick(r, c));
                boardEl.appendChild(cell);
            }
        }
    }

    function renderBoard(): void {
        boardEl.querySelectorAll<HTMLDivElement>(".lo-cell").forEach((cell) => {
            const r = Number(cell.dataset.row);
            const c = Number(cell.dataset.col);
            cell.classList.toggle("on", board[r][c]);
        });
    }

    function showHighScore(): void {
        const best = getHighScore(highScoreKey());
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best} moves`;
        highScoreEl.classList.remove("is-new-record");
    }

    function onCellClick(r: number, c: number): void {
        if (won) return;

        toggle(board, r, c);
        moves++;
        movesEl.textContent = `Moves: ${moves}`;
        renderBoard();
        saveGame(SAVE_ID, { board, moves });

        if (isSolved(board)) {
            won = true;
            clearGame(SAVE_ID);
            messageEl.textContent = "🎉 Lights out — solved!";
            reportSolve("puzzlemania", "lights-out", perfFrom(...WORTH[size], moves), true);

            const { best, isNewRecord } = updateHighScore(highScoreKey(), moves, "min");
            highScoreEl.textContent = isNewRecord ? `New Best: ${best} moves!` : `Best: ${best} moves`;
            highScoreEl.classList.toggle("is-new-record", isNewRecord);
        }
    }

    function newGame(): void {
        board = generatePuzzle();
        moves = 0;
        won = false;
        movesEl.textContent = "Moves: 0";
        messageEl.textContent = "";
        showHighScore();
        renderBoard();
        saveGame(SAVE_ID, { board, moves });
    }

    restartBtn.addEventListener("click", newGame);
    shadow.querySelectorAll<HTMLElement>("[data-size]").forEach((b) => b.addEventListener("click", () => {
        size = Number(b.dataset.size);
        buildBoard();
        newGame();
    }));

    // Pick up an unfinished puzzle where it was left.
    const saved = loadGame<{ board: boolean[][]; moves: number }>(SAVE_ID);
    if (saved && SIZES.includes(saved.board?.length)) {
        board = saved.board;
        size = board.length;
        buildBoard();
        moves = saved.moves;
        movesEl.textContent = `Moves: ${moves}`;
        showHighScore();
        renderBoard();
    } else {
        buildBoard();
        newGame();
    }
}
