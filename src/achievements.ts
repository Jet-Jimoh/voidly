// Achievements across every game. Each one looks at what the games already
// save (high scores, ranks, finishes, collections…), so games don't have to
// report anything, and progress made before achievements existed counts too.
//
// An earned achievement is kept as its own saved item ("voidly-progress:ach:<id>",
// the time it was earned). Items merge one by one between devices, so earning
// different ones on two devices keeps both, and resetting a game's progress
// doesn't take them away. The server reads the same items for profile cards.
//
// To add one: add a line to ACHIEVEMENTS. Never change or reuse an id.

import { GAMES, HUB_GAMES } from "./games-list";
import { FINISH_GAMES } from "./leaderboards";
import { localFinishes } from "./completion";
import { getViewCounts } from "../shared/game-views";
import { getHighScore } from "../shared/highscore";
import { loadKeep } from "../shared/keep-save";
import { playSuccess } from "../shared/sound";
import { dailyState, getRecord, overallRating, type CollectionId } from "../shared/ranks";
import { learned } from "../games/chess/app";
import { medalFor, TRACKS, trialKey, type Medal } from "../games/turbo-karts/track";
import { HEROES, heroStats, nightsWon } from "../games/last-light/heroes";
import { SPECIES } from "../games/deep-cast/deep-cast";
import { ACHIEVEMENT_KEY } from "../model/save.model";

export interface Achievement {
    id: string;
    group: string;
    icon: string;
    name: string;
    about: string;
    /** Earned once `value` reaches this. Above 1, the list shows how far along you are. */
    goal: number;
    value: () => number;
}

// --- Looking things up ---------------------------------------------------------

const VERSUS = ["connect-four", "reversi", "battleship", "uno", "blackjack"];
const PUZZLES = GAMES.filter((g) => g.collection === "/puzzlemania").map((g) => g.path.slice(1));

const yes = (b: boolean): number => (b ? 1 : 0);
const score = (key: string): number => getHighScore(key) ?? 0;
/** A "lower is better" best that's at or under `max`. */
const under = (key: string, max: number): number => {
    const v = getHighScore(key);
    return yes(v !== null && v <= max);
};
const hubPaths = new Set(HUB_GAMES.map((g) => g.path));
const gamesTried = (): number => Object.keys(getViewCounts()).filter((p) => hubPaths.has(p)).length;
// Domination Front times each match instead of a whole save, so it keeps no finish of its own.
const finished = (): number => new Set([...localFinishes().map((f) => f.board.slice(5)), ...(score("dominion:wins") > 0 ? ["/domination-front"] : [])]).size;

const records = (): { id: CollectionId; game: string }[] => [...VERSUS.map((game) => ({ id: "game-night" as const, game })), { id: "chess", game: "chess" }];
const botsBeaten = (id: CollectionId, game: string): number => {
    let bits = getRecord(id, game).beat, n = 0;
    for (; bits; bits &= bits - 1) n++;
    return n;
};
const mostBots = (): number => Math.max(...records().map((r) => botsBeaten(r.id, r.game)));
const VOID_BIT = 1 << 9; // The Void is level 10
const solves = (): number => PUZZLES.reduce((a, g) => a + getRecord("puzzlemania", g).w, 0);
const kinds = (): number => PUZZLES.filter((g) => getRecord("puzzlemania", g).w > 0).length;

const cups = (): Record<string, number> => loadKeep<Record<string, number>>("turbo-karts:cups") ?? {};
const medals = (ok: Medal[]): number => TRACKS.filter((t) => {
    const m = medalFor(t, getHighScore(trialKey(t)));
    return m !== null && ok.includes(m);
}).length;

const caught = (pick: (s: (typeof SPECIES)[number]) => boolean): number => {
    const journal = loadKeep<Record<string, unknown>>("deep-cast-journal") ?? {};
    return SPECIES.filter((s) => pick(s) && journal[s.id]).length;
};
const LEGENDS = SPECIES.filter((s) => s.legend).length;
const creatures = (): number => loadKeep<{ caught?: number[] }>("creature-catcher")?.caught?.length ?? 0;
const jigsaws = (): string[] => loadKeep<{ done?: string[] }>("jigsaw")?.done ?? [];

// --- The list --------------------------------------------------------------------

export const ACHIEVEMENTS: Achievement[] = [
    { id: "explore-10", group: "All over Voidly", icon: "🧭", name: "Looking Around", about: "Open 10 different games", goal: 10, value: gamesTried },
    { id: "explore-25", group: "All over Voidly", icon: "🗺️", name: "Regular", about: "Open 25 different games", goal: 25, value: gamesTried },
    { id: "explore-50", group: "All over Voidly", icon: "🌍", name: "Seen It All", about: "Open 50 different games", goal: 50, value: gamesTried },
    { id: "finish-1", group: "All over Voidly", icon: "🏁", name: "The End", about: "Reach the ending of a game", goal: 1, value: finished },
    { id: "finish-5", group: "All over Voidly", icon: "🎬", name: "Credits Roll", about: "Finish 5 games", goal: 5, value: finished },
    { id: "finish-10", group: "All over Voidly", icon: "🎖️", name: "Closer", about: "Finish 10 games", goal: 10, value: finished },
    { id: "finish-all", group: "All over Voidly", icon: "👑", name: "Nothing Left", about: "Finish every game with an ending", goal: FINISH_GAMES.length, value: finished },

    { id: "bot-1", group: "Game Night & Chess", icon: "🐣", name: "First Win", about: "Beat a bot at a board or card game", goal: 1, value: mostBots },
    { id: "versus-all", group: "Game Night & Chess", icon: "🎲", name: "Good at Everything", about: "Beat a bot at every Game Night versus game", goal: VERSUS.length, value: () => VERSUS.filter((g) => botsBeaten("game-night", g) > 0).length },
    { id: "bots-10", group: "Game Night & Chess", icon: "🧹", name: "Clean Sweep", about: "Beat all ten bots at one game", goal: 10, value: mostBots },
    { id: "chess-10", group: "Game Night & Chess", icon: "♟️", name: "Checkmate, Everyone", about: "Beat all ten bots at Chess", goal: 10, value: () => botsBeaten("chess", "chess") },
    { id: "the-void", group: "Game Night & Chess", icon: "🌌", name: "Into the Void", about: "Beat The Void at anything", goal: 1, value: () => yes(records().some((r) => (getRecord(r.id, r.game).beat & VOID_BIT) !== 0)) },
    { id: "night-gold", group: "Game Night & Chess", icon: "🥇", name: "Gold Standard", about: "Reach Gold overall in Game Night", goal: 1000, value: () => overallRating("game-night") },
    { id: "chess-puzzles", group: "Game Night & Chess", icon: "🧠", name: "Tactician", about: "Solve 50 chess puzzles", goal: 50, value: () => learned().solved.length },

    { id: "solve-10", group: "Puzzlemania", icon: "🧩", name: "Warming Up", about: "Solve 10 puzzles", goal: 10, value: solves },
    { id: "solve-100", group: "Puzzlemania", icon: "💯", name: "Puzzle Head", about: "Solve 100 puzzles", goal: 100, value: solves },
    { id: "solve-kinds", group: "Puzzlemania", icon: "🎨", name: "Mixed Bag", about: "Solve 10 different kinds of puzzle", goal: 10, value: kinds },
    { id: "streak-3", group: "Puzzlemania", icon: "🔥", name: "On a Roll", about: "Solve all of today's three, 3 days in a row", goal: 3, value: () => dailyState().streak },
    { id: "streak-7", group: "Puzzlemania", icon: "📅", name: "Full Week", about: "Keep a 7-day streak", goal: 7, value: () => dailyState().streak },
    { id: "streak-30", group: "Puzzlemania", icon: "🌋", name: "Unstoppable", about: "Keep a 30-day streak", goal: 30, value: () => dailyState().streak },
    { id: "sudoku-expert", group: "Puzzlemania", icon: "🔢", name: "Nine by Nine", about: "Solve an Expert Sudoku", goal: 1, value: () => under("sudoku:best-time-sec:expert", Infinity) },
    { id: "mines-expert", group: "Puzzlemania", icon: "💣", name: "Steady Hands", about: "Clear an Expert Minesweeper", goal: 1, value: () => under("minesweeper:best-time-sec:expert", Infinity) },
    { id: "color-50", group: "Puzzlemania", icon: "🧪", name: "All Sorted", about: "Clear 50 Color Sort levels", goal: 50, value: () => Object.keys(loadKeep<{ stars?: object }>("color-sort")?.stars ?? {}).length },
    { id: "jigsaw-1", group: "Puzzlemania", icon: "🖼️", name: "Last Piece", about: "Finish a jigsaw", goal: 1, value: () => jigsaws().length },
    { id: "jigsaw-100", group: "Puzzlemania", icon: "🏛️", name: "Patience", about: "Finish a jigsaw of 100 pieces or more", goal: 1, value: () => yes(jigsaws().some((d) => Number(d.split(":")[1]) >= 10)) },

    { id: "snake-30", group: "High scores", icon: "🐍", name: "Long Boy", about: "Eat 30 apples in Snake", goal: 30, value: () => score("snake:best-score") },
    { id: "tetris-10k", group: "High scores", icon: "🧱", name: "Stacked", about: "Score 10,000 in Tetris", goal: 10000, value: () => score("tetris:best-score") },
    { id: "2048-20k", group: "High scores", icon: "➕", name: "Power of Two", about: "Score 20,000 in 2048", goal: 20000, value: () => score("2048:best-score") },
    { id: "dodger-25", group: "High scores", icon: "🐦", name: "Threading Needles", about: "Dodge 25 pillars in Sky Dodger", goal: 25, value: () => score("sky-dodger:best-score") },
    { id: "hopper-100", group: "High scores", icon: "🐸", name: "Why Did It Cross?", about: "Hop 100 rows in Road Hopper", goal: 100, value: () => score("road-hopper:best-distance") },
    { id: "bowling-200", group: "High scores", icon: "🎳", name: "Pin Pal", about: "Bowl a 200 game", goal: 200, value: () => score("bowling:best-game") },
    { id: "golf-under", group: "High scores", icon: "⛳", name: "Under Par", about: "Finish a round under par in Mini Golf or Fairway", goal: 1, value: () => Math.max(under("mini-golf:best-vs-par", -1), under("fairway:best-vs-par", -1)) },

    { id: "kart-cup", group: "Turbo Karts", icon: "🏎️", name: "Podium Finish", about: "Win the Turbo Cup", goal: 1, value: () => cups().turbo ?? 0 },
    { id: "kart-storm", group: "Turbo Karts", icon: "⛈️", name: "Storm Chaser", about: "Win the Storm Cup", goal: 1, value: () => cups().storm ?? 0 },
    { id: "kart-gold", group: "Turbo Karts", icon: "⏱️", name: "Against the Clock", about: "Win a gold medal in Time Trial", goal: 1, value: () => medals(["gold"]) },
    { id: "kart-medals", group: "Turbo Karts", icon: "🏅", name: "Every Corner", about: "Win a medal on all 8 tracks", goal: TRACKS.length, value: () => medals(["gold", "silver", "bronze"]) },
    { id: "kart-golds", group: "Turbo Karts", icon: "🏆", name: "Track Legend", about: "Win gold on all 8 tracks", goal: TRACKS.length, value: () => medals(["gold"]) },

    { id: "night-1", group: "Night Survivors", icon: "🌅", name: "Dawn", about: "Survive a whole night", goal: 1, value: () => nightsWon(heroStats()) },
    { id: "night-heroes", group: "Night Survivors", icon: "🏮", name: "Full House", about: "Unlock every hero", goal: HEROES.length, value: () => { const s = heroStats(); return HEROES.filter((h) => h.open(s)).length; } },
    { id: "night-3", group: "Night Survivors", icon: "🌙", name: "Many Lanterns", about: "Survive the night with 3 different heroes", goal: 3, value: () => Object.values(heroStats().wins).filter(Boolean).length },

    { id: "fish-ocean", group: "Deep Cast", icon: "🌊", name: "Anchors Aweigh", about: "Buy a boat and reach the ocean", goal: 1, value: () => loadKeep<{ levels?: Record<string, number> }>("deep-cast")?.levels?.boat ?? 0 },
    { id: "fish-legend", group: "Deep Cast", icon: "✨", name: "The One That Didn't Get Away", about: "Catch a legendary fish", goal: 1, value: () => caught((s) => !!s.legend) },
    { id: "fish-legends", group: "Deep Cast", icon: "🐉", name: "Living Legend", about: "Catch every legendary fish", goal: LEGENDS, value: () => caught((s) => !!s.legend) },
    { id: "fish-all", group: "Deep Cast", icon: "📖", name: "Field Guide", about: "Catch everything in the lake and the ocean", goal: SPECIES.length, value: () => caught(() => true) },

    { id: "creatures-25", group: "Creature Catcher", icon: "🐾", name: "Collector", about: "Catch 25 kinds of creature", goal: 25, value: creatures },
];

const KNOWN = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));
export const achievementById = (id: string): Achievement | undefined => KNOWN.get(id);

// --- Earning them -----------------------------------------------------------------

const keyOf = (id: string): string => ACHIEVEMENT_KEY + id;

/** When you earned it (ms since 1970), or 0. */
export function earnedAt(id: string): number {
    try {
        return Number(localStorage.getItem(keyOf(id))) || 0;
    } catch {
        return 0;
    }
}

/** Yours, newest first. */
export const myAchievements = (): string[] => ACHIEVEMENTS.filter((a) => earnedAt(a.id)).sort((a, b) => earnedAt(b.id) - earnedAt(a.id)).map((a) => a.id);

/** How far along you are, 0 to `goal`. */
export function progressOf(a: Achievement): number {
    if (earnedAt(a.id)) return a.goal;
    try {
        return Math.max(0, Math.min(a.goal, a.value()));
    } catch {
        return 0; // an odd save: just not earned yet
    }
}

const listeners: (() => void)[] = [];
export function onAchievement(fn: () => void): void {
    listeners.push(fn);
}

const CHECK_MS = 5000;
const TOAST_MS = 4500;

/** Looks for newly earned achievements and announces them. */
export function checkAchievements(): void {
    const fresh = ACHIEVEMENTS.filter((a) => !earnedAt(a.id) && progressOf(a) >= a.goal);
    const kept = fresh.filter((a) => {
        try {
            localStorage.setItem(keyOf(a.id), String(Date.now()));
            return true;
        } catch {
            return false; // storage full: don't announce the same one every few seconds
        }
    });
    if (!kept.length) return;
    // The first visit after a lot of playing earns many at once: one message for the lot.
    if (kept.length > 3) toasts.push({ icon: "🏅", title: `${kept.length} achievements earned!`, sub: "See them in the menu, under Achievements." });
    else for (const a of kept) toasts.push({ icon: a.icon, title: a.name, sub: a.about });
    showNext();
    listeners.forEach((fn) => fn());
}

const toasts: { icon: string; title: string; sub: string }[] = [];
let showing = false;

function showNext(): void {
    const next = showing ? undefined : toasts.shift();
    if (!next) return;
    showing = true;
    const el = document.createElement("div");
    el.className = "ach-toast";
    el.setAttribute("role", "status");
    const icon = document.createElement("span");
    icon.className = "ach-toast-icon";
    icon.textContent = next.icon;
    const text = document.createElement("div");
    const small = document.createElement("small");
    small.textContent = "Achievement";
    const title = document.createElement("b");
    title.textContent = next.title;
    const sub = document.createElement("span");
    sub.textContent = next.sub;
    text.append(small, title, sub);
    el.append(icon, text);
    document.body.append(el);
    playSuccess();
    requestAnimationFrame(() => el.classList.add("show"));
    setTimeout(() => {
        el.classList.remove("show");
        setTimeout(() => {
            el.remove();
            showing = false;
            showNext();
        }, 400);
    }, TOAST_MS);
}

export function initAchievements(): void {
    setInterval(() => {
        if (document.visibilityState === "visible") checkAchievements();
    }, CHECK_MS);
}
