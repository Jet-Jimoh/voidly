// "Reset progress" for games that keep more than a high score: coins and
// upgrades, unlocked levels, the clicker, stats, win tallies and saved games.
// High scores (plain numbers under "ai-games:") are left alone.

import { pushGameDataNow } from "./game-data-sync";

/** Route → the storage ids its progress lives under (usually just its own name). */
const GAMES_WITH_PROGRESS: Record<string, string[]> = {
    "/game-night": ["game-night"],
    "/puzzlemania": ["puzzlemania"],
    "/arrow-brawl": ["arrow-brawl"],
    "/ball-blast": ["ball-blast"],
    "/deep-cast": ["deep-cast"],
    "/void-runner": ["endless-runner"],
    "/night-survivors": ["last-light"],
    "/sky-ace": ["sky-ace"],
    "/tank-duel": ["tank-duel"],
    "/rough-ride": ["rough-ride"],
    "/star-clicker": ["star-forge"],
    "/crowd-rush": ["crowd-rush"],
    "/grapple-swing": ["grapple-swing"],
    "/pixel-peak": ["pixel-peak"],
    "/hangman": ["hangman"],
    "/wordle": ["wordle"],
    "/air-hockey": ["air-hockey"],
    "/basketball": ["basketball"],
    "/battleship": ["battleship"],
    "/bounce-soccer": ["bounce-soccer"],
    "/flop-hoops": ["flop-hoops"],
    "/bullseye": ["bullseye"],
    "/chess": ["chess"],
    "/airline-captain": ["airline-captain"],
    "/connect-four": ["connect-four"],
    "/retro-football": ["retro-football", "gridiron-drive"],
    "/mini-golf": ["mini-golf"],
    "/pong": ["pong"],
    "/world-guesser": ["world-guesser"],
    "/globe-glow": ["globe-glow"],
    "/border-hop": ["border-hop"],
    "/pool": ["pool"],
    "/jigsaw": ["jigsaw"],
    "/reversi": ["reversi"],
    "/shuffle-soccer": ["shuffle-soccer"],
    "/turbo-karts": ["turbo-karts"],
    "/ring-out": ["ring-out"],
    "/bowling": ["bowling"],
    "/tower-defense": ["bastion-line"],
    "/red-colony": ["red-haven"],
    "/iron-rails": ["iron-rails", "iron-meridian"],
    "/retro-soccer": ["retro-soccer"],
    "/creature-catcher": ["creature-catcher"],
    "/farm-life": ["farm-life"],
    "/dig-build": ["dig-build"],
    "/color-sort": ["color-sort"],
    "/traffic-jam": ["traffic-jam"],
    "/word-search": ["word-search"],
    "/harbour-master": ["harbour-master"],
    "/zoo-keeper": ["zoo-keeper"],
    "/rail-rush": ["rail-rush"],
    "/corsair-tides": ["corsair-tides"],
};

/** The storage ids a route's progress lives under (its own name when it isn't listed). */
export function idsFor(path: string): string[] {
    return GAMES_WITH_PROGRESS[path] ?? [path.slice(1) || "home"];
}

function isGameKey(key: string, ids: string[]): boolean {
    return ids.some((id) =>
        key === `voidly-progress:${id}` ||
        key.startsWith(`voidly-progress:${id}-`) ||
        key.startsWith(`voidly-progress:${id}:`) ||
        key === `voidly-progress:save:${id}` ||
        key.startsWith(`ai-games:${id}:`));
}

function progressKeys(ids: string[]): string[] {
    const keys: string[] = [];
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key || !isGameKey(key, ids)) continue;
            // Numbers under "ai-games:" are high scores: keep them.
            if (key.startsWith("ai-games:") && Number.isFinite(Number(localStorage.getItem(key)))) continue;
            keys.push(key);
        }
    } catch {
        // storage unavailable
    }
    return keys;
}

/** Adds a "Reset progress" button to the bottom of the game page, if this game has progress. */
export function addProgressReset(shadow: ShadowRoot, path: string, stopGame: () => void): void {
    const ids = GAMES_WITH_PROGRESS[path];
    const shell = shadow.querySelector<HTMLElement>(".page-shell");
    if (!ids || !shell) return;
    const wrap = document.createElement("div");
    wrap.className = "progress-reset";
    wrap.innerHTML = `<button type="button" class="btn-danger progress-reset-btn">Reset progress</button>`;
    wrap.querySelector("button")!.addEventListener("click", async () => {
        const ok = window.confirm(path === "/chess" ? "Reset your chess ratings, lessons, puzzles and saved games? This can't be undone." : path === "/game-night" || path === "/puzzlemania" ? "Reset every rank and record in this collection? This can't be undone." : "Reset all progress in this game? Coins, upgrades, unlocks, stats and saved games will be wiped. High scores are kept. This can't be undone.");
        if (!ok) return;
        // Stop the game first: some save on exit, which would undo the wipe.
        stopGame();
        try {
            for (const key of progressKeys(ids)) localStorage.removeItem(key);
        } catch {
            // storage unavailable
        }
        // Tell the account before reloading, or sign-in would load the old progress back.
        await pushGameDataNow();
        // Games read their progress when they start: reload to start fresh.
        location.reload();
    });
    shell.appendChild(wrap);
}
