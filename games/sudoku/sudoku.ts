import { getHighScore, updateHighScore } from "../../shared/highscore";
import { perfFrom, reportSolve } from "../../shared/ranks";
import { $ } from "../../src/dom";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";

const SIZE = 9;
const BOX = 3;
type Difficulty = "easy" | "normal" | "hard" | "expert";

const TARGET_GIVENS: Record<Difficulty, number> = {
    easy: 42,
    normal: 34,
    hard: 27,
    expert: 23,
};
/** What a solve is worth, and the time in seconds that earns exactly that. */
const WORTH: Record<Difficulty, [number, number]> = { easy: [750, 420], normal: [1050, 600], hard: [1400, 900], expert: [1800, 1300] };

type Grid = number[][]; // 0 = empty

const TEMPLATE = `
<div class="page-shell">
    <h1>Sudoku</h1>
    <p>Fill every row, column, and 3x3 box with 1-9. Turn on Candidates (or press N) to pencil in notes.</p>
    <p id="timer">Time: 0s</p>
    <div class="board-wrap" id="boardWrap">
        <div class="su-board" id="board"></div>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready?</p>
                <p id="highScore" class="high-score">Best: --</p>
                <div class="controls-row" id="difficultyRow">
                    <button id="diffEasyBtn" class="diff-btn">Easy</button>
                    <button id="diffNormalBtn" class="diff-btn">Normal</button>
                    <button id="diffHardBtn" class="diff-btn">Hard</button>
                    <button id="diffExpertBtn" class="diff-btn">Expert</button>
                </div>
                <button id="actionBtn" class="btn-danger">Start</button>
            </div>
        </div>
    </div>
    <div class="su-numpad" id="numpad"></div>
    <div class="controls-row">
        <button id="candidateBtn" class="candidate-btn" aria-pressed="false">Candidates: Off</button>
        <button id="restartBtn" class="btn-danger">New Puzzle</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const boardEl = $<HTMLDivElement>(shadow, "#board");
    const numpadEl = $<HTMLDivElement>(shadow, "#numpad");
    const timerEl = $<HTMLParagraphElement>(shadow, "#timer");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const restartBtn = $<HTMLButtonElement>(shadow, "#restartBtn");
    const candidateBtn = $<HTMLButtonElement>(shadow, "#candidateBtn");
    const diffButtons: Record<Difficulty, HTMLButtonElement> = {
        easy: $<HTMLButtonElement>(shadow, "#diffEasyBtn"),
        normal: $<HTMLButtonElement>(shadow, "#diffNormalBtn"),
        hard: $<HTMLButtonElement>(shadow, "#diffHardBtn"),
        expert: $<HTMLButtonElement>(shadow, "#diffExpertBtn"),
    };

    let difficulty: Difficulty = "normal";
    let solution: Grid = createEmptyGrid();
    let given: boolean[][] = [];
    let values: Grid = createEmptyGrid();
    // Pencil-mark candidates per cell; only shown while the cell has no value.
    let notes: Set<number>[][] = createEmptyNotes();
    let candidateMode = false;
    let selected: { r: number; c: number } | null = null;
    let won = false;
    let hasStarted = false;
    let startTime = 0;
    let timerInterval: ReturnType<typeof setInterval> | null = null;

    function createEmptyGrid(): Grid {
        return Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
    }

    function createEmptyNotes(): Set<number>[][] {
        return Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => new Set<number>()));
    }

    function shuffled<T>(arr: T[]): T[] {
        const copy = [...arr];
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    }

    function isValidPlacement(grid: Grid, r: number, c: number, val: number): boolean {
        for (let i = 0; i < SIZE; i++) {
            if (grid[r][i] === val || grid[i][c] === val) return false;
        }
        const boxR = Math.floor(r / BOX) * BOX;
        const boxC = Math.floor(c / BOX) * BOX;
        for (let i = 0; i < BOX; i++) {
            for (let j = 0; j < BOX; j++) {
                if (grid[boxR + i][boxC + j] === val) return false;
            }
        }
        return true;
    }

    function findEmpty(grid: Grid): [number, number] | null {
        for (let r = 0; r < SIZE; r++) {
            for (let c = 0; c < SIZE; c++) {
                if (grid[r][c] === 0) return [r, c];
            }
        }
        return null;
    }

    function fillGrid(grid: Grid): boolean {
        const empty = findEmpty(grid);
        if (!empty) return true;
        const [r, c] = empty;

        for (const val of shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9])) {
            if (isValidPlacement(grid, r, c, val)) {
                grid[r][c] = val;
                if (fillGrid(grid)) return true;
                grid[r][c] = 0;
            }
        }
        return false;
    }

    // Counts solutions up to `limit`, stopping early once reached — used to
    // confirm a puzzle still has a unique solution after removing a clue.
    function countSolutions(grid: Grid, limit: number): number {
        const empty = findEmpty(grid);
        if (!empty) return 1;
        const [r, c] = empty;

        let count = 0;
        for (let val = 1; val <= 9; val++) {
            if (isValidPlacement(grid, r, c, val)) {
                grid[r][c] = val;
                count += countSolutions(grid, limit - count);
                grid[r][c] = 0;
                if (count >= limit) break;
            }
        }
        return count;
    }

    function generatePuzzle(diff: Difficulty): { puzzle: Grid; solved: Grid } {
        const solved = createEmptyGrid();
        fillGrid(solved);

        const puzzle = solved.map((row) => [...row]);
        const targetGivens = TARGET_GIVENS[diff];
        let givensLeft = SIZE * SIZE;

        const positions = shuffled(
            Array.from({ length: SIZE * SIZE }, (_, i) => [Math.floor(i / SIZE), i % SIZE] as [number, number])
        );

        for (const [r, c] of positions) {
            if (givensLeft <= targetGivens) break;
            if (puzzle[r][c] === 0) continue;

            const backup = puzzle[r][c];
            puzzle[r][c] = 0;

            const testGrid = puzzle.map((row) => [...row]);
            if (countSolutions(testGrid, 2) === 1) {
                givensLeft--;
            } else {
                puzzle[r][c] = backup;
            }
        }

        return { puzzle, solved };
    }

    function showHighScore(): void {
        const best = getHighScore(highScoreKey());
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}s`;
        highScoreEl.classList.remove("is-new-record");
    }

    function highScoreKey(): string {
        return `sudoku:best-time-sec:${difficulty}`;
    }

    // Time already spent on a resumed puzzle.
    let carriedSeconds = 0;

    function startTimer(): void {
        stopTimer();
        startTime = Date.now() - carriedSeconds * 1000;
        timerEl.textContent = `Time: ${carriedSeconds}s`;
        timerInterval = setInterval(() => {
            timerEl.textContent = `Time: ${Math.floor((Date.now() - startTime) / 1000)}s`;
        }, 1000);
    }

    function stopTimer(): void {
        if (timerInterval) clearInterval(timerInterval);
        timerInterval = null;
    }

    function buildBoard(): void {
        boardEl.innerHTML = "";
        for (let r = 0; r < SIZE; r++) {
            for (let c = 0; c < SIZE; c++) {
                const cell = document.createElement("div");
                cell.classList.add("su-cell");
                if (c === 2 || c === 5) cell.classList.add("border-right");
                if (r === 2 || r === 5) cell.classList.add("border-bottom");
                cell.dataset.row = String(r);
                cell.dataset.col = String(c);
                cell.addEventListener("click", () => selectCell(r, c));
                boardEl.appendChild(cell);
            }
        }
    }

    function buildNumpad(): void {
        numpadEl.innerHTML = "";
        for (let n = 1; n <= 9; n++) {
            const btn = document.createElement("button");
            btn.textContent = String(n);
            btn.addEventListener("click", () => placeValue(n));
            numpadEl.appendChild(btn);
        }
        const clearBtn = document.createElement("button");
        clearBtn.textContent = "✕";
        clearBtn.classList.add("btn-danger");
        clearBtn.addEventListener("click", () => placeValue(0));
        numpadEl.appendChild(clearBtn);
    }

    function hasConflict(r: number, c: number): boolean {
        const val = values[r][c];
        if (val === 0) return false;

        for (let i = 0; i < SIZE; i++) {
            if (i !== c && values[r][i] === val) return true;
            if (i !== r && values[i][c] === val) return true;
        }
        const boxR = Math.floor(r / BOX) * BOX;
        const boxC = Math.floor(c / BOX) * BOX;
        for (let i = 0; i < BOX; i++) {
            for (let j = 0; j < BOX; j++) {
                const rr = boxR + i;
                const cc = boxC + j;
                if ((rr !== r || cc !== c) && values[rr][cc] === val) return true;
            }
        }
        return false;
    }

    function renderBoard(): void {
        boardEl.querySelectorAll<HTMLDivElement>(".su-cell").forEach((cell) => {
            const r = Number(cell.dataset.row);
            const c = Number(cell.dataset.col);

            cell.classList.toggle("given", given[r][c]);
            cell.classList.toggle("selected", selected?.r === r && selected?.c === c);
            const val = values[r][c];
            const cellNotes = notes[r][c];
            if (val === 0 && cellNotes.size > 0) {
                cell.textContent = "";
                const grid = document.createElement("div");
                grid.className = "su-notes";
                for (let n = 1; n <= 9; n++) {
                    const mark = document.createElement("span");
                    mark.textContent = cellNotes.has(n) ? String(n) : "";
                    grid.appendChild(mark);
                }
                cell.appendChild(grid);
            } else {
                cell.textContent = val === 0 ? "" : String(val);
            }
            cell.classList.toggle("conflict", !given[r][c] && hasConflict(r, c));
        });
    }

    function selectCell(r: number, c: number): void {
        if (!hasStarted || won || given[r][c]) return;
        selected = { r, c };
        renderBoard();
    }

    function placeValue(val: number): void {
        if (!hasStarted || won || !selected) return;
        const { r, c } = selected;
        if (given[r][c]) return;

        if (candidateMode && val !== 0) {
            // Candidates only make sense in an empty cell.
            if (values[r][c] !== 0) return;
            const cellNotes = notes[r][c];
            if (cellNotes.has(val)) cellNotes.delete(val);
            else cellNotes.add(val);
            renderBoard();
            persist();
            return;
        }

        if (val === 0) {
            // Clear the value first; a second clear wipes the candidates too.
            if (values[r][c] !== 0) values[r][c] = 0;
            else notes[r][c].clear();
        } else {
            values[r][c] = val;
            removeCandidateFromPeers(r, c, val);
        }
        renderBoard();
        checkWin();
        persist();
    }

    // An unfinished puzzle (values, candidates, time) survives a reload.
    const SAVE_ID = "sudoku";
    interface Saved { difficulty: Difficulty; solution: Grid; values: Grid; given: boolean[][]; notes: number[][][]; seconds: number }
    function persist(): void {
        if (won) return clearGame(SAVE_ID);
        saveGame<Saved>(SAVE_ID, {
            difficulty, solution, values, given,
            notes: notes.map((row) => row.map((set) => [...set])),
            seconds: hasStarted ? Math.floor((Date.now() - startTime) / 1000) : carriedSeconds,
        });
    }

    function removeCandidateFromPeers(r: number, c: number, val: number): void {
        for (let i = 0; i < SIZE; i++) {
            notes[r][i].delete(val);
            notes[i][c].delete(val);
        }
        const boxR = Math.floor(r / BOX) * BOX;
        const boxC = Math.floor(c / BOX) * BOX;
        for (let i = 0; i < BOX; i++) {
            for (let j = 0; j < BOX; j++) notes[boxR + i][boxC + j].delete(val);
        }
    }

    function setCandidateMode(on: boolean): void {
        candidateMode = on;
        candidateBtn.textContent = on ? "Candidates: On" : "Candidates: Off";
        candidateBtn.classList.toggle("active", on);
        candidateBtn.setAttribute("aria-pressed", String(on));
        numpadEl.classList.toggle("candidate-mode", on);
    }

    function checkWin(): void {
        for (let r = 0; r < SIZE; r++) {
            for (let c = 0; c < SIZE; c++) {
                if (values[r][c] !== solution[r][c]) return;
            }
        }

        won = true;
        stopTimer();
        const elapsed = Math.floor((Date.now() - startTime) / 1000);

        const { best, isNewRecord } = updateHighScore(highScoreKey(), elapsed, "min");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}s!` : `Best: ${best}s`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);

        reportSolve("puzzlemania", "sudoku", perfFrom(...WORTH[difficulty], elapsed), true);
        showPopup(`🎉 Solved in ${elapsed}s!`, "Play Again");
    }

    function handleKeydown(event: KeyboardEvent): void {
        if (event.key === "n" || event.key === "N") {
            setCandidateMode(!candidateMode);
            return;
        }
        if (!selected) return;
        if (event.key >= "1" && event.key <= "9") {
            placeValue(Number(event.key));
        } else if (event.key === "Backspace" || event.key === "Delete" || event.key === "0") {
            placeValue(0);
        }
    }

    function showPopup(message: string, buttonLabel: string): void {
        popupMessageEl.textContent = message;
        actionBtn.textContent = buttonLabel;
        popupEl.classList.remove("hidden");
    }

    function hidePopup(): void {
        popupEl.classList.add("hidden");
    }

    // Generates and shows a fresh puzzle for the current difficulty, but
    // doesn't start the clock — it sits behind the Ready popup until Start
    // is actually clicked, so the timer never runs before the player says so.
    function prepareRound(): void {
        won = false;
        hasStarted = false;
        selected = null;
        stopTimer();
        timerEl.textContent = "Time: 0s";
        showHighScore();

        carriedSeconds = 0;
        const { puzzle, solved } = generatePuzzle(difficulty);
        solution = solved;
        values = puzzle.map((row) => [...row]);
        notes = createEmptyNotes();
        given = puzzle.map((row) => row.map((v) => v !== 0));

        renderBoard();
        showPopup("Ready?", "Start");
        persist();
    }

    function beginRun(): void {
        hasStarted = true;
        hidePopup();
        startTimer();
    }

    function setDifficulty(next: Difficulty): void {
        difficulty = next;
        (Object.keys(diffButtons) as Difficulty[]).forEach((key) => {
            diffButtons[key].classList.toggle("active", key === next);
        });
        prepareRound();
    }

    document.addEventListener("keydown", handleKeydown);
    restartBtn.addEventListener("click", prepareRound);
    candidateBtn.addEventListener("click", () => setCandidateMode(!candidateMode));
    actionBtn.addEventListener("click", beginRun);
    diffButtons.easy.addEventListener("click", () => setDifficulty("easy"));
    diffButtons.normal.addEventListener("click", () => setDifficulty("normal"));
    diffButtons.hard.addEventListener("click", () => setDifficulty("hard"));
    diffButtons.expert.addEventListener("click", () => setDifficulty("expert"));

    buildBoard();
    buildNumpad();
    const saved = loadGame<Saved>(SAVE_ID);
    if (saved && saved.solution?.length === SIZE && saved.difficulty in diffButtons) {
        difficulty = saved.difficulty;
        (Object.keys(diffButtons) as Difficulty[]).forEach((key) => diffButtons[key].classList.toggle("active", key === difficulty));
        solution = saved.solution;
        values = saved.values;
        given = saved.given;
        notes = saved.notes.map((row) => row.map((arr) => new Set(arr)));
        carriedSeconds = saved.seconds;
        won = false;
        hasStarted = false;
        timerEl.textContent = `Time: ${carriedSeconds}s`;
        showHighScore();
        renderBoard();
        showPopup("Resume your puzzle?", "Resume");
    } else setDifficulty("normal");

    // Save the clock when leaving mid-puzzle.
    const onHide = (): void => { if (hasStarted && !won) persist(); };
    window.addEventListener("pagehide", onHide);

    return () => {
        onHide();
        window.removeEventListener("pagehide", onHide);
        stopTimer();
        document.removeEventListener("keydown", handleKeydown);
    };
}
