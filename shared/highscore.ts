// Small localStorage-backed high score helper shared across games.
// Keys are namespaced so each game's scores never collide.

import { playSuccess } from "./sound";

const NAMESPACE = "ai-games";

// Other keys living under the shared "ai-games:" prefix that aren't game
// high scores — excluded when scanning for scores to sync to an account.
const RESERVED_SUFFIXES = new Set(["muted", "recent-games", "auth-token", "auth-user", "game-views", "game-views-pending", "game-views-global"]);

export type ScoreMode = "max" | "min";

function storageKey(key: string): string {
    return `${NAMESPACE}:${key}`;
}

export function getHighScore(key: string): number | null {
    const raw = localStorage.getItem(storageKey(key));
    if (raw === null) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
}

const listeners: (() => void)[] = [];
const recordListeners: ((key: string, value: number) => void)[] = [];

/** Fires with the key and the new best whenever a game sets a record (used to send it to the leaderboards). */
export function onNewRecord(callback: (key: string, value: number) => void): void {
    recordListeners.push(callback);
}

/** Fires whenever a game beats its stored high score (see updateHighScore). */
export function onHighScoreChange(callback: () => void): void {
    listeners.push(callback);
}

/**
 * Compares `value` against the stored best for `key` using `mode`
 * ("max" = higher is better, "min" = lower is better) and persists it
 * if it's a new record.
 */
export function updateHighScore(
    key: string,
    value: number,
    mode: ScoreMode = "max"
): { best: number; isNewRecord: boolean } {
    const current = getHighScore(key);
    const isNewRecord = current === null || (mode === "max" ? value > current : value < current);
    const best = isNewRecord ? value : current;

    if (isNewRecord) {
        localStorage.setItem(storageKey(key), String(value));
        playSuccess();
        listeners.forEach((cb) => cb());
        recordListeners.forEach((cb) => cb(key, value));
    }

    return { best, isNewRecord };
}

/** All stored high scores, keyed the same way callers pass to getHighScore/updateHighScore. */
export function getAllHighScoreEntries(): Record<string, number> {
    const entries: Record<string, number> = {};
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const fullKey = localStorage.key(i);
            if (!fullKey || !fullKey.startsWith(`${NAMESPACE}:`)) continue;

            const key = fullKey.slice(NAMESPACE.length + 1);
            if (RESERVED_SUFFIXES.has(key)) continue;

            const value = Number(localStorage.getItem(fullKey));
            if (Number.isFinite(value)) entries[key] = value;
        }
    } catch {
        // localStorage unavailable — nothing to sync
    }
    return entries;
}

/**
 * Bulk-overwrites local high scores, e.g. when adopting an account's saved
 * data. Deliberately doesn't notify onHighScoreChange listeners — see the
 * matching note on setRecentGamePaths in recent-games.ts.
 */
export function setAllHighScoreEntries(entries: Record<string, number>): void {
    try {
        for (const key in entries) {
            localStorage.setItem(storageKey(key), String(entries[key]));
        }
    } catch {
        // localStorage unavailable — scores just won't persist locally
    }
}
