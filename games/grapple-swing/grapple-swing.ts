import { $ } from "../../src/dom";
import {
    bubblyCircle,
    bubblyRect,
    diagonalGradient,
    canvasFont,
    setupResponsiveCanvas,
    CANVAS_COLORS,
} from "../../shared/canvas-theme";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";
import { markComplete } from "../../src/completion";

// Rope-swinging: hold to latch onto the nearest hook ahead and swing,
// release to fling yourself forward. Bounce pads save you from the void,
// solid blocks get in the way, and the flag ends the level.

const CANVAS_W = 800;
const CANVAS_H = 450;
const STEP_MS = 1000 / 60;
const PROGRESS_KEY = "ai-games:grapple-swing:progress";

export const SUBSTEPS = 4;
const GRAVITY = 0.3;
const AIR_DRAG = 0.999;
const MAX_SPEED = 20;
export const PLAYER_R = 10;
export const HOOK_RANGE = 310;
const MIN_ROPE = 50;
const SWING_ASSIST = 0.035; // gentle push along the swing while low, so swings never die out
const SWING_ASSIST_MAX_SPEED = 13; // ...but it stops adding speed past this
const PAD_BOUNCE = 10.5;
const BLOCK_BOUNCE = 0.55;
export const FALL_Y = 500;

export interface Rect { x: number; y: number; w: number; h: number }
export interface Level {
    hooks: { x: number; y: number }[];
    pads: { x: number; w: number; y: number }[];
    blocks: Rect[];
    finishX: number;
    start: { x: number; y: number };
}

export interface Player {
    x: number;
    y: number;
    vx: number;
    vy: number;
    hook: number | null; // index of the hook we're attached to
    rope: number;
    spin: number;
}

// Small seeded RNG so each level is the same every time.
function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export const LEVEL_COUNT = 30;

// Levels 1–10 come from the original generator (kept byte-for-byte so saved
// best times stay meaningful). Levels 11–30 use the harder generator below.
export function buildLevel(index: number): Level {
    return index < 10 ? buildClassicLevel(index) : buildAdvancedLevel(index);
}

// Levels 11–30: longer runs, wider and more uneven gaps, fewer safety pads,
// more blocks, "gates" (a pillar plus a stalactite leaving a narrow window),
// and low hooks that force you to swing under a stalactite.
function buildAdvancedLevel(index: number): Level {
    const t = (index - 10) / 19; // 0 at level 11 → 1 at level 30
    const rand = seeded(5000 + index * 104729);
    const hooks: { x: number; y: number }[] = [];
    const pads: { x: number; w: number; y: number }[] = [];
    const blocks: Rect[] = [];
    const count = Math.round(26 + t * 14);
    const padChance = 0.26 - t * 0.16;
    const blockChance = 0.4 + t * 0.2;
    const gateChance = index >= 14 ? 0.15 + t * 0.2 : 0;
    let x = 230;
    for (let i = 0; i < count; i++) {
        hooks.push({ x, y: 90 + rand() * (150 + t * 50) });
        const gap = 190 + rand() * (90 + t * 25);
        if (i > 0 && rand() < padChance) pads.push({ x: x + gap * (0.2 + rand() * 0.2), w: 90 - t * 25, y: 420 });
        if (i > 0 && i < count - 1 && rand() < blockChance) {
            const bx = x + gap * 0.5 - 15;
            const roll = rand();
            if (roll < gateChance) {
                // Gate: window between y ≈ 150 and 330, position varies.
                const top = 130 + rand() * 60;
                const win = 170 - t * 30;
                blocks.push({ x: bx, y: -100, w: 30, h: top + 100 });
                blocks.push({ x: bx, y: top + win, w: 30, h: 400 });
            } else if (roll < gateChance + (1 - gateChance) / 2) {
                blocks.push({ x: bx, y: 350 + rand() * 50, w: 30 + rand() * 20, h: 200 });
            } else {
                blocks.push({ x: bx, y: -100, w: 30 + rand() * 20, h: 130 + rand() * 50 });
            }
        }
        x += gap;
    }
    return { hooks, pads, blocks, finishX: x + 60, start: { x: 90, y: 250 } };
}

function buildClassicLevel(index: number): Level {
    const rand = seeded(1000 + index * 7919);
    const hooks: { x: number; y: number }[] = [];
    const pads: { x: number; w: number; y: number }[] = [];
    const blocks: Rect[] = [];
    const count = 8 + index * 2;
    let x = 230;
    for (let i = 0; i < count; i++) {
        hooks.push({ x, y: 95 + rand() * (90 + index * 6) });
        const gap = 185 + rand() * (40 + index * 7);
        // Bounce pads (from level 2): a safety net down in the gap.
        if (index >= 1 && i > 0 && rand() < 0.3) pads.push({ x: x + gap * 0.25, w: 90, y: 420 });
        // Blocks (from level 4): pillars from below or stalactites from above, between hooks.
        if (index >= 3 && i > 0 && i < count - 1 && rand() < 0.22 + index * 0.02) {
            const bx = x + gap * 0.5 - 15;
            if (rand() < 0.5) blocks.push({ x: bx, y: 370 + rand() * 40, w: 30, h: 200 });
            else blocks.push({ x: bx, y: -100, w: 30, h: 130 + rand() * 30 });
        }
        x += gap;
    }
    return { hooks, pads, blocks, finishX: x + 60, start: { x: 90, y: 250 } };
}

export function createPlayer(level: Level): Player {
    return { x: level.start.x, y: level.start.y, vx: 3.2, vy: -2, hook: null, rope: 0, spin: 0 };
}

// Does the straight line from (x1,y1) to (x2,y2) pass through rect r?
// (Liang–Barsky clip against the rectangle.)
function lineHitsRect(x1: number, y1: number, x2: number, y2: number, r: Rect): boolean {
    let t0 = 0, t1 = 1;
    const dx = x2 - x1, dy = y2 - y1;
    const checks: [number, number][] = [[-dx, x1 - r.x], [dx, r.x + r.w - x1], [-dy, y1 - r.y], [dy, r.y + r.h - y1]];
    for (const [pp, q] of checks) {
        if (pp === 0) {
            if (q < 0) return false;
            continue;
        }
        const t = q / pp;
        if (pp < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
        else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
    return true;
}

/** Which hook a press would grab right now: nearest in range with a clear rope line, ahead of us preferred. */
export function targetHook(level: Level, p: Player): number | null {
    let best: number | null = null, bestScore = Infinity;
    level.hooks.forEach((h, i) => {
        const d = Math.hypot(h.x - p.x, h.y - p.y);
        if (d > HOOK_RANGE || h.x < p.x - 40 || h.y > p.y + 40) return;
        // The rope can't pass through blocks.
        if (level.blocks.some((b) => lineHitsRect(p.x, p.y, h.x, h.y, b))) return;
        const score = d - (h.x > p.x ? 60 : 0);
        if (score < bestScore) { bestScore = score; best = i; }
    });
    return best;
}

export type StepStatus = "flying" | "fell" | "finished";

/** One frame of physics. `holding` = the grab button is down. Exported for level validation. */
export function stepPlayer(p: Player, level: Level, holding: boolean): StepStatus {
    if (holding && p.hook === null) {
        const t = targetHook(level, p);
        if (t !== null) {
            p.hook = t;
            p.rope = Math.max(MIN_ROPE, Math.hypot(level.hooks[t].x - p.x, level.hooks[t].y - p.y));
        }
    } else if (!holding && p.hook !== null) {
        p.hook = null;
        p.spin = p.vx * 0.04;
    }

    for (let s = 0; s < SUBSTEPS; s++) {
        p.vy += GRAVITY / SUBSTEPS;
        if (p.hook !== null) {
            const h = level.hooks[p.hook];
            const dx = p.x - h.x, dy = p.y - h.y;
            const d = Math.hypot(dx, dy) || 1;
            // Gentle push along the swing while below the hook, in whichever
            // way you're moving: back-swings climb as high as forward ones.
            if (dy > 0 && Math.hypot(p.vx, p.vy) < SWING_ASSIST_MAX_SPEED) {
                const tx = dy / d, ty = -dx / d; // tangent pointing "forward" (rightward at the bottom)
                const dir = p.vx * tx + p.vy * ty >= 0 ? 1 : -1;
                p.vx += dir * tx * SWING_ASSIST / SUBSTEPS * 4;
                p.vy += dir * ty * SWING_ASSIST / SUBSTEPS * 4;
            }
        }
        p.vx *= Math.pow(AIR_DRAG, 1 / SUBSTEPS);
        p.vy *= Math.pow(AIR_DRAG, 1 / SUBSTEPS);
        p.x += p.vx / SUBSTEPS;
        p.y += p.vy / SUBSTEPS;

        if (p.hook !== null) {
            const h = level.hooks[p.hook];
            const dx = p.x - h.x, dy = p.y - h.y;
            const d = Math.hypot(dx, dy) || 1;
            if (d > p.rope) {
                const nx = dx / d, ny = dy / d;
                p.x = h.x + nx * p.rope;
                p.y = h.y + ny * p.rope;
                const out = p.vx * nx + p.vy * ny;
                if (out > 0) {
                    p.vx -= out * nx;
                    p.vy -= out * ny;
                }
            }
        }

        for (const pad of level.pads) {
            if (p.x > pad.x && p.x < pad.x + pad.w && p.y + PLAYER_R > pad.y && p.y < pad.y + 20 && p.vy > 0) {
                p.y = pad.y - PLAYER_R;
                p.vy = -Math.max(PAD_BOUNCE, Math.abs(p.vy) * 0.9);
                p.vx = Math.max(p.vx, 3);
            }
        }

        for (const b of level.blocks) {
            const cx = Math.max(b.x, Math.min(p.x, b.x + b.w));
            const cy = Math.max(b.y, Math.min(p.y, b.y + b.h));
            const dx = p.x - cx, dy = p.y - cy;
            const d = Math.hypot(dx, dy);
            if (d >= PLAYER_R) continue;
            const nx = d === 0 ? -1 : dx / d, ny = d === 0 ? 0 : dy / d;
            p.x = cx + nx * PLAYER_R;
            p.y = cy + ny * PLAYER_R;
            const along = p.vx * nx + p.vy * ny;
            if (along < 0) {
                p.vx -= (1 + BLOCK_BOUNCE) * along * nx;
                p.vy -= (1 + BLOCK_BOUNCE) * along * ny;
            }
        }
    }

    const sp = Math.hypot(p.vx, p.vy);
    if (sp > MAX_SPEED) { p.vx = (p.vx / sp) * MAX_SPEED; p.vy = (p.vy / sp) * MAX_SPEED; }
    if (p.hook === null) p.spin += p.vx * 0.012;
    if (p.y > FALL_Y) return "fell";
    if (p.x > level.finishX) return "finished";
    return "flying";
}

// ---------------------------------------------------------------------------

interface Progress { unlocked: number; best: (number | null)[] }

const TEMPLATE = `
<div class="page-shell">
    <h1>Grapple Swing</h1>
    <p id="hint">Hold (mouse, touch or Space) to grab the glowing hook and swing — let go to fling forward.</p>
    <p id="levelLine">Level 1</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready?</p>
                <p id="popupSub" class="high-score"></p>
                <button id="actionBtn" class="btn-danger">Start</button>
                <p class="levels-label">Levels</p>
                <div class="level-grid" id="levelGrid"></div>
            </div>
        </div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render());
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), {
        isActive: () => running,
        levels: {
            count: () => LEVEL_COUNT,
            current: () => levelIndex,
            open: (i) => i <= progress.unlocked,
            mark: (i) => (progress.best[i] !== null && progress.best[i] !== undefined ? "✓" : ""),
            pick: (i) => { stop(); levelIndex = i; level = buildLevel(i); nextAction = "start"; buildLevelGrid(); start(); },
            grid: () => { buildLevelGrid(); return levelGridEl; },
        },
    });
    const levelLineEl = $<HTMLParagraphElement>(shadow, "#levelLine");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const popupSubEl = $<HTMLParagraphElement>(shadow, "#popupSub");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const levelGridEl = $<HTMLDivElement>(shadow, "#levelGrid");

    let progress = loadProgress();
    let levelIndex = Math.min(progress.unlocked, LEVEL_COUNT - 1);
    let level = buildLevel(levelIndex);
    let player = createPlayer(level);
    let holding = false;
    let running = false;
    let started = false; // physics waits for the first grab
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    let frames = 0;
    let nextAction: "start" | "retry" | "next" = "start";
    const camera = { x: 0 };

    function loadProgress(): Progress {
        try {
            const raw = localStorage.getItem(PROGRESS_KEY);
            if (raw) {
                const p = JSON.parse(raw) as Progress;
                return { unlocked: p.unlocked ?? 0, best: Array.from({ length: LEVEL_COUNT }, (_, i) => p.best?.[i] ?? null) };
            }
        } catch {
            // fall through
        }
        return { unlocked: 0, best: Array.from({ length: LEVEL_COUNT }, () => null) };
    }

    function saveProgress(): void {
        try {
            localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
        } catch {
            // ignore
        }
    }

    function buildLevelGrid(): void {
        levelGridEl.innerHTML = "";
        for (let i = 0; i < LEVEL_COUNT; i++) {
            const btn = document.createElement("button");
            btn.className = "level-btn";
            const best = progress.best[i];
            btn.textContent = `Level ${i + 1}${best !== null ? ` · ${(best / 60).toFixed(1)}s` : ""}`;
            btn.disabled = i > progress.unlocked;
            btn.classList.toggle("active", i === levelIndex);
            btn.addEventListener("click", () => selectLevel(i));
            levelGridEl.appendChild(btn);
        }
    }

    function selectLevel(i: number): void {
        stop();
        levelIndex = i;
        level = buildLevel(i);
        reset();
        nextAction = "start";
        const best = progress.best[i];
        showPopup(`Level ${i + 1}`, best === null ? "Best: --" : `Best: ${(best / 60).toFixed(2)}s`, "Start");
        buildLevelGrid();
    }

    function reset(): void {
        player = createPlayer(level);
        frames = 0;
        started = false;
        camera.x = player.x - 200;
        levelLineEl.textContent = `Level ${levelIndex + 1} of ${LEVEL_COUNT}`;
        render();
    }

    function showPopup(message: string, sub: string, label: string): void {
        popupMessageEl.textContent = message;
        popupSubEl.textContent = sub;
        actionBtn.textContent = label;
        popupEl.classList.remove("hidden");
    }

    function start(): void {
        if (nextAction === "next") {
            levelIndex = Math.min(levelIndex + 1, LEVEL_COUNT - 1);
            level = buildLevel(levelIndex);
            buildLevelGrid();
        }
        reset();
        popupEl.classList.add("hidden");
        running = true;
        lastTime = 0;
        accumulator = 0;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(frame);
    }

    function stop(): void {
        running = false;
        holding = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
    }

    function step(): void {
        if (!started) {
            if (!holding) return;
            started = true;
        }
        frames++;
        const hadHook = player.hook;
        const status = stepPlayer(player, level, holding);
        if (player.hook !== null && hadHook === null) playPop();
        if (status === "fell") {
            stop();
            playFail();
            // Straight back to the start of the level.
            nextAction = "retry";
            window.setTimeout(() => { if (!running && popupEl.classList.contains("hidden")) start(); }, 450);
        } else if (status === "finished") {
            stop();
            playSuccess();
            const prev = progress.best[levelIndex];
            const isBest = prev === null || frames < prev;
            if (isBest) progress.best[levelIndex] = frames;
            if (levelIndex === progress.unlocked && progress.unlocked < LEVEL_COUNT - 1) progress.unlocked++;
            saveProgress();
            buildLevelGrid();
            const last = levelIndex === LEVEL_COUNT - 1;
            nextAction = last ? "retry" : "next";
            if (last) markComplete();
            showPopup(last ? "You cleared every level!" : "Level complete!", `${(frames / 60).toFixed(2)}s${isBest ? " — new best!" : ""}`, last ? "Play Again" : "Next Level");
        }
    }

    function frame(time: number): void {
        if (!running) return;
        if (pause.paused) {
            lastTime = 0;
            rafId = requestAnimationFrame(frame);
            return;
        }
        if (lastTime === 0) lastTime = time;
        accumulator += Math.min(time - lastTime, 100);
        lastTime = time;
        let n = 0;
        while (accumulator >= STEP_MS && n < 5 && running) {
            step();
            accumulator -= STEP_MS;
            n++;
        }
        camera.x += (player.x - 260 + player.vx * 10 - camera.x) * 0.1;
        render();
        if (running) rafId = requestAnimationFrame(frame);
    }

    // --- Rendering --------------------------------------------------------

    function render(): void {
        const sky = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
        sky.addColorStop(0, "#090620");
        sky.addColorStop(1, "#2a1d5e");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        // Parallax stars
        ctx.fillStyle = "rgba(242, 240, 251, 0.6)";
        for (let i = 0; i < 70; i++) {
            const sx = ((i * 137.5 - camera.x * 0.2) % CANVAS_W + CANVAS_W) % CANVAS_W;
            ctx.fillRect(sx, (i * 61) % 380, 1.5, 1.5);
        }
        // The void glow at the bottom
        const voidGlow = ctx.createLinearGradient(0, CANVAS_H - 60, 0, CANVAS_H);
        voidGlow.addColorStop(0, "rgba(244, 67, 110, 0)");
        voidGlow.addColorStop(1, "rgba(244, 67, 110, 0.35)");
        ctx.fillStyle = voidGlow;
        ctx.fillRect(0, CANVAS_H - 60, CANVAS_W, 60);

        ctx.save();
        ctx.translate(-camera.x, 0);

        // Start ledge + finish flag
        bubblyRect(ctx, level.start.x - 70, level.start.y + 14, 110, 14, { fill: CANVAS_COLORS.purpleDim, radius: 6, lineWidth: 2.5 });
        ctx.fillStyle = "#f2f0fb";
        ctx.fillRect(level.finishX - 2, 160, 4, 230);
        for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) {
            ctx.fillStyle = (r + c) % 2 === 0 ? "#f2f0fb" : "#0a0817";
            ctx.fillRect(level.finishX + 2 + c * 9, 160 + r * 9, 9, 9);
        }

        for (const b of level.blocks) {
            bubblyRect(ctx, b.x, b.y, b.w, b.h, { fill: diagonalGradient(ctx, b.x, b.y, b.w, b.h, CANVAS_COLORS.pink, "#9d174d"), radius: 6, lineWidth: 3 });
        }
        for (const pad of level.pads) {
            bubblyRect(ctx, pad.x, pad.y, pad.w, 12, { fill: diagonalGradient(ctx, pad.x, pad.y, pad.w, 12, CANVAS_COLORS.success, CANVAS_COLORS.cyan), radius: 6, lineWidth: 2.5 });
        }

        const target = player.hook === null ? targetHook(level, player) : null;
        level.hooks.forEach((h, i) => {
            const active = i === player.hook || i === target;
            if (active) {
                ctx.fillStyle = "rgba(251, 191, 36, 0.25)";
                ctx.beginPath();
                ctx.arc(h.x, h.y, 18, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.strokeStyle = active ? CANVAS_COLORS.warning : CANVAS_COLORS.purpleLight;
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.arc(h.x, h.y, 8, 0, Math.PI * 2);
            ctx.stroke();
        });

        if (player.hook !== null) {
            const h = level.hooks[player.hook];
            ctx.strokeStyle = "#f2f0fb";
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(h.x, h.y);
            ctx.lineTo(player.x, player.y);
            ctx.stroke();
        }

        drawRunner();
        ctx.restore();

        if (!started && running) {
            ctx.fillStyle = CANVAS_COLORS.warning;
            ctx.font = canvasFont(22, 700);
            ctx.textAlign = "center";
            ctx.fillText("Hold to grab the hook!", CANVAS_W / 2, 60);
            ctx.textAlign = "left";
        }
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(13, 700);
        ctx.fillText(`${(frames / 60).toFixed(1)}s`, 14, 24);
        const prog = Math.max(0, Math.min(1, (player.x - level.start.x) / (level.finishX - level.start.x)));
        bubblyRect(ctx, 70, 14, CANVAS_W - 90, 9, { fill: "rgba(10, 8, 23, 0.6)", radius: 4, lineWidth: 1.5 });
        if (prog > 0.01) bubblyRect(ctx, 70, 14, (CANVAS_W - 90) * prog, 9, { fill: CANVAS_COLORS.success, radius: 4, lineWidth: 1.5 });
    }

    // A little neon climber: round helmet, stick limbs. Arms reach up the
    // rope while hanging; tucks and spins while flying free.
    function drawRunner(): void {
        const { x, y } = player;
        ctx.save();
        ctx.translate(x, y);
        let reachAngle = -Math.PI / 2;
        if (player.hook !== null) {
            const h = level.hooks[player.hook];
            reachAngle = Math.atan2(h.y - y, h.x - x);
            ctx.rotate(reachAngle + Math.PI / 2);
        } else {
            ctx.rotate(player.spin);
        }
        ctx.strokeStyle = CANVAS_COLORS.cyan;
        ctx.lineWidth = 3.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        // body
        ctx.moveTo(0, -4); ctx.lineTo(0, 10);
        // arms
        if (player.hook !== null) { ctx.moveTo(0, -2); ctx.lineTo(-3, -16); ctx.moveTo(0, -2); ctx.lineTo(3, -16); }
        else { ctx.moveTo(0, 0); ctx.lineTo(-9, 4); ctx.moveTo(0, 0); ctx.lineTo(9, 4); }
        // legs
        const kick = player.hook !== null ? Math.sin(frames * 0.2) * 4 : 6;
        ctx.moveTo(0, 10); ctx.lineTo(-5 - kick * 0.3, 20);
        ctx.moveTo(0, 10); ctx.lineTo(5 + kick * 0.3, 20);
        ctx.stroke();
        bubblyCircle(ctx, 0, -10, 7, { fill: diagonalGradient(ctx, -7, -17, 14, 14, "#a5f3fc", CANVAS_COLORS.blue), lineWidth: 2 });
        ctx.restore();
    }

    // --- Input ------------------------------------------------------------

    function press(event?: Event): void {
        if (!running) return;
        event?.preventDefault();
        holding = true;
    }

    function release(): void {
        holding = false;
    }

    function onKey(event: KeyboardEvent, down: boolean): void {
        if (event.code !== "Space" && event.code !== "ArrowUp" && event.code !== "KeyW") return;
        if (!running) return;
        event.preventDefault();
        if (down) press();
        else release();
    }
    const onKeyDown = (e: KeyboardEvent): void => onKey(e, true);
    const onKeyUp = (e: KeyboardEvent): void => onKey(e, false);

    canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); press(e); });
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", release);
    actionBtn.addEventListener("click", start);

    buildLevelGrid();
    selectLevel(levelIndex);

    // Survive a reload: back into the level you were swinging through, paused.
    const saved = loadGame<{ level: number }>("grapple-swing");
    if (saved && Number.isInteger(saved.level) && saved.level >= 0 && saved.level <= Math.min(progress.unlocked, LEVEL_COUNT - 1)) {
        levelIndex = saved.level; level = buildLevel(levelIndex); nextAction = "start"; buildLevelGrid();
        start();
        pause.pause();
    }
    const keeper = autoSave("grapple-swing", () => (popupEl.classList.contains("hidden") ? { level: levelIndex } : null));

    return () => {
        keeper.stop();
        pause.destroy();
        stop();
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", release);
        destroyCanvas();
    };
}
