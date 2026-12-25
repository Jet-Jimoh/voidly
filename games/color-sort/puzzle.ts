// Color Sort's rules, level maker and solver. A tube is a list of color
// numbers from bottom to top; every level is the same for everyone.

export const DEPTH = 4;
export const LEVELS = 100;
export type Tubes = number[][];

export interface Level { colors: number; tubes: Tubes; mystery: boolean }

/** How many units would move from one tube to another (0 = not allowed). */
export function pourAmount(t: Tubes, from: number, to: number): number {
    const a = t[from], b = t[to];
    if (from === to || !a.length || b.length >= DEPTH) return 0;
    const c = a[a.length - 1];
    if (b.length && b[b.length - 1] !== c) return 0;
    let n = 0;
    while (n < a.length && a[a.length - 1 - n] === c) n++;
    return Math.min(n, DEPTH - b.length);
}

export const tubeDone = (t: number[]): boolean => t.length === DEPTH && t.every((c) => c === t[0]);
export const solved = (t: Tubes): boolean => t.every((q) => !q.length || tubeDone(q));

export function pour(t: Tubes, from: number, to: number): number {
    const n = pourAmount(t, from, to);
    if (n) t[to].push(...t[from].splice(t[from].length - n, n));
    return n;
}

/**
 * Finds a way to finish from here: a list of moves, null if there is none,
 * or undefined if it gave up looking.
 */
export function solve(start: Tubes, limit = 60000, shuffle?: () => number): [number, number][] | null | undefined {
    const seen = new Set<string>(), path: [number, number][] = [];
    let nodes = 0;
    const search = (t: Tubes): boolean | undefined => {
        if (solved(t)) return true;
        const key = t.map((q) => q.join(".")).sort().join("|");
        if (seen.has(key)) return false;
        seen.add(key);
        if (++nodes > limit) return undefined;
        const moves: [number, number, number][] = [];
        for (let a = 0; a < t.length; a++) {
            if (!t[a].length || tubeDone(t[a])) continue;
            const top = t[a][t[a].length - 1];
            let run = 0;
            while (run < t[a].length && t[a][t[a].length - 1 - run] === top) run++;
            let triedEmpty = false;
            for (let b = 0; b < t.length; b++) {
                const n = pourAmount(t, a, b);
                if (!n) continue;
                if (!t[b].length) {
                    if (triedEmpty || run === t[a].length) continue; // pointless
                    triedEmpty = true;
                    moves.push([a, b, 0]);
                } else moves.push([a, b, (n === run ? 5 : 1) + (run === t[a].length ? 5 : 0) + t[b].length + (shuffle ? shuffle() * 6 : 0)]);
            }
        }
        moves.sort((x, y) => y[2] - x[2]);
        for (const [a, b] of moves) {
            const next = t.map((q) => q.slice());
            pour(next, a, b);
            path.push([a, b]);
            const r = search(next);
            if (r !== false) return r;
            path.pop();
        }
        return false;
    };
    const r = search(start.map((q) => q.slice()));
    return r ? path : r === false ? null : undefined;
}

function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Last level that uses 2, 3, 4 … 12 colors. */
const STEPS = [1, 3, 7, 14, 24, 36, 50, 65, 80, 92, LEVELS];
export const colorsFor = (level: number): number => 2 + STEPS.findIndex((s) => level <= s);

export function makeLevel(level: number): Level {
    const colors = colorsFor(level);
    for (let k = 0; ; k++) {
        const r = rng(level * 1009 + k * 7), units: number[] = [];
        for (let c = 0; c < colors; c++) for (let i = 0; i < DEPTH; i++) units.push(c);
        for (let i = units.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [units[i], units[j]] = [units[j], units[i]]; }
        const tubes: Tubes = [];
        for (let c = 0; c < colors; c++) tubes.push(units.slice(c * DEPTH, (c + 1) * DEPTH));
        if (tubes.some(tubeDone)) continue;
        tubes.push([]);
        if (level > 1) tubes.push([]);
        if (solve(tubes, 20000)) return { colors, tubes, mystery: level >= 20 && level % 5 === 0 };
    }
}

/** A reasonably short way to finish: the best of several different searches. */
export function shortSolve(t: Tubes): [number, number][] | null | undefined {
    let best = solve(t);
    if (!best) return best;
    for (let i = 1; i <= 40; i++) {
        const p = solve(t, 1500, rng(i));
        if (p && p.length < best.length) best = p;
    }
    return best;
}
