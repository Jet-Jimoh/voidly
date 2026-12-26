// "Fastest to finish" for games with an ending (final boss beaten, colony
// grown, every upgrade bought…). Each such game counts the time you spend
// actually playing it; when you first reach its ending, that play time goes
// on the game's "Fastest finish" leaderboard. Resetting the game's progress
// resets the clock, so you can try again.

import { idsFor } from "./progress-reset";
import { submitScores } from "./leaderboards";
import { isSignedIn } from "./auth";

const IDLE_MS = 60000; // no taps or keys for this long: not counted (you've walked away)
const STORE_EVERY = 5;

interface Clock {
    path: string;
    secs: number;
    /** Play time when you first finished. */
    done?: number;
}

let activePath = "";
let lastInput = Date.now();
let unsaved = 0;
let clock: Clock | null = null;

const clockKey = (path: string): string => `voidly-progress:${idsFor(path)[0]}:clock`;

function readClock(path: string): Clock {
    try {
        const c = JSON.parse(localStorage.getItem(clockKey(path)) || "null") as Clock | null;
        if (c && typeof c.secs === "number") return { ...c, path };
    } catch {
        // corrupt: start again
    }
    return { path, secs: 0 };
}

function storeClock(): void {
    if (!clock) return;
    try {
        localStorage.setItem(clockKey(clock.path), JSON.stringify(clock));
    } catch {
        // storage full
    }
    unsaved = 0;
}

const markInput = (): void => {
    lastInput = Date.now();
};
for (const ev of ["pointerdown", "keydown", "touchstart", "wheel"]) window.addEventListener(ev, markInput, { passive: true, capture: true });

setInterval(() => {
    if (!clock || document.visibilityState !== "visible" || Date.now() - lastInput > IDLE_MS) return;
    // Re-read now and then: "Reset progress" may have wiped it.
    if (unsaved === 0) clock = readClock(clock.path);
    clock.secs++;
    if (++unsaved >= STORE_EVERY) storeClock();
}, 1000);

/** Called by the game shell when a game opens; returns the function to call when it closes. */
export function startPlayClock(path: string): () => void {
    activePath = path;
    clock = readClock(path);
    lastInput = Date.now();
    return () => {
        storeClock();
        if (activePath === path) {
            activePath = "";
            clock = null;
        }
    };
}

export function formatPlayTime(secs: number): string {
    const s = Math.round(secs);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    if (h) return `${h}h ${String(m).padStart(2, "0")}m`;
    if (m) return `${m}m ${String(r).padStart(2, "0")}s`;
    return `${r}s`;
}

/**
 * The game calls this when you reach its ending. Normally the time is your
 * play time on this save until you first finished (later finishes on the same
 * save don't count). Games that are one sitting long (a single match) pass
 * `seconds` themselves, and every win counts (the board keeps your best).
 */
export function markComplete(opts: { seconds?: number } = {}): void {
    const path = activePath;
    if (!path) return;
    let secs: number;
    if (opts.seconds !== undefined) {
        secs = Math.round(opts.seconds);
    } else {
        clock = readClock(path);
        if (clock.done !== undefined) return;
        clock.done = clock.secs;
        storeClock();
        secs = clock.secs;
    }
    void submitScores([{ board: `done:${path}`, value: secs }]);
    toast(`🏁 Finished in ${formatPlayTime(secs)}${opts.seconds === undefined ? " of play" : ""}!`, isSignedIn() ? "Your time is on the leaderboard." : "Sign in to put your time on the leaderboard.");
}

/** Every finish recorded on this device (sent to the leaderboards when you sign in). */
export function localFinishes(): { board: string; value: number }[] {
    const out: { board: string; value: number }[] = [];
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key || !/^voidly-progress:.+:clock$/.test(key)) continue;
            const c = JSON.parse(localStorage.getItem(key) || "null") as Clock | null;
            if (c && c.path && typeof c.done === "number") out.push({ board: `done:${c.path}`, value: c.done });
        }
    } catch {
        // storage unavailable
    }
    return out;
}

function toast(title: string, sub: string): void {
    const el = document.createElement("div");
    el.className = "finish-toast";
    const b = document.createElement("b");
    b.textContent = title;
    const s = document.createElement("span");
    s.textContent = sub;
    el.append(b, s);
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add("show"));
    setTimeout(() => {
        el.classList.remove("show");
        setTimeout(() => el.remove(), 400);
    }, 5000);
}
