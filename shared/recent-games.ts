import { currentAddress } from "../src/moved-paths";

const KEY = "ai-games:recent-games";
const MAX_ENTRIES = 3;

function loadPaths(): string[] {
    try {
        const raw = localStorage.getItem(KEY);
        if (!raw) return [];
        const parsed: unknown = JSON.parse(raw);
        return Array.isArray(parsed) ? [...new Set(parsed.filter((p): p is string => typeof p === "string").map(currentAddress))] : [];
    } catch {
        return [];
    }
}

const listeners: (() => void)[] = [];

/** Fires whenever the recent-games list changes (see recordRecentGame/setRecentGamePaths). */
export function onRecentGamesChange(callback: () => void): void {
    listeners.push(callback);
}

/** Moves `path` to the front of the recent list (deduped), capped to the last few. */
export function recordRecentGame(path: string): void {
    try {
        const next = [path, ...loadPaths().filter((p) => p !== path)].slice(0, MAX_ENTRIES);
        localStorage.setItem(KEY, JSON.stringify(next));
        listeners.forEach((cb) => cb());
    } catch {
        // localStorage unavailable (private browsing, quota, etc.) — recent list just stays empty
    }
}

export function getRecentGamePaths(): string[] {
    return loadPaths().slice(0, MAX_ENTRIES);
}

/**
 * Bulk-overwrites the recent-games list, e.g. when adopting an account's
 * saved data. Deliberately doesn't notify listeners — this is the sync
 * module writing server state *back* into local storage, and re-firing
 * would just schedule a redundant, immediately-idempotent push.
 */
export function setRecentGamePaths(paths: string[]): void {
    try {
        localStorage.setItem(KEY, JSON.stringify(paths.slice(0, MAX_ENTRIES)));
    } catch {
        // localStorage unavailable — recent list just won't persist locally
    }
}
