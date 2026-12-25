// Traffic Jam puzzles: a 6×6 lot, vehicles that only slide along their own
// direction, and the red car (vehicle 0, always horizontal on row 2) has to
// leave through the exit on the right. One move = sliding one vehicle any
// distance. Plain data and pure functions, so levels can be generated and
// checked without a screen.

export const N = 6;
export const EXIT_ROW = 2;

export interface Vehicle { r: number; c: number; len: 2 | 3; horiz: boolean }
export type Lot = Vehicle[];

/** Each vehicle's free coordinate (column if horizontal, row if vertical). */
type State = number[];

const key = (s: State): string => String.fromCharCode(...s.map((v) => 48 + v));

function grid(lot: Lot, s: State): Int8Array {
    const g = new Int8Array(N * N).fill(-1);
    lot.forEach((v, i) => {
        for (let k = 0; k < v.len; k++) {
            const r = v.horiz ? v.r : s[i] + k, c = v.horiz ? s[i] + k : v.c;
            g[r * N + c] = i;
        }
    });
    return g;
}

const stateOf = (lot: Lot): State => lot.map((v) => (v.horiz ? v.c : v.r));
export const withState = (lot: Lot, s: State): Lot => lot.map((v, i) => (v.horiz ? { ...v, c: s[i] } : { ...v, r: s[i] }));
export const isSolved = (lot: Lot): boolean => lot[0].c === N - 2;

/** How far vehicle `i` can slide back (negative) and forward from where it is. */
export function range(lot: Lot, i: number): [number, number] {
    const s = stateOf(lot), g = grid(lot, s), v = lot[i];
    const at = (p: number): number => (v.horiz ? g[v.r * N + p] : g[p * N + v.c]);
    let lo = 0, hi = 0;
    while (s[i] + lo - 1 >= 0 && at(s[i] + lo - 1) === -1) lo--;
    while (s[i] + v.len + hi < N && at(s[i] + v.len + hi) === -1) hi++;
    return [lo, hi];
}

function neighbours(lot: Lot, s: State): State[] {
    const g = grid(lot, s), out: State[] = [];
    lot.forEach((v, i) => {
        const at = (p: number): number => (v.horiz ? g[v.r * N + p] : g[p * N + v.c]);
        for (let p = s[i] - 1; p >= 0 && at(p) === -1; p--) { const t = s.slice(); t[i] = p; out.push(t); }
        for (let p = s[i] + v.len; p < N && at(p) === -1; p++) { const t = s.slice(); t[i] = p - v.len + 1; out.push(t); }
    });
    return out;
}

/** Fewest moves to get the red car out, and the first move of such a route. */
export function solve(lot: Lot, cap = 80000): { moves: number; first: { i: number; to: number } | null } | null {
    const start = stateOf(lot);
    if (start[0] === N - 2) return { moves: 0, first: null };
    const seen = new Map<string, number>([[key(start), -1]]);
    const states: State[] = [start], parent: number[] = [-1];
    for (let h = 0; h < states.length && states.length < cap; h++) {
        for (const t of neighbours(lot, states[h])) {
            const k = key(t);
            if (seen.has(k)) continue;
            seen.set(k, states.length);
            states.push(t);
            parent.push(h);
            if (t[0] === N - 2) {
                let at = states.length - 1, moves = 0;
                while (parent[at] !== 0 && parent[at] !== -1) { at = parent[at]; moves++; }
                const first = states[at], i = first.findIndex((p, j) => p !== start[j]);
                return { moves: moves + 1, first: { i, to: first[i] } };
            }
        }
    }
    return null;
}

function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** A random set of vehicles that fits on the lot (no horizontal car can share the red car's row). */
function randomLot(rand: () => number, count: number): Lot {
    const lot: Lot = [{ r: EXIT_ROW, c: Math.floor(rand() * 3), len: 2, horiz: true }];
    const used = new Set<number>();
    const mark = (v: Vehicle): void => { for (let k = 0; k < v.len; k++) used.add((v.horiz ? v.r : v.r + k) * N + (v.horiz ? v.c + k : v.c)); };
    const fits = (v: Vehicle): boolean => {
        for (let k = 0; k < v.len; k++) if (used.has((v.horiz ? v.r : v.r + k) * N + (v.horiz ? v.c + k : v.c))) return false;
        return true;
    };
    mark(lot[0]);
    for (let tries = 0; lot.length < count && tries < 300; tries++) {
        const len: 2 | 3 = rand() < 0.28 ? 3 : 2, horiz = rand() < 0.5;
        const r = Math.floor(rand() * (horiz ? N : N - len + 1)), c = Math.floor(rand() * (horiz ? N - len + 1 : N));
        if (horiz && r === EXIT_ROW) continue;
        const v: Vehicle = { r, c, len, horiz };
        if (!fits(v)) continue;
        mark(v);
        lot.push(v);
    }
    return lot;
}

/**
 * Every position these vehicles can reach, and for each the fewest moves to
 * the exit (worked backwards from all solved positions; moves are reversible).
 * Returns the position whose distance is closest to `want` (or the farthest).
 */
function hardestStart(lot: Lot, want: number, cap = 40000): { lot: Lot; moves: number } | null {
    const states: State[] = [stateOf(lot)];
    const index = new Map<string, number>([[key(states[0]), 0]]);
    const links: number[][] = [];
    let cut = false;
    for (let h = 0; h < states.length; h++) {
        const out: number[] = [];
        for (const t of neighbours(lot, states[h])) {
            const k = key(t);
            let j = index.get(k);
            if (j === undefined) {
                if (states.length >= cap) { cut = true; continue; }
                j = states.length;
                index.set(k, j);
                states.push(t);
            }
            out.push(j);
        }
        links.push(out);
    }
    // A partial map would miss shortcuts and overstate how hard a start is.
    if (cut) return null;
    const dist = new Int32Array(states.length).fill(-1);
    const queue: number[] = [];
    states.forEach((s, i) => { if (s[0] === N - 2) { dist[i] = 0; queue.push(i); } });
    if (!queue.length) return null;
    for (let h = 0; h < queue.length; h++) for (const j of links[queue[h]]) if (dist[j] < 0) { dist[j] = dist[queue[h]] + 1; queue.push(j); }
    let best = -1;
    for (let i = 0; i < states.length; i++) {
        if (dist[i] < 0) continue;
        if (best < 0) { best = i; continue; }
        const d = dist[i], b = dist[best];
        // Prefer reaching `want`; among those the closest to it, otherwise the farthest.
        const score = (x: number): number => (x >= want ? 1000 - (x - want) : x);
        if (score(d) > score(b)) best = i;
    }
    return { lot: withState(lot, states[best]), moves: dist[best] };
}

/** How many moves level `n` (1-based) should take at best. */
export const targetMoves = (n: number): number => Math.min(20, 3 + Math.floor(n * 0.5));

function occupied(lot: Lot, skip = -1): Set<number> {
    const used = new Set<number>();
    lot.forEach((v, i) => { if (i !== skip) for (let k = 0; k < v.len; k++) used.add((v.horiz ? v.r : v.r + k) * N + (v.horiz ? v.c + k : v.c)); });
    return used;
}

/** A small random change: drop a vehicle, add one, or move one to another free spot. */
function mutate(lot: Lot, rand: () => number): Lot {
    const out = lot.map((v) => ({ ...v }));
    const roll = rand();
    if (roll < 0.25 && out.length > 4) { out.splice(1 + Math.floor(rand() * (out.length - 1)), 1); return out; }
    const fits = (v: Vehicle, used: Set<number>): boolean => {
        if (v.horiz && v.r === EXIT_ROW) return false;
        for (let k = 0; k < v.len; k++) if (used.has((v.horiz ? v.r : v.r + k) * N + (v.horiz ? v.c + k : v.c))) return false;
        return true;
    };
    const replace = roll < 0.65 && out.length > 1 ? 1 + Math.floor(rand() * (out.length - 1)) : -1;
    const used = occupied(out, replace);
    for (let tries = 0; tries < 60; tries++) {
        const len: 2 | 3 = rand() < 0.3 ? 3 : 2, horiz = rand() < 0.5;
        const v: Vehicle = { r: Math.floor(rand() * (horiz ? N : N - len + 1)), c: Math.floor(rand() * (horiz ? N - len + 1 : N)), len, horiz };
        if (!fits(v, used)) continue;
        if (replace > 0) out[replace] = v; else out.push(v);
        return out;
    }
    return out;
}

/** Level `n`, searched for up to `budget` ms (the game keeps what it finds, so a level never changes). */
export function makeLevel(n: number, budget = 1500): { lot: Lot; moves: number } {
    const rand = seeded(97 + n * 7919);
    const want = targetMoves(n);
    const until = Date.now() + budget;
    const good = (m: number): boolean => m >= want && m <= want + 2;
    let best: { lot: Lot; moves: number } | null = null;
    // A few random lots to start from…
    for (let tries = 0; tries < 6; tries++) {
        const count = 7 + Math.floor(rand() * 4) + Math.min(3, Math.floor(n / 20));
        const got = hardestStart(randomLot(rand, count), want);
        if (got && (!best || got.moves > best.moves)) best = got;
    }
    // …then climb: keep any small change that makes it harder (without overshooting much).
    for (let step = 0; best && !good(best.moves) && step < 2000 && Date.now() < until; step++) {
        const got = hardestStart(mutate(best.lot, rand), want);
        if (!got) continue;
        if (best.moves > want + 2 ? got.moves < best.moves && got.moves >= want : got.moves >= best.moves) best = got;
    }
    return best ?? { lot: [{ r: EXIT_ROW, c: 0, len: 2, horiz: true }], moves: 1 };
}
