// Reversi engine for the arcade's house rule: you may place on any empty
// square, flipping whatever lines it closes. With up to sixty moves a turn it
// can't look at everything, so it studies the most promising squares first
// and only solves the game outright once few are left. Runs in a worker.

export interface ReversiAsk { /** 64 cells: 0 empty, 1 black, 2 white. */ cells: number[]; me: 1 | 2; level: number }

interface Skill { depth: number; width: number; ms: number; noise: number; slip: number; solve: number }
const SKILL: Skill[] = [
    { depth: 1, width: 64, ms: 300, noise: 90, slip: 0.6, solve: 0 },
    { depth: 1, width: 64, ms: 300, noise: 60, slip: 0.4, solve: 0 },
    { depth: 1, width: 64, ms: 300, noise: 30, slip: 0.25, solve: 0 },
    { depth: 1, width: 64, ms: 300, noise: 10, slip: 0.12, solve: 2 },
    { depth: 2, width: 64, ms: 400, noise: 16, slip: 0.05, solve: 4 },
    { depth: 2, width: 64, ms: 500, noise: 6, slip: 0.02, solve: 6 },
    { depth: 3, width: 24, ms: 700, noise: 3, slip: 0, solve: 7 },
    { depth: 4, width: 20, ms: 1000, noise: 0, slip: 0, solve: 8 },
    { depth: 6, width: 16, ms: 1500, noise: 0, slip: 0, solve: 10 },
    { depth: 12, width: 14, ms: 3000, noise: 0, slip: 0, solve: 11 },
];

// A 10×10 board with a border of 3s, so walking off the edge just stops.
const DIRS = [-11, -10, -9, -1, 1, 9, 10, 11];
const at = (i: number): number => ((i >> 3) + 1) * 10 + (i & 7) + 1;
const SQ = Array.from({ length: 64 }, (_, i) => at(i));
const b = new Uint8Array(100);
const undoStack: number[] = [];
let stop = false, deadline = 0, nodes = 0;

// Corners can't be flipped, and edges only along the edge.
const WEIGHT = new Int16Array(100);
SQ.forEach((sq, i) => {
    const r = Math.min(i >> 3, 7 - (i >> 3)), c = Math.min(i & 7, 7 - (i & 7));
    WEIGHT[sq] = r + c === 0 ? 60 : r === 0 || c === 0 ? 10 : 2;
});

function flipsAt(sq: number, p: number): number {
    const o = 3 - p;
    let n = 0;
    for (let i = 0; i < 8; i++) {
        const d = DIRS[i];
        let t = sq + d, k = 0;
        while (b[t] === o) { t += d; k++; }
        if (k && b[t] === p) n += k;
    }
    return n;
}
function play(sq: number, p: number): number {
    const o = 3 - p, from = undoStack.length;
    b[sq] = p;
    for (let i = 0; i < 8; i++) {
        const d = DIRS[i];
        let t = sq + d;
        while (b[t] === o) t += d;
        if (b[t] !== p) continue;
        for (t -= d; t !== sq; t -= d) { b[t] = p; undoStack.push(t); }
    }
    return undoStack.length - from;
}
function undo(sq: number, p: number, n: number): void {
    while (n--) b[undoStack.pop()!] = 3 - p;
    b[sq] = 0;
}

/** Can this disc never be flipped again? True when, along all four lines, one side is solid to the edge in its own colour, or the line is full. */
function safe(sq: number): boolean {
    const p = b[sq];
    for (const d of [1, 9, 10, 11]) {
        let x = sq + d, y = sq - d;
        while (b[x] === p) x += d;
        while (b[y] === p) y -= d;
        if (b[x] === 3 || b[y] === 3) continue;
        // Not anchored: only safe if no empty square is left on the line.
        while (b[x] !== 3 && b[x]) x += d;
        while (b[y] !== 3 && b[y]) y -= d;
        if (b[x] === 3 && b[y] === 3) continue;
        return false;
    }
    return true;
}

function evaluate(p: number): number {
    let v = 0, bestMe = 0, bestFoe = 0;
    for (let i = 0; i < 64; i++) {
        const sq = SQ[i], c = b[sq];
        if (!c) {
            const mine = flipsAt(sq, p), theirs = flipsAt(sq, 3 - p);
            if (mine > bestMe) bestMe = mine;
            if (theirs > bestFoe) bestFoe = theirs;
            continue;
        }
        const w = 10 + (safe(sq) ? 14 + (WEIGHT[sq] >> 1) : 0);
        v += c === p ? w : -w;
    }
    // It's p's turn: the best capture on offer nearly counts already.
    return v + bestMe * 14 - bestFoe * 5;
}

function discs(p: number): number {
    let n = 0;
    for (let i = 0; i < 64; i++) n += b[SQ[i]] === p ? 1 : b[SQ[i]] ? -1 : 0;
    return n;
}

function moveList(p: number, width: number): number[] {
    const out: { sq: number; k: number }[] = [];
    for (let i = 0; i < 64; i++) {
        const sq = SQ[i];
        if (!b[sq]) out.push({ sq, k: flipsAt(sq, p) * 20 + flipsAt(sq, 3 - p) * 12 + WEIGHT[sq] });
    }
    out.sort((x, y) => y.k - x.k);
    return out.slice(0, width).map((m) => m.sq);
}

function search(p: number, depth: number, width: number, alpha: number, beta: number): number {
    if ((++nodes & 255) === 0 && Date.now() > deadline) stop = true;
    if (stop) return 0;
    if (depth === 0) return evaluate(p);
    const moves = moveList(p, width);
    if (!moves.length) return discs(p) * 1000;
    let top = -Infinity;
    for (const sq of moves) {
        const n = play(sq, p);
        const v = -search(3 - p, depth - 1, width, -beta, -alpha);
        undo(sq, p, n);
        if (stop) return 0;
        if (v > top) top = v;
        if (v > alpha) alpha = v;
        if (alpha >= beta) break;
    }
    return top;
}

export function reversiMove(q: ReversiAsk, rand: () => number = Math.random): { cell: number; depth: number } | null {
    const skill = SKILL[q.level - 1], p = q.me;
    b.fill(3);
    let empty = 0;
    SQ.forEach((sq, i) => { b[sq] = q.cells[i]; if (!q.cells[i]) empty++; });
    undoStack.length = 0;
    if (!empty) return null;
    const cellOf = (sq: number): number => (Math.floor(sq / 10) - 1) * 8 + (sq % 10) - 1;
    const all = moveList(p, 64);
    if (rand() < skill.slip) return { cell: cellOf(all[Math.floor(rand() * all.length)]), depth: 0 };

    stop = false;
    nodes = 0;
    deadline = Date.now() + skill.ms;
    const list = all.slice(0, Math.max(skill.width, 24)).map((sq) => ({ sq, v: 0, off: (rand() + rand() - 1) * skill.noise * 4 + rand() }));
    let best = list[0].sq, reached = 0;
    const solving = empty <= skill.solve;
    for (let depth = Math.min(solving ? 2 : 1, empty); depth <= empty; depth = solving && depth >= 2 ? (depth === empty ? empty + 1 : empty) : depth + 1) {
        if (!solving && depth > skill.depth) break;
        let top = -Infinity, sq = 0;
        for (const m of list) {
            const n = play(m.sq, p);
            const wide = depth === empty ? 64 : skill.width;
            const v = -search(3 - p, depth - 1, wide, -Infinity, skill.noise ? Infinity : -(top - 2)) + (depth === empty ? 0 : m.off);
            undo(m.sq, p, n);
            if (stop) break;
            m.v = v;
            if (v > top) { top = v; sq = m.sq; }
        }
        if (stop && !(sq && top > -Infinity && depth > 1 && sq === best)) break;
        if (stop) break;
        best = sq;
        reached = depth;
        list.sort((x, y) => y.v - x.v);
    }
    return { cell: cellOf(best), depth: reached };
}
