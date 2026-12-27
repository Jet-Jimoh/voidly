// Account saves, shared by the browser and the server. Every saved item
// (a localStorage key) is kept with the time it last changed, so two devices
// can be merged item by item instead of one copy replacing the other.

/** One saved item. `v: null` means it was deleted (e.g. "Reset progress"). */
export interface SaveEntry {
    v: string | null;
    /** When it last changed (ms since 1970, server clock). */
    t: number;
}

export interface SaveEntries {
    [storageKey: string]: SaveEntry;
}

/** Which keys belong in an account save. Login, mute and play-count caches stay on the device. */
export const SAVE_KEY = /^(voidly-progress:|ai-games:)[A-Za-z0-9:_.\-]{1,120}$/;
export const SAVE_DEVICE_ONLY = /^ai-games:(auth-|game-views|muted$)/;
/** Earned achievements: this plus the achievement's id, holding when it was earned. */
export const ACHIEVEMENT_KEY = "voidly-progress:ach:";
export const isSaveKey = (key: string): boolean => SAVE_KEY.test(key) && !SAVE_DEVICE_ONLY.test(key);

/** High scores are plain numbers under "ai-games:"; these kinds are "lower is better". */
const LOWER_IS_BETTER = /:(best-time-sec|best-seconds-min|best-moves|best-guesses|best-tries|best-vs-par)(:|$)/;
export function scoreMode(key: string): "max" | "min" {
    return LOWER_IS_BETTER.test(key) ? "min" : "max";
}

function asScore(key: string, v: string | null): number | null {
    if (v === null || !key.startsWith("ai-games:")) return null;
    const n = Number(v);
    return v.trim() !== "" && Number.isFinite(n) ? n : null;
}

/**
 * Which of two copies of the same item to keep. A high score keeps the
 * better number whichever device set it; everything else keeps the copy
 * that changed most recently. Returns `a` on a tie.
 */
export function pickEntry(key: string, a: SaveEntry | undefined, b: SaveEntry | undefined): SaveEntry | undefined {
    if (!a) return b;
    if (!b) return a;
    const sa = asScore(key, a.v), sb = asScore(key, b.v);
    if (sa !== null && sb !== null) {
        if (sa === sb) return a.t >= b.t ? a : b;
        const better = scoreMode(key) === "min" ? (sa < sb ? a : b) : (sa > sb ? a : b);
        return { v: better.v, t: Math.max(a.t, b.t) };
    }
    return b.t > a.t ? b : a;
}

/** Roughly how much room an account save takes. */
export const SAVE_MAX_BYTES = 450000;
