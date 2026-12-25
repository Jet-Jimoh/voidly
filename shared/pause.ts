// Pause button + full-screen "Paused" view for real-time games.
//
// The game owns its loop; this just tracks the paused state and tells the
// game when it changes. Typical use in a requestAnimationFrame loop:
//
//     const pause = createPause(shadow, wrap, { isActive: () => running });
//     function frame(time) {
//         if (pause.paused) { lastTime = 0; rafId = requestAnimationFrame(frame); return; }
//         ...
//     }
//
// Games driven by timers (setInterval/setTimeout) or wall-clock time pass
// onPause/onResume to stop and restart them.
//
// P or Esc toggles pause; switching to another tab pauses automatically.

/** Fire this on document to pause whatever game is running (e.g. when the chat opens). */
export const PAUSE_REQUEST = "voidly-pause-request";

export interface Pause {
    readonly paused: boolean;
    pause: () => void;
    resume: () => void;
    destroy: () => void;
}

const PAUSE_CSS = `
.pause-btn {
    position: absolute;
    top: 8px;
    right: 8px;
    z-index: 1;
    width: 38px;
    height: 38px;
    min-height: 0;
    margin: 0;
    padding: 0;
    border-radius: 50%;
    border: 2px solid rgba(255, 255, 255, 0.45);
    background: rgba(10, 8, 23, 0.45);
    color: #fff;
    font: 700 15px "Fredoka", "Segoe UI", sans-serif;
    box-shadow: none;
    opacity: 0.75;
    display: none;
}
.pause-btn.show { display: block; }
.pause-btn:hover { opacity: 1; }
.pause-screen {
    position: absolute;
    inset: 0;
    z-index: 3;
    display: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    background: var(--bg-panel, #1a1633);
    border-radius: var(--radius, 14px);
    text-align: center;
}
.pause-screen.show { display: flex; }
.pause-screen h2 { margin: 0; font-size: 1.8rem; }
.pause-screen p { margin: 0; color: var(--text-secondary, #b8b3d6); font-size: 0.9rem; }
.pause-screen button { margin: 4px 0 0; }
.pause-levels { display: grid; grid-template-columns: repeat(auto-fill, minmax(46px, 1fr)); gap: 5px; width: min(88%, 440px); max-height: 46%; overflow-y: auto; padding: 4px; }
.pause-levels button { margin: 0; min-height: 0; padding: 5px 2px; font-size: 0.85rem; line-height: 1.1; display: flex; flex-direction: column; align-items: center; }
.pause-levels button small { font-size: 0.6rem; color: #fbbf24; min-height: 0.7em; }
.pause-levels button.now { outline: 2px solid #fff; outline-offset: 1px; }
.pause-levels button:disabled { opacity: 0.35; }
.pause-screen .pause-levels-label { font-weight: 700; color: inherit; }
/* A copy of the game's own home-screen level list, so it looks the same here. */
.pause-screen .pause-home-levels { display: block; width: min(92%, 820px); max-width: none; max-height: 50%; overflow-y: auto; margin: 0; padding: 4px; }
.pause-screen .pause-home-levels > * { max-height: none; margin: 0 auto; width: 100%; }
.pause-screen .pause-home-levels button { margin: 0; }
`;

/** A level picker shown on the pause screen, for games with levels. */
export interface PauseLevels {
    count: () => number;
    current: () => number;
    open: (i: number) => boolean;
    /** Small text under the number, e.g. stars. */
    mark?: (i: number) => string;
    /** Start level i (the pause screen is already closed). */
    pick: (i: number) => void;
    /**
     * The game's own level list from its home screen. When given, the pause
     * screen shows a copy of it (same look), whose n-th button picks level n.
     */
    grid?: () => HTMLElement | null;
}

export function createPause(
    shadow: ShadowRoot,
    host: HTMLElement,
    opts: { isActive: () => boolean; onPause?: () => void; onResume?: () => void; levels?: PauseLevels; menu?: { label: string; open: () => void } }
): Pause {
    if (!shadow.querySelector("style[data-pause]")) {
        const style = document.createElement("style");
        style.dataset.pause = "";
        style.textContent = PAUSE_CSS;
        shadow.appendChild(style);
    }
    if (getComputedStyle(host).position === "static") host.style.position = "relative";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pause-btn";
    btn.textContent = "❚❚";
    btn.setAttribute("aria-label", "Pause");
    const screen = document.createElement("div");
    screen.className = "pause-screen";
    screen.innerHTML = `<h2>Paused</h2><p>Press P or Esc to resume</p>`;
    const resumeBtn = document.createElement("button");
    resumeBtn.className = "btn-danger";
    resumeBtn.textContent = "Resume";
    screen.appendChild(resumeBtn);
    const levelLabel = document.createElement("p");
    levelLabel.className = "pause-levels-label";
    levelLabel.textContent = "Levels";
    const levelGrid = document.createElement("div");
    levelGrid.className = "pause-levels";
    if (opts.menu) {
        const menuBtn = document.createElement("button");
        menuBtn.className = "btn-secondary";
        menuBtn.textContent = opts.menu.label;
        menuBtn.addEventListener("click", () => { resume(); opts.menu!.open(); });
        screen.appendChild(menuBtn);
    }
    if (opts.levels) screen.append(levelLabel, levelGrid);

    function drawLevels(): void {
        const L = opts.levels;
        if (!L) return;
        levelGrid.innerHTML = "";
        const now = L.current();
        const home = L.grid?.();
        levelGrid.className = home ? "pause-home-levels game-popup-card" : "pause-levels";
        if (home) {
            const copy = home.cloneNode(true) as HTMLElement;
            copy.removeAttribute("id");
            copy.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
            copy.querySelectorAll<HTMLButtonElement>("button").forEach((b, i) => {
                b.classList.toggle("active", i === now);
                b.addEventListener("click", () => {
                    resume();
                    L.pick(i);
                });
            });
            levelGrid.appendChild(copy);
            requestAnimationFrame(() => copy.querySelector<HTMLElement>(".active")?.scrollIntoView({ block: "nearest" }));
            return;
        }
        for (let i = 0; i < L.count(); i++) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "btn-secondary" + (i === now ? " now" : "");
            b.disabled = !L.open(i);
            b.innerHTML = `${i + 1}<small>${L.mark?.(i) ?? ""}</small>`;
            b.addEventListener("click", () => {
                resume();
                L.pick(i);
            });
            levelGrid.appendChild(b);
        }
        levelGrid.querySelector<HTMLElement>(".now")?.scrollIntoView({ block: "nearest" });
    }
    host.append(btn, screen);

    let paused = false;

    function pause(): void {
        if (paused || !opts.isActive()) return;
        paused = true;
        drawLevels();
        screen.classList.add("show");
        opts.onPause?.();
    }

    function resume(): void {
        if (!paused) return;
        paused = false;
        screen.classList.remove("show");
        opts.onResume?.();
    }

    // The button only shows while a game is actually running.
    const sync = window.setInterval(() => {
        const active = opts.isActive();
        btn.classList.toggle("show", active && !paused);
        // If the game ended or reset underneath, drop the pause screen.
        if (!active && paused) {
            paused = false;
            screen.classList.remove("show");
        }
    }, 200);

    btn.addEventListener("click", (e) => {
        e.stopPropagation();
        pause();
    });
    btn.addEventListener("pointerdown", (e) => e.stopPropagation());
    resumeBtn.addEventListener("click", resume);

    const onKey = (e: KeyboardEvent): void => {
        // Typing in a text box (the chat, say) isn't a game control.
        const target = e.composedPath()[0];
        if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
        if (e.code !== "KeyP" && e.code !== "Escape") {
            // While paused, the game shouldn't react to its controls (key-ups
            // still go through so held keys don't get stuck).
            if (paused) e.stopPropagation();
            return;
        }
        if (paused) resume();
        else if (opts.isActive()) pause();
        else return;
        e.preventDefault();
        e.stopImmediatePropagation();
    };
    const onHidden = (): void => {
        if (document.hidden) pause();
    };
    // Something on top of the game (the chat panel) wants it paused.
    const onPauseRequest = (): void => {
        if (opts.isActive() && !paused) pause();
    };
    // Capture phase so the game's own key handlers don't also act on P/Esc.
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("visibilitychange", onHidden);
    document.addEventListener(PAUSE_REQUEST, onPauseRequest);

    return {
        get paused() {
            return paused;
        },
        pause,
        resume,
        destroy: () => {
            clearInterval(sync);
            document.removeEventListener("keydown", onKey, true);
            document.removeEventListener("visibilitychange", onHidden);
            document.removeEventListener(PAUSE_REQUEST, onPauseRequest);
            btn.remove();
            screen.remove();
        },
    };
}
