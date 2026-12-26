import { $ } from "../../src/dom";
import {
    bubblyRect,
    bubblyCircle,
    diagonalGradient,
    radialGradient,
    setupResponsiveCanvas,
    CANVAS_COLORS,
} from "../../shared/canvas-theme";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playPop, playFail, playSuccess } from "../../shared/sound";
import { createUpgradeShop, showWalletIn, loadProgress, levelOf, addCoins, type UpgradeDef } from "../../shared/upgrades";
import { createTouchPad } from "../../shared/touch-pad";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";

// Side-scrolling endless runner: the world scrolls left, faster and faster.
// Jump (with one mid-air double jump) over blocks, spikes and pits, hop
// across floating sky bridges, slide under laser gates and hover drones,
// grab coins. One hit or one fall ends the run.

let CANVAS_W = 800; // flexible: a closer view on phones, a longer one on wide screens
const CANVAS_H = 400;
const GROUND_Y = 330;

const PLAYER_X = 140;
const PLAYER_W = 34;
const PLAYER_H = 50;
const SLIDE_H = 26;
const GRAVITY = 0.8;
const JUMP_V = 13.5;
const DOUBLE_JUMP_V = 11.5;
const COYOTE_FRAMES = 6; // can still jump this long after running off an edge
const JUMP_BUFFER_FRAMES = 7; // a jump pressed just before landing still counts
const HIT_INSET = 5; // hitboxes are a little forgiving
const STEP_UP_FORGIVENESS = 12; // clip a block's top edge by this much and you land on it

const START_SPEED = 6;
const MAX_SPEED = 14;
const SPEED_GAIN = 0.0022; // per frame

const GATE_GAP = 36; // clearance under a laser gate — fits a slide, not a stand
const COIN_R = 9;
const STEP_MS = 1000 / 60;
const HIGH_SCORE_KEY = "endless-runner:best-score";
const GAME_ID = "endless-runner";

// Coins you grab are banked at the end of each run and spent here.
const UPGRADES: UpgradeDef[] = [
    { id: "shield", name: "Shield", maxLevel: 6, baseCost: 25, growth: 1.6, describe: (l) => (l ? `${l} shield${l > 1 ? "s" : ""} per run (each saves one crash or fall)` : "No shield") },
    { id: "spring", name: "Spring Shoes", maxLevel: 6, baseCost: 20, growth: 1.5, describe: (l) => `Jump height +${l * 6}%` },
    { id: "value", name: "Coin Value", maxLevel: 6, baseCost: 30, growth: 1.6, describe: (l) => `Each coin banks ${1 + l}` },
    { id: "jump", name: "Triple Jump", maxLevel: 1, baseCost: 60, describe: (l) => (l ? "Two mid-air jumps" : "One mid-air jump") },
];

type ObstacleKind = "block" | "gate" | "platform" | "spikes" | "drone";

interface Obstacle {
    kind: ObstacleKind;
    x: number;
    w: number;
    h: number; // block/spike height, platform thickness
    /** Platform: top edge. */
    y?: number;
    /** Drone: bob phase. */
    phase?: number;
}

const SPIKE_H = 16;
const PLATFORM_T = 14;
const DRONE_R = 15;
/** A drone's centre bobs between 120 and 50 px above the ground: sliding always clears it. */
function droneY(o: Obstacle, frame: number): number {
    return GROUND_Y - 85 + Math.sin(frame * 0.05 + (o.phase ?? 0)) * 35;
}

interface Pit {
    x: number;
    w: number;
}

interface Coin {
    x: number;
    y: number;
    taken: boolean;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Void Runner</h1>
    <p id="hint">Space / ↑ / tap to jump (twice for a double jump) — ↓ to slide under gates and drones</p>
    <p id="scoreLine">Score: 0</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready?</p>
                <p id="highScore" class="high-score">Best: --</p>
                <p id="walletLine" class="wallet-line"></p>
                <div class="popup-buttons">
                    <button id="actionBtn" class="btn-danger">Start</button>
                    <button id="shopBtn">🛒 Upgrades</button>
                </div>
            </div>
        </div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render(), { min: 1.75, max: 2.8, keep: "h", onShape: (w) => { CANVAS_W = w; } });
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => running });
    const scoreLineEl = $<HTMLParagraphElement>(shadow, "#scoreLine");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const walletLineEl = $<HTMLParagraphElement>(shadow, "#walletLine");
    const shop = createUpgradeShop(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { game: GAME_ID, title: "Runner Upgrades", upgrades: UPGRADES, finishWhenMaxed: true, onBuy: () => showWallet() });

    let running = false;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;

    let speed = START_SPEED;
    let distance = 0;
    let coins = 0;
    let frameCount = 0;

    // Player (y = feet position)
    let py = GROUND_Y;
    let vy = 0;
    let grounded = true;
    let airJumps = 1; // mid-air jumps left
    let maxAirJumps = 1;
    let shields = 0;
    let shieldFlash = 0;
    let jumpMul = 1;
    let coinValue = 1;
    let coyote = 0;
    let jumpBuffer = 0;
    let slideHeld = false;
    let dead = false;

    let obstacles: Obstacle[] = [];
    let pits: Pit[] = [];
    let coinList: Coin[] = [];
    let nextFeatureX = 0; // world-space x (relative to the screen's left edge) where the next feature may start
    let stars: { x: number; y: number; s: number }[] = [];
    let skyline: { x: number; w: number; h: number }[] = [];
    let skylineOffset = 0;
    let starOffset = 0;

    function rand(min: number, max: number): number {
        return min + Math.random() * (max - min);
    }

    function playerHeight(): number {
        return slideHeld && grounded ? SLIDE_H : PLAYER_H;
    }

    function initScenery(): void {
        stars = Array.from({ length: 60 }, () => ({ x: rand(0, CANVAS_W), y: rand(0, GROUND_Y - 120), s: rand(0.6, 1.8) }));
        skyline = [];
        let x = 0;
        while (x < CANVAS_W * 2) {
            const w = rand(40, 90);
            skyline.push({ x, w, h: rand(40, 130) });
            x += w + rand(4, 18);
        }
    }

    function resetRun(): void {
        speed = START_SPEED;
        distance = 0;
        coins = 0;
        frameCount = 0;
        py = GROUND_Y;
        vy = 0;
        grounded = true;
        const prog = loadProgress(GAME_ID);
        maxAirJumps = 1 + levelOf(prog, "jump");
        airJumps = maxAirJumps;
        shields = levelOf(prog, "shield");
        shieldFlash = 0;
        jumpMul = 1 + levelOf(prog, "spring") * 0.06;
        coinValue = 1 + levelOf(prog, "value");
        coyote = 0;
        jumpBuffer = 0;
        slideHeld = false;
        dead = false;
        obstacles = [];
        pits = [];
        coinList = [];
        nextFeatureX = CANVAS_W + 200; // a short clear run-up
        scoreLineEl.textContent = "Score: 0";
    }

    function score(): number {
        return Math.floor(distance / 10) + coins * 10;
    }

    // --- Level generation -------------------------------------------------

    // Places features ahead of the screen. Gaps between features grow with
    // speed so there's always roughly the same reaction time.
    function generate(): void {
        while (nextFeatureX < CANVAS_W + 400) {
            // Gaps are speed × frames, i.e. time between features: roomy
            // (~0.7–1.25 s) at the start, tightening (~0.55–0.9 s) as the
            // run approaches top speed.
            const t = (speed - START_SPEED) / (MAX_SPEED - START_SPEED);
            const minGap = speed * (42 - 9 * t);
            const maxGap = speed * (75 - 21 * t);
            const roll = Math.random();
            let featureEnd: number;

            if (roll < 0.26) {
                const w = rand(26, 46);
                const h = rand(30, 58);
                obstacles.push({ kind: "block", x: nextFeatureX, w, h });
                addCoinArc(nextFeatureX + w / 2, GROUND_Y - h - 50);
                featureEnd = nextFeatureX + w;
            } else if (roll < 0.42) {
                const w = rand(26, 40);
                obstacles.push({ kind: "gate", x: nextFeatureX, w, h: 0 });
                // Coins low along the slide line reward sliding through.
                for (let i = -1; i <= 1; i++) coinList.push({ x: nextFeatureX + w / 2 + i * 26, y: GROUND_Y - 14, taken: false });
                featureEnd = nextFeatureX + w;
            } else if (roll < 0.57) {
                // Single-jump airtime ≈ 2 * JUMP_V / GRAVITY frames; keep pits
                // comfortably inside what one jump clears at this speed.
                const airtime = (2 * JUMP_V) / GRAVITY;
                const w = rand(70, Math.max(80, Math.min(220, airtime * speed * 0.55)));
                pits.push({ x: nextFeatureX, w });
                addCoinArc(nextFeatureX + w / 2, GROUND_Y - 90);
                featureEnd = nextFeatureX + w;
            } else if (roll < 0.67) {
                // Spike strip: low, but you can't land on it.
                const w = rand(50, 95);
                obstacles.push({ kind: "spikes", x: nextFeatureX, w, h: SPIKE_H });
                addCoinArc(nextFeatureX + w / 2, GROUND_Y - 80);
                featureEnd = nextFeatureX + w;
            } else if (roll < 0.78) {
                // Hover drone bobbing up and down: slide under it, or time a jump over it.
                const w = DRONE_R * 2;
                obstacles.push({ kind: "drone", x: nextFeatureX, w, h: w, phase: Math.random() * Math.PI * 2 });
                for (let i = -1; i <= 1; i++) coinList.push({ x: nextFeatureX + w / 2 + i * 26, y: GROUND_Y - 14, taken: false });
                featureEnd = nextFeatureX + w;
            } else if (roll < 0.9) {
                // Sky bridge: a long pit with floating platforms to hop across.
                const pw = rand(320, 480);
                pits.push({ x: nextFeatureX, w: pw });
                const n = Math.max(2, Math.round(pw / 170));
                const slot = (pw - 60) / n;
                for (let i = 0; i < n; i++) {
                    const w = Math.min(slot - 40, rand(85, 115));
                    const px = nextFeatureX + 30 + i * slot + (slot - w) / 2;
                    const top = GROUND_Y - rand(50, 95);
                    obstacles.push({ kind: "platform", x: px, w, h: PLATFORM_T, y: top });
                    if (Math.random() < 0.6) for (let k = 0; k < 3; k++) coinList.push({ x: px + w / 2 + (k - 1) * 24, y: top - 26, taken: false });
                }
                featureEnd = nextFeatureX + pw;
            } else {
                // Two blocks close together: jump, land, jump (or double jump).
                const w1 = rand(26, 36);
                const gap = speed * rand(20, 26);
                obstacles.push({ kind: "block", x: nextFeatureX, w: w1, h: rand(30, 44) });
                obstacles.push({ kind: "block", x: nextFeatureX + w1 + gap, w: w1, h: rand(30, 44) });
                featureEnd = nextFeatureX + w1 * 2 + gap;
            }

            // Occasional coin run on the flat before the next feature.
            const gapAfter = rand(minGap, maxGap);
            if (Math.random() < 0.35) {
                const n = 4;
                for (let i = 0; i < n; i++) {
                    coinList.push({ x: featureEnd + gapAfter * 0.25 + i * 24, y: GROUND_Y - 24, taken: false });
                }
            }
            nextFeatureX = featureEnd + gapAfter;
        }
    }

    function addCoinArc(cx: number, topY: number): void {
        for (let i = -2; i <= 2; i++) {
            coinList.push({ x: cx + i * 22, y: topY + Math.abs(i) * 10, taken: false });
        }
    }

    function overPit(): boolean {
        // Supported if at least 8px of the feet are over solid ground.
        const left = PLAYER_X - PLAYER_W / 2 + 8;
        const right = PLAYER_X + PLAYER_W / 2 - 8;
        return pits.some((p) => left >= p.x && right <= p.x + p.w);
    }

    // --- Simulation -------------------------------------------------------

    function tryJump(): void {
        if (grounded || coyote > 0) {
            vy = -JUMP_V * jumpMul;
            grounded = false;
            coyote = 0;
            jumpBuffer = 0;
            playPop();
        } else if (airJumps > 0) {
            vy = -DOUBLE_JUMP_V * jumpMul;
            airJumps--;
            jumpBuffer = 0;
            playPop();
        }
    }

    function step(): void {
        frameCount++;
        speed = Math.min(MAX_SPEED, speed + SPEED_GAIN);
        distance += speed;

        // Scroll the world.
        for (const o of obstacles) o.x -= speed;
        for (const p of pits) p.x -= speed;
        for (const c of coinList) c.x -= speed;
        nextFeatureX -= speed;
        obstacles = obstacles.filter((o) => o.x + o.w > -50);
        pits = pits.filter((p) => p.x + p.w > -50);
        coinList = coinList.filter((c) => c.x > -50 && !c.taken);
        generate();
        skylineOffset = (skylineOffset + speed * 0.25) % (CANVAS_W * 2);
        starOffset = (starOffset + speed * 0.06) % CANVAS_W;

        // Buffered jump fires as soon as it's allowed.
        if (jumpBuffer > 0) {
            jumpBuffer--;
            if (grounded || coyote > 0) tryJump();
        }

        // Physics
        const wasGrounded = grounded;
        vy += GRAVITY;
        py += vy;
        grounded = false;
        if (py >= GROUND_Y && !overPit() && py - vy <= GROUND_Y + 1) {
            py = GROUND_Y;
            vy = 0;
            grounded = true;
            airJumps = maxAirJumps;
        }
        if (wasGrounded && !grounded && vy >= 0) coyote = COYOTE_FRAMES;
        else if (coyote > 0) coyote--;

        if (shieldFlash > 0) shieldFlash--;
        if (py > CANVAS_H + 60) {
            if (useShield()) {
                // The shield bounces you back up out of the pit.
                py = GROUND_Y + 20;
                vy = -17;
                airJumps = maxAirJumps;
            } else {
                die("You fell!");
                return;
            }
        }

        // Collisions
        const h = playerHeight();
        const left = PLAYER_X - PLAYER_W / 2 + HIT_INSET;
        const right = PLAYER_X + PLAYER_W / 2 - HIT_INSET;
        const top = py - h + HIT_INSET;
        const bottom = py - 2;
        for (const o of obstacles) {
            if (right < o.x || left > o.x + o.w) continue;
            if (o.kind === "platform") {
                const pTop = o.y!, pBottom = o.y! + o.h;
                // Land on top...
                if (vy >= 0 && py >= pTop && (py - vy <= pTop + 2 || py - pTop <= STEP_UP_FORGIVENESS)) {
                    py = pTop;
                    vy = 0;
                    grounded = true;
                    airJumps = maxAirJumps;
                    continue;
                }
                // ...or bonk your head on the underside (harmless).
                const headY = py - h;
                if (vy < 0 && headY < pBottom && headY - vy >= pBottom - 1) {
                    py = pBottom + h;
                    vy = 1;
                }
                continue;
            }
            if (o.kind === "spikes") {
                if (bottom > GROUND_Y - o.h + 4) {
                    if (useShield()) { o.x = -9999; continue; }
                    die("Spiked! Jump the spike strips.");
                    return;
                }
                continue;
            }
            if (o.kind === "drone") {
                const dy = droneY(o, frameCount);
                if (bottom > dy - DRONE_R + 3 && top < dy + DRONE_R - 3) {
                    if (useShield()) { o.x = -9999; continue; }
                    die("Hit a drone — slide under it!");
                    return;
                }
                continue;
            }
            if (o.kind === "block") {
                const oTop = GROUND_Y - o.h;
                // Landing on top of a block is allowed (it's a platform) —
                // including clipping its top edge by a few px on the way down.
                if (vy >= 0 && py >= oTop && (py - vy <= oTop + 2 || py - oTop <= STEP_UP_FORGIVENESS)) {
                    py = oTop;
                    vy = 0;
                    grounded = true;
                    airJumps = maxAirJumps;
                    continue;
                }
                if (bottom > oTop && top < GROUND_Y) {
                    if (useShield()) { o.x = -9999; continue; }
                    die("Crashed into a block!");
                    return;
                }
            } else {
                // Laser gate: solid from the top of the screen down to GATE_GAP above the ground.
                if (top < GROUND_Y - GATE_GAP) {
                    if (useShield()) { o.x = -9999; continue; }
                    die("Zapped by a gate — slide under!");
                    return;
                }
            }
        }

        for (const c of coinList) {
            if (c.taken) continue;
            const cx = Math.max(left, Math.min(c.x, right));
            const cy = Math.max(top, Math.min(c.y, bottom));
            if (Math.hypot(c.x - cx, c.y - cy) < COIN_R) {
                c.taken = true;
                coins++;
                playPop();
            }
        }

        if (frameCount % 6 === 0) scoreLineEl.textContent = `Score: ${score()}`;
    }

    /** Spends a shield instead of dying, if there's one left. */
    function useShield(): boolean {
        if (shields <= 0) return false;
        shields--;
        shieldFlash = 40;
        playSuccess();
        return true;
    }

    function showWallet(): void {
        showWalletIn(walletLineEl, GAME_ID);
    }

    function die(message: string): void {
        dead = true;
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
        const final = score();
        scoreLineEl.textContent = `Score: ${final}`;
        const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, final, "max");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);
        render();
        const earned = coins * coinValue;
        addCoins(GAME_ID, earned);
        showWallet();
        popupMessageEl.textContent = `${message} Score: ${final} · +${earned} coins`;
        actionBtn.textContent = "Run Again";
        popupEl.classList.remove("hidden");
        playFail();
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
        let steps = 0;
        while (accumulator >= STEP_MS && steps < 5 && running) {
            step();
            accumulator -= STEP_MS;
            steps++;
        }
        render();
        if (running) rafId = requestAnimationFrame(frame);
    }

    function begin(): void {
        resetRun();
        popupEl.classList.add("hidden");
        highScoreEl.classList.remove("is-new-record");
        running = true;
        lastTime = 0;
        accumulator = 0;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(frame);
    }

    // --- Rendering --------------------------------------------------------

    function render(): void {
        const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
        sky.addColorStop(0, "#07051a");
        sky.addColorStop(1, "#241a55");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        ctx.fillStyle = "rgba(242, 240, 251, 0.75)";
        for (const s of stars) {
            const x = (s.x - starOffset + CANVAS_W) % CANVAS_W;
            ctx.fillRect(x, s.y, s.s, s.s);
        }

        // Parallax skyline
        ctx.fillStyle = "#1a1440";
        for (const b of skyline) {
            const x = ((b.x - skylineOffset) % (CANVAS_W * 2) + CANVAS_W * 2) % (CANVAS_W * 2) - 100;
            ctx.fillRect(x, GROUND_Y - b.h, b.w, b.h);
        }

        // Ground with pits cut out
        const groundFill = diagonalGradient(ctx, 0, GROUND_Y, CANVAS_W, CANVAS_H - GROUND_Y, CANVAS_COLORS.purpleDim, "#2a1f63");
        let x = -10;
        const sorted = [...pits].sort((a, b) => a.x - b.x);
        for (const p of sorted) {
            if (p.x > x) bubblyRect(ctx, x, GROUND_Y, p.x - x, CANVAS_H - GROUND_Y + 10, { fill: groundFill, radius: 6, lineWidth: 3 });
            x = Math.max(x, p.x + p.w);
        }
        if (x < CANVAS_W + 10) bubblyRect(ctx, x, GROUND_Y, CANVAS_W + 20 - x, CANVAS_H - GROUND_Y + 10, { fill: groundFill, radius: 6, lineWidth: 3 });
        // Neon edge line
        ctx.fillStyle = "rgba(34, 211, 238, 0.5)";
        x = -10;
        for (const p of sorted) {
            if (p.x > x) ctx.fillRect(x, GROUND_Y, p.x - x, 2);
            x = Math.max(x, p.x + p.w);
        }
        if (x < CANVAS_W) ctx.fillRect(x, GROUND_Y, CANVAS_W - x, 2);

        for (const o of obstacles) {
            if (o.kind === "platform") {
                const top = o.y!;
                // Thruster glow underneath, then the slab.
                const glow = ctx.createRadialGradient(o.x + o.w / 2, top + o.h + 4, 2, o.x + o.w / 2, top + o.h + 4, o.w * 0.5);
                glow.addColorStop(0, "rgba(34, 211, 238, 0.45)");
                glow.addColorStop(1, "rgba(34, 211, 238, 0)");
                ctx.fillStyle = glow;
                ctx.fillRect(o.x - 10, top + o.h - 4, o.w + 20, 40);
                bubblyRect(ctx, o.x, top, o.w, o.h, {
                    fill: diagonalGradient(ctx, o.x, top, o.w, o.h, "#67e8f9", "#0e7490"),
                    radius: 6,
                    lineWidth: 3,
                });
                ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
                ctx.fillRect(o.x + 6, top + 3, o.w - 12, 2);
                continue;
            }
            if (o.kind === "spikes") {
                const n = Math.max(3, Math.round(o.w / 14));
                const sw = o.w / n;
                ctx.fillStyle = "#3b2f6e";
                ctx.fillRect(o.x, GROUND_Y - 4, o.w, 4);
                for (let i = 0; i < n; i++) {
                    const sx = o.x + i * sw;
                    const g = ctx.createLinearGradient(0, GROUND_Y - o.h, 0, GROUND_Y);
                    g.addColorStop(0, "#f1f5f9");
                    g.addColorStop(1, "#64748b");
                    ctx.fillStyle = g;
                    ctx.beginPath();
                    ctx.moveTo(sx, GROUND_Y);
                    ctx.lineTo(sx + sw / 2, GROUND_Y - o.h);
                    ctx.lineTo(sx + sw, GROUND_Y);
                    ctx.closePath();
                    ctx.fill();
                    ctx.strokeStyle = "rgba(8, 6, 20, 0.6)";
                    ctx.lineWidth = 1.5;
                    ctx.stroke();
                }
                continue;
            }
            if (o.kind === "drone") {
                const cx = o.x + o.w / 2, cy = droneY(o, frameCount);
                // Rotors
                ctx.strokeStyle = "rgba(226, 232, 240, 0.8)";
                ctx.lineWidth = 2;
                const spin = Math.cos(frameCount * 0.9) * 13;
                for (const rx of [-12, 12]) {
                    ctx.beginPath();
                    ctx.moveTo(cx + rx - spin, cy - DRONE_R - 5);
                    ctx.lineTo(cx + rx + spin, cy - DRONE_R - 5);
                    ctx.stroke();
                    ctx.fillStyle = "#334155";
                    ctx.fillRect(cx + rx - 1.5, cy - DRONE_R - 5, 3, 7);
                }
                bubblyCircle(ctx, cx, cy, DRONE_R, { fill: radialGradient(ctx, cx - 5, cy - 5, DRONE_R * 1.5, "#94a3b8", "#1e293b"), lineWidth: 2.5 });
                // Red scanner eye
                ctx.fillStyle = Math.floor(frameCount / 10) % 2 ? "#f43f5e" : "#fb7185";
                ctx.shadowColor = "#f43f5e";
                ctx.shadowBlur = 10;
                ctx.beginPath();
                ctx.arc(cx - 4, cy, 4.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.shadowBlur = 0;
                continue;
            }
            if (o.kind === "block") {
                bubblyRect(ctx, o.x, GROUND_Y - o.h, o.w, o.h, {
                    fill: diagonalGradient(ctx, o.x, GROUND_Y - o.h, o.w, o.h, CANVAS_COLORS.pink, "#a3256a"),
                    radius: 7,
                    lineWidth: 3,
                });
            } else {
                // Laser gate: two posts hanging from above with a glowing beam field.
                const bottomY = GROUND_Y - GATE_GAP;
                ctx.fillStyle = "rgba(244, 67, 110, 0.25)";
                ctx.fillRect(o.x, 0, o.w, bottomY);
                ctx.fillStyle = CANVAS_COLORS.danger;
                for (let y = 10; y < bottomY; y += 14) ctx.fillRect(o.x, y, o.w, 3);
                bubblyRect(ctx, o.x - 3, bottomY - 10, o.w + 6, 12, { fill: CANVAS_COLORS.danger, radius: 5, lineWidth: 2.5 });
            }
        }

        for (const c of coinList) {
            if (c.taken) continue;
            bubblyCircle(ctx, c.x, c.y, COIN_R, { fill: radialGradient(ctx, c.x - 3, c.y - 3, COIN_R * 1.4, "#fde68a", CANVAS_COLORS.warning), lineWidth: 2 });
        }

        drawPlayer();
        if (shields > 0 || shieldFlash > 0) {
            const ph = playerHeight();
            ctx.strokeStyle = shieldFlash > 0 && Math.floor(shieldFlash / 4) % 2 === 0 ? "#ffffff" : "rgba(34, 211, 238, 0.7)";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.ellipse(PLAYER_X, py - ph / 2, PLAYER_W * 0.95, ph * 0.75, 0, 0, Math.PI * 2);
            ctx.stroke();
        }
        if (running && shields > 0) {
            ctx.fillStyle = CANVAS_COLORS.cyan;
            ctx.font = "700 14px Fredoka, sans-serif";
            ctx.fillText(`Shields: ${shields}`, 14, 24);
        }
    }

    function drawPlayer(): void {
        const h = playerHeight();
        const top = py - h;
        const bodyFill = diagonalGradient(ctx, PLAYER_X - PLAYER_W / 2, top, PLAYER_W, h, CANVAS_COLORS.cyan, CANVAS_COLORS.blue);
        // Legs (animated while running)
        if (grounded && h === PLAYER_H && !dead) {
            const phase = Math.sin(frameCount * 0.45);
            ctx.strokeStyle = "#0a0817";
            ctx.lineWidth = 5;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(PLAYER_X - 6, py - 12);
            ctx.lineTo(PLAYER_X - 6 + phase * 8, py);
            ctx.moveTo(PLAYER_X + 6, py - 12);
            ctx.lineTo(PLAYER_X + 6 - phase * 8, py);
            ctx.stroke();
        }
        const bodyH = h === PLAYER_H && grounded ? h - 10 : h;
        bubblyRect(ctx, PLAYER_X - PLAYER_W / 2, top, PLAYER_W, bodyH, { fill: bodyFill, radius: 12, lineWidth: 3 });
        // Visor
        bubblyRect(ctx, PLAYER_X - 2, top + 8, PLAYER_W / 2, 10, { fill: "#f2f0fb", radius: 5, lineWidth: 2 });
        ctx.fillStyle = "#0a0817";
        ctx.fillRect(PLAYER_X + 8, top + 11, 4, 4);
    }

    // --- Input ------------------------------------------------------------

    function pressJump(): void {
        if (!running) return;
        if (grounded || coyote > 0 || airJumps > 0) tryJump();
        else jumpBuffer = JUMP_BUFFER_FRAMES;
    }

    function onKeyDown(event: KeyboardEvent): void {
        if (event.code === "Space" || event.code === "ArrowUp" || event.code === "KeyW") {
            if (running) event.preventDefault();
            if (!event.repeat) pressJump();
        } else if (event.code === "ArrowDown" || event.code === "KeyS") {
            if (running) event.preventDefault();
            slideHeld = true;
        }
    }

    function onKeyUp(event: KeyboardEvent): void {
        if (event.code === "ArrowDown" || event.code === "KeyS") slideHeld = false;
    }

    function onCanvasPointer(event: PointerEvent): void {
        event.preventDefault();
        pressJump();
    }

    const onBlur = (): void => { slideHeld = false; };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    canvas.addEventListener("pointerdown", onCanvasPointer);
    // Touch: stick down to slide (up also jumps), big button to jump.
    let stickJumpArmed = true;
    const pad = createTouchPad(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), {
        left: {
            stick: {
                axes: "y",
                onMove: (_x, y) => {
                    slideHeld = y > 0.4;
                    if (y < -0.5) {
                        if (stickJumpArmed) pressJump();
                        stickJumpArmed = false;
                    } else stickJumpArmed = true;
                },
            },
        },
        right: { buttons: [{ label: "▲", aria: "Jump", onDown: () => pressJump() }] },
    });
    actionBtn.addEventListener("click", () => { shop.close(); begin(); });
    $<HTMLButtonElement>(shadow, "#shopBtn").addEventListener("click", () => shop.open());

    initScenery();
    resetRun();
    const best = getHighScore(HIGH_SCORE_KEY);
    highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
    showWallet();
    render();

    // Survive a reload: same distance, speed and coins, with a fresh clear run-up, paused.
    interface Saved { speed: number; distance: number; coins: number; shields: number }
    const saved = loadGame<Saved>("endless-runner");
    if (saved && saved.distance >= 0 && saved.speed > 0) {
        begin();
        ({ speed, distance, coins, shields } = saved);
        pause.pause();
    }
    const keeper = autoSave<Saved>("endless-runner", () => (running && !dead ? { speed, distance, coins, shields } : null));

    return () => {
        keeper.stop();
        pause.destroy();
        pad.destroy();
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
