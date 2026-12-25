// All-player play counts from the server (for hub tile sizing), with this
// device's own counts as the fallback whenever the server can't be reached.
//
// Every play is recorded locally (shared/game-views.ts) AND queued for the
// server; the queue is flushed in a batch, so plays made offline still
// count once the connection comes back.

import { apiFetch } from "./api";
import { getViewCounts, recordGameView } from "../shared/game-views";
import type { GameViewCounts } from "../model/game-data.model";

const PENDING_KEY = "ai-games:game-views-pending";
const GLOBAL_CACHE_KEY = "ai-games:game-views-global";

function readMap(key: string): GameViewCounts {
    try {
        const raw = localStorage.getItem(key);
        const parsed: unknown = raw ? JSON.parse(raw) : null;
        if (!parsed || typeof parsed !== "object") return {};
        const out: GameViewCounts = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
            if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
        }
        return out;
    } catch {
        return {};
    }
}

function writeMap(key: string, map: GameViewCounts): void {
    try {
        if (Object.keys(map).length === 0) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(map));
    } catch {
        // storage unavailable — nothing to persist
    }
}

let flushing = false;

/** Sends any queued plays to the server. Safe to call often; never throws. */
export async function flushPendingViews(): Promise<void> {
    if (flushing) return;
    const pending = readMap(PENDING_KEY);
    if (Object.keys(pending).length === 0) return;
    flushing = true;
    try {
        const res = await apiFetch<boolean>("/games/views", { method: "POST", body: { counts: pending } });
        if (res && res.success) {
            // Subtract what was sent (more plays may have queued meanwhile).
            const now = readMap(PENDING_KEY);
            for (const [path, n] of Object.entries(pending)) {
                const left = (now[path] ?? 0) - n;
                if (left > 0) now[path] = left;
                else delete now[path];
            }
            writeMap(PENDING_KEY, now);
        }
    } finally {
        flushing = false;
    }
}

/** Records one play of `path`: locally, and queued for the all-player total. */
export function recordPlay(path: string): void {
    recordGameView(path);
    const pending = readMap(PENDING_KEY);
    pending[path] = (pending[path] ?? 0) + 1;
    writeMap(PENDING_KEY, pending);
    void flushPendingViews();
}

export type CountSource = "global" | "local";

/**
 * Best counts to rank by right now, without waiting on the network: the
 * last all-player totals we fetched (plus our own not-yet-sent plays), or
 * this device's own counts if we've never reached the server or are offline.
 */
export function cachedCounts(): { counts: GameViewCounts; source: CountSource } {
    const global = readMap(GLOBAL_CACHE_KEY);
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    if (offline || Object.keys(global).length === 0) return { counts: getViewCounts(), source: "local" };
    const pending = readMap(PENDING_KEY);
    for (const [path, n] of Object.entries(pending)) global[path] = (global[path] ?? 0) + n;
    return { counts: global, source: "global" };
}

/**
 * Fetches fresh all-player totals. Resolves to null when the server can't
 * be reached (callers then stick with this device's own counts).
 */
export async function fetchGlobalCounts(): Promise<GameViewCounts | null> {
    await flushPendingViews();
    const res = await apiFetch<GameViewCounts>("/games/views");
    if (!res || !res.success || !res.data || typeof res.data !== "object") return null;
    writeMap(GLOBAL_CACHE_KEY, res.data);
    return cachedCounts().counts;
}
