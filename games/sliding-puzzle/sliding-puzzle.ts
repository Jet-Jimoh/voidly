import { getHighScore, updateHighScore } from "../../shared/highscore";
import { perfFrom, reportSolve } from "../../shared/ranks";
import { $ } from "../../src/dom";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";

const SIZES = [3, 4, 5];
/** What each size is worth, and the number of moves that earns exactly that. */
const WORTH: Record<number, [number, number]> = { 3: [700, 50], 4: [1200, 170], 5: [1700, 420] };

const TEMPLATE = `
<div class="page-shell">
    <h1>Sliding Puzzle</h1>
    <p>Click a tile next to the gap to slide it — arrange the numbers in order</p>
    <p id="moves">Moves: 0</p>
    <p id="highScore" class="high-score">Best: --</p>
    <div class="sp-board" id="board"></div>
    <p id="message"></p>
    <div class="controls-row" id="sizes"><button class="mode-btn" data-size="3">3×3</button><button class="mode-btn" data-size="4">4×4</button><button class="mode-btn" data-size="5">5×5</button></div>
    <div class="controls-row">
        <button id="restartBtn" class="btn-danger">New Puzzle</button>
    </div>
</div>
`;

const SAVE_ID = "sliding-puzzle";

export function mount(shadow: ShadowRoot): void {
    shadow.innerHTML += TEMPLATE;

    const boardEl = $<HTMLDivElement>(shadow, "#board");
    const movesEl = $<HTMLParagraphElement>(shadow, "#moves");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const messageEl = $<HTMLParagraphElement>(shadow, "#message");
    const restartBtn = $<HTMLButtonElement>(shadow, "#restartBtn");

    let size = 4;
    // 4×4 keeps the record it always had.
    const highScoreKey = (): string => (size === 4 ? "sliding-puzzle:best-moves" : `sliding-puzzle:best-moves:${size}`);
    // board[i] holds the value shown at position i (0 = blank), row-major.
    let board: number[] = createSolved();
    let moves = 0;
    let won = false;

    function createSolved(): number[] {
        const values = Array.from({ length: size * size - 1 }, (_, i) => i + 1);
        values.push(0);
        return values;
    }

    function neighborsOf(index: number): number[] {
        const row = Math.floor(index / size);
        const col = index % size;
        const result: number[] = [];
        if (row > 0) result.push(index - size);
        if (row < size - 1) result.push(index + size);
        if (col > 0) result.push(index - 1);
        if (col < size - 1) result.push(index + 1);
        return result;
    }

    function shuffleFromSolved(): number[] {
        const values = createSolved();
        let blankIndex = values.indexOf(0);
        let lastIndex = -1;

        for (let i = 0; i < size * size * size * 4; i++) {
            const options = neighborsOf(blankIndex).filter((n) => n !== lastIndex);
            const next = options[Math.floor(Math.random() * options.length)];
            [values[blankIndex], values[next]] = [values[next], values[blankIndex]];
            lastIndex = blankIndex;
            blankIndex = next;
        }

        return values;
    }

    function isSolved(values: number[]): boolean {
        return values.every((v, i) => (i === values.length - 1 ? v === 0 : v === i + 1));
    }

    function showHighScore(): void {
        const best = getHighScore(highScoreKey());
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best} moves`;
        highScoreEl.classList.remove("is-new-record");
    }

    function buildBoard(): void {
        boardEl.innerHTML = "";
        boardEl.style.setProperty("--n", String(size));
        shadow.querySelectorAll<HTMLElement>("[data-size]").forEach((b) => b.classList.toggle("active", Number(b.dataset.size) === size));
        for (let i = 0; i < size * size; i++) {
            const tile = document.createElement("div");
            tile.classList.add("sp-tile");
            tile.dataset.index = String(i);
            tile.addEventListener("click", () => onTileClick(i));
            boardEl.appendChild(tile);
        }
    }

    function renderBoard(): void {
        boardEl.querySelectorAll<HTMLDivElement>(".sp-tile").forEach((tile) => {
            const i = Number(tile.dataset.index);
            const value = board[i];
            tile.classList.toggle("blank", value === 0);
            tile.textContent = value === 0 ? "" : String(value);
        });
    }

    function onTileClick(index: number): void {
        if (won) return;

        const blankIndex = board.indexOf(0);
        if (!neighborsOf(blankIndex).includes(index)) return;

        [board[blankIndex], board[index]] = [board[index], board[blankIndex]];
        moves++;
        movesEl.textContent = `Moves: ${moves}`;
        renderBoard();
        saveGame(SAVE_ID, { board, moves });

        if (isSolved(board)) {
            won = true;
            clearGame(SAVE_ID);
            messageEl.textContent = "🎉 Solved!";
            reportSolve("puzzlemania", "sliding-puzzle", perfFrom(...WORTH[size], moves), true);

            const { best, isNewRecord } = updateHighScore(highScoreKey(), moves, "min");
            highScoreEl.textContent = isNewRecord ? `New Best: ${best} moves!` : `Best: ${best} moves`;
            highScoreEl.classList.toggle("is-new-record", isNewRecord);
        }
    }

    function newGame(): void {
        board = shuffleFromSolved();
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
    const saved = loadGame<{ board: number[]; moves: number }>(SAVE_ID);
    if (saved && Array.isArray(saved.board) && SIZES.includes(Math.sqrt(saved.board.length))) {
        board = saved.board;
        size = Math.sqrt(board.length);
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
