// Bridges the local-storage game data (shared/highscore.ts, shared/recent-games.ts,
// plus all other saved progress: coins, upgrades, the clicker, journals, level
// unlocks, records, in-progress games) with the account's server-saved copy.
// Entirely inert when signed out.

import { apiFetch } from "./api";
import { isSignedIn, onAuthChange, getCurrentUser } from "./auth";
import { getAllHighScoreEntries, setAllHighScoreEntries, onHighScoreChange } from "../shared/highscore";
import { getRecentGamePaths, setRecentGamePaths, onRecentGamesChange } from "../shared/recent-games";

interface GameData {
    highScores: Record<string, number>;
    recentGames: string[];
    progress?: Record<string, string>;
}

// Progress keys: everything under "voidly-progress:", plus "ai-games:" keys
// that aren't numbers (numbers are high scores, synced separately) and
// aren't device-only (the login token, the mute toggle, play-count caches).
const DEVICE_ONLY = /^ai-games:(auth-|game-views|muted$|recent-games$)/;
function isProgressKey(key: string): boolean {
    if (key.startsWith("voidly-progress:")) return true;
    if (!key.startsWith("ai-games:") || DEVICE_ONLY.test(key)) return false;
    const value = localStorage.getItem(key);
    return value !== null && !Number.isFinite(Number(value));
}

function collectProgress(): Record<string, string> {
    const out: Record<string, string> = {};
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && isProgressKey(key)) out[key] = localStorage.getItem(key) ?? "";
        }
    } catch {
        // storage unavailable
    }
    return out;
}

/** Makes this device's progress match the account's (keys the account doesn't have are removed). */
function applyProgress(remote: Record<string, string>): void {
    try {
        for (const key of Object.keys(collectProgress())) if (!(key in remote)) localStorage.removeItem(key);
        for (const [key, value] of Object.entries(remote)) localStorage.setItem(key, value);
    } catch {
        // storage unavailable
    }
}

// Progress changes don't announce themselves (each game writes its own
// keys), so check every few seconds and push when anything moved.
const PROGRESS_POLL_MS = 3000;
let lastProgressSnapshot = "";
const PROGRESS_MIN_GAP_MS = 6000;
let lastProgressPush = 0;

const PUSH_DEBOUNCE_MS = 800;
let pushTimer: ReturnType<typeof setTimeout> | undefined;
let wasSignedIn = false;

// What this device last exchanged with the account (device-only, never
// synced). If the local data no longer matches it, this device has changes
// the account hasn't received yet (e.g. the tab closed before the last
// upload finished), and those must not be overwritten by the older copy on
// the server when the page next loads.
const SYNC_MARK_KEY = "voidly-sync:last";
interface SyncMark { user: string; hash: string }

function hashString(str: string): string {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36) + ":" + str.length;
}

function sorted(obj: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(obj).sort()) out[k] = obj[k];
    return out;
}

function dataHash(highScores: Record<string, number>, progress: Record<string, string>): string {
    return hashString(JSON.stringify({ h: sorted(highScores), p: sorted(progress) }));
}

function localHash(): string {
    return dataHash(getAllHighScoreEntries(), collectProgress());
}

function currentUserId(): string {
    return getCurrentUser()?.oid ?? "";
}

function markSynced(hash: string): void {
    try {
        localStorage.setItem(SYNC_MARK_KEY, JSON.stringify({ user: currentUserId(), hash } satisfies SyncMark));
    } catch {
        // storage unavailable
    }
}

/** True when this device has changes for this account that never reached the server. */
function hasUnsyncedLocalChanges(): boolean {
    try {
        const raw = localStorage.getItem(SYNC_MARK_KEY);
        if (!raw) return false;
        const mark = JSON.parse(raw) as SyncMark;
        return mark.user === currentUserId() && mark.hash !== localHash();
    } catch {
        return false;
    }
}

export function initGameDataSync(): void {
    onHighScoreChange(schedulePush);
    onRecentGamesChange(schedulePush);
    setInterval(() => {
        if (!isSignedIn()) return;
        // Throttled: idle games like the clicker change every second.
        if (Date.now() - lastProgressPush < PROGRESS_MIN_GAP_MS) return;
        const snap = JSON.stringify(collectProgress());
        // Push when progress moved, or retry when an earlier upload never landed.
        if (snap !== lastProgressSnapshot || hasUnsyncedLocalChanges()) {
            lastProgressSnapshot = snap;
            lastProgressPush = Date.now();
            schedulePush();
        }
    }, PROGRESS_POLL_MS);
    // Upload when the tab is hidden or closed. "keepalive" lets the request
    // finish even as the page unloads (a normal fetch gets cancelled).
    const flush = (): void => {
        if (isSignedIn()) void pushLocalStateToServer(true);
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") flush();
    });

    onAuthChange(() => {
        const signedIn = isSignedIn();
        if (signedIn && !wasSignedIn) reconcileOnSignIn();
        wasSignedIn = signedIn;
    });
}

function schedulePush(): void {
    if (!isSignedIn()) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => void pushLocalStateToServer(), PUSH_DEBOUNCE_MS);
}

/** Saves this device's game data to the account right away (no-op when signed out). */
export async function pushGameDataNow(): Promise<void> {
    if (pushTimer) clearTimeout(pushTimer);
    try {
        await pushLocalStateToServer();
        lastProgressSnapshot = JSON.stringify(collectProgress());
    } catch {
        // offline: the regular sync will catch up
    }
}

async function pushLocalStateToServer(keepalive = false): Promise<void> {
    if (!isSignedIn()) return;
    const highScores = getAllHighScoreEntries();
    const progress = collectProgress();
    const result = await apiFetch<GameData>("/game-data", {
        method: "POST",
        body: { highScores, recentGames: getRecentGamePaths(), progress } satisfies GameData,
        keepalive,
    });
    // Only once the server has it is this data "synced".
    if (result?.success) markSynced(dataHash(highScores, progress));
}

/**
 * Called right after a sign-in/sign-up (or a startup session restore) resolves.
 *
 * - This device has changes the account never received (its last upload
 *   didn't make it): this device's data wins and is uploaded.
 * - Otherwise, if the account has saved data, it replaces this device's
 *   local state ("your account's progress loads in", e.g. from another
 *   device). If the account is empty, this device's data becomes its
 *   starting data.
 *
 * This is a full-state replace rather than a per-score merge: high scores
 * are stored as plain numbers without recording whether lower or higher is
 * better (that "mode" only exists at the call site of updateHighScore, per
 * game), so a numeric merge couldn't reliably tell which value should win.
 */
async function reconcileOnSignIn(): Promise<void> {
    if (hasUnsyncedLocalChanges()) {
        await pushLocalStateToServer();
        lastProgressSnapshot = JSON.stringify(collectProgress());
        return;
    }
    const result = await apiFetch<GameData>("/game-data");
    if (!result) return; // server unreachable: keep everything as is
    const remote = result.success ? result.data : null;
    const hasRemoteData = !!remote && (Object.keys(remote.highScores || {}).length > 0 || (remote.recentGames || []).length > 0 || Object.keys(remote.progress || {}).length > 0);

    if (hasRemoteData) {
        setAllHighScoreEntries(remote!.highScores || {});
        setRecentGamePaths(remote!.recentGames || []);
        if (remote!.progress) {
            const before = JSON.stringify(collectProgress());
            applyProgress(remote!.progress);
            lastProgressSnapshot = JSON.stringify(collectProgress());
            markSynced(localHash());
            // Games already on screen read their saves when they start:
            // reload once so the account's progress shows up everywhere.
            if (lastProgressSnapshot !== before) location.reload();
        } else {
            // Account saved before progress syncing existed: keep this
            // device's progress and give the account a copy.
            await pushLocalStateToServer();
            lastProgressSnapshot = JSON.stringify(collectProgress());
        }
    } else {
        await pushLocalStateToServer();
    }
}
