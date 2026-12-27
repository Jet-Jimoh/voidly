// Sends your bests to the online leaderboards and names the boards for display.
// High scores go up as you set them; on sign-in everything recorded on this
// device is sent once (the server only keeps your best on each board).

import { apiFetch } from "./api";
import { isSignedIn, onAuthChange } from "./auth";
import { getAllHighScoreEntries, onNewRecord } from "../shared/highscore";
import { GAMES } from "./games-list";
import { idsFor } from "./progress-reset";
import { BOARD_ID } from "../model/social.model";

const SENT_KEY = "voidly-meta:leaderboard-sent";
/** Number keys that are bests (not settings or counters). */
const BEST_KEY = /^chess-rush$|:(best[a-z-]*|wins)(:|$)/;

interface Score { board: string; value: number }

function loadSent(): Record<string, number> {
    try {
        return JSON.parse(localStorage.getItem(SENT_KEY) || "{}") as Record<string, number>;
    } catch {
        return {};
    }
}

/** Sends scores (signed in only). Returns false when it couldn't. */
export async function submitScores(scores: Score[]): Promise<boolean> {
    const valid = scores.filter((s) => BOARD_ID.test(s.board) && Number.isFinite(s.value));
    if (!valid.length || !isSignedIn()) return false;
    const result = await apiFetch<number>("/leaderboard", { method: "POST", body: { scores: valid } });
    if (!result?.success) return false;
    const sent = loadSent();
    for (const s of valid) sent[s.board] = s.value;
    try {
        localStorage.setItem(SENT_KEY, JSON.stringify(sent));
    } catch {
        // storage full: they'll just be sent again
    }
    return true;
}

/** Everything on this device not yet sent (or better since). */
async function sendAllLocal(): Promise<void> {
    const { localFinishes } = await import("./completion");
    const sent = loadSent();
    const scores: Score[] = [];
    for (const [key, value] of Object.entries(getAllHighScoreEntries())) {
        if (BEST_KEY.test(key) && sent[key] !== value) scores.push({ board: key, value });
    }
    for (const f of localFinishes()) if (sent[f.board] !== f.value) scores.push(f);
    for (let i = 0; i < scores.length; i += 100) await submitScores(scores.slice(i, i + 100));
}

export function initLeaderboards(): void {
    onNewRecord((key, value) => {
        if (BEST_KEY.test(key)) void submitScores([{ board: key, value }]);
    });
    let was = false;
    const check = (): void => {
        const now = isSignedIn();
        if (now && !was) setTimeout(() => void sendAllLocal(), 4000);
        was = now;
    };
    onAuthChange(check);
    check();
}

/** Games with an ending, so a "Fastest finish" board (listed even before anyone finishes). */
export const FINISH_GAMES = [
    "/corsair-tides", "/dig-build", "/red-colony", "/creature-catcher", "/night-survivors", "/tower-defense", "/turbo-karts",
    "/rough-ride", "/domination-front", "/pixel-peak", "/grapple-swing", "/star-clicker", "/retro-soccer", "/arrow-brawl",
    "/ball-blast", "/deep-cast", "/void-runner", "/sky-ace", "/tank-duel",
];

/** What counts as finishing each of those games. */
export const FINISH_GOALS: Record<string, string> = {
    "/corsair-tides": "Sink the Dread Galleon", "/dig-build": "Beat all three bosses", "/red-colony": "Grow the colony to 50",
    "/creature-catcher": "Beat the Summit Council", "/night-survivors": "Defeat the Hollow King", "/tower-defense": "Hold every map",
    "/turbo-karts": "Win any cup", "/rough-ride": "Finish every level", "/domination-front": "Conquer the world (one match)",
    "/pixel-peak": "Clear the last level", "/grapple-swing": "Clear every level", "/star-clicker": "Go Supernova",
    "/retro-soccer": "Win the top division", "/arrow-brawl": "Max out every upgrade", "/ball-blast": "Max out every upgrade",
    "/deep-cast": "Buy all the best tackle", "/void-runner": "Max out every upgrade", "/sky-ace": "Max out every upgrade", "/tank-duel": "Max out the garage",
};

// ---- names for display ------------------------------------------------------

/** Which game a board belongs to (its route). */
export function boardGame(board: string): string {
    if (board.startsWith("done:")) return board.slice(5);
    const id = board === "chess-rush" ? "chess" : board.split(":")[0];
    return ROUTES_BY_ID[id] ?? "/" + id;
}

const ROUTES_BY_ID: Record<string, string> = {};
for (const g of GAMES) for (const id of idsFor(g.path)) ROUTES_BY_ID[id] ??= g.path;

export function gameLabel(path: string): string {
    return GAMES.find((g) => g.path === path)?.label ?? path.slice(1).replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

const KIND_NAMES: Record<string, string> = {
    "best-score": "High score", "best-game": "Best game", "best-time-sec": "Fastest time", "best-moves": "Fewest moves",
    "best-guesses": "Fewest guesses", "best-tries": "Fewest tries", "best-vs-par": "Best vs par", "best-distance": "Furthest",
    "best-seconds": "Longest survived", wins: "Wins", best: "Best score",
};

/** e.g. "Fastest time · Hard". */
export function boardTitle(board: string): string {
    if (board.startsWith("done:")) return "Fastest finish";
    if (board === "chess-rush") return "Puzzle rush";
    const [, kind = "", ...rest] = board.split(":");
    const variant = rest.join(" ").replace(/-/g, " ").replace(/^draw(\d)$/, "Draw $1").replace(/^(\d{1,2})$/, "$1×$1");
    return [KIND_NAMES[kind] ?? kind.replace(/-/g, " "), variant && variant[0].toUpperCase() + variant.slice(1)].filter(Boolean).join(" · ");
}

/** A value as the board counts it. */
export function formatValue(board: string, value: number): string {
    const kind = board.split(":")[1] ?? "";
    const time = (s: number): string => {
        if (!Number.isInteger(s)) return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, "0")}`; // timed to the hundredth (Turbo Karts)
        const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = Math.round(s % 60);
        return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}:${String(r).padStart(2, "0")}`;
    };
    if (board.startsWith("done:") || kind === "best-time-sec" || kind === "best-seconds") return time(value);
    if (kind === "best-vs-par") return value > 0 ? `+${value}` : value === 0 ? "Even" : String(value);
    if (kind === "best-distance") return `${value.toLocaleString()} m`;
    return value.toLocaleString();
}
