import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { playBoing, playBoom, playFail, playPop, playSuccess, playThud } from "../../shared/sound";
import { createTouchPad } from "../../shared/touch-pad";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";
import { carById } from "./cars";
import { LEVELS, WORLD_NAMES, type Level } from "./levels";
import { drawCarIcon, drawScene, Particles, type Camera } from "./draw";
import { Sim, type Input, type Status } from "./sim";
import { markComplete } from "../../src/completion";
import { createLevelHub, linkedLevel } from "../../components/level-hub/level-hub";
import type { RideLevel } from "../../model/level.model";
import { blankRide, editRide, rideThumb } from "./builder";
import { customLevel } from "./custom";

// Physics driving: wobble, flip and fly a car to the finish. → is gas, ← is
// reverse, and in the air they tilt the car. Land on your head and the car
// falls to pieces. The rules of the world live in sim.ts, the levels in
// levels.ts, the cars in cars.ts and the artwork in draw.ts.

const W = 800;
const H = 450;
const STEP_MS = 1000 / 60;
const PROGRESS_KEY = "voidly-progress:rough-ride-levels";
const WRECK_FRAMES = 75; // how long you get to watch the pieces fly

const STAR = { finish: 1, coins: 2, time: 4 };

interface Result { best: number; stars: number }
/** Best results by level name, so adding levels in between never mixes them up. */
type Progress = Record<string, Result>;

/** Level order when results were still saved by number. */
const OLD_ORDER = ["First Gear", "Crate Smash", "Leap Day", "Balancing Act", "Rickety Bridge", "Loop the Loop", "Log Jam", "Car Crusher", "Boulder Run", "Crumble Road", "Black Ice", "Special Delivery", "Wrecking Yard", "Bounce House", "Going Up", "Windmills", "Short Fuse", "Wheelie Works", "Rocket Canyon", "Double Trouble", "The Gauntlet"];

function loadResults(): Progress {
    const out: Progress = {};
    try {
        const p = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "{}") as { results?: Progress; best?: (number | null)[]; stars?: number[] } | null;
        for (const [name, r] of Object.entries(p?.results ?? {})) if (r && r.best > 0) out[name] = { best: r.best, stars: r.stars ?? 0 };
        if (!p?.results) p?.best?.forEach((best, i) => { if (best && OLD_ORDER[i]) out[OLD_ORDER[i]] = { best, stars: p.stars?.[i] ?? 0 }; });
    } catch {
        // unavailable or corrupt: start fresh
    }
    return out;
}

const MESSAGES: Partial<Record<Status, string>> = {
    wrecked: "Wrecked!",
    fell: "Long way down!",
    stuck: "Stuck! Give it another go.",
    lostcargo: "Two parcels gone. Delivery failed!",
};

const TEMPLATE = `
<div class="page-shell">
    <h1>Rough Ride</h1>
    <p id="hint">→ / D gas · ← / A reverse · in the air they tilt the car · R restarts</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage"></p>
                <p id="popupSub" class="high-score"></p>
                <div class="start-row">
                    <canvas id="carIcon" width="280" height="160"></canvas>
                    <button id="actionBtn" class="btn-danger">Start</button>
                    <button id="hubBtn" class="btn-secondary">🛠️ Level builder</button>
                </div>
                <div class="level-grid" id="levelGrid"></div>
                <p id="levelInfo"></p>
            </div>
        </div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const wrap = $<HTMLDivElement>(shadow, ".canvas-wrap");
    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render());
    const pause = createPause(shadow, wrap, {
        isActive: () => running,
        levels: {
            count: () => LEVELS.length,
            current: () => (custom ? -1 : index),
            open: (i) => i <= unlocked(),
            mark: (i) => { const st = results[LEVELS[i].name]?.stars ?? 0; return "★".repeat([STAR.finish, STAR.coins, STAR.time].filter((f) => st & f).length); },
            pick: (i) => { stop(); custom = null; index = i; nextLevel = false; start(); },
            grid: () => { drawGrid(); return gridEl; },
        },
        menu: { label: "🛠️ Level builder", open: () => openHub() },
    });
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const messageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const subEl = $<HTMLParagraphElement>(shadow, "#popupSub");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const gridEl = $<HTMLDivElement>(shadow, "#levelGrid");
    const hubBtn = $<HTMLButtonElement>(shadow, "#hubBtn");
    const infoEl = $<HTMLParagraphElement>(shadow, "#levelInfo");
    const iconCtx = $<HTMLCanvasElement>(shadow, "#carIcon").getContext("2d")!;

    const results = loadResults();
    let index = unlocked();
    let sim = new Sim(LEVELS[index]);
    let running = false;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    let wreckFrames = 0;
    let lastThud = 0;
    let nextLevel = false;
    /** The player-made level being played, instead of one of the game's own. */
    let custom: { level: Level; by: string } | null = null;
    const input: Input = { gas: false, reverse: false, boost: false };
    const camera: Camera = { x: 0, y: 0, zoom: 30, shake: 0 };
    const particles = new Particles();

    /** The furthest level you may play: the one after the last you finished. */
    function unlocked(): number {
        let last = -1;
        LEVELS.forEach((lv, i) => { if (results[lv.name]) last = i; });
        return Math.min(LEVELS.length - 1, last + 1);
    }

    function saveResults(): void {
        try {
            localStorage.setItem(PROGRESS_KEY, JSON.stringify({ results }));
        } catch {
            // storage unavailable: progress just won't persist
        }
    }

    /** The level being played. */
    const level = (): Level => custom?.level ?? LEVELS[index];

    function reset(): void {
        sim = new Sim(level());
        wreckFrames = 0;
        particles.clear();
        const p = sim.pos;
        camera.x = p.x;
        camera.y = p.y;
        camera.zoom = 30;
        camera.shake = 0;
        boostBtn?.style.setProperty("display", sim.car.boost ? "" : "none");
        render();
    }

    /** Level tip, worded for the controls on this device. */
    function tip(): string {
        const s = level().tip;
        return matchMedia("(pointer: coarse)").matches ? s.replace("SPACE", "JET").replace("→", "GAS").replace("←", "◀") : s;
    }

    // --- Menus ------------------------------------------------------------

    const starText = (n: number): string => [STAR.finish, STAR.coins, STAR.time].map((b) => (n & b ? "★" : "☆")).join("");
    const starHtml = (n: number): string => [STAR.finish, STAR.coins, STAR.time].map((b) => `<i class="${n & b ? "got" : ""}">★</i>`).join("");

    function drawGrid(): void {
        gridEl.innerHTML = "";
        const open = unlocked();
        LEVELS.forEach((lv, i) => {
            const btn = document.createElement("button");
            btn.className = `level-btn world-${lv.world}${lv.car ? " special" : ""}`;
            const locked = i > open;
            btn.innerHTML = `<b>${i + 1}</b><span>${locked ? "🔒" : starHtml(results[lv.name]?.stars ?? 0)}</span>`;
            btn.disabled = locked;
            btn.title = `${lv.name} · ${WORLD_NAMES[lv.world]}${lv.car ? ` · ${carById(lv.car).name}` : ""}`;
            btn.setAttribute("aria-label", `Level ${i + 1}: ${lv.name}${locked ? ", locked" : ""}`);
            btn.classList.toggle("active", i === index);
            btn.addEventListener("click", () => select(i));
            gridEl.appendChild(btn);
        });
        const lv = level(), best = results[lv.name]?.best;
        infoEl.textContent = custom ? `Made by ${custom.by} · ★ finish · ★ every coin${lv.par ? ` · ★ under ${lv.par}s` : ""}` : `★ finish · ★ every coin · ★ under ${lv.par}s${best ? ` (best ${(best / 60).toFixed(1)}s)` : ""} · yellow number = special car`;
        drawCarIcon(iconCtx, carById(lv.car ?? "pickup"), 280, 160);
    }

    function showMenu(message: string, sub: string, action: string): void {
        messageEl.textContent = message;
        subEl.textContent = sub;
        actionBtn.textContent = action;
        hubBtn.textContent = custom ? "← Back to the level builder" : "🛠️ Level builder";
        popupEl.classList.toggle("custom", !!custom);
        drawGrid();
        popupEl.classList.remove("hidden");
        // Keep the chosen level in view without scrolling the rest of the card.
        const active = gridEl.querySelector<HTMLElement>(".active");
        if (active) gridEl.scrollTop = active.offsetTop - gridEl.offsetTop - 40;
    }

    function select(i: number): void {
        stop();
        custom = null;
        index = i;
        nextLevel = false;
        reset();
        showMenu(`Level ${i + 1}: ${LEVELS[i].name}`, tip(), "Start");
    }

    // --- Playing ------------------------------------------------------------

    function start(): void {
        if (nextLevel) index = Math.min(index + 1, LEVELS.length - 1);
        nextLevel = false;
        popupEl.classList.add("hidden");
        reset();
        running = true;
        lastTime = 0;
        accumulator = 0;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(frame);
    }

    function stop(): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
    }

    function lost(): void {
        stop();
        // Say what happened for a moment, then straight back to the start of the level.
        nextLevel = false;
        ctx.save();
        ctx.fillStyle = "rgba(15,23,42,0.5)";
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = canvasFont(30, 900);
        ctx.fillText(MESSAGES[sim.status] ?? "Try again!", W / 2, H / 2);
        ctx.restore();
        window.setTimeout(() => { if (!running && popupEl.classList.contains("hidden")) start(); }, 800);
    }

    function won(): void {
        stop();
        playSuccess();
        const seconds = sim.frames / 60, lv = level();
        const earned = STAR.finish | (sim.coinsTaken === sim.coins.length ? STAR.coins : 0) | (seconds <= lv.par ? STAR.time : 0);
        const summary = `${seconds.toFixed(1)}s · ${sim.coinsTaken}/${sim.coins.length} coins`;
        if (custom) {
            hub.won(seconds);
            showMenu(`You beat ${lv.name}!${lv.par ? ` ${starText(earned)}` : ""}`, summary, "Play Again");
            return;
        }
        const before = results[lv.name];
        results[lv.name] = { best: Math.min(sim.frames, before?.best ?? Infinity), stars: (before?.stars ?? 0) | earned };
        const last = index === LEVELS.length - 1;
        saveResults();
        nextLevel = !last;
        if (last) markComplete();
        showMenu(
            `${last ? "You finished every level!" : "Level complete!"} ${starText(earned)}`,
            summary,
            last ? "Play Again" : "Next Level",
        );
    }

    /** Turns what just happened in the physics into sparks, smoke and noise. */
    function playFx(): void {
        for (const f of sim.fx) {
            switch (f.kind) {
                case "coin":
                    playPop();
                    particles.add(6, f.x, f.y, 3, ["#fde047", "#fff7c2"], "chip", 0.12, 25);
                    break;
                case "boom":
                    playBoom();
                    camera.shake = 26;
                    particles.ring(f.x, f.y, 5);
                    particles.add(22, f.x, f.y, 9, ["#f97316", "#fde047", "#ef4444"], "puff", 0.5, 34);
                    particles.add(14, f.x, f.y, 11, ["#1b1530", "#dc2626"], "chip", 0.22, 60, 4);
                    break;
                case "crash":
                    playFail();
                    camera.shake = 18;
                    particles.add(26, f.x, f.y, 9, ["#ef4444", "#cbd5e1", "#fbbf24", "#2d2940"], "chip", 0.24, 80, 5);
                    particles.add(10, f.x, f.y, 3, ["#e2e8f0", "#94a3b8"], "puff", 0.5, 45);
                    break;
                case "splinter":
                    playThud();
                    particles.add(9, f.x, f.y, 5, ["#d19a54", "#8a5a2b", "#f0c98a"], "chip", 0.26, 45, 3);
                    break;
                case "crunch":
                    playThud();
                    camera.shake = Math.max(camera.shake, 8);
                    particles.add(10, f.x, f.y, 6, ["#bae6fd", "#e2e8f0"], "chip", 0.14, 40, 3);
                    break;
                case "crumble":
                    particles.add(5, f.x, f.y, 2, ["#c98f5e", "#8a5a3a"], "chip", 0.16, 40, 1);
                    break;
                case "spring":
                    playBoing();
                    particles.add(10, f.x, f.y, 4, ["#f9a8d4", "#ffffff"], "puff", 0.25, 25, 0);
                    break;
                case "thud":
                    if (sim.frames - lastThud < 12) break;
                    lastThud = sim.frames;
                    camera.shake = Math.max(camera.shake, f.power * 8);
                    particles.add(6, f.x, f.y, 3, ["#e7d8c5"], "puff", 0.25, 25, 1);
                    break;
            }
        }
        sim.fx.length = 0;
        if (sim.status !== "driving") return;
        const p = sim.pos;
        if (sim.grounded && (input.gas || input.reverse) && sim.frames % 4 === 0) {
            const w = sim.wheels[0].getPosition();
            particles.add(1, w.x - 0.3, w.y - sim.car.wheels[0].r + 0.1, 1.5, ["#e7d8c5", "#cbbba6"], "puff", 0.16, 22, 1);
        }
        if (sim.boosting) particles.add(2, p.x - 2.2 * Math.cos(sim.chassis.getAngle()), p.y - 2.2 * Math.sin(sim.chassis.getAngle()), 2, ["#f97316", "#94a3b8"], "puff", 0.25, 22, 0);
    }

    function step(): void {
        sim.step(input);
        playFx();
        particles.step();
        camera.shake *= 0.88;
        const p = sim.pos, v = sim.chassis.getLinearVelocity();
        const fast = Math.min(1, Math.hypot(v.x, v.y) / 20);
        camera.x += (p.x + v.x * 0.22 - camera.x) * 0.12;
        camera.y += (p.y - camera.y) * 0.12;
        camera.zoom += (32 - fast * 9 - camera.zoom) * 0.04;
        if (sim.status === "driving") return;
        if (sim.status === "finished") won();
        else if (++wreckFrames > WRECK_FRAMES) lost();
    }

    function frame(time: number): void {
        if (!running) return;
        rafId = requestAnimationFrame(frame);
        if (pause.paused) {
            lastTime = 0;
            return;
        }
        if (lastTime === 0) lastTime = time;
        accumulator += Math.min(time - lastTime, 80);
        lastTime = time;
        while (accumulator >= STEP_MS && running) {
            step();
            accumulator -= STEP_MS;
        }
        render();
    }

    function render(): void {
        drawScene(ctx, W, H, sim, camera, particles);
        if (!running) return;
        // Progress bar (stops short of the pause button)
        const barW = W - 100, done = Math.max(0, Math.min(1, sim.pos.x / sim.track.finishX));
        const bar = (x: number, y: number, w: number, h: number, part: number, color: string): void => {
            ctx.fillStyle = "rgba(10, 8, 23, 0.55)";
            ctx.beginPath();
            ctx.roundRect(x, y, w, h, h / 2);
            ctx.fill();
            if (part * w < h) return;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.roundRect(x, y, w * part, h, h / 2);
            ctx.fill();
        };
        bar(20, 16, barW, 10, done, "#34e5b0");
        // Bigger lettering when the whole game is shown small (phones).
        const hud = Math.max(1, Math.min(1.5, 640 / (canvas.clientWidth || W)));
        const text = (s: string, x: number, y: number, size: number): void => {
            ctx.font = canvasFont(size * hud, 700);
            ctx.lineWidth = 4;
            ctx.lineJoin = "round";
            ctx.strokeStyle = "rgba(10, 8, 23, 0.7)";
            ctx.strokeText(s, x, y);
            ctx.fillStyle = "#ffffff";
            ctx.fillText(s, x, y);
        };
        ctx.textAlign = "left";
        const bits = [`${(sim.frames / 60).toFixed(1)}s`, `${sim.coinsTaken}/${sim.coins.length} coins`];
        if (sim.level.cargo) bits.push(`parcels ${sim.cargoLeft}/3`);
        text(bits.join("   "), 22, 34 + 14 * hud, 16);
        if (sim.car.boost) {
            text("JET", 22, 56 + 18 * hud, 14);
            bar(24 + 32 * hud, 46 + 18 * hud, 130, 11, sim.fuel, "#f97316");
        }
        if (sim.frames < 200 && sim.status === "driving") {
            ctx.textAlign = "center";
            ctx.globalAlpha = Math.min(1, (200 - sim.frames) / 40);
            text(tip(), W / 2, 110, 19);
            ctx.globalAlpha = 1;
            ctx.textAlign = "left";
        }
    }

    // --- Input --------------------------------------------------------------

    function onKey(event: KeyboardEvent, down: boolean): void {
        if (hub.isOpen) return;
        switch (event.code) {
            case "ArrowRight": case "KeyD": case "ArrowUp": case "KeyW": input.gas = down; break;
            case "ArrowLeft": case "KeyA": case "ArrowDown": case "KeyS": input.reverse = down; break;
            case "ShiftLeft": case "ShiftRight": input.boost = down; break;
            case "Space":
                if (running) input.boost = down;
                else if (down && !event.repeat && !(event.composedPath()[0] instanceof HTMLButtonElement)) start();
                else return;
                break;
            case "Enter":
                if (running || !down || event.repeat || event.composedPath()[0] instanceof HTMLButtonElement) return;
                start();
                break;
            case "KeyR":
                if (!down || event.repeat || event.ctrlKey || event.metaKey) return;
                nextLevel = false;
                start();
                break;
            default: return;
        }
        if (running) event.preventDefault();
    }
    const onKeyDown = (e: KeyboardEvent): void => onKey(e, true);
    const onKeyUp = (e: KeyboardEvent): void => onKey(e, false);
    const onBlur = (): void => { input.gas = input.reverse = input.boost = false; };

    const hold = (key: keyof Input): { onDown: () => void; onUp: () => void } => ({ onDown: () => { input[key] = true; }, onUp: () => { input[key] = false; } });
    const pad = createTouchPad(shadow, wrap, {
        left: { buttons: [{ label: "◀", aria: "Reverse", ...hold("reverse") }] },
        right: { buttons: [{ label: "GAS", aria: "Gas", ...hold("gas") }, { label: "JET", aria: "Jet engine", size: "small", ...hold("boost") }] },
    });
    const boostBtn = shadow.querySelector<HTMLButtonElement>('.tpad-btn[aria-label="Jet engine"]');

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    actionBtn.addEventListener("click", () => { actionBtn.blur(); start(); });

    select(index);

    // Player-made levels: nothing here touches your results in the game's own.
    const hub = createLevelHub(shadow, {
        game: "rough-ride",
        blank: blankRide,
        thumb: (el, data) => rideThumb(el, data as RideLevel),
        edit: (box, data, changed) => editRide(box, data as RideLevel, changed),
        play: (name, data, by) => { stop(); custom = { level: customLevel(name, data as RideLevel), by }; nextLevel = false; start(); },
        leave: () => select(index),
    });
    function openHub(): void {
        stop();
        onBlur();
        popupEl.classList.remove("hidden");
        hub.open();
    }
    hubBtn.addEventListener("click", openHub);

    if (new URLSearchParams(location.search).has("demo")) {
        Object.assign(window, { __rr: { get sim() { return sim; }, input, select, start, step, render, get running() { return running; } } });
    }

    // Survive a reload: back into the level you were driving, paused.
    const saved = loadGame<{ level: number }>("rough-ride");
    if (saved && !linkedLevel() && Number.isInteger(saved.level) && saved.level >= 0 && saved.level <= unlocked()) {
        index = saved.level; nextLevel = false;
        start();
        pause.pause();
    }
    const keeper = autoSave("rough-ride", () => (popupEl.classList.contains("hidden") && !custom ? { level: index } : null));

    return () => {
        keeper.stop();
        hub.destroy();
        stop();
        pause.destroy();
        pad.destroy();
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
