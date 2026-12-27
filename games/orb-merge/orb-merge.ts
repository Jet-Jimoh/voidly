import { $ } from "../../src/dom";
import {
    bubblyPath,
    bubblyRect,
    radialGradient,
    canvasFont,
    setupResponsiveCanvas,
    CANVAS_COLORS,
} from "../../shared/canvas-theme";
import { createPause } from "../../shared/pause";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playSuccess, playFail, playPop } from "../../shared/sound";

// Drop-and-merge physics: drop orbs into the jar; two orbs of the same kind
// that touch fuse into the next, bigger kind. Two of the biggest (Novas)
// burst for a bonus. Let the pile poke over the danger line for too long
// and it's game over.

export const CANVAS_W = 400;
export const CANVAS_H = 640;
export const JAR_LEFT = 30;
export const JAR_RIGHT = 370;
export const JAR_FLOOR = 610;
export const DANGER_Y = 135;
const DROP_Y = 75;

const GRAVITY = 0.32;
const SUBSTEPS = 4;
const ITERATIONS = 6;
// How much sliding speed two touching orbs lose per substep. Orbs are round and
// roll off each other, so this is tiny: more makes them cling to the side of a
// neighbour and creep down it instead of falling.
const FRICTION = 0.008;
// Bounciness: impacts faster than BOUNCE_MIN (px per substep) spring back by
// this fraction; slower, resting contacts stay dead so piles don't jitter.
const RESTITUTION = 0.55;
const WALL_RESTITUTION = 0.5;
const BOUNCE_MIN = 0.7;
const DAMPING = 0.999;
const MAX_SPEED = 18;
const DROP_COOLDOWN_FRAMES = 28;
const DANGER_GRACE_FRAMES = 70; // a fresh orb may pass the line on the way down
const DANGER_LIMIT_FRAMES = 120; // 2s above the line ends the game
const STEP_MS = 1000 / 60;
const HIGH_SCORE_KEY = "orb-merge:best-score";

interface Tier {
    name: string;
    r: number;
    light: string;
    dark: string;
}

export const TIERS: Tier[] = [
    { name: "Spark", r: 13, light: "#fef9c3", dark: "#facc15" },
    { name: "Ember", r: 18, light: "#fed7aa", dark: "#f97316" },
    { name: "Comet", r: 24, light: "#fbcfe8", dark: "#ec4899" },
    { name: "Moon", r: 30, light: "#ede9fe", dark: "#a78bfa" },
    { name: "Ice World", r: 37, light: "#cffafe", dark: "#06b6d4" },
    { name: "Nebula", r: 45, light: "#e9d5ff", dark: "#9333ea" },
    { name: "Ringed", r: 54, light: "#fef3c7", dark: "#d97706" },
    { name: "Ocean", r: 64, light: "#bfdbfe", dark: "#2563eb" },
    { name: "Gas Giant", r: 75, light: "#fecaca", dark: "#dc2626" },
    { name: "Star", r: 87, light: "#fffbeb", dark: "#f59e0b" },
    { name: "Nova", r: 100, light: "#f5f3ff", dark: "#6d28d9" },
];
const DROP_WEIGHTS = [30, 25, 20, 15, 10]; // only the five smallest are ever dropped

export interface Orb {
    id: number;
    tier: number;
    x: number;
    y: number;
    vx: number;
    vy: number;
    age: number; // frames since dropped / created
    merged?: boolean;
    px?: number; // previous position (physics internals)
    py?: number;
}

export interface World {
    orbs: Orb[];
    nextId: number;
    score: number;
    events: { kind: "merge" | "nova"; x: number; y: number; tier: number }[];
}

function mass(o: Orb): number {
    return TIERS[o.tier].r ** 2;
}

/**
 * One frame of physics + merging. Position-based (Verlet): velocity is
 * implied by the change in position each substep, and contacts are solved
 * by pushing positions apart over several passes — which keeps tall piles
 * stable instead of jittering. Exported so it can be tested headlessly.
 */
export function stepWorld(world: World): void {
    const g = GRAVITY / (SUBSTEPS * SUBSTEPS);
    const maxStep = MAX_SPEED / SUBSTEPS;
    for (const o of world.orbs) {
        if (o.px === undefined || o.py === undefined) {
            o.px = o.x - o.vx / SUBSTEPS;
            o.py = o.y - o.vy / SUBSTEPS;
        }
    }
    for (let s = 0; s < SUBSTEPS; s++) {
        for (const o of world.orbs) {
            let ux = (o.x - o.px!) * DAMPING;
            let uy = (o.y - o.py!) * DAMPING;
            const sp = Math.hypot(ux, uy);
            if (sp > maxStep) { ux = (ux / sp) * maxStep; uy = (uy / sp) * maxStep; }
            o.px = o.x;
            o.py = o.y;
            o.x += ux;
            o.y += uy + g;
        }
        for (let it = 0; it < ITERATIONS; it++) {
            const orbs = world.orbs;
            for (let i = 0; i < orbs.length; i++) {
                const a = orbs[i];
                if (a.merged) continue;
                const ra = TIERS[a.tier].r;
                for (let j = i + 1; j < orbs.length; j++) {
                    const b = orbs[j];
                    if (b.merged) continue;
                    const rb = TIERS[b.tier].r;
                    const dx = b.x - a.x, dy = b.y - a.y;
                    const minD = ra + rb;
                    const d2 = dx * dx + dy * dy;
                    if (d2 >= minD * minD) continue;
                    if (a.tier === b.tier) {
                        merge(world, a, b);
                        continue;
                    }
                    const d = Math.sqrt(d2) || 0.01;
                    const nx = dx / d, ny = dy / d;
                    const overlap = minD - d;
                    const ma = mass(a), mb = mass(b);
                    const fa = mb / (ma + mb), fb = ma / (ma + mb);
                    // Bounce off each other on a real impact (first pass only).
                    if (it === 0) {
                        const vn = ((b.x - b.px!) - (a.x - a.px!)) * nx + ((b.y - b.py!) - (a.y - a.py!)) * ny;
                        if (vn < -BOUNCE_MIN) {
                            const k = -vn * RESTITUTION;
                            a.px! += nx * k * fa;
                            a.py! += ny * k * fa;
                            b.px! -= nx * k * fb;
                            b.py! -= ny * k * fb;
                        }
                    }
                    a.x -= nx * overlap * fa;
                    a.y -= ny * overlap * fa;
                    b.x += nx * overlap * fb;
                    b.y += ny * overlap * fb;
                    // Contact friction: bleed off some sliding motion along the contact
                    // (once per substep, or it adds up and orbs stick together).
                    if (it > 0) continue;
                    const tx = -ny, ty = nx;
                    const slide = ((b.x - b.px!) - (a.x - a.px!)) * tx + ((b.y - b.py!) - (a.y - a.py!)) * ty;
                    const f = slide * FRICTION;
                    a.px! -= tx * f * fa;
                    a.py! -= ty * f * fa;
                    b.px! += tx * f * fb;
                    b.py! += ty * f * fb;
                }
            }
            for (const o of orbs) if (!o.merged) keepInJar(o);
        }
        if (world.orbs.some((o) => o.merged)) world.orbs = orbsAfterMerges(world);
        for (const o of world.orbs) keepInJar(o);
    }
    for (const o of world.orbs) {
        o.vx = (o.x - o.px!) * SUBSTEPS;
        o.vy = (o.y - o.py!) * SUBSTEPS;
        o.age++;
    }
}

function keepInJar(o: Orb): void {
    const r = TIERS[o.tier].r;
    // Walls and floor bounce a moving orb back; a slow or resting one just
    // stops, so piles stay put.
    const vx = o.x - o.px!, vy = o.y - o.py!;
    if (o.x - r < JAR_LEFT) {
        o.x = JAR_LEFT + r;
        o.px = vx < -BOUNCE_MIN ? o.x + vx * WALL_RESTITUTION : o.x;
    }
    if (o.x + r > JAR_RIGHT) {
        o.x = JAR_RIGHT - r;
        o.px = vx > BOUNCE_MIN ? o.x + vx * WALL_RESTITUTION : o.x;
    }
    if (o.y + r > JAR_FLOOR) {
        o.y = JAR_FLOOR - r;
        o.py = vy > BOUNCE_MIN ? o.y + vy * WALL_RESTITUTION : o.y;
        // Floor friction
        o.px = o.x - (o.x - o.px!) * 0.96;
    }
}

// --- Squish (looks only; the physics stays with plain circles) -------------
// Each orb is drawn a touch bigger than it is, and flattened wherever it
// presses on a neighbour or the jar, so touching orbs share a flat side. On
// top of that an impact squashes it along the hit and it wobbles back.

const PUFF = 1.05; // drawn size against real size
const SQUASH_MAX = 0.13;
const WOBBLE_SPRING = 0.16;
const WOBBLE_DAMPING = 0.84;

interface Wobble { e: number; f: number; ve: number; vf: number; pop: number; vpop: number; vx: number; vy: number }
export type Wobbles = Map<number, Wobble>;

/** Move every orb's wobble on a frame, kicked by how suddenly it changed speed. */
export function stepWobbles(orbs: Orb[], wobbles: Wobbles): void {
    const alive = new Set<number>();
    for (const o of orbs) {
        alive.add(o.id);
        let w = wobbles.get(o.id);
        if (!w) {
            // A merged orb swells into place; a dropped one starts calm.
            w = { e: 0, f: 0, ve: 0, vf: 0, pop: o.y > DROP_Y + 20 ? -0.16 : 0, vpop: 0, vx: o.vx, vy: o.vy };
            wobbles.set(o.id, w);
        }
        const dx = o.vx - w.vx, dy = o.vy - w.vy - GRAVITY;
        const hit = Math.hypot(dx, dy);
        if (hit > 1) {
            const k = Math.min(hit, 10) * 0.011, a = 2 * Math.atan2(dy, dx);
            w.ve -= k * Math.cos(a);
            w.vf -= k * Math.sin(a);
        }
        w.vx = o.vx;
        w.vy = o.vy;
        w.ve = (w.ve - w.e * WOBBLE_SPRING) * WOBBLE_DAMPING;
        w.vf = (w.vf - w.f * WOBBLE_SPRING) * WOBBLE_DAMPING;
        w.vpop = (w.vpop - w.pop * WOBBLE_SPRING) * WOBBLE_DAMPING;
        w.e += w.ve;
        w.f += w.vf;
        w.pop += w.vpop;
        const size = Math.hypot(w.e, w.f);
        if (size > SQUASH_MAX) { w.e *= SQUASH_MAX / size; w.f *= SQUASH_MAX / size; }
    }
    for (const id of wobbles.keys()) if (!alive.has(id)) wobbles.delete(id);
}

/** The outline of an orb as distances from its middle, evenly spaced round it. */
export function orbShape(o: Orb, orbs: Orb[], w: Wobble | undefined): number[] {
    const r = TIERS[o.tier].r, R = r * PUFF;
    // Flat sides: direction to the contact and how far away it is.
    const flats: [number, number, number][] = [];
    for (const b of orbs) {
        if (b === o) continue;
        const rb = TIERS[b.tier].r, dx = b.x - o.x, dy = b.y - o.y;
        const d = Math.hypot(dx, dy);
        if (d < 0.01 || d >= (r + rb) * PUFF) continue;
        flats.push([dx / d, dy / d, Math.max(r * 0.8, (d * r) / (r + rb))]);
    }
    if (o.x - R < JAR_LEFT) flats.push([-1, 0, o.x - JAR_LEFT]);
    if (o.x + R > JAR_RIGHT) flats.push([1, 0, JAR_RIGHT - o.x]);
    if (o.y + R > JAR_FLOOR) flats.push([0, 1, JAR_FLOOR - o.y]);
    const n = r < 25 ? 28 : 44;
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, cx = Math.cos(a), cy = Math.sin(a);
        let d = R;
        if (w) d *= 1 + w.pop + w.e * Math.cos(2 * a) + w.f * Math.sin(2 * a);
        for (const [nx, ny, at] of flats) {
            const along = cx * nx + cy * ny;
            if (along > 0.2 && d * along > at) d = at / along;
        }
        out.push(d);
    }
    return out;
}

const pendingSpawns = new WeakMap<World, Orb[]>();

function merge(world: World, a: Orb, b: Orb): void {
    a.merged = true;
    b.merged = true;
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    if (a.tier === TIERS.length - 1) {
        // Two Novas: both burst for a big bonus.
        world.score += 500;
        world.events.push({ kind: "nova", x, y, tier: a.tier });
        return;
    }
    const tier = a.tier + 1;
    world.score += ((tier + 1) * (tier + 2)) / 2;
    world.events.push({ kind: "merge", x, y, tier });
    const list = pendingSpawns.get(world) ?? [];
    list.push({ id: world.nextId++, tier, x, y, vx: (a.vx + b.vx) / 2, vy: 0, age: 0, px: x - ((a.x - a.px!) + (b.x - b.px!)) / 2, py: y - ((a.y - a.py!) + (b.y - b.py!)) / 2 + 0.3 });
    pendingSpawns.set(world, list);
}

function orbsAfterMerges(world: World): Orb[] {
    const spawns = pendingSpawns.get(world) ?? [];
    pendingSpawns.delete(world);
    return [...world.orbs.filter((o) => !o.merged), ...spawns];
}

export function randomDropTier(): number {
    const total = DROP_WEIGHTS.reduce((a, b) => a + b, 0);
    let roll = Math.random() * total;
    for (let i = 0; i < DROP_WEIGHTS.length; i++) {
        roll -= DROP_WEIGHTS[i];
        if (roll <= 0) return i;
    }
    return 0;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Orb Merge</h1>
    <p id="hint">Move and tap (or ←/→ and Space) to drop. Matching orbs merge into bigger ones.</p>
    <p id="scoreLine">Score: 0</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready?</p>
                <p id="highScore" class="high-score">Best: --</p>
                <button id="actionBtn" class="btn-danger">Start</button>
            </div>
        </div>
    </div>
    <p id="chain"></p>
    <div class="controls-row">
        <button id="restartBtn" class="btn-danger">New Game</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render());
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => running });
    const scoreLineEl = $<HTMLParagraphElement>(shadow, "#scoreLine");
    const chainEl = $<HTMLParagraphElement>(shadow, "#chain");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const restartBtn = $<HTMLButtonElement>(shadow, "#restartBtn");

    let world: World = { orbs: [], nextId: 1, score: 0, events: [] };
    let current = randomDropTier();
    let next = randomDropTier();
    let dropX = CANVAS_W / 2;
    let cooldown = 0;
    let dangerFrames = 0;
    let running = false;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    let frameCount = 0;
    let bursts: { x: number; y: number; r: number; t: number; color: string }[] = [];
    let biggest = 0;
    const wobbles: Wobbles = new Map();
    const keys = { left: false, right: false };

    chainEl.textContent = TIERS.map((t) => t.name).join(" → ");

    function clampDropX(x: number): number {
        const r = TIERS[current].r;
        return Math.max(JAR_LEFT + r, Math.min(JAR_RIGHT - r, x));
    }

    function newGame(): void {
        world = { orbs: [], nextId: 1, score: 0, events: [] };
        current = randomDropTier();
        next = randomDropTier();
        dropX = CANVAS_W / 2;
        cooldown = 0;
        dangerFrames = 0;
        bursts = [];
        wobbles.clear();
        biggest = 0;
        scoreLineEl.textContent = "Score: 0";
        popupEl.classList.add("hidden");
        highScoreEl.classList.remove("is-new-record");
        running = true;
        lastTime = 0;
        accumulator = 0;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(frame);
    }

    function drop(): void {
        if (!running || cooldown > 0) return;
        world.orbs.push({ id: world.nextId++, tier: current, x: clampDropX(dropX), y: DROP_Y, vx: 0, vy: 0, age: 0 });
        current = next;
        next = randomDropTier();
        cooldown = DROP_COOLDOWN_FRAMES;
        dropX = clampDropX(dropX);
        playPop();
    }

    function endGame(): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
        const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, world.score, "max");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);
        popupMessageEl.textContent = `Jar overflowed! Score: ${world.score} · Biggest: ${TIERS[biggest].name}`;
        actionBtn.textContent = "Play Again";
        popupEl.classList.remove("hidden");
        playFail();
        render();
    }

    function step(): void {
        frameCount++;
        if (cooldown > 0) cooldown--;
        if (keys.left) dropX = clampDropX(dropX - 4);
        if (keys.right) dropX = clampDropX(dropX + 4);

        stepWorld(world);
        stepWobbles(world.orbs, wobbles);

        for (const e of world.events) {
            biggest = Math.max(biggest, e.tier);
            bursts.push({ x: e.x, y: e.y, r: TIERS[e.tier].r, t: 0, color: TIERS[e.tier].light });
            if (e.kind === "nova" || e.tier >= 7) playSuccess();
            else playPop();
        }
        world.events = [];
        bursts.forEach((b) => b.t++);
        bursts = bursts.filter((b) => b.t < 24);
        scoreLineEl.textContent = `Score: ${world.score}`;

        const over = world.orbs.some((o) => o.age > DANGER_GRACE_FRAMES && o.y - TIERS[o.tier].r < DANGER_Y && Math.abs(o.vy) < 2.5);
        dangerFrames = over ? dangerFrames + 1 : 0;
        if (dangerFrames > DANGER_LIMIT_FRAMES) endGame();
    }

    function frame(time: number): void {
        if (!running) return;
        if (pause.paused) { lastTime = 0; rafId = requestAnimationFrame(frame); return; }
        if (lastTime === 0) lastTime = time;
        accumulator += Math.min(time - lastTime, 100);
        lastTime = time;
        let steps = 0;
        while (accumulator >= STEP_MS && steps < 5 && running) {
            step();
            accumulator -= STEP_MS;
            steps++;
        }
        render();
        if (running) rafId = requestAnimationFrame(frame);
    }

    // --- Rendering --------------------------------------------------------

    function tracePath(x: number, y: number, shape: number[], inset = 0): void {
        const n = shape.length;
        const at = (i: number): [number, number] => {
            const k = (i + n) % n, a = (k / n) * Math.PI * 2, d = shape[k] - inset;
            return [x + Math.cos(a) * d, y + Math.sin(a) * d];
        };
        // Curves through the midpoints keep the outline soft.
        ctx.beginPath();
        let [px, py] = at(0);
        const [lx, ly] = at(-1);
        ctx.moveTo((px + lx) / 2, (py + ly) / 2);
        for (let i = 1; i <= n; i++) {
            const [qx, qy] = at(i);
            ctx.quadraticCurveTo(px, py, (px + qx) / 2, (py + qy) / 2);
            [px, py] = [qx, qy];
        }
        ctx.closePath();
    }

    function drawOrb(x: number, y: number, tier: number, alpha = 1, shape: number[] = new Array<number>(36).fill(TIERS[tier].r)): void {
        const t = TIERS[tier];
        ctx.globalAlpha = alpha;
        if (tier === 9 || tier === 10) {
            const glow = ctx.createRadialGradient(x, y, t.r * 0.6, x, y, t.r * 1.35);
            glow.addColorStop(0, tier === 9 ? "rgba(250, 204, 21, 0.35)" : "rgba(139, 92, 246, 0.4)");
            glow.addColorStop(1, "rgba(0, 0, 0, 0)");
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(x, y, t.r * 1.35, 0, Math.PI * 2);
            ctx.fill();
        }
        tracePath(x, y, shape);
        bubblyPath(ctx, { fill: radialGradient(ctx, x - t.r * 0.35, y - t.r * 0.35, t.r * 1.5, t.light, t.dark), lineWidth: Math.max(2, t.r * 0.08) });
        // Per-kind detail so tiers are easy to tell apart.
        ctx.save();
        tracePath(x, y, shape, 1);
        ctx.clip();
        if (tier === 3) { // moon craters
            ctx.fillStyle = "rgba(76, 29, 149, 0.25)";
            for (const [dx, dy, rr] of [[-0.3, -0.2, 0.22], [0.3, 0.25, 0.16], [0.05, 0.45, 0.1]]) {
                ctx.beginPath();
                ctx.arc(x + dx * t.r, y + dy * t.r, rr * t.r, 0, Math.PI * 2);
                ctx.fill();
            }
        } else if (tier === 7 || tier === 8) { // bands
            ctx.fillStyle = tier === 7 ? "rgba(16, 185, 129, 0.45)" : "rgba(254, 215, 170, 0.45)";
            for (let k = -2; k <= 2; k++) ctx.fillRect(x - t.r, y + k * t.r * 0.32 - t.r * 0.06, t.r * 2, t.r * 0.12 + (tier === 8 ? t.r * 0.06 : 0));
        } else if (tier === 5) { // nebula swirl
            ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
            ctx.lineWidth = t.r * 0.12;
            ctx.beginPath();
            ctx.arc(x, y, t.r * 0.5, 0.3, Math.PI * 1.4);
            ctx.stroke();
        } else if (tier === 10) { // dark core
            ctx.fillStyle = "rgba(10, 8, 23, 0.55)";
            ctx.beginPath();
            ctx.arc(x, y, t.r * 0.4, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
        if (tier === 6) { // ring
            ctx.strokeStyle = "rgba(254, 243, 199, 0.85)";
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.ellipse(x, y, t.r * 1.3, t.r * 0.32, -0.3, 0, Math.PI * 2);
            ctx.stroke();
        }
        // Little face so it feels alive.
        const eye = Math.max(1.6, t.r * 0.09);
        ctx.fillStyle = "rgba(10, 8, 23, 0.75)";
        ctx.beginPath();
        ctx.arc(x - t.r * 0.28, y - t.r * 0.05, eye, 0, Math.PI * 2);
        ctx.arc(x + t.r * 0.28, y - t.r * 0.05, eye, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
    }

    function render(): void {
        const bg = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
        bg.addColorStop(0, "#0a0720");
        bg.addColorStop(1, "#1d1645");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        // Jar
        ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
        ctx.fillRect(JAR_LEFT, DANGER_Y - 40, JAR_RIGHT - JAR_LEFT, JAR_FLOOR - DANGER_Y + 40);
        bubblyRect(ctx, JAR_LEFT - 10, DANGER_Y - 40, 10, JAR_FLOOR - DANGER_Y + 50, { fill: CANVAS_COLORS.purpleDim, radius: 4, lineWidth: 2.5 });
        bubblyRect(ctx, JAR_RIGHT, DANGER_Y - 40, 10, JAR_FLOOR - DANGER_Y + 50, { fill: CANVAS_COLORS.purpleDim, radius: 4, lineWidth: 2.5 });
        bubblyRect(ctx, JAR_LEFT - 10, JAR_FLOOR, JAR_RIGHT - JAR_LEFT + 20, 12, { fill: CANVAS_COLORS.purpleDim, radius: 4, lineWidth: 2.5 });

        // Danger line (pulses red when something is over it)
        const warn = dangerFrames > 0;
        ctx.setLineDash([8, 8]);
        ctx.strokeStyle = warn ? `rgba(244, 67, 110, ${0.5 + 0.5 * Math.sin(frameCount * 0.3)})` : "rgba(244, 67, 110, 0.4)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(JAR_LEFT, DANGER_Y);
        ctx.lineTo(JAR_RIGHT, DANGER_Y);
        ctx.stroke();
        ctx.setLineDash([]);

        for (const o of world.orbs) drawOrb(o.x, o.y, o.tier, 1, orbShape(o, world.orbs, wobbles.get(o.id)));

        for (const b of bursts) {
            ctx.strokeStyle = b.color;
            ctx.globalAlpha = 1 - b.t / 24;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(b.x, b.y, b.r + b.t * 2, 0, Math.PI * 2);
            ctx.stroke();
            ctx.globalAlpha = 1;
        }

        // Dropper: guide line + the orb waiting to drop
        if (running) {
            const x = clampDropX(dropX);
            ctx.strokeStyle = "rgba(242, 240, 251, 0.15)";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x, DROP_Y);
            ctx.lineTo(x, JAR_FLOOR);
            ctx.stroke();
            drawOrb(x, DROP_Y, current, cooldown > 0 ? 0.45 : 1);
        }

        // Next preview
        ctx.fillStyle = "rgba(242, 240, 251, 0.7)";
        ctx.font = canvasFont(12, 700);
        ctx.textAlign = "right";
        ctx.fillText("NEXT", CANVAS_W - 12, 22);
        ctx.textAlign = "left";
        const nr = TIERS[next].r;
        const scale = Math.min(1, 16 / nr);
        ctx.save();
        ctx.translate(CANVAS_W - 30, 46);
        ctx.scale(scale, scale);
        drawOrb(0, 0, next);
        ctx.restore();
    }

    // --- Input ------------------------------------------------------------

    function toLogicalX(event: PointerEvent): number {
        const rect = canvas.getBoundingClientRect();
        return ((event.clientX - rect.left) / rect.width) * CANVAS_W;
    }

    function onPointerMove(event: PointerEvent): void {
        if (!running) return;
        dropX = clampDropX(toLogicalX(event));
    }

    function onPointerDown(event: PointerEvent): void {
        if (!running) return;
        dropX = clampDropX(toLogicalX(event));
    }

    function onPointerUp(event: PointerEvent): void {
        if (!running) return;
        dropX = clampDropX(toLogicalX(event));
        drop();
    }

    function onKey(event: KeyboardEvent, down: boolean): void {
        if (!running) return;
        if (event.code === "ArrowLeft" || event.code === "KeyA") keys.left = down;
        else if (event.code === "ArrowRight" || event.code === "KeyD") keys.right = down;
        else if ((event.code === "Space" || event.code === "ArrowDown" || event.code === "KeyS") && down && !event.repeat) drop();
        else return;
        event.preventDefault();
    }
    const onKeyDown = (e: KeyboardEvent): void => onKey(e, true);
    const onKeyUp = (e: KeyboardEvent): void => onKey(e, false);
    const onBlur = (): void => { keys.left = keys.right = false; };

    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointerup", onPointerUp);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    actionBtn.addEventListener("click", newGame);
    restartBtn.addEventListener("click", newGame);

    const best = getHighScore(HIGH_SCORE_KEY);
    highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
    render();

    // Survive a reload: the same jar of orbs, paused.
    interface Saved { world: World; current: number; next: number; biggest: number }
    const saved = loadGame<Saved>("orb-merge");
    if (saved && saved.world && Array.isArray(saved.world.orbs)) {
        newGame();
        world = { ...saved.world, events: [] };
        ({ current, next, biggest } = saved);
        scoreLineEl.textContent = `Score: ${world.score}`;
        pause.pause();
    }
    const keeper = autoSave<Saved>("orb-merge", () => (running ? { world: { ...world, events: [] }, current, next, biggest } : null));

    return () => {
        keeper.stop();
        pause.destroy();
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
