// Keeps a real-time game's in-progress state saved so a reload carries on
// where you were. It saves every few seconds and right before the page goes away
// (pagehide / tab hidden). `snapshot` returns the state to keep, or null when
// there's nothing worth keeping (menu showing, game over); null clears the save.
// Returning undefined keeps whatever was saved last (e.g. mid-jump, when the state
// isn't a clean point to resume from).
//
// Uses saved-game.ts, so leaving the game for the homepage still throws it away.

import { saveGame, clearGame } from "./saved-game";

export function autoSave<T>(id: string, snapshot: () => T | null | undefined, everyMs = 2000): { now: () => void; stop: () => void } {
    const now = (): void => {
        let s: T | null | undefined;
        try {
            s = snapshot();
        } catch {
            return; // never let saving break the game
        }
        if (s === undefined) return;
        if (s === null) clearGame(id);
        else saveGame<T>(id, s);
    };
    const timer = window.setInterval(now, everyMs);
    const onHide = (): void => { if (document.visibilityState === "hidden") now(); };
    window.addEventListener("pagehide", now);
    document.addEventListener("visibilitychange", onHide);
    return {
        now,
        stop: () => {
            window.clearInterval(timer);
            window.removeEventListener("pagehide", now);
            document.removeEventListener("visibilitychange", onHide);
        },
    };
}
