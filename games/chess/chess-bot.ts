// Chess engine: 0x88 board with make/unmake, iterative-deepening alpha-beta,
// transposition table, null move, late-move reductions and quiescence, with an
// evaluation that blends middlegame and endgame. Runs in a worker.
//
// Weaker levels use the same engine but look less far, misjudge positions by a
// random amount, and now and then simply play the first thing they see.

export interface ChessAsk {
    /** 64 characters from a8 to h1: PNBRQK white, pnbrqk black, "." empty. */
    board: string;
    white: boolean;
    /** Any of "KQkq". */
    castling: string;
    /** 0–63 or -1. */
    ep: number;
    halfmove: number;
    /** Positions already seen this game, as board + side to move. */
    seen: string[];
    level: number;
}
export interface ChessReply { from: number; to: number; promotion?: "q" | "r" | "b" | "n"; depth: number }

interface Skill { depth: number; ms: number; noise: number; slip: number }
const SKILL: Skill[] = [
    { depth: 1, ms: 200, noise: 260, slip: 0.35 },
    { depth: 1, ms: 200, noise: 130, slip: 0.15 },
    { depth: 2, ms: 300, noise: 100, slip: 0.07 },
    { depth: 2, ms: 300, noise: 55, slip: 0.03 },
    { depth: 3, ms: 500, noise: 40, slip: 0.01 },
    { depth: 4, ms: 700, noise: 22, slip: 0 },
    { depth: 5, ms: 900, noise: 10, slip: 0 },
    { depth: 7, ms: 800, noise: 0, slip: 0 },
    { depth: 30, ms: 1400, noise: 0, slip: 0 },
    { depth: 30, ms: 3000, noise: 0, slip: 0 },
];

// Pieces: 1 pawn, 2 knight, 3 bishop, 4 rook, 5 queen, 6 king; black adds 8.
const LETTERS = " PNBRQK", BLACK = 8;
const VAL = [0, 100, 325, 335, 500, 950, 0];
const MATE = 30000;

const P_MG = [0, 0, 0, 0, 0, 0, 0, 0, 60, 70, 65, 70, 70, 60, 60, 55, 12, 18, 28, 34, 34, 28, 16, 10, 4, 8, 10, 26, 26, 8, 8, 2, 0, 0, 6, 24, 24, 0, 0, -2, 3, -2, -6, 4, 4, -10, 2, 4, 4, 10, 8, -20, -20, 14, 12, 4, 0, 0, 0, 0, 0, 0, 0, 0];
const P_EG = [0, 0, 0, 0, 0, 0, 0, 0, 110, 105, 100, 95, 95, 100, 105, 110, 62, 60, 52, 46, 46, 52, 60, 62, 32, 26, 20, 14, 14, 20, 26, 32, 16, 12, 6, 4, 4, 6, 12, 16, 6, 6, 2, 4, 4, 2, 4, 4, 8, 6, 6, 6, 6, 4, 4, 2, 0, 0, 0, 0, 0, 0, 0, 0];
const N_T = [-60, -40, -28, -24, -24, -28, -40, -60, -40, -18, 2, 4, 4, 2, -18, -40, -28, 4, 16, 22, 22, 16, 4, -28, -24, 8, 20, 26, 26, 20, 8, -24, -26, 4, 18, 24, 24, 18, 4, -26, -28, 4, 14, 16, 16, 14, 4, -28, -40, -18, 0, 6, 6, 0, -18, -40, -58, -34, -28, -24, -24, -28, -34, -58];
const B_T = [-20, -10, -10, -10, -10, -10, -10, -20, -10, 2, 0, 0, 0, 0, 2, -10, -10, 2, 8, 12, 12, 8, 2, -10, -8, 8, 8, 16, 16, 8, 8, -8, -8, 4, 14, 14, 14, 14, 4, -8, -8, 12, 12, 10, 10, 12, 12, -8, -8, 14, 4, 6, 6, 4, 14, -8, -20, -8, -14, -10, -10, -14, -8, -20];
const R_T = [4, 6, 8, 10, 10, 8, 6, 4, 14, 18, 18, 20, 20, 18, 18, 14, 0, 2, 4, 6, 6, 4, 2, 0, -4, 0, 2, 4, 4, 2, 0, -4, -6, -2, 0, 2, 2, 0, -2, -6, -8, -2, 0, 2, 2, 0, -2, -8, -10, -4, 0, 4, 4, 0, -4, -10, -2, 0, 6, 12, 12, 6, 0, -2];
const Q_T = [-18, -8, -6, 0, 0, -6, -8, -18, -10, -12, 0, 2, 2, 0, -12, -10, -6, 0, 6, 8, 8, 6, 0, -6, -4, 0, 6, 8, 8, 6, 0, -4, -2, 2, 4, 8, 8, 4, 2, -2, -6, 4, 4, 4, 4, 4, 4, -6, -10, 0, 6, 4, 4, 4, 0, -10, -16, -12, -8, 2, -4, -12, -12, -18];
const K_MG = [-50, -50, -50, -50, -50, -50, -50, -50, -45, -45, -50, -55, -55, -50, -45, -45, -40, -45, -50, -55, -55, -50, -45, -40, -35, -40, -45, -55, -55, -45, -40, -35, -30, -34, -40, -48, -48, -40, -34, -30, -14, -18, -28, -32, -32, -28, -18, -14, 12, 10, -10, -20, -20, -10, 10, 12, 22, 34, 14, -8, 0, 8, 36, 24];
const K_EG = [-48, -30, -18, -12, -12, -18, -30, -48, -24, -4, 8, 12, 12, 8, -4, -24, -10, 14, 24, 28, 28, 24, 14, -10, -12, 12, 26, 32, 32, 26, 12, -12, -16, 4, 20, 28, 28, 20, 4, -16, -18, -2, 10, 16, 16, 10, -2, -18, -26, -10, 0, 4, 4, 0, -10, -26, -50, -34, -22, -20, -20, -22, -34, -50];

// Lookup tables by piece code and 0x88 square, white positive.
const MG: Int16Array[] = [], EG: Int16Array[] = [];
const PHASE = [0, 0, 1, 1, 2, 4, 0];
for (let pc = 0; pc < 16; pc++) {
    MG.push(new Int16Array(128));
    EG.push(new Int16Array(128));
    const t = pc & 7, black = pc >= BLACK;
    if (t < 1 || t > 6) continue;
    const mg = [P_MG, P_MG, N_T, B_T, R_T, Q_T, K_MG][t], eg = [P_EG, P_EG, N_T, B_T, R_T, Q_T, K_EG][t];
    for (let sq = 0; sq < 64; sq++) {
        const x = ((sq >> 3) << 4) | (sq & 7), at = black ? sq ^ 56 : sq, s = black ? -1 : 1;
        MG[pc][x] = s * (VAL[t] + mg[at]);
        EG[pc][x] = s * (VAL[t] + (t === 1 ? 20 : 0) + eg[at]);
    }
}

// Zobrist keys, from a fixed generator so nothing depends on Math.random.
let seed = 0x9e3779b9;
const rnd32 = (): number => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return seed | 0;
};
const Z1 = Array.from({ length: 16 }, () => Int32Array.from({ length: 128 }, rnd32));
const Z2 = Array.from({ length: 16 }, () => Int32Array.from({ length: 128 }, rnd32));
const ZX1 = Int32Array.from({ length: 160 }, rnd32), ZX2 = Int32Array.from({ length: 160 }, rnd32);

const TT_SIZE = 1 << 19;
const ttKey = new Int32Array(TT_SIZE), ttMove = new Int32Array(TT_SIZE), ttInfo = new Int32Array(TT_SIZE), ttScore = new Int16Array(TT_SIZE);

const DIRS_B = [-17, -15, 15, 17], DIRS_R = [-16, 16, -1, 1], DIRS_N = [-33, -31, -18, -14, 14, 18, 31, 33], DIRS_K = [-17, -16, -15, -1, 1, 15, 16, 17];

const board = new Uint8Array(128);
let side = 0, castle = 0, ep = -1, half = 0, h1 = 0, h2 = 0, mgSum = 0, egSum = 0, phase = 0;
const king = [0, 0];

// Moves pack into one integer: from | to<<7 | captured<<14 | promo<<18 | flag<<21.
const EP = 1, CASTLE = 2, DOUBLE = 3;
const CR = new Uint8Array(128).fill(15);
CR[0x70] = 13; CR[0x77] = 14; CR[0x74] = 12; CR[0x00] = 7; CR[0x07] = 11; CR[0x04] = 3; // 1 K, 2 Q, 4 k, 8 q

function put(sq: number, pc: number): void {
    board[sq] = pc;
    h1 ^= Z1[pc][sq]; h2 ^= Z2[pc][sq];
    mgSum += MG[pc][sq]; egSum += EG[pc][sq];
    phase += PHASE[pc & 7];
    if ((pc & 7) === 6) king[pc >> 3] = sq;
}
function take(sq: number): void {
    const pc = board[sq];
    board[sq] = 0;
    h1 ^= Z1[pc][sq]; h2 ^= Z2[pc][sq];
    mgSum -= MG[pc][sq]; egSum -= EG[pc][sq];
    phase -= PHASE[pc & 7];
}

function attacked(sq: number, by: number): boolean {
    const b = by << 3;
    // White pawns sit one row below (higher index) what they attack.
    const d = by ? -16 : 16;
    if (!((sq + d - 1) & 0x88) && board[sq + d - 1] === (b | 1)) return true;
    if (!((sq + d + 1) & 0x88) && board[sq + d + 1] === (b | 1)) return true;
    for (let i = 0; i < 8; i++) {
        const n = sq + DIRS_N[i], k = sq + DIRS_K[i];
        if (!(n & 0x88) && board[n] === (b | 2)) return true;
        if (!(k & 0x88) && board[k] === (b | 6)) return true;
    }
    for (let i = 0; i < 4; i++) {
        let d2 = DIRS_B[i], t = sq + d2;
        while (!(t & 0x88)) {
            const p = board[t];
            if (p) { if (p === (b | 3) || p === (b | 5)) return true; break; }
            t += d2;
        }
        d2 = DIRS_R[i]; t = sq + d2;
        while (!(t & 0x88)) {
            const p = board[t];
            if (p) { if (p === (b | 4) || p === (b | 5)) return true; break; }
            t += d2;
        }
    }
    return false;
}

function gen(out: number[], capsOnly: boolean): void {
    out.length = 0;
    const me = side << 3, fwd = side ? 16 : -16, startRow = side ? 1 : 6, promoRow = side ? 7 : 0;
    const pawn = (from: number, to: number, cap: number, flag: number): void => {
        const m = from | (to << 7) | (cap << 14) | (flag << 21);
        if (to >> 4 === promoRow) {
            out.push(m | (5 << 18));
            if (!capsOnly) out.push(m | (2 << 18), m | (4 << 18), m | (3 << 18));
        } else out.push(m);
    };
    for (let from = 0; from < 120; from++) {
        if (from & 0x88) { from += 7; continue; }
        const pc = board[from];
        if (!pc || (pc & 8) !== me) continue;
        const t = pc & 7;
        if (t === 1) {
            const one = from + fwd;
            if (!board[one] && (!capsOnly || one >> 4 === promoRow)) {
                pawn(from, one, 0, 0);
                if (from >> 4 === startRow && !board[one + fwd] && !capsOnly) out.push(from | ((one + fwd) << 7) | (DOUBLE << 21));
            }
            for (let dc = -1; dc <= 1; dc += 2) {
                const to = one + dc;
                if (to & 0x88) continue;
                const cap = board[to];
                if (cap && (cap & 8) !== me) pawn(from, to, cap, 0);
                else if (to === ep) out.push(from | (to << 7) | (((me ^ 8) | 1) << 14) | (EP << 21));
            }
            continue;
        }
        if (t === 2 || t === 6) {
            const D = t === 2 ? DIRS_N : DIRS_K;
            for (let i = 0; i < 8; i++) {
                const to = from + D[i];
                if (to & 0x88) continue;
                const cap = board[to];
                if (cap ? (cap & 8) !== me : !capsOnly) out.push(from | (to << 7) | (cap << 14));
            }
            if (t === 6 && !capsOnly) {
                const K = side ? 4 : 1, Q = side ? 8 : 2, foe = side ^ 1;
                if (castle & K && !board[from + 1] && !board[from + 2] && !attacked(from, foe) && !attacked(from + 1, foe)) out.push(from | ((from + 2) << 7) | (CASTLE << 21));
                if (castle & Q && !board[from - 1] && !board[from - 2] && !board[from - 3] && !attacked(from, foe) && !attacked(from - 1, foe)) out.push(from | ((from - 2) << 7) | (CASTLE << 21));
            }
            continue;
        }
        for (let set = 0; set < 2; set++) {
            if (set === 0 ? t === 4 : t === 3) continue;
            const D = set === 0 ? DIRS_B : DIRS_R;
            for (let i = 0; i < 4; i++) {
                let to = from + D[i];
                while (!(to & 0x88)) {
                    const cap = board[to];
                    if (cap) {
                        if ((cap & 8) !== me) out.push(from | (to << 7) | (cap << 14));
                        break;
                    }
                    if (!capsOnly) out.push(from | (to << 7));
                    to += D[i];
                }
            }
        }
    }
}

const undoCastle: number[] = [], undoEp: number[] = [], undoHalf: number[] = [], pathKeys: number[] = [];

function setCastle(c: number): void {
    h1 ^= ZX1[castle] ^ ZX1[c]; h2 ^= ZX2[castle] ^ ZX2[c];
    castle = c;
}
function setEp(sq: number): void {
    if (ep >= 0) { h1 ^= ZX1[24 + ep]; h2 ^= ZX2[24 + ep]; }
    ep = sq;
    if (ep >= 0) { h1 ^= ZX1[24 + ep]; h2 ^= ZX2[24 + ep]; }
}
function flip(): void {
    side ^= 1;
    h1 ^= ZX1[20]; h2 ^= ZX2[20];
}

/** Plays a move; returns false (already undone) if it leaves the king in check. */
function make(m: number): boolean {
    const from = m & 127, to = (m >> 7) & 127, cap = (m >> 14) & 15, promo = (m >> 18) & 7, flag = (m >> 21) & 3;
    undoCastle.push(castle); undoEp.push(ep); undoHalf.push(half); pathKeys.push(h1);
    const pc = board[from];
    if (flag === EP) take(to + (side ? -16 : 16));
    else if (cap) take(to);
    take(from);
    put(to, promo ? (side << 3) | promo : pc);
    if (flag === CASTLE) {
        const k = to > from, rf = k ? from + 3 : from - 4, rt = k ? from + 1 : from - 1, rook = board[rf];
        take(rf);
        put(rt, rook);
    }
    half = cap || (pc & 7) === 1 ? 0 : half + 1;
    setCastle(castle & CR[from] & CR[to]);
    setEp(flag === DOUBLE ? (from + to) >> 1 : -1);
    const me = side;
    flip();
    if (attacked(king[me], me ^ 1)) { unmake(m); return false; }
    return true;
}
function unmake(m: number): void {
    const from = m & 127, to = (m >> 7) & 127, cap = (m >> 14) & 15, promo = (m >> 18) & 7, flag = (m >> 21) & 3;
    flip();
    if (flag === CASTLE) {
        const k = to > from, rf = k ? from + 3 : from - 4, rt = k ? from + 1 : from - 1, rook = board[rt];
        take(rt);
        put(rf, rook);
    }
    const pc = promo ? (side << 3) | 1 : board[to];
    take(to);
    put(from, pc);
    if (flag === EP) put(to + (side ? -16 : 16), cap);
    else if (cap) put(to, cap);
    setCastle(undoCastle.pop()!);
    setEp(undoEp.pop()!);
    half = undoHalf.pop()!;
    pathKeys.pop();
}

const pawnsW = new Int8Array(10), pawnsB = new Int8Array(10), farW = new Int8Array(10), farB = new Int8Array(10);
function evaluate(): number {
    // Material and square values are kept up to date as pieces move; this adds
    // pawn structure, bishop pairs, open files, mobility and king shelter.
    let mg = mgSum, eg = egSum;
    pawnsW.fill(0); pawnsB.fill(0); farW.fill(9); farB.fill(-1);
    for (let sq = 16; sq < 112; sq++) {
        if (sq & 0x88) { sq += 7; continue; }
        const f = (sq & 7) + 1, row = sq >> 4;
        if (board[sq] === 1) { pawnsW[f]++; if (row > farW[f] || farW[f] === 9) farW[f] = row; }
        else if (board[sq] === 9) { pawnsB[f]++; if (row < farB[f] || farB[f] === -1) farB[f] = row; }
    }
    let bw = 0, bb = 0;
    for (let sq = 0; sq < 120; sq++) {
        if (sq & 0x88) { sq += 7; continue; }
        const pc = board[sq];
        if (!pc) continue;
        const f = (sq & 7) + 1, row = sq >> 4, s = pc & 8 ? -1 : 1, own = pc & 8 ? pawnsB : pawnsW, foe = pc & 8 ? pawnsW : pawnsB;
        switch (pc & 7) {
            case 1: {
                if (own[f] > 1) { mg -= s * 6; eg -= s * 12; }
                if (!own[f - 1] && !own[f + 1]) { mg -= s * 10; eg -= s * 14; }
                // Passed: no enemy pawn ahead on this file or the ones beside it.
                let passed = true;
                for (let k = f - 1; k <= f + 1 && passed; k++) {
                    if (!foe[k]) continue;
                    if (s > 0 ? farB[k] < row : farW[k] > row) passed = false;
                }
                if (passed) { const up = s > 0 ? 6 - row : row - 1; mg += s * up * up * 2; eg += s * (10 + up * up * 5); }
                break;
            }
            case 2: {
                let n = 0;
                for (let i = 0; i < 8; i++) { const t = sq + DIRS_N[i]; if (!(t & 0x88) && (!board[t] || (board[t] ^ pc) & 8)) n++; }
                mg += s * (n - 4) * 4; eg += s * (n - 4) * 3;
                break;
            }
            case 3: case 5: case 4: {
                const t3 = pc & 7;
                if (t3 === 3) { if (s > 0) bw++; else bb++; }
                let n = 0;
                if (t3 !== 5) {
                    const D = t3 === 3 ? DIRS_B : DIRS_R;
                    for (let i = 0; i < 4; i++) {
                        let t = sq + D[i];
                        while (!(t & 0x88)) { n++; if (board[t]) break; t += D[i]; }
                    }
                    if (t3 === 3) { mg += s * (n - 6) * 4; eg += s * (n - 6) * 4; }
                    else {
                        mg += s * (n - 6) * 2; eg += s * (n - 6) * 4;
                        if (!own[f]) mg += s * (foe[f] ? 10 : 22);
                    }
                }
                break;
            }
            case 6: {
                // Shelter only matters while there's something to attack with.
                let holes = 0;
                for (let k = Math.max(1, f - 1); k <= Math.min(8, f + 1); k++) if (!own[k]) holes++;
                mg -= s * holes * 16;
                break;
            }
        }
    }
    if (bw > 1) { mg += 28; eg += 45; }
    if (bb > 1) { mg -= 28; eg -= 45; }
    const ph = Math.min(24, phase);
    let v = (mg * ph + eg * (24 - ph)) / 24;
    // Winning endgames: chase the losing king to the edge with our own.
    if (ph <= 8 && Math.abs(v) > 300) {
        const lose = v > 0 ? 1 : 0, a = king[lose], b = king[lose ^ 1];
        const edge = Math.max(Math.abs((a >> 4) * 2 - 7), Math.abs((a & 7) * 2 - 7));
        const gap = Math.max(Math.abs((a >> 4) - (b >> 4)), Math.abs((a & 7) - (b & 7)));
        v += (v > 0 ? 1 : -1) * (edge * 6 + (7 - gap) * 8);
    }
    return Math.round(side ? -v : v) + 8;
}

let deadline = 0, stop = false, nodes = 0;
const killers = new Int32Array(256), historyT = new Int32Array(16 * 128);
const lists: number[][] = Array.from({ length: 128 }, () => []), scores: number[][] = Array.from({ length: 128 }, () => []);

function scoreMoves(ply: number, best: number): void {
    const L = lists[ply], S = scores[ply];
    S.length = L.length;
    for (let i = 0; i < L.length; i++) {
        const m = L[i], cap = (m >> 14) & 7, promo = (m >> 18) & 7;
        S[i] = m === best ? 1e9
            : cap || promo ? 1e7 + VAL[cap] * 16 + VAL[promo] - VAL[board[m & 127] & 7]
                : m === killers[ply * 2] ? 9e6 : m === killers[ply * 2 + 1] ? 8e6
                    : historyT[(board[m & 127] << 7) | ((m >> 7) & 127)];
    }
}
/** Swaps the best remaining move into place i. */
function pick(ply: number, i: number): number {
    const L = lists[ply], S = scores[ply];
    let b = i;
    for (let j = i + 1; j < L.length; j++) if (S[j] > S[b]) b = j;
    const m = L[b], s = S[b];
    L[b] = L[i]; S[b] = S[i]; L[i] = m; S[i] = s;
    return m;
}

function quiet(alpha: number, beta: number, ply: number): number {
    if ((++nodes & 2047) === 0 && Date.now() > deadline) stop = true;
    if (stop) return 0;
    const stand = evaluate();
    if (stand >= beta || ply > 100) return stand;
    if (stand > alpha) alpha = stand;
    let best = stand;
    gen(lists[ply], true);
    scoreMoves(ply, 0);
    for (let i = 0; i < lists[ply].length; i++) {
        const m = pick(ply, i);
        if (stand + VAL[(m >> 14) & 7] + (m >> 18 & 7 ? 850 : 0) + 160 < alpha) continue;
        if (!make(m)) continue;
        const v = -quiet(-beta, -alpha, ply + 1);
        unmake(m);
        if (stop) return 0;
        if (v > best) best = v;
        if (v >= beta) return v;
        if (v > alpha) alpha = v;
    }
    return best;
}

function search(depth: number, alpha: number, beta: number, ply: number, canNull: boolean): number {
    if ((++nodes & 2047) === 0 && Date.now() > deadline) stop = true;
    if (stop) return 0;
    if (half >= 100) return 0;
    for (let i = pathKeys.length - 2, n = 0; i >= 0 && n < half; i -= 2, n += 2) if (pathKeys[i] === h1) return 0;
    const foe = side ^ 1, check = attacked(king[side], foe);
    if (check) depth++;
    if (depth <= 0) return quiet(alpha, beta, ply);
    if (ply > 90) return evaluate();

    const slot = h1 & (TT_SIZE - 1);
    let best = 0;
    if (ttKey[slot] === h2) {
        best = ttMove[slot];
        const info = ttInfo[slot], d = info >> 2, kind = info & 3;
        if (d >= depth && beta - alpha === 1) {
            let s = ttScore[slot];
            if (s > MATE - 200) s -= ply; else if (s < -MATE + 200) s += ply;
            if (kind === 0 || (kind === 1 && s >= beta) || (kind === 2 && s <= alpha)) return s;
        }
    }
    if (canNull && !check && depth >= 3 && phase > 4 && beta - alpha === 1 && evaluate() >= beta) {
        const e = ep;
        pathKeys.push(h1);
        setEp(-1);
        flip();
        const v = -search(depth - 3 - (depth > 6 ? 1 : 0), -beta, -beta + 1, ply + 1, false);
        flip();
        setEp(e);
        pathKeys.pop();
        if (stop) return 0;
        if (v >= beta && v < MATE - 200) return v;
    }

    gen(lists[ply], false);
    scoreMoves(ply, best);
    const L = lists[ply], alpha0 = alpha;
    let top = -MATE * 2, topMove = 0, legal = 0;
    for (let i = 0; i < L.length; i++) {
        const m = pick(ply, i), pc = board[m & 127];
        if (!make(m)) continue;
        legal++;
        const calm = !((m >> 14) & 127);
        let v: number;
        if (legal === 1) v = -search(depth - 1, -beta, -alpha, ply + 1, true);
        else {
            const cut = depth >= 3 && legal > 3 && calm && !check ? (legal > 10 ? 2 : 1) : 0;
            v = -search(depth - 1 - cut, -alpha - 1, -alpha, ply + 1, true);
            if (v > alpha && cut) v = -search(depth - 1, -alpha - 1, -alpha, ply + 1, true);
            if (v > alpha && v < beta) v = -search(depth - 1, -beta, -alpha, ply + 1, true);
        }
        unmake(m);
        if (stop) return 0;
        if (v > top) { top = v; topMove = m; }
        if (v > alpha) alpha = v;
        if (alpha >= beta) {
            if (calm) {
                if (killers[ply * 2] !== m) { killers[ply * 2 + 1] = killers[ply * 2]; killers[ply * 2] = m; }
                historyT[(pc << 7) | ((m >> 7) & 127)] += depth * depth;
            }
            break;
        }
    }
    if (!legal) return check ? -MATE + ply : 0;
    ttKey[slot] = h2;
    ttMove[slot] = topMove;
    ttInfo[slot] = (depth << 2) | (top <= alpha0 ? 2 : top >= beta ? 1 : 0);
    ttScore[slot] = top > MATE - 200 ? top + ply : top < -MATE + 200 ? top - ply : top;
    return top;
}

function setUp(q: ChessAsk): void {
    board.fill(0);
    side = castle = half = h1 = h2 = mgSum = egSum = phase = 0;
    ep = -1;
    undoCastle.length = undoEp.length = undoHalf.length = pathKeys.length = 0;
    for (let i = 0; i < 64; i++) {
        const ch = q.board[i];
        if (ch === ".") continue;
        const t = LETTERS.indexOf(ch.toUpperCase());
        put(((i >> 3) << 4) | (i & 7), ch === ch.toUpperCase() ? t : t | BLACK);
    }
    if (!q.white) flip();
    setCastle([..."KQkq"].reduce((a, ch, i) => a | (q.castling.includes(ch) ? 1 << i : 0), 0));
    if (q.ep >= 0) setEp(((q.ep >> 3) << 4) | (q.ep & 7));
    half = q.halfmove;
}

function boardText(): string {
    let s = "";
    for (let i = 0; i < 64; i++) {
        const pc = board[((i >> 3) << 4) | (i & 7)], ch = LETTERS[pc & 7];
        s += !pc ? "." : pc & 8 ? ch.toLowerCase() : ch;
    }
    return s + (side ? "b" : "w");
}

/** Counts positions `depth` moves ahead; only used to test the move rules. */
export function perft(q: ChessAsk, depth: number): number {
    setUp(q);
    const go = (d: number): number => {
        if (!d) return 1;
        const L: number[] = [];
        gen(L, false);
        let n = 0;
        for (const m of L) if (make(m)) { n += go(d - 1); unmake(m); }
        return n;
    };
    return go(depth);
}

export function chessMove(q: ChessAsk, rand: () => number = Math.random): ChessReply | null {
    const skill = SKILL[q.level - 1];
    setUp(q);
    ttKey.fill(0);
    killers.fill(0);
    historyT.fill(0);
    stop = false;
    nodes = 0;
    deadline = Date.now() + skill.ms;

    const all: number[] = [];
    gen(all, false);
    const moves: { m: number; v: number; off: number; again: boolean }[] = [];
    const seen = new Set(q.seen);
    for (const m of all) {
        if (!make(m)) continue;
        moves.push({ m, v: 0, off: 0, again: seen.has(boardText()) });
        unmake(m);
    }
    if (!moves.length) return null;
    const reply = (m: number, depth: number): ChessReply => {
        const sq = (x: number): number => ((x >> 4) << 3) | (x & 7), promo = (m >> 18) & 7;
        return { from: sq(m & 127), to: sq((m >> 7) & 127), promotion: promo ? (" pnbrq"[promo] as ChessReply["promotion"]) : undefined, depth };
    };
    if (moves.length === 1) return reply(moves[0].m, 0);
    if (rand() < skill.slip) return reply(moves[Math.floor(rand() * moves.length)].m, 0);

    // A little variety in the opening, even from the best.
    const noise = Math.max(skill.noise, q.seen.length < 6 ? 14 : 0);
    const exact = noise > 0;
    const maxDepth = exact && !skill.noise ? 5 : skill.depth;
    for (const r of moves) r.off = Math.round((rand() + rand() - 1) * noise);
    let bestMove = moves[0].m, reached = 0;
    for (let depth = 1; depth <= maxDepth; depth++) {
        let alpha = -MATE * 2, top = -MATE * 2, topMove = 0;
        for (const r of moves) {
            make(r.m);
            let v: number;
            if (exact) {
                // Judged with a personal error, so moves need a true score.
                v = -search(depth - 1, -MATE * 2, -(alpha - noise * 2 - 1), 1, true);
            } else if (top === -MATE * 2) v = -search(depth - 1, -MATE * 2, MATE * 2, 1, true);
            else {
                v = -search(depth - 1, -alpha - 1, -alpha, 1, true);
                if (v > alpha) v = -search(depth - 1, -MATE * 2, -alpha, 1, true);
            }
            unmake(r.m);
            if (stop) break;
            if (r.again && v > 0) v = Math.min(v, 5); // don't shuffle a won game into a draw
            if (exact && Math.abs(v) < MATE - 200) v += r.off;
            r.v = v;
            if (v > top) { top = v; topMove = r.m; }
            if (v > alpha) alpha = v;
        }
        // An unfinished depth still counts if it got past the old favourite.
        if (topMove) bestMove = topMove;
        if (stop) break;
        reached = depth;
        moves.sort((a, b) => b.v - a.v);
        if (Math.abs(top) > MATE - 200) break;
    }
    return reply(bestMove, reached);
}

export interface ChessLook { from: number; to: number; promotion?: ChessReply["promotion"]; /** Hundredths of a pawn for the side to move; mates are near ±30000. */ score: number; depth: number }
/** A mate score's distance in moves, positive when the side to move is winning, or null. */
export const mateIn = (score: number): number | null => (Math.abs(score) > MATE - 200 ? Math.sign(score) * Math.ceil((MATE - Math.abs(score)) / 2) : null);

/** Full-strength look at a position. `skip` leaves out root moves (as from*64+to), to find the second best. */
export function chessLook(q: ChessAsk, ms: number, maxDepth = 30, skip: number[] = []): ChessLook | null {
    setUp(q);
    ttKey.fill(0);
    killers.fill(0);
    historyT.fill(0);
    stop = false;
    nodes = 0;
    deadline = Date.now() + ms;
    const sq = (x: number): number => ((x >> 4) << 3) | (x & 7);
    const all: number[] = [];
    gen(all, false);
    const moves: { m: number; v: number }[] = [];
    for (const m of all) if (make(m)) { unmake(m); if (!skip.includes(sq(m & 127) * 64 + sq((m >> 7) & 127))) moves.push({ m, v: 0 }); }
    if (!moves.length) return null;
    let best = moves[0].m, score = 0, reached = 0;
    for (let depth = 1; depth <= maxDepth; depth++) {
        let top = -MATE * 2, topMove = 0;
        for (const r of moves) {
            make(r.m);
            let v = topMove ? -search(depth - 1, -top - 1, -top, 1, true) : -search(depth - 1, -MATE * 2, MATE * 2, 1, true);
            if (topMove && v > top && !stop) v = -search(depth - 1, -MATE * 2, -top, 1, true);
            unmake(r.m);
            if (stop) break;
            r.v = v;
            if (v > top) { top = v; topMove = r.m; }
        }
        if (stop) {
            // Keep a better move found early in the unfinished depth.
            if (topMove && topMove !== best) { best = topMove; score = top; }
            break;
        }
        best = topMove;
        score = top;
        reached = depth;
        moves.sort((a, b) => b.v - a.v);
        if (Math.abs(top) > MATE - 200 && depth >= MATE - Math.abs(top)) break;
    }
    const promo = (best >> 18) & 7;
    return { from: sq(best & 127), to: sq((best >> 7) & 127), promotion: promo ? (" pnbrq"[promo] as ChessReply["promotion"]) : undefined, score, depth: reached };
}
