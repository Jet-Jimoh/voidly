// Keeps this device's saved games in step with the signed-in account.
//
// Every saved item (a localStorage key: high scores, coins, upgrades,
// careers, unlocks, in-progress games…) is tracked with the time it last
// changed on this device. Syncing is item by item:
//   - an item changed here goes up to the account;
//   - an item that changed more recently elsewhere comes down;
//   - high scores always keep the better number, whichever device set it.
// So playing on two devices, or playing signed out and then signing in,
// never wipes progress with an older copy.
//
// Nothing goes up until this device has heard back from the account once
// (the free server can take a minute to wake up): an old device can't push
// its stale copy over newer progress before seeing it.
//
// If a different account signs in on this device, that account's save
// replaces what's here (one person's progress never leaks into another's).

import { apiFetch } from "./api";
import { isSignedIn, onAuthChange, getCurrentUser } from "./auth";
import { isSaveKey, pickEntry, type SaveEntries, type SaveEntry } from "../model/save.model";

const META_KEY = "voidly-sync:meta";
const OLD_MARK_KEY = "voidly-sync:last";
const RELOADED_KEY = "voidly-sync:reloaded";

interface Meta {
    v: 2;
    /** The account this device's data belongs to ("" = played signed out). */
    owner: string;
    /** Fingerprint of each item's value when last looked at. */
    base: Record<string, string>;
    /** When each item last changed (server clock). */
    stamps: Record<string, number>;
    /** Items changed here that the account hasn't got yet. */
    pending: string[];
    /** Server clock minus this device's clock. */
    offset: number;
}

const SCAN_MS = 3000;
const PUSH_GAP_MS = 5000;
const RETRY_PULL_MS = 20000;
const CHUNK_CHARS = 50000;

let meta: Meta;
let ready = false; // heard back from the account since signing in
let pulling = false;
let pushing = false;
let lastPush = 0;
let saveFull = false;

function hash(str: string): string {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36) + "." + str.length;
}

function userId(): string {
    return getCurrentUser()?.oid ?? "";
}

const now = (): number => Date.now() + (meta?.offset ?? 0);

function readLocal(): Record<string, string> {
    const out: Record<string, string> = {};
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && isSaveKey(key)) out[key] = localStorage.getItem(key) ?? "";
        }
    } catch {
        // storage unavailable
    }
    return out;
}

function storeMeta(): void {
    try {
        localStorage.setItem(META_KEY, JSON.stringify(meta));
    } catch {
        // storage full: tracking just restarts next time
    }
}

function loadMeta(): Meta {
    try {
        const raw = localStorage.getItem(META_KEY);
        const m = raw ? (JSON.parse(raw) as Meta) : null;
        if (m && m.v === 2 && m.base && m.stamps && Array.isArray(m.pending)) return m;
    } catch {
        // corrupt: start again below
    }
    // First run of this version: everything here counts as "old" (time 0) so
    // the account's copy wins wherever it has one; items the account lacks
    // are sent up when it's first reached.
    let owner = "";
    try {
        const old = JSON.parse(localStorage.getItem(OLD_MARK_KEY) || "null") as { user?: string } | null;
        owner = old?.user ?? "";
    } catch {
        // no old marker
    }
    const base: Record<string, string> = {};
    for (const [k, v] of Object.entries(readLocal())) base[k] = hash(v);
    return { v: 2, owner, base, stamps: {}, pending: [], offset: 0 };
}

/** Notes which items changed (or were deleted) since the last look. */
function scan(): void {
    const local = readLocal();
    const t = now();
    const pending = new Set(meta.pending);
    let changed = false;
    for (const [key, value] of Object.entries(local)) {
        const h = hash(value);
        if (meta.base[key] !== h) {
            meta.base[key] = h;
            meta.stamps[key] = t;
            pending.add(key);
            changed = true;
        }
    }
    for (const key of Object.keys(meta.base)) {
        if (!(key in local)) {
            delete meta.base[key];
            meta.stamps[key] = t;
            pending.add(key);
            changed = true;
        }
    }
    if (changed) {
        meta.pending = [...pending];
        storeMeta();
    }
}

function localEntry(key: string, local: Record<string, string>): SaveEntry | undefined {
    if (key in local) return { v: local[key], t: meta.stamps[key] ?? 0 };
    // Deleted here: only counts if we saw it go.
    return key in meta.stamps ? { v: null, t: meta.stamps[key] } : undefined;
}

function setLocal(key: string, entry: SaveEntry): void {
    try {
        if (entry.v === null) {
            localStorage.removeItem(key);
            delete meta.base[key];
        } else {
            localStorage.setItem(key, entry.v);
            meta.base[key] = hash(entry.v);
        }
        meta.stamps[key] = entry.t;
    } catch {
        // storage full
    }
}

/** Brings this device in step with the account after signing in. */
async function pull(): Promise<void> {
    if (pulling || ready || !isSignedIn()) return;
    pulling = true;
    try {
        scan();
        const result = await apiFetch<{ entries: SaveEntries; now: number }>("/saves");
        if (!result || !result.success || !result.data || !isSignedIn()) return; // try again later
        meta.offset = result.data.now - Date.now();
        const remote = result.data.entries || {};
        const local = readLocal();
        const me = userId();
        let touched = false;
        const pending = new Set(meta.pending);

        if (meta.owner && meta.owner !== me) {
            // Someone else's data is on this device: switch to this account's.
            for (const key of Object.keys(local)) {
                if (!remote[key] || remote[key].v === null) {
                    localStorage.removeItem(key);
                    touched = true;
                }
            }
            meta.base = {};
            meta.stamps = {};
            pending.clear();
            for (const [key, entry] of Object.entries(remote)) {
                if (entry.v !== null) {
                    setLocal(key, entry);
                    if (local[key] !== entry.v) touched = true;
                } else meta.stamps[key] = entry.t;
            }
        } else {
            for (const key of new Set([...Object.keys(local), ...Object.keys(remote), ...pending])) {
                const mine = localEntry(key, local);
                const theirs = remote[key];
                // (On a tie the account's copy wins: e.g. old data from before items had times.)
                const keep = pickEntry(key, theirs, mine);
                if (!keep) continue;
                const localValue = key in local ? local[key] : null;
                if (keep.v !== localValue) {
                    setLocal(key, keep);
                    touched = true;
                } else meta.stamps[key] = Math.max(meta.stamps[key] ?? 0, keep.t);
                // The account is missing this, or has an older/worse copy: send it up.
                if (!theirs || theirs.v !== keep.v) pending.add(key);
                else pending.delete(key);
            }
        }
        meta.owner = me;
        meta.pending = [...pending];
        storeMeta();
        ready = true;
        void push();
        // Games read their saves when they start: reload once so the account's progress shows.
        if (touched && sessionStorage.getItem(RELOADED_KEY) !== me) {
            sessionStorage.setItem(RELOADED_KEY, me);
            location.reload();
        }
    } finally {
        pulling = false;
    }
}

/** Sends items changed here to the account. */
async function push(keepalive = false): Promise<void> {
    if (!ready || !isSignedIn() || saveFull || (pushing && !keepalive) || meta.pending.length === 0) return;
    pushing = true;
    lastPush = Date.now();
    try {
        const local = readLocal();
        const keys = [...meta.pending];
        while (keys.length) {
            const batch: SaveEntries = {};
            const sent: Record<string, number> = {};
            let size = 0;
            while (keys.length && size < CHUNK_CHARS) {
                const key = keys.shift()!;
                const entry = localEntry(key, local) ?? { v: null, t: now() };
                batch[key] = entry;
                sent[key] = entry.t;
                size += key.length + (entry.v?.length ?? 0) + 30;
            }
            const result = await apiFetch<{ now: number }>("/saves", { method: "POST", body: { changes: batch }, keepalive });
            if (!result) return; // offline: try again later
            if (!result.success) {
                if (/full/i.test(result.msg ?? "")) saveFull = true;
                return;
            }
            if (result.data?.now) meta.offset = result.data.now - Date.now();
            // Done with these, unless they changed again while we were sending.
            meta.pending = meta.pending.filter((k) => meta.stamps[k] !== sent[k]);
            storeMeta();
        }
    } finally {
        pushing = false;
    }
}

export function initGameDataSync(): void {
    meta = loadMeta();
    storeMeta();
    setInterval(() => {
        scan();
        if (isSignedIn() && ready && Date.now() - lastPush >= PUSH_GAP_MS) void push();
    }, SCAN_MS);
    setInterval(() => {
        if (isSignedIn() && !ready) void pull();
    }, RETRY_PULL_MS);
    // Send what's left when the tab is hidden or closed ("keepalive" lets it finish as the page goes).
    const flush = (): void => {
        scan();
        if (isSignedIn() && ready) void push(true);
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") flush();
    });
    onAuthChange(() => {
        if (!isSignedIn()) {
            ready = false;
            saveFull = false;
        } else if (!ready) void pull();
    });
    if (isSignedIn()) void pull();
}

/** Saves this device's changes to the account right away (no-op when signed out or not yet in step). */
export async function pushGameDataNow(): Promise<void> {
    scan();
    await push();
}
