// Connect Four engine: every one of the 69 possible lines of four is counted
// as discs land, so winning moves and threats are cheap to spot. Iterative
// deepening alpha-beta with a transposition table; the top bots usually see
// the end of the game coming from the middle of it. Runs in a worker.

export interface FourAsk { /** 42 cells from the top left: 0 empty, 1 first player, 2 second. */ cells: number[]; me: 1 | 2; level: number }

const ROWS = 6, COLS = 7;
interface Skill { depth: number; ms: number; noise: number; slip: number }
const SKILL: Skill[] = [
    { depth: 1, ms: 300, noise: 60, slip: 0.45 },
    { depth: 1, ms: 300, noise: 30, slip: 0.25 },
    { depth: 2, ms: 300, noise: 20, slip: 0.14 },
    { depth: 3, ms: 300, noise: 12, slip: 0.08 },
    { depth: 4, ms: 300, noise: 8, slip: 0.03 },
    { depth: 6, ms: 500, noise: 4, slip: 0.01 },
    { depth: 9, ms: 700, noise: 1, slip: 0 },
    { depth: 11, ms: 900, noise: 0, slip: 0 },
    { depth: 42, ms: 1200, noise: 0, slip: 0 },
    { depth: 42, ms: 3000, noise: 0, slip: 0 },
];

const LINES: number[][] = [];
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const er = r + dr * 3, ec = c + dc * 3;
    if (er < ROWS && ec >= 0 && ec < COLS) LINES.push([0, 1, 2, 3].map((k) => (r + dr * k) * COLS + c + dc * k));
}
const THROUGH: Int32Array[] = Array.from({ length: 42 }, (_, cell) => Int32Array.from(LINES.flatMap((l, i) => (l.includes(cell) ? [i] : []))));
const ORDER = [3, 2, 4, 1, 5, 0, 6];
const WIN = 10000;

let seed = 0x2545f491;
const rnd32 = (): number => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; };
const Z1 = Int32Array.from({ length: 84 }, rnd32), Z2 = Int32Array.from({ length: 84 }, rnd32);
const TT = 1 << 20;
const tk = new Int32Array(TT), tv = new Int16Array(TT), ti = new Int32Array(TT);

const cells = new Uint8Array(42), height = new Int8Array(COLS);
const mine = [new Uint8Array(69), new Uint8Array(69)];
let h1 = 0, h2 = 0, filled = 0, stop = false, deadline = 0, nodes = 0;

function drop(col: number, p: number): boolean {
    const cell = height[col]-- * COLS + col, m = mine[p], T = THROUGH[cell];
    cells[cell] = p + 1;
    filled++;
    h1 ^= Z1[cell + p * 42]; h2 ^= Z2[cell + p * 42];
    let won = false;
    for (let i = 0; i < T.length; i++) if (++m[T[i]] === 4) won = true;
    return won;
}
function lift(col: number, p: number): void {
    const cell = ++height[col] * COLS + col, m = mine[p], T = THROUGH[cell];
    cells[cell] = 0;
    filled--;
    h1 ^= Z1[cell + p * 42]; h2 ^= Z2[cell + p * 42];
    for (let i = 0; i < T.length; i++) m[T[i]]--;
}
function winsAt(col: number, p: number): boolean {
    const T = THROUGH[height[col] * COLS + col], m = mine[p];
    for (let i = 0; i < T.length; i++) if (m[T[i]] === 3) return true;
    return false;
}

function evaluate(p: number): number {
    let s = 0;
    const a = mine[p], b = mine[p ^ 1];
    for (let i = 0; i < 69; i++) {
        if (a[i] && !b[i]) {
            s += a[i] === 3 ? 0 : a[i] === 2 ? 4 : 1;
            if (a[i] === 3) s += threat(i, p);
        } else if (b[i] && !a[i]) {
            s -= b[i] === 3 ? 0 : b[i] === 2 ? 4 : 1;
            if (b[i] === 3) s -= threat(i, p ^ 1);
        }
    }
    return s;
}
/** Three in a line: worth most on the rows this player will naturally get to fill. */
function threat(line: number, p: number): number {
    for (const cell of LINES[line]) {
        if (cells[cell]) continue;
        const fromBottom = ROWS - Math.floor(cell / COLS);
        return (fromBottom & 1) === (p === 0 ? 1 : 0) ? 26 : 14;
    }
    return 0;
}

function search(p: number, depth: number, alpha: number, beta: number, ply: number): number {
    if ((++nodes & 4095) === 0 && Date.now() > deadline) stop = true;
    if (stop) return 0;
    if (filled === 42) return 0;
    let forced = -1;
    for (let c = 0; c < COLS; c++) {
        if (height[c] < 0) continue;
        if (winsAt(c, p)) return WIN - ply;
        if (winsAt(c, p ^ 1)) forced = c;
    }
    if (depth <= 0 && forced < 0) return evaluate(p);
    const slot = h1 & (TT - 1);
    let first = -1;
    if (tk[slot] === h2) {
        const info = ti[slot], d = info >> 6, kind = info & 3;
        first = (info >> 2) & 15;
        if (d >= depth) {
            let v = tv[slot];
            if (v > WIN - 100) v -= ply; else if (v < -WIN + 100) v += ply;
            if (kind === 0 || (kind === 1 && v >= beta) || (kind === 2 && v <= alpha)) return v;
        }
    }
    const a0 = alpha;
    let top = -WIN * 2, topCol = 0;
    for (let i = -1; i < COLS; i++) {
        const c = i < 0 ? first : ORDER[i];
        if (c < 0 || c > 6 || (i >= 0 && c === first) || height[c] < 0 || (forced >= 0 && c !== forced)) continue;
        drop(c, p);
        const v = -search(p ^ 1, depth - 1, -beta, -alpha, ply + 1);
        lift(c, p);
        if (stop) return 0;
        if (v > top) { top = v; topCol = c; }
        if (v > alpha) alpha = v;
        if (alpha >= beta) break;
    }
    tk[slot] = h2;
    tv[slot] = top > WIN - 100 ? top + ply : top < -WIN + 100 ? top - ply : top;
    ti[slot] = (Math.max(0, depth) << 6) | (topCol << 2) | (top <= a0 ? 2 : top >= beta ? 1 : 0);
    return top;
}

export function fourMove(q: FourAsk, rand: () => number = Math.random): { col: number; depth: number } | null {
    const skill = SKILL[q.level - 1], p = q.me - 1;
    mine[0].fill(0);
    mine[1].fill(0);
    cells.fill(0);
    height.fill(ROWS - 1);
    h1 = h2 = filled = nodes = 0;
    for (let r = ROWS - 1; r >= 0; r--) for (let c = 0; c < COLS; c++) if (q.cells[r * COLS + c]) drop(c, q.cells[r * COLS + c] - 1);
    const open = ORDER.filter((c) => height[c] >= 0);
    if (!open.length) return null;
    if (rand() < skill.slip) return { col: open[Math.floor(rand() * open.length)], depth: 0 };
    const win = open.find((c) => winsAt(c, p));
    if (win !== undefined) return { col: win, depth: 1 };
    const block = open.find((c) => winsAt(c, p ^ 1));
    if (block !== undefined) return { col: block, depth: 1 };

    tk.fill(0);
    ti.fill(0);
    stop = false;
    deadline = Date.now() + skill.ms;
    const moves = open.map((c) => ({ c, v: 0, off: (rand() + rand() - 1) * skill.noise + rand() * 0.5 }));
    let best = moves[0].c, reached = 0;
    for (let depth = 1; depth <= Math.min(skill.depth, 42 - filled); depth++) {
        let top = -Infinity, col = -1;
        for (const m of moves) {
            drop(m.c, p);
            const v = -search(p ^ 1, depth - 1, -WIN * 2, WIN * 2, 1) + m.off;
            lift(m.c, p);
            if (stop) break;
            m.v = v;
            if (v > top) { top = v; col = m.c; }
        }
        if (stop) break; // a half-searched depth can miss the refutation
        best = col;
        reached = depth;
        moves.sort((a, b) => b.v - a.v);
        if (Math.abs(top) > WIN - 100) break;
    }
    return { col: best, depth: reached };
}
