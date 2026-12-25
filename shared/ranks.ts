// Ranks for the two collections, Game Night (board and card games) and
// Puzzlemania, and for Chess. Every game has its own rating; a collection's
// overall rank is the average of your best three.
//
// Playing a bot moves your rating the way chess ratings work: beating
// someone stronger gains a lot, beating someone weaker gains a little.
// Solving a puzzle never costs points; failing one does.

import { loadKeep, storeKeep } from "./keep-save";

export type CollectionId = "game-night" | "puzzlemania" | "chess";

/** Chess keeps its own ratings (games as "chess", puzzles as "chess-puzzles"); the rest are Game Night's. */
const storeOf = (game: string): CollectionId => (game.startsWith("chess") ? "chess" : "game-night");

export const START_RATING = 500;
const FLOOR = 100;

export interface GameRecord {
    /** Current and best rating. */
    r: number;
    best: number;
    /** Played, won, lost, drawn. */
    n: number;
    w: number;
    l: number;
    d: number;
    /** Wins in a row, now and at best. */
    s: number;
    bs: number;
    /** Bit per bot level beaten (level 1 = bit 0). */
    beat: number;
}

interface Store {
    games: Record<string, GameRecord>;
    /** Which bot you last picked, per game. */
    level: Record<string, number>;
    /** Puzzlemania's daily set: the day, what's been solved, and days in a row. */
    day?: { date: string; done: string[]; streak: number; last: string };
}

export interface Tier { name: string; color: string; from: number }

export const TIERS: Tier[] = [
    { name: "Bronze", color: "#c98452", from: 0 },
    { name: "Silver", color: "#b8c4d6", from: 750 },
    { name: "Gold", color: "#facc15", from: 1000 },
    { name: "Platinum", color: "#5eead4", from: 1250 },
    { name: "Diamond", color: "#60a5fa", from: 1500 },
    { name: "Master", color: "#c084fc", from: 1750 },
    { name: "Grandmaster", color: "#fb7185", from: 2000 },
];

export interface Rank { tier: Tier; label: string; /** 0–1 towards the next step. */ progress: number; next: string | null; toNext: number }

interface Step { tier: Tier; label: string; from: number }

const STEPS: Step[] = TIERS.flatMap((tier, i): Step[] => {
    const next = TIERS[i + 1];
    if (!next) return [{ tier, label: tier.name, from: tier.from }];
    // Bronze starts at the floor, so its three steps are spread over what's left.
    const from = i === 0 ? 250 : tier.from, third = (next.from - from) / 3;
    return ["III", "II", "I"].map((d, k) => ({ tier, label: `${tier.name} ${d}`, from: i === 0 && k === 0 ? 0 : Math.round(from + third * k) }));
});

export function rankOf(rating: number): Rank {
    let i = STEPS.length - 1;
    while (i > 0 && rating < STEPS[i].from) i--;
    const step = STEPS[i], next = STEPS[i + 1];
    return {
        tier: step.tier, label: step.label,
        progress: next ? Math.max(0, Math.min(1, (rating - step.from) / (next.from - step.from))) : 1,
        next: next ? next.label : null, toNext: next ? next.from - rating : 0,
    };
}

/** A little shield in the tier's colour. */
export function shield(rating: number, size = 18): string {
    const { tier } = rankOf(rating);
    const i = TIERS.indexOf(tier);
    const marks = i >= 5 ? `<path d="M12 6l1.8 3.8 4.2.5-3.1 2.9.8 4.1L12 15.3l-3.7 2 .8-4.1L6 10.3l4.2-.5z" fill="#1b1530"/>`
        : i >= 3 ? `<path d="M12 6.500l4.5 5-4.5 6-4.5-6z" fill="#1b1530"/>`
            : `<path d="M7.5 ${i ? 9 : 11}l4.5 3.5 4.5-3.5" fill="none" stroke="#1b1530" stroke-width="2.4"/>${i ? `<path d="M7.5 13l4.5 3.5 4.5-3.5" fill="none" stroke="#1b1530" stroke-width="2.4"/>` : ""}`;
    return `<svg class="rank-shield" width="${size}" height="${size * 1.1}" viewBox="0 0 24 26" aria-hidden="true"><path d="M12 1.500L22 5v8c0 6-4.5 10-10 12C6.5 23 2 19 2 13V5z" fill="${tier.color}" stroke="#1b1530" stroke-width="2"/>${marks}</svg>`;
}

// ---------------------------------------------------------------------------

// Chess used to be one of Game Night's games: carry its rank over, once.
function moveChessOut(): void {
    const old = loadKeep<Store>("game-night"), was = old?.games?.chess;
    if (!old || !was) return;
    const own = loadKeep<Store>("chess") ?? { games: {}, level: {} };
    if (was.n >= (own.games.chess?.n ?? 0)) own.games.chess = was;
    if (old.level?.chess) own.level.chess ??= old.level.chess;
    delete old.games.chess;
    delete old.level?.chess;
    if (storeKeep("chess", own)) storeKeep("game-night", old);
}

function load(id: CollectionId): Store {
    if (id !== "puzzlemania") moveChessOut();
    const s = loadKeep<Store>(id);
    return { ...(s ?? {}), games: s?.games ?? {}, level: s?.level ?? {} };
}

const blank = (): GameRecord => ({ r: START_RATING, best: START_RATING, n: 0, w: 0, l: 0, d: 0, s: 0, bs: 0, beat: 0 });

export function getRecord(id: CollectionId, game: string): GameRecord {
    return { ...blank(), ...load(id).games[game] };
}

export function overallRating(id: CollectionId): number {
    const top = Object.values(load(id).games).map((g) => g.r).sort((a, b) => b - a).slice(0, 3);
    while (top.length < 3) top.push(START_RATING);
    return Math.round(top.reduce((a, b) => a + b, 0) / 3);
}

export function getBotLevel(game: string): number | null {
    return load(storeOf(game)).level[game] ?? null;
}

export function setBotLevel(game: string, level: number): void {
    const s = load(storeOf(game));
    s.level[game] = level;
    storeKeep(storeOf(game), s);
}

export interface RankChange { game: string; before: number; after: number; delta: number }

type Listener = (c: RankChange) => void;
const listeners = new Set<Listener>();
export function onRankChange(fn: Listener): () => void {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
}

function settle(id: CollectionId, game: string, result: "w" | "l" | "d", delta: number, edit?: (s: Store, g: GameRecord) => void): RankChange {
    const s = load(id);
    const g: GameRecord = { ...blank(), ...s.games[game] };
    const before = g.r;
    g.r = Math.max(FLOOR, Math.round(g.r + delta));
    g.best = Math.max(g.best, g.r);
    g.n++;
    g[result]++;
    g.s = result === "w" ? g.s + 1 : result === "l" ? 0 : g.s;
    g.bs = Math.max(g.bs, g.s);
    s.games[game] = g;
    edit?.(s, g);
    storeKeep(id, s);
    const change = { game, before, after: g.r, delta: g.r - before };
    listeners.forEach((fn) => fn(change));
    return change;
}

/** New players move fast, so a strong player isn't stuck in Bronze for a week. */
const kFor = (n: number): number => (n < 8 ? 72 : n < 25 ? 44 : 30);

/**
 * A finished game against a bot. `score` is 1 for a win, 0.5 for a draw, 0 for
 * a loss; `rivals` is how many bots you had to beat at once.
 */
export function reportMatch(game: string, level: number, botRating: number, score: 0 | 0.5 | 1, rivals = 1): RankChange {
    const id = storeOf(game), g = getRecord(id, game);
    const odds = 10 ** ((g.r - botRating) / 400);
    const expected = odds / (odds + rivals);
    let delta = kFor(g.n) * (score - expected);
    if (score === 1) delta = Math.max(1, delta);
    if (score === 0) delta = Math.min(-1, delta);
    return settle(id, game, score === 1 ? "w" : score === 0 ? "l" : "d", delta, (_s, rec) => {
        if (score === 1) rec.beat |= 1 << (level - 1);
    });
}

/** `perf` is the rating this solve was worth: a hard puzzle done fast is worth more. */
export function reportSolve(id: CollectionId, game: string, perf: number, solved: boolean): RankChange {
    const g = getRecord(id, game);
    const k = kFor(g.n);
    const delta = solved
        ? Math.max(perf < g.r - 300 ? 0 : 2, k * Math.max(0, Math.min(1, (perf - g.r + 120) / 400)))
        : -k * 0.45 / (1 + 10 ** ((perf - g.r) / 400));
    return settle(id, game, solved ? "w" : "l", delta, (s) => {
        if (id === "puzzlemania" && solved) tickDaily(s, game);
    });
}

/** Turns "how fast" into a rating: `par` seconds (or moves) is worth `base`, half of that 250 more. */
export function perfFrom(base: number, par: number, value: number): number {
    return Math.round(base + 250 * Math.max(-1, Math.min(1.5, Math.log2(par / Math.max(1, value)))));
}

// --- Puzzlemania's three puzzles of the day ---------------------------------

const dayKey = (d = new Date()): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The same three for everyone on a given date. */
export function dailySet(games: string[], date = dayKey()): string[] {
    let h = 2166136261;
    for (const ch of date) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    const pool = [...games], out: string[] = [];
    while (out.length < 3 && pool.length) {
        h = Math.imul(h ^ (h >>> 13), 1540483477) >>> 0;
        out.push(pool.splice(h % pool.length, 1)[0]);
    }
    return out;
}

let dailyPool: string[] = [];
export function setDailyPool(games: string[]): void {
    dailyPool = games;
}

function tickDaily(s: Store, game: string): void {
    const date = dayKey(), set = dailySet(dailyPool, date);
    if (!set.includes(game)) return;
    const prev = s.day;
    const day = prev?.date === date ? prev : { date, done: [], streak: prev?.streak ?? 0, last: prev?.last ?? "" };
    if (!day.done.includes(game)) day.done.push(game);
    if (day.done.length === set.length && day.last !== date) {
        const y = new Date();
        y.setDate(y.getDate() - 1);
        day.streak = day.last === dayKey(y) ? day.streak + 1 : 1;
        day.last = date;
    }
    s.day = day;
}

export function dailyState(): { set: string[]; done: string[]; streak: number } {
    const date = dayKey(), d = load("puzzlemania").day;
    const y = new Date();
    y.setDate(y.getDate() - 1);
    return {
        set: dailySet(dailyPool, date),
        done: d?.date === date ? d.done : [],
        streak: d && (d.last === date || d.last === dayKey(y)) ? d.streak : 0,
    };
}
