import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";
import { createTouchPad } from "../../shared/touch-pad";

// Simple moon runner. A little dinosaur astronaut runs across the moon:
// jump over moon rocks and low UFOs, duck under the middle ones. Grab star
// bits for bonus points. It keeps getting faster; one hit ends the run.

let W = 800; // flexible: a closer view on phones, a longer one on wide screens
const H = 300;
const GROUND = 246;
const STEP_MS = 1000 / 60;
const GRAVITY = 0.85;
const JUMP_V = 13.5;
const DUCK_FALL = 1.2; // ducking in the air drops you faster
const START_SPEED = 6;
const MAX_SPEED = 15;
const SPEED_GAIN = 0.0016;
const DINO_X = 90;
const DINO_W = 34;
const DINO_H = 44;
const DUCK_H = 26;
const HIGH_SCORE_KEY = "space-dino:best-score";

type ObKind = "rock" | "bigrock" | "rocks" | "ufo";
interface Obstacle { kind: ObKind; x: number; y: number; w: number; h: number }
interface Star { x: number; y: number; taken: boolean }

const TEMPLATE = `
<div class="page-shell">
    <h1>Space Dino</h1>
    <p id="hint">Space / ↑ / tap to jump · ↓ to duck</p>
    <p id="scoreLine">Score: 0</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready for launch?</p>
                <p id="highScore" class="high-score">Best: --</p>
                <button id="actionBtn" class="btn-danger">Run</button>
            </div>
        </div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render(), { min: 2.3, max: 3.4, keep: "h", onShape: (w) => { W = w; } });
    const wrap = $<HTMLDivElement>(shadow, ".canvas-wrap");
    const pause = createPause(shadow, wrap, { isActive: () => running });
    const scoreLineEl = $<HTMLParagraphElement>(shadow, "#scoreLine");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");

    let running = false;
    let speed = START_SPEED;
    let distance = 0;
    let bonus = 0;
    let frame = 0;
    let y = GROUND; // dino feet
    let vy = 0;
    let grounded = true;
    let duckHeld = false;
    let obstacles: Obstacle[] = [];
    let stars: Star[] = [];
    let puffs: { x: number; y: number; life: number }[] = [];
    let nextSpawn = 60;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    let bgOffset = 0;

    const skyStars = Array.from({ length: 90 }, () => ({ x: Math.random() * W, y: Math.random() * (GROUND - 20), s: Math.random() < 0.2 ? 2 : 1, z: 0.1 + Math.random() * 0.4 }));
    const craters = Array.from({ length: 8 }, (_, i) => ({ x: i * 120 + Math.random() * 60, r: 8 + Math.random() * 16 }));

    const score = (): number => Math.floor(distance / 10) + bonus;

    function showBest(): void {
        const best = getHighScore(HIGH_SCORE_KEY);
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
        highScoreEl.classList.remove("is-new-record");
    }

    function reset(): void {
        speed = START_SPEED;
        distance = 0;
        bonus = 0;
        frame = 0;
        y = GROUND;
        vy = 0;
        grounded = true;
        obstacles = [];
        stars = [];
        puffs = [];
        nextSpawn = 70;
    }

    function start(): void {
        reset();
        popupEl.classList.add("hidden");
        running = true;
        lastTime = 0;
        accumulator = 0;
        if (rafId === null) rafId = requestAnimationFrame(loop);
    }

    function gameOver(): void {
        running = false;
        playFail();
        const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, score(), "max");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);
        popupMessageEl.textContent = `Bonk! Score: ${score()}`;
        actionBtn.textContent = "Run Again";
        popupEl.classList.remove("hidden");
    }

    function jump(): void {
        if (!running || !grounded) return;
        vy = -JUMP_V;
        grounded = false;
        playPop();
    }

    // --- Spawning -------------------------------------------------------------

    function spawn(): void {
        const t = Math.min(1, (speed - START_SPEED) / (MAX_SPEED - START_SPEED));
        const r = Math.random();
        const x = W + 40;
        if (r < 0.32) obstacles.push({ kind: "rock", x, y: GROUND - 26, w: 24, h: 26 });
        else if (r < 0.52) obstacles.push({ kind: "bigrock", x, y: GROUND - 42, w: 30, h: 42 });
        else if (r < 0.66) obstacles.push({ kind: "rocks", x, y: GROUND - 28, w: 62, h: 28 });
        else if (t > 0.1 || Math.random() < 0.5) {
            // Saucers: low (jump it), middle (duck under it) or high (just keep running).
            const lane = Math.floor(Math.random() * 3);
            const yy = lane === 0 ? GROUND - 30 : lane === 1 ? GROUND - 52 : GROUND - 104;
            obstacles.push({ kind: "ufo", x, y: yy, w: 46, h: 20 });
        } else obstacles.push({ kind: "rock", x, y: GROUND - 26, w: 24, h: 26 });
        // Star bits float in the gaps.
        if (Math.random() < 0.5) {
            const sy = GROUND - 40 - Math.random() * 90;
            for (let i = 0; i < 3; i++) stars.push({ x: x + 120 + i * 26, y: sy - Math.sin(i * 1.2) * 12, taken: false });
        }
        // Gaps shrink (in time) as you speed up, but always leave room to land and jump again.
        const gapFrames = 72 - t * 26 + Math.random() * 46;
        nextSpawn = gapFrames;
    }

    // --- Simulation -----------------------------------------------------------

    function step(): void {
        frame++;
        speed = Math.min(MAX_SPEED, speed + SPEED_GAIN);
        distance += speed;
        bgOffset += speed;
        if (--nextSpawn <= 0) spawn();

        // Dino physics: floaty moon jumps
        const ducking = duckHeld && grounded;
        if (!grounded) {
            vy += GRAVITY + (duckHeld ? DUCK_FALL : 0);
            y += vy;
            if (y >= GROUND) { y = GROUND; vy = 0; grounded = true; }
        }
        const dh = ducking ? DUCK_H : DINO_H;
        const box = { x0: DINO_X + 6, x1: DINO_X + DINO_W - 6, y0: y - dh + 6, y1: y - 3 };

        for (const o of obstacles) {
            if (o.kind === "ufo") {
                o.x -= speed + 1.2;
                o.y += Math.sin(frame * 0.12 + o.x * 0.02) * 0.4;
            } else o.x -= speed;
            if (box.x1 > o.x + 3 && box.x0 < o.x + o.w - 3 && box.y1 > o.y + 3 && box.y0 < o.y + o.h - 3) {
                gameOver();
                return;
            }
        }
        obstacles = obstacles.filter((o) => o.x + o.w > -60);

        for (const s of stars) {
            s.x -= speed;
            if (!s.taken && Math.abs(s.x - (DINO_X + DINO_W / 2)) < 20 && s.y > box.y0 - 12 && s.y < box.y1 + 8) {
                s.taken = true;
                bonus += 10;
                playPop();
            }
        }
        stars = stars.filter((s) => s.x > -20 && !s.taken);
        for (const p of puffs) { p.x -= speed * 0.6; p.life--; }
        puffs = puffs.filter((p) => p.life > 0);
        if (frame % 4 === 0 && grounded && !ducking) puffs.push({ x: DINO_X + 4, y: GROUND - 2, life: 12 });

        const sc = score();
        if (sc > 0 && sc % 500 === 0 && frame % 6 === 0) playSuccess();
        if (frame % 6 === 0) scoreLineEl.textContent = `Score: ${sc}`;
    }

    function loop(time: number): void {
        rafId = requestAnimationFrame(loop);
        if (pause.paused) { lastTime = 0; return; }
        if (lastTime === 0) lastTime = time;
        accumulator += Math.min(time - lastTime, 100);
        lastTime = time;
        let n = 0;
        while (accumulator >= STEP_MS && n < 5 && running) {
            step();
            accumulator -= STEP_MS;
            n++;
        }
        if (!running) accumulator = 0;
        render();
    }

    // --- Rendering ------------------------------------------------------------

    function drawDino(ducking: boolean): void {
        const x = DINO_X, h = ducking ? DUCK_H : DINO_H;
        const top = y - h;
        const run = grounded && running ? Math.sin(frame * 0.4) : 0;
        ctx.save();
        // Legs
        ctx.fillStyle = "#15803d";
        if (grounded) {
            ctx.fillRect(x + 8, y - 8, 6, 8 + run * 2);
            ctx.fillRect(x + 20, y - 8, 6, 8 - run * 2);
        } else {
            ctx.fillRect(x + 8, y - 10, 6, 7);
            ctx.fillRect(x + 20, y - 8, 6, 6);
        }
        // Tail
        ctx.beginPath();
        ctx.moveTo(x + 4, top + h * 0.55);
        ctx.quadraticCurveTo(x - 14, top + h * 0.65 - run * 3, x - 18, top + h * 0.45);
        ctx.lineTo(x + 6, top + h * 0.75);
        ctx.fill();
        // Body in a white space suit with a backpack
        ctx.fillStyle = "#94a3b8";
        ctx.beginPath();
        ctx.roundRect(x - 2, top + h * 0.35, 9, h * 0.4, 3); // backpack
        ctx.fill();
        const suit = ctx.createLinearGradient(x, top, x + DINO_W, y);
        suit.addColorStop(0, "#f8fafc");
        suit.addColorStop(1, "#cbd5e1");
        ctx.fillStyle = suit;
        ctx.beginPath();
        ctx.roundRect(x + 4, top + h * 0.32, DINO_W - 8, h * 0.6, 8);
        ctx.fill();
        ctx.fillStyle = "#f97316";
        ctx.fillRect(x + 10, top + h * 0.5, 10, 4); // suit patch
        // Head (green dino face) inside a glass helmet
        const hx = x + DINO_W - 6, hy = top + (ducking ? h * 0.35 : h * 0.22);
        ctx.fillStyle = "#22c55e";
        ctx.beginPath();
        ctx.ellipse(hx, hy, 12, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(hx + 4, hy - 3, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(hx + 5, hy - 3, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(hx + 4, hy + 3, 7, 1.5); // smile
        ctx.strokeStyle = "rgba(186, 230, 253, 0.85)";
        ctx.lineWidth = 2;
        ctx.fillStyle = "rgba(186, 230, 253, 0.18)";
        ctx.beginPath();
        ctx.arc(hx, hy, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
        ctx.beginPath();
        ctx.arc(hx - 2, hy - 2, 10, Math.PI * 1.1, Math.PI * 1.45);
        ctx.stroke();
        ctx.restore();
    }

    function drawRock(x: number, yy: number, w: number, h: number, seed: number): void {
        const g = ctx.createLinearGradient(x, yy, x + w, yy + h);
        g.addColorStop(0, "#a8a29e");
        g.addColorStop(1, "#57534e");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x, yy + h);
        ctx.lineTo(x + w * 0.1, yy + h * 0.35);
        ctx.lineTo(x + w * (0.4 + (seed % 3) * 0.05), yy);
        ctx.lineTo(x + w * 0.8, yy + h * 0.25);
        ctx.lineTo(x + w, yy + h);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "rgba(0, 0, 0, 0.2)";
        ctx.beginPath();
        ctx.arc(x + w * 0.55, yy + h * 0.6, w * 0.12, 0, Math.PI * 2);
        ctx.fill();
    }

    function render(): void {
        // Sky colours drift as the score climbs
        const hue = (250 + Math.floor(score() / 400) * 35) % 360;
        const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
        sky.addColorStop(0, `hsl(${hue}, 55%, 7%)`);
        sky.addColorStop(1, `hsl(${(hue + 30) % 360}, 50%, 20%)`);
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);
        for (const s of skyStars) {
            const sx = ((s.x - bgOffset * s.z * 0.1) % W + W) % W;
            ctx.fillStyle = `rgba(255, 255, 255, ${0.4 + s.z})`;
            ctx.fillRect(sx, s.y, s.s, s.s);
        }
        // A big ringed planet drifting slowly by
        const px = W - 170 - ((bgOffset * 0.02) % (W + 300)), py = 70;
        const pg = ctx.createRadialGradient(px - 14, py - 14, 4, px, py, 40);
        pg.addColorStop(0, `hsl(${(hue + 160) % 360}, 70%, 70%)`);
        pg.addColorStop(1, `hsl(${(hue + 160) % 360}, 55%, 35%)`);
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(px, py, 38, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(px, py, 62, 12, -0.25, 0, Math.PI * 2);
        ctx.stroke();
        // Moon surface
        const ground = ctx.createLinearGradient(0, GROUND, 0, H);
        ground.addColorStop(0, "#d6d3d1");
        ground.addColorStop(1, "#78716c");
        ctx.fillStyle = ground;
        ctx.fillRect(0, GROUND, W, H - GROUND);
        ctx.fillStyle = "rgba(87, 83, 78, 0.45)";
        for (const c of craters) {
            const cx = ((c.x - bgOffset) % (W + 200) + W + 200) % (W + 200) - 100;
            ctx.beginPath();
            ctx.ellipse(cx, GROUND + 22 + (c.r % 3) * 6, c.r, c.r * 0.3, 0, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.fillStyle = "#f5f5f4";
        ctx.fillRect(0, GROUND, W, 2);

        for (const p of puffs) {
            ctx.fillStyle = `rgba(231, 229, 228, ${p.life / 24})`;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 3 + (22 - p.life) * 0.25, 0, Math.PI * 2);
            ctx.fill();
        }

        for (const s of stars) {
            ctx.save();
            ctx.translate(s.x, s.y);
            ctx.rotate(frame * 0.05);
            ctx.fillStyle = "#fde047";
            ctx.shadowColor = "#facc15";
            ctx.shadowBlur = 8;
            ctx.beginPath();
            for (let k = 0; k < 10; k++) {
                const r = k % 2 === 0 ? 7 : 3;
                const a = (k * Math.PI) / 5;
                ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
            }
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }

        for (const o of obstacles) {
            if (o.kind === "rock") drawRock(o.x, o.y, o.w, o.h, 1);
            else if (o.kind === "bigrock") drawRock(o.x, o.y, o.w, o.h, 2);
            else if (o.kind === "rocks") {
                drawRock(o.x, o.y + 8, 22, o.h - 8, 0);
                drawRock(o.x + 18, o.y, 26, o.h, 1);
                drawRock(o.x + 40, o.y + 10, 22, o.h - 10, 2);
            } else if (o.kind === "ufo") {
                // Saucer with a dome and blinking lights
                ctx.fillStyle = "rgba(167, 243, 208, 0.75)";
                ctx.beginPath();
                ctx.ellipse(o.x + o.w / 2, o.y + 6, 11, 9, 0, Math.PI, 0);
                ctx.fill();
                const g = ctx.createLinearGradient(0, o.y + 4, 0, o.y + o.h);
                g.addColorStop(0, "#c4b5fd");
                g.addColorStop(1, "#5b21b6");
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.ellipse(o.x + o.w / 2, o.y + 11, o.w / 2, 8, 0, 0, Math.PI * 2);
                ctx.fill();
                for (let k = 0; k < 4; k++) {
                    ctx.fillStyle = (frame / 6 + k) % 4 < 1 ? "#fde047" : "#f472b6";
                    ctx.beginPath();
                    ctx.arc(o.x + 8 + k * 10, o.y + 12, 2, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        }

        drawDino(duckHeld && grounded);

        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(16, 800);
        ctx.textAlign = "right";
        ctx.fillText(String(score()).padStart(5, "0"), W - 60, 28);
        const best = getHighScore(HIGH_SCORE_KEY);
        if (best !== null) {
            ctx.fillStyle = "rgba(242, 240, 251, 0.55)";
            ctx.font = canvasFont(12, 700);
            ctx.fillText(`HI ${String(best).padStart(5, "0")}`, W - 60, 46);
        }
        ctx.textAlign = "left";
    }

    // --- Input ----------------------------------------------------------------

    const onKeyDown = (e: KeyboardEvent): void => {
        if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
            e.preventDefault();
            if (!running && !popupEl.classList.contains("hidden")) return;
            if (!e.repeat) jump();
        } else if (e.code === "ArrowDown" || e.code === "KeyS") {
            e.preventDefault();
            duckHeld = true;
        }
    };
    const onKeyUp = (e: KeyboardEvent): void => {
        if (e.code === "ArrowDown" || e.code === "KeyS") duckHeld = false;
    };
    const onBlur = (): void => { duckHeld = false; };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    canvas.addEventListener("pointerdown", (e) => {
        if (!running) return;
        canvas.setPointerCapture(e.pointerId);
        jump();
    });
    const pad = createTouchPad(shadow, wrap, {
        right: {
            buttons: [
                { label: "▼", aria: "Duck", onDown: () => { duckHeld = true; }, onUp: () => { duckHeld = false; }, size: "small" },
                { label: "▲", aria: "Jump", onDown: () => jump() },
            ],
        },
    });

    actionBtn.addEventListener("click", start);
    showBest();
    render();
    rafId = requestAnimationFrame(loop);

    // Survive a reload: same distance, speed and bonus, with a clear stretch ahead, paused.
    interface Saved { speed: number; distance: number; bonus: number }
    const saved = loadGame<Saved>("space-dino");
    if (saved && saved.distance >= 0 && saved.speed > 0) {
        start();
        ({ speed, distance, bonus } = saved);
        pause.pause();
    }
    const keeper = autoSave<Saved>("space-dino", () => (running ? { speed, distance, bonus } : null));

    return () => {
        keeper.stop();
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        pause.destroy();
        pad.destroy();
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
