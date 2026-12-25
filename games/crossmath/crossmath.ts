import { perfFrom, reportSolve } from "../../shared/ranks";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { playSuccess, playPop, playFail } from "../../shared/sound";
import { $ } from "../../src/dom";

// Crossmath: arithmetic equations ("a op b = c") laid out crossword-style,
// crossing at shared number cells. Some numbers are blanked out and dealt
// into a tile bank below the board; place every tile so all equations hold.
// Equations read left-to-right / top-to-bottom; there's no precedence to
// worry about since each has a single operator.

export type Op = "+" | "-" | "×" | "÷";
export type Difficulty = "easy" | "medium" | "hard" | "expert";
type Dir = "h" | "v";

export interface Equation {
    r: number;
    c: number;
    dir: Dir;
    nums: [number, number, number]; // a, b, result
    op: Op;
}

export type Cell =
    | { kind: "num"; value: number }
    | { kind: "op"; op: Op }
    | { kind: "eq" };

export interface Puzzle {
    rows: number;
    cols: number;
    equations: Equation[];
    cells: Record<string, Cell>; // keyed "r,c"
    hidden: string[]; // keys of number cells the player must fill
}

interface DifficultyConfig {
    maxN: number;
    maxMul: number; // largest factor in × / ÷
    ops: Op[];
    equations: number;
    hideRatio: number; // share of number cells blanked (capped by what stays solvable)
    rows: number; // board size limit (kept phone-friendly)
    cols: number;
}

const CONFIG: Record<Difficulty, DifficultyConfig> = {
    easy: { maxN: 30, maxMul: 6, ops: ["+", "-", "×"], equations: 6, hideRatio: 0.45, rows: 11, cols: 9 },
    medium: { maxN: 60, maxMul: 9, ops: ["+", "-", "×", "÷"], equations: 9, hideRatio: 0.6, rows: 13, cols: 11 },
    hard: { maxN: 99, maxMul: 12, ops: ["+", "-", "×", "÷"], equations: 11, hideRatio: 0.75, rows: 13, cols: 11 },
    expert: { maxN: 180, maxMul: 15, ops: ["+", "-", "×", "÷"], equations: 13, hideRatio: 0.9, rows: 13, cols: 11 },
};
/** What a solve is worth, and the time in seconds that earns exactly that. */
const WORTH: Record<Difficulty, [number, number]> = { easy: [700, 90], medium: [1050, 180], hard: [1450, 330], expert: [1800, 560] };
const HINT_PENALTY_SEC = 20;

export const key = (r: number, c: number): string => `${r},${c}`;

export function evaluate(a: number, op: Op, b: number): number {
    switch (op) {
        case "+": return a + b;
        case "-": return a - b;
        case "×": return a * b;
        case "÷": return b === 0 ? NaN : a / b;
    }
}

/** Cell positions of an equation's five slots: a, op, b, =, result. */
export function slots(eq: Equation): [number, number][] {
    return Array.from({ length: 5 }, (_, i): [number, number] =>
        eq.dir === "h" ? [eq.r, eq.c + i] : [eq.r + i, eq.c]);
}

/** Keys of the three number cells (a, b, result). */
export function numberKeys(eq: Equation): [string, string, string] {
    const s = slots(eq);
    return [key(...s[0]), key(...s[2]), key(...s[4])];
}

// Every legal equation for a difficulty, indexed by [slot][value][op] so the
// generator can ask "an equation whose result is 24" in O(1).
type Triple = [number, number, number];
type Index = Map<number, Map<Op, Triple[]>>[];

const indexCache = new Map<Difficulty, Index>();

function equationIndex(diff: Difficulty): Index {
    const cached = indexCache.get(diff);
    if (cached) return cached;
    const { maxN, maxMul, ops } = CONFIG[diff];
    const index: Index = [new Map(), new Map(), new Map()];
    const add = (t: Triple, op: Op): void => {
        t.forEach((v, slot) => {
            let byOp = index[slot].get(v);
            if (!byOp) index[slot].set(v, (byOp = new Map()));
            let list = byOp.get(op);
            if (!list) byOp.set(op, (list = []));
            list.push(t);
        });
    };
    for (const op of ops) {
        if (op === "+" || op === "-") {
            for (let a = 1; a <= maxN; a++) for (let b = 1; b <= maxN; b++) {
                const c = evaluate(a, op, b);
                if (c >= 1 && c <= maxN) add([a, b, c], op);
            }
        } else {
            for (let x = 2; x <= maxMul; x++) for (let y = 2; y <= maxMul; y++) {
                if (x * y > maxN) continue;
                if (op === "×") add([x, y, x * y], op);
                else add([x * y, x, y], op);
            }
        }
    }
    indexCache.set(diff, index);
    return index;
}

type Rand = () => number;
const pick = <T>(arr: T[], rand: Rand): T => arr[Math.floor(rand() * arr.length)];

function shuffled<T>(arr: T[], rand: Rand): T[] {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

/** A random equation, optionally with one slot pinned to a value. Ops are picked evenly first so + doesn't swamp the rest. */
function randomEquation(diff: Difficulty, rand: Rand, fixed?: { slot: number; value: number }): { nums: Triple; op: Op } | null {
    const index = equationIndex(diff);
    if (!fixed) {
        const op = pick(CONFIG[diff].ops, rand);
        const all: Triple[] = [];
        for (const byOp of index[0].values()) all.push(...(byOp.get(op) ?? []));
        return all.length ? { nums: pick(all, rand), op } : null;
    }
    const byOp = index[fixed.slot].get(fixed.value);
    if (!byOp || byOp.size === 0) return null;
    const op = pick([...byOp.keys()], rand);
    return { nums: pick(byOp.get(op)!, rand), op };
}

/**
 * Can a person solve this by pure deduction? Repeatedly: for each equation,
 * try every way to fill its blanks from the tiles still in the bank; any blank
 * that gets the same value in every way that works is settled. With one blank
 * that's just arithmetic; with two or three it's "only 6 and 4 from the bank fit".
 * Settled values come out of the bank, which can unlock other equations.
 */
export function solvableByDeduction(equations: Equation[], hidden: Set<string>, cells: Record<string, Cell>): boolean {
    const known = new Map<string, number>();
    for (const [k, cell] of Object.entries(cells)) if (cell.kind === "num" && !hidden.has(k)) known.set(k, cell.value);
    const bank = new Map<number, number>(); // value -> count left
    for (const k of hidden) {
        const v = (cells[k] as { value: number }).value;
        bank.set(v, (bank.get(v) ?? 0) + 1);
    }

    let progress = true;
    while (known.size < Object.keys(cells).filter((k) => cells[k].kind === "num").length && progress) {
        progress = false;
        for (const eq of equations) {
            const keys = numberKeys(eq);
            const missing = keys.filter((k) => !known.has(k));
            if (missing.length === 0) continue;
            const options: number[][] = [];
            const values = [...bank.entries()].filter(([, n]) => n > 0).map(([v]) => v);
            const assign = (i: number, chosen: number[]): void => {
                if (i === missing.length) {
                    const vals = keys.map((k) => known.get(k) ?? chosen[missing.indexOf(k)]);
                    if (evaluate(vals[0], eq.op, vals[1]) === vals[2]) options.push([...chosen]);
                    return;
                }
                for (const v of values) {
                    const used = chosen.filter((x) => x === v).length;
                    if (used >= bank.get(v)!) continue;
                    chosen.push(v);
                    assign(i + 1, chosen);
                    chosen.pop();
                }
            };
            assign(0, []);
            if (options.length === 0) continue;
            missing.forEach((k, j) => {
                const v = options[0][j];
                if (options.every((o) => o[j] === v)) {
                    known.set(k, v);
                    bank.set(v, bank.get(v)! - 1);
                    progress = true;
                }
            });
        }
    }
    // Everything settled, and settled to the real answer (so it's the unique solution).
    return [...hidden].every((k) => known.get(k) === (cells[k] as { value: number }).value);
}

export function generatePuzzle(diff: Difficulty, rand: Rand = Math.random): Puzzle {
    const cfg = CONFIG[diff];
    for (let attempt = 0; ; attempt++) {
        const p = tryGenerate(cfg, diff, rand);
        // Accept a slightly smaller board rather than looping forever.
        if (p.equations.length >= cfg.equations || attempt >= 30) return p;
    }
}

function tryGenerate(cfg: DifficultyConfig, diff: Difficulty, rand: Rand): Puzzle {
    const cells = new Map<string, Cell>();
    const dirsAt = new Map<string, Set<Dir>>(); // which equation directions pass through a number cell
    const equations: Equation[] = [];

    const place = (eq: Equation): void => {
        equations.push(eq);
        const s = slots(eq);
        const kinds: Cell[] = [
            { kind: "num", value: eq.nums[0] }, { kind: "op", op: eq.op },
            { kind: "num", value: eq.nums[1] }, { kind: "eq" }, { kind: "num", value: eq.nums[2] },
        ];
        s.forEach(([r, c], i) => {
            const k = key(r, c);
            cells.set(k, kinds[i]);
            if (i % 2 === 0) {
                let set = dirsAt.get(k);
                if (!set) dirsAt.set(k, (set = new Set()));
                set.add(eq.dir);
            }
        });
    };

    const free = (r: number, c: number): boolean =>
        r >= 0 && c >= 0 && r < cfg.rows && c < cfg.cols && !cells.has(key(r, c));
    const outside = (r: number, c: number): boolean =>
        r < 0 || c < 0 || r >= cfg.rows || c >= cfg.cols || !cells.has(key(r, c));

    const first = randomEquation(diff, rand)!;
    place({ r: Math.floor(rand() * cfg.rows), c: Math.floor(rand() * (cfg.cols - 4)), dir: "h", nums: first.nums, op: first.op });

    for (let tries = 0; tries < 1500 && equations.length < cfg.equations; tries++) {
        const candidates = [...dirsAt.entries()].filter(([, d]) => d.size === 1);
        if (candidates.length === 0) break;
        const [anchorKey, dirs] = pick(candidates, rand);
        const [ar, ac] = anchorKey.split(",").map(Number);
        const dir: Dir = dirs.has("h") ? "v" : "h";
        const slot = pick([0, 2, 4], rand);
        const r0 = dir === "v" ? ar - slot : ar;
        const c0 = dir === "h" ? ac - slot : ac;
        const dr = dir === "v" ? 1 : 0, dc = dir === "h" ? 1 : 0;

        // Ends must be clear so the line doesn't run into another equation.
        if (!outside(r0 - dr, c0 - dc) || !outside(r0 + 5 * dr, c0 + 5 * dc)) continue;
        let ok = true;
        for (let i = 0; i < 5 && ok; i++) {
            if (i === slot) continue;
            const r = r0 + i * dr, c = c0 + i * dc;
            // New cells must be empty and not touch anything side-on.
            if (!free(r, c) || !outside(r + dc, c + dr) || !outside(r - dc, c - dr)) ok = false;
        }
        if (!ok) continue;
        const value = (cells.get(anchorKey) as { value: number }).value;
        const eq = randomEquation(diff, rand, { slot: slot / 2, value });
        if (!eq) continue;
        place({ r: r0, c: c0, dir, nums: eq.nums, op: eq.op });
    }

    // Trim to the bounding box.
    let minR = Infinity, minC = Infinity, maxR = -Infinity, maxC = -Infinity;
    for (const k of cells.keys()) {
        const [r, c] = k.split(",").map(Number);
        minR = Math.min(minR, r); maxR = Math.max(maxR, r);
        minC = Math.min(minC, c); maxC = Math.max(maxC, c);
    }
    const trimmed: Record<string, Cell> = {};
    for (const [k, cell] of cells) {
        const [r, c] = k.split(",").map(Number);
        trimmed[key(r - minR, c - minC)] = cell;
    }
    const eqs = equations.map((e) => ({ ...e, r: e.r - minR, c: e.c - minC }));

    // Blank out numbers while the puzzle stays solvable step by step.
    const numKeys = Object.keys(trimmed).filter((k) => trimmed[k].kind === "num");
    const target = Math.round(numKeys.length * cfg.hideRatio);
    const hidden = new Set<string>();
    for (const k of shuffled(numKeys, rand)) {
        if (hidden.size >= target) break;
        hidden.add(k);
        if (!solvableByDeduction(eqs, hidden, trimmed)) hidden.delete(k);
    }

    return { rows: maxR - minR + 1, cols: maxC - minC + 1, equations: eqs, cells: trimmed, hidden: [...hidden] };
}

// ---------------------------------------------------------------------------

interface Tile { value: number; cell: string | null }

interface Saved {
    difficulty: Difficulty;
    puzzle: Puzzle;
    tiles: Tile[];
    seconds: number;
}

const SAVE_ID = "crossmath";

const TEMPLATE = `
<div class="page-shell">
    <h1>Crossmath</h1>
    <p>Pick a blank square, then a number tile. Make every equation true — they read left to right and top to bottom.</p>
    <p id="timer">Time: 0s</p>
    <div class="board-wrap">
        <div class="cm-board" id="board"></div>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready?</p>
                <p id="highScore" class="high-score">Best: --</p>
                <div class="controls-row">
                    <button id="diffEasyBtn" class="diff-btn">Easy</button>
                    <button id="diffMediumBtn" class="diff-btn">Medium</button>
                    <button id="diffHardBtn" class="diff-btn">Hard</button>
                    <button id="diffExpertBtn" class="diff-btn">Expert</button>
                </div>
                <button id="actionBtn" class="btn-danger">Start</button>
            </div>
        </div>
    </div>
    <div class="cm-bank" id="bank"></div>
    <div class="controls-row">
        <button id="hintBtn">Hint (+${HINT_PENALTY_SEC}s)</button>
        <button id="clearBtn">Clear Wrong</button>
        <button id="newBtn" class="btn-danger">New Puzzle</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const boardEl = $<HTMLDivElement>(shadow, "#board");
    const bankEl = $<HTMLDivElement>(shadow, "#bank");
    const timerEl = $<HTMLParagraphElement>(shadow, "#timer");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const hintBtn = $<HTMLButtonElement>(shadow, "#hintBtn");
    const clearBtn = $<HTMLButtonElement>(shadow, "#clearBtn");
    const newBtn = $<HTMLButtonElement>(shadow, "#newBtn");
    const diffButtons: Record<Difficulty, HTMLButtonElement> = {
        easy: $<HTMLButtonElement>(shadow, "#diffEasyBtn"),
        medium: $<HTMLButtonElement>(shadow, "#diffMediumBtn"),
        hard: $<HTMLButtonElement>(shadow, "#diffHardBtn"),
        expert: $<HTMLButtonElement>(shadow, "#diffExpertBtn"),
    };

    let difficulty: Difficulty = "easy";
    let puzzle: Puzzle = { rows: 0, cols: 0, equations: [], cells: {}, hidden: [] };
    let tiles: Tile[] = [];
    let hiddenSet = new Set<string>();
    let selected: string | null = null;
    let started = false;
    let won = false;
    let carriedSeconds = 0;
    let startTime = 0;
    let timerInterval: ReturnType<typeof setInterval> | null = null;
    const cellEls = new Map<string, HTMLDivElement>();

    const bestKey = (): string => `crossmath:best-time-sec:${difficulty}`;
    const elapsed = (): number => (started ? Math.floor((Date.now() - startTime) / 1000) : carriedSeconds);

    function placedValue(k: string): number | null {
        const t = tiles.find((tile) => tile.cell === k);
        return t ? t.value : null;
    }

    function valueAt(k: string): number | null {
        const cell = puzzle.cells[k];
        if (cell.kind !== "num") return null;
        return hiddenSet.has(k) ? placedValue(k) : cell.value;
    }

    /** "ok" / "bad" once all three numbers are in, else null. */
    function equationState(eq: Equation): "ok" | "bad" | null {
        const [a, b, c] = numberKeys(eq).map(valueAt);
        if (a === null || b === null || c === null) return null;
        return evaluate(a, eq.op, b) === c ? "ok" : "bad";
    }

    // --- Board ------------------------------------------------------------

    function buildBoard(): void {
        boardEl.innerHTML = "";
        cellEls.clear();
        boardEl.style.setProperty("--cols", String(puzzle.cols));
        boardEl.style.setProperty("--rows", String(puzzle.rows));
        for (let r = 0; r < puzzle.rows; r++) {
            for (let c = 0; c < puzzle.cols; c++) {
                const k = key(r, c);
                const cell = puzzle.cells[k];
                const el = document.createElement("div");
                el.className = "cm-cell";
                if (!cell) el.classList.add("void");
                else if (cell.kind === "num") {
                    el.classList.add(hiddenSet.has(k) ? "blank" : "given");
                    if (hiddenSet.has(k)) el.addEventListener("click", () => tapCell(k));
                } else {
                    el.classList.add("sym");
                    el.textContent = cell.kind === "eq" ? "=" : cell.op;
                }
                boardEl.appendChild(el);
                cellEls.set(k, el);
            }
        }
    }

    function render(): void {
        const showFeedback = (difficulty !== "hard" && difficulty !== "expert") || tiles.every((t) => t.cell !== null);
        const status = new Map<string, "ok" | "bad">();
        for (const eq of puzzle.equations) {
            const s = equationState(eq);
            if (!s || !showFeedback) continue;
            for (const [r, c] of slots(eq)) {
                const k = key(r, c);
                // A cell on a wrong equation stays red even if its other equation is right.
                if (status.get(k) !== "bad") status.set(k, s);
            }
        }
        for (const [k, el] of cellEls) {
            const cell = puzzle.cells[k];
            if (!cell) continue;
            if (cell.kind === "num") el.textContent = String(valueAt(k) ?? "");
            el.classList.toggle("selected", k === selected);
            el.classList.toggle("ok", status.get(k) === "ok");
            el.classList.toggle("bad", status.get(k) === "bad");
        }

        bankEl.innerHTML = "";
        tiles.forEach((tile, i) => {
            const btn = document.createElement("button");
            btn.className = "cm-tile";
            btn.textContent = String(tile.value);
            btn.disabled = tile.cell !== null;
            btn.addEventListener("click", () => tapTile(i));
            bankEl.appendChild(btn);
        });
        hintBtn.disabled = won || !started;
        clearBtn.disabled = won || !started;
    }

    // --- Interaction --------------------------------------------------------

    function firstEmptyBlank(after?: string): string | null {
        const order = puzzle.hidden.slice().sort((x, y) => {
            const [r1, c1] = x.split(",").map(Number), [r2, c2] = y.split(",").map(Number);
            return r1 - r2 || c1 - c2;
        });
        const start = after ? order.indexOf(after) + 1 : 0;
        for (let i = 0; i < order.length; i++) {
            const k = order[(start + i) % order.length];
            if (placedValue(k) === null) return k;
        }
        return null;
    }

    function tapCell(k: string): void {
        if (!started || won) return;
        if (selected === k && placedValue(k) !== null) {
            // Second tap on a filled cell sends its tile back to the bank.
            const t = tiles.find((tile) => tile.cell === k)!;
            t.cell = null;
        } else {
            selected = k;
        }
        render();
        persist();
    }

    function tapTile(i: number): void {
        if (!started || won) return;
        const target = selected ?? firstEmptyBlank();
        if (!target) return;
        const existing = tiles.find((t) => t.cell === target);
        if (existing) existing.cell = null;
        tiles[i].cell = target;
        playPop();
        selected = firstEmptyBlank(target);
        render();
        checkWin();
        persist();
    }

    function clearWrong(): void {
        if (!started || won) return;
        let removed = 0;
        for (const t of tiles) {
            if (t.cell === null) continue;
            const cell = puzzle.cells[t.cell] as { value: number };
            if (t.value !== cell.value) { t.cell = null; removed++; }
        }
        if (removed === 0) return;
        playFail();
        selected = firstEmptyBlank();
        render();
        persist();
    }

    function hint(): void {
        if (!started || won) return;
        // Prefer the selected cell if it's empty or wrong, otherwise any empty/wrong blank.
        const needsHelp = (k: string): boolean => placedValue(k) !== (puzzle.cells[k] as { value: number }).value;
        const target = selected && needsHelp(selected) ? selected : puzzle.hidden.find(needsHelp);
        if (!target) return;
        const want = (puzzle.cells[target] as { value: number }).value;
        const current = tiles.find((t) => t.cell === target);
        if (current) current.cell = null;
        // Use a free tile with the right value, or pull one off a cell that doesn't want it.
        const tile = tiles.find((t) => t.value === want && t.cell === null)
            ?? tiles.find((t) => t.value === want && t.cell !== null && (puzzle.cells[t.cell] as { value: number }).value !== want);
        if (!tile) return;
        tile.cell = target;
        startTime -= HINT_PENALTY_SEC * 1000;
        tickTimer();
        selected = firstEmptyBlank(target);
        playPop();
        render();
        checkWin();
        persist();
    }

    function checkWin(): void {
        if (tiles.some((t) => t.cell === null)) return;
        if (!puzzle.equations.every((eq) => equationState(eq) === "ok")) return;
        won = true;
        const secs = elapsed();
        stopTimer();
        selected = null;
        clearGame(SAVE_ID);
        playSuccess();
        const { best, isNewRecord } = updateHighScore(bestKey(), secs, "min");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}s!` : `Best: ${best}s`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);
        render();
        reportSolve("puzzlemania", "crossmath", perfFrom(...WORTH[difficulty], secs), true);
        showPopup(`Solved in ${secs}s!`, "Play Again");
    }

    function handleKey(event: KeyboardEvent): void {
        if (!started || won) return;
        if (event.key === "Backspace" || event.key === "Delete") {
            if (selected) {
                const t = tiles.find((tile) => tile.cell === selected);
                if (t) { t.cell = null; render(); persist(); }
            }
        } else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
            event.preventDefault();
            const order = [...puzzle.hidden].sort((x, y) => {
                const [r1, c1] = x.split(",").map(Number), [r2, c2] = y.split(",").map(Number);
                return r1 - r2 || c1 - c2;
            });
            selected = order[(order.indexOf(selected ?? "") + 1) % order.length];
            render();
        }
    }

    // --- Round flow -------------------------------------------------------

    function tickTimer(): void {
        timerEl.textContent = `Time: ${elapsed()}s`;
    }

    function startTimer(): void {
        stopTimer();
        startTime = Date.now() - carriedSeconds * 1000;
        tickTimer();
        timerInterval = setInterval(tickTimer, 1000);
    }

    function stopTimer(): void {
        if (timerInterval) clearInterval(timerInterval);
        timerInterval = null;
    }

    function showPopup(message: string, label: string): void {
        popupMessageEl.textContent = message;
        actionBtn.textContent = label;
        popupEl.classList.remove("hidden");
    }

    function showBest(): void {
        const best = getHighScore(bestKey());
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}s`;
        highScoreEl.classList.remove("is-new-record");
    }

    function markDifficulty(): void {
        (Object.keys(diffButtons) as Difficulty[]).forEach((d) => diffButtons[d].classList.toggle("active", d === difficulty));
    }

    function loadPuzzle(p: Puzzle, t: Tile[], seconds: number): void {
        puzzle = p;
        hiddenSet = new Set(p.hidden);
        tiles = t;
        carriedSeconds = seconds;
        selected = null;
        won = false;
        started = false;
        stopTimer();
        tickTimer();
        buildBoard();
        render();
    }

    function newPuzzle(): void {
        const p = generatePuzzle(difficulty);
        const t = p.hidden.map((k) => ({ value: (p.cells[k] as { value: number }).value, cell: null }))
            .sort((a, b) => a.value - b.value);
        loadPuzzle(p, t, 0);
        markDifficulty();
        showBest();
        showPopup("Ready?", "Start");
        persist();
    }

    function begin(): void {
        if (won) {
            newPuzzle();
            return;
        }
        started = true;
        popupEl.classList.add("hidden");
        selected = firstEmptyBlank();
        startTimer();
        render();
    }

    function persist(): void {
        if (won) return;
        saveGame<Saved>(SAVE_ID, { difficulty, puzzle, tiles, seconds: elapsed() });
    }

    function setDifficulty(d: Difficulty): void {
        difficulty = d;
        newPuzzle();
    }

    (Object.keys(diffButtons) as Difficulty[]).forEach((d) => diffButtons[d].addEventListener("click", () => setDifficulty(d)));
    actionBtn.addEventListener("click", begin);
    hintBtn.addEventListener("click", hint);
    clearBtn.addEventListener("click", clearWrong);
    newBtn.addEventListener("click", () => {
        stopTimer();
        newPuzzle();
    });
    document.addEventListener("keydown", handleKey);

    const saved = loadGame<Saved>(SAVE_ID);
    if (saved && saved.puzzle?.equations?.length && saved.difficulty in CONFIG) {
        difficulty = saved.difficulty;
        loadPuzzle(saved.puzzle, saved.tiles, saved.seconds);
        markDifficulty();
        showBest();
        showPopup("Resume your puzzle?", "Resume");
    } else {
        newPuzzle();
    }

    const onHide = (): void => { if (started && !won) persist(); };
    window.addEventListener("pagehide", onHide);

    return () => {
        onHide();
        window.removeEventListener("pagehide", onHide);
        stopTimer();
        document.removeEventListener("keydown", handleKey);
    };
}
