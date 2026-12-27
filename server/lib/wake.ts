// Quick delivery without sockets: a browser asks "anything new?" and the
// server holds the question open until there is (or for HOLD_MS), so a move,
// invite or message reaches the other player straight away instead of on their
// next check. Works because the API runs as one process; on serverless nothing
// is held and callers fall back to checking every so often.

import { Config } from '../config/config';

const HOLD_MS = 20000;
const MAX_WAITING = 2000; // more than this and new questions are answered at once

const waiting = new Map<string, Set<() => void>>();
const stamps = new Map<string, number>();
let count = 0;
let last = 0;

/** Something changed for this key ("room:<id>", "user:<oid>"): answer everyone waiting on it. */
export function wake(key: string): void {
    last = Math.max(last + 1, Date.now());
    if (stamps.size > 20000) stamps.clear();
    stamps.set(key, last);
    for (const go of [...(waiting.get(key) || [])]) go();
}

/** When the key last changed (0 = not since the server started). */
export const stampOf = (key: string): number => stamps.get(key) || 0;

/** Starts listening now; `done` resolves when woken or after a while. Call `cancel` if you don't end up waiting. */
export function listen(key: string): { done: Promise<void>; cancel: () => void } {
    if (Config.SERVERLESS || count >= MAX_WAITING) return { done: Promise.resolve(), cancel: () => undefined };
    let finish: () => void;
    const done = new Promise<void>((resolve) => { finish = resolve; });
    const set = waiting.get(key) || new Set<() => void>();
    waiting.set(key, set);
    count++;
    const go = (): void => {
        if (!set.delete(go)) return;
        count--;
        if (!set.size && waiting.get(key) === set) waiting.delete(key);
        clearTimeout(timer);
        finish();
    };
    const timer = setTimeout(go, HOLD_MS);
    set.add(go);
    return { done, cancel: go };
}
