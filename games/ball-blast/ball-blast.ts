import { $ } from "../../src/dom";
import {
    canvasFont,
    setupResponsiveCanvas,
    CANVAS_COLORS,
} from "../../shared/canvas-theme";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playPop, playFail, playSuccess } from "../../shared/sound";
import { createUpgradeShop, showWalletIn, loadProgress, levelOf, addCoins, type UpgradeDef } from "../../shared/upgrades";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";

const HIGH_SCORE_KEY = "ball-blast:best-score";
const GAME_ID = "ball-blast";
const COIN_R = 7;
const COIN_DROP_CHANCE = 0.5; // when a small ball is destroyed

const UPGRADES: UpgradeDef[] = [
    { id: "rate", name: "Fire Rate", maxLevel: 10, baseCost: 12, growth: 1.45, describe: (l) => `${Math.round(1000 / (180 * (1 - l * 0.075)))} shots/sec` },
    { id: "damage", name: "Damage", maxLevel: 9, baseCost: 25, growth: 1.55, describe: (l) => `${1 + l} damage per shot` },
    { id: "barrels", name: "Extra Barrels", maxLevel: 2, baseCost: 50, growth: 2.4, describe: (l) => ["1 barrel", "2 barrels", "3 barrels"][l] },
    { id: "shield", name: "Shield", maxLevel: 4, baseCost: 40, growth: 1.9, describe: (l) => (l ? `Survive ${l} hit${l > 1 ? "s" : ""} per run` : "No shield") },
    { id: "value", name: "Coin Value", maxLevel: 6, baseCost: 20, growth: 1.6, describe: (l) => `Each coin worth ${1 + l}` },
];

const CANVAS_W = 720; // wide arena: room to dodge, more balls in play
const CANVAS_H = 600;

const CANNON_R = 26;
const CANNON_Y = CANVAS_H - CANNON_R - 6;
const BARREL_W = 14;
const BARREL_H = 22;
// Logical px per frame the cannon slides while an arrow key is held.
const CANNON_KEY_SPEED = 8;

const GRAVITY = 0.10;
const BULLET_SPEED = 9;
const BULLET_R = 4;
const FIRE_INTERVAL_MS = 180;

// New balls spawn at 1-2 HP; every HP_RAMP_SECONDS the floor creeps up by 1,
// capped at BALL_MAX_HP so the game stays beatable at higher HP but never
// caps out entirely.
const BALL_START_HP = 1;
const BALL_MAX_HP = 20;
const HP_RAMP_SECONDS = 4;

// Fixed spawn mix: mostly small/medium balls, with big balls staying rare.
const TIER_SPAWN_WEIGHTS: Record<BallTier, number> = { small: 0.55, medium: 0.35, big: 0.1 };

type BallTier = "big" | "medium" | "small";

const TIER_RADIUS: Record<BallTier, number> = { big: 34, medium: 23, small: 14 };
// Upward velocity a ball pops back up to when it bounces off the floor —
// gravity pulls it back down each frame, so this just sets how high it bounces.
const TIER_BOUNCE_VY: Record<BallTier, number> = { big: -7, medium: -6.5, small: -6 };
const TIER_COLOR: Record<BallTier, { base: string; light: string }> = {
    big: { base: CANVAS_COLORS.purple, light: CANVAS_COLORS.purpleLight },
    medium: { base: CANVAS_COLORS.pink, light: "#f9a8d4" },
    small: { base: "#0e9ab0", light: CANVAS_COLORS.cyan },
};

interface Ball {
    x: number;
    y: number;
    vx: number;
    vy: number;
    r: number;
    tier: BallTier;
    hp: number;
    maxHp: number;
    hit?: boolean;
}

interface Coin {
    x: number;
    y: number;
    vx: number;
    vy: number;
    life: number; // frames until it fades
}

interface Bullet {
    x: number;
    y: number;
    hit?: boolean;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Ball Blast</h1>
    <p>Drag or ←/→ to move · the cannon fires on its own · don't let a ball hit you.</p>
    <p id="scoreLine">Score: 0</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready?</p>
                <p id="highScore" class="high-score">Best: --</p>
                <p id="walletLine" class="wallet-line"></p>
                <button id="actionBtn" class="btn-danger">Start</button>
            </div>
        </div>
    </div>
    <div class="controls-row">
        <button id="quitBtn" class="btn-danger hidden">Quit</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render());
    let pausedAt = 0;
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => running, onPause: () => { pausedAt = Date.now(); }, onResume: () => { const d = Date.now() - pausedAt; startTime += d; lastFireTime += d; nextSpawnAt += d; } });
    const scoreLineEl = $<HTMLParagraphElement>(shadow, "#scoreLine");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const quitBtn = $<HTMLButtonElement>(shadow, "#quitBtn");
    const walletLineEl = $<HTMLParagraphElement>(shadow, "#walletLine");
    const shopBtn = document.createElement("button");
    shopBtn.id = "shopBtn";
    shopBtn.textContent = "🛒 Upgrades";
    const btnRow = document.createElement("div");
    btnRow.className = "popup-buttons";
    actionBtn.replaceWith(btnRow);
    btnRow.append(actionBtn, shopBtn);
    const shop = createUpgradeShop(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { game: GAME_ID, title: "Cannon Upgrades", upgrades: UPGRADES, finishWhenMaxed: true, onBuy: () => showWallet() });

    let coins: Coin[] = [];
    let coinsThisRun = 0;
    let fireInterval = FIRE_INTERVAL_MS;
    let damage = 1;
    let barrels = 1;
    let shields = 0;
    let invuln = 0;
    let coinValue = 1;

    let cannonX = CANVAS_W / 2;
    let balls: Ball[] = [];
    let bullets: Bullet[] = [];
    let score = 0;
    let running = false;
    let rafId: number | null = null;
    let startTime = 0;
    let lastFireTime = 0;
    let nextSpawnAt = 0;
    const keysPressed = { left: false, right: false };

    function clamp(value: number, min: number, max: number): number {
        return Math.min(Math.max(value, min), max);
    }

    function showPopup(message: string, buttonLabel: string): void {
        popupMessageEl.textContent = message;
        actionBtn.textContent = buttonLabel;
        popupEl.classList.remove("hidden");
        quitBtn.classList.add("hidden");
    }

    function hidePopup(): void {
        popupEl.classList.add("hidden");
        quitBtn.classList.remove("hidden");
    }

    function showHighScoreOnLoad(): void {
        const best = getHighScore(HIGH_SCORE_KEY);
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
    }

    function pickSpawnTier(): BallTier {
        const roll = Math.random();
        if (roll < TIER_SPAWN_WEIGHTS.small) return "small";
        if (roll < TIER_SPAWN_WEIGHTS.small + TIER_SPAWN_WEIGHTS.medium) return "medium";
        return "big";
    }

    function spawnBall(elapsedSec: number): Ball {
        const tier = pickSpawnTier();
        const r = TIER_RADIUS[tier];
        const ramped = BALL_START_HP + Math.floor(elapsedSec / HP_RAMP_SECONDS) + (Math.random() < 0.5 ? 0 : 1);
        const bigHp = clamp(ramped, BALL_START_HP, BALL_MAX_HP);
        const hp = tier === "big" ? bigHp : tier === "medium" ? Math.max(1, Math.round(bigHp / 2)) : Math.max(1, Math.round(bigHp / 4));
        return {
            x: r + Math.random() * (CANVAS_W - r * 2),
            y: -r,
            vx: (Math.random() - 0.5) * 2.4,
            vy: 0,
            r,
            tier,
            hp,
            maxHp: hp,
        };
    }

    function showWallet(): void {
        showWalletIn(walletLineEl, GAME_ID);
    }

    function popBall(ball: Ball, output: Ball[]): void {
        if (ball.tier === "small") {
            score += 15;
            if (Math.random() < COIN_DROP_CHANCE) coins.push({ x: ball.x, y: ball.y, vx: (Math.random() - 0.5) * 2, vy: -2.5, life: 360 });
            playPop();
            return;
        }
        const nextTier: BallTier = ball.tier === "big" ? "medium" : "small";
        const childHp = Math.max(1, Math.round(ball.maxHp / 2));
        for (let i = 0; i < 2; i++) {
            output.push({
                x: ball.x,
                y: ball.y,
                vx: (i === 0 ? -1 : 1) * (1.3 + Math.random()),
                vy: -3 - Math.random() * 2,
                r: TIER_RADIUS[nextTier],
                tier: nextTier,
                hp: childHp,
                maxHp: childHp,
            });
        }
        score += 8;
        playPop();
    }

    function update(): void {
        const now = Date.now();
        const elapsedSec = (now - startTime) / 1000;

        const keyDir = (keysPressed.right ? 1 : 0) - (keysPressed.left ? 1 : 0);
        if (keyDir !== 0) {
            cannonX = clamp(cannonX + keyDir * CANNON_KEY_SPEED, CANNON_R, CANVAS_W - CANNON_R);
        }

        if (now - lastFireTime >= fireInterval) {
            lastFireTime = now;
            const offsets = barrels === 1 ? [0] : barrels === 2 ? [-7, 7] : [-11, 0, 11];
            for (const o of offsets) bullets.push({ x: cannonX + o, y: CANNON_Y - CANNON_R });
        }

        if (now >= nextSpawnAt) {
            balls.push(spawnBall(elapsedSec));
            const interval = Math.max(700, 1700 - elapsedSec * 12);
            nextSpawnAt = now + interval;
        }

        for (const bullet of bullets) bullet.y -= BULLET_SPEED;
        bullets = bullets.filter((b) => !b.hit && b.y + BULLET_R > 0);

        for (const ball of balls) {
            ball.vy += GRAVITY;
            ball.x += ball.vx;
            ball.y += ball.vy;
            if (ball.x - ball.r < 0) { ball.x = ball.r; ball.vx = Math.abs(ball.vx); }
            if (ball.x + ball.r > CANVAS_W) { ball.x = CANVAS_W - ball.r; ball.vx = -Math.abs(ball.vx); }
            if (ball.y + ball.r > CANVAS_H) {
                ball.y = CANVAS_H - ball.r;
                ball.vy = TIER_BOUNCE_VY[ball.tier];
            }
        }

        for (const bullet of bullets) {
            if (bullet.hit) continue;
            for (const ball of balls) {
                if (ball.hit) continue;
                if (Math.hypot(bullet.x - ball.x, bullet.y - ball.y) < ball.r + BULLET_R) {
                    bullet.hit = true;
                    const dealt = Math.min(damage, ball.hp);
                    ball.hp -= damage;
                    score += dealt;
                    if (ball.hp <= 0) ball.hit = true;
                    break;
                }
            }
        }
        bullets = bullets.filter((b) => !b.hit);

        const spawnedChildren: Ball[] = [];
        const survivors: Ball[] = [];
        for (const ball of balls) {
            if (ball.hit) popBall(ball, spawnedChildren);
            else survivors.push(ball);
        }
        balls = survivors.concat(spawnedChildren);

        if (invuln > 0) invuln--;
        for (const ball of balls) {
            if (Math.hypot(ball.x - cannonX, ball.y - CANNON_Y) < ball.r + CANNON_R) {
                if (invuln > 0) continue;
                if (shields > 0) {
                    // The shield smashes this ball and buys a moment of safety.
                    shields--;
                    invuln = 90;
                    ball.hit = true;
                    playSuccess();
                    continue;
                }
                endGame();
                return;
            }
        }
        balls = balls.filter((b) => !b.hit);

        // Coins pop out of the ball, then fly to the cannon by themselves.
        for (const c of coins) {
            c.life--;
            if (c.life > 345) {
                c.vy += GRAVITY * 1.5;
                c.x += c.vx;
                c.y += c.vy;
                continue;
            }
            const dx = cannonX - c.x, dy = CANNON_Y - c.y;
            const d = Math.hypot(dx, dy);
            const speed = 7 + d * 0.05;
            if (d < speed + CANNON_R * 0.5) {
                c.life = 0;
                coinsThisRun += coinValue;
                playPop();
            } else {
                c.x += (dx / d) * speed;
                c.y += (dy / d) * speed;
                c.life = Math.max(c.life, 2);
            }
        }
        coins = coins.filter((c) => c.life > 0);

        scoreLineEl.textContent = `Score: ${score}  ·  ${coinsThisRun} coins${shields ? `  ·  🛡 ${shields}` : ""}`;
    }

    // --- Rendering: dusk arena, glossy balls, wheeled cannon ------------------

    const GROUND = CANNON_Y + CANNON_R + 2;
    const ridges = [0, 1].map((layer) => Array.from({ length: 13 }, (_, i) => ({ x: (i / 12) * CANVAS_W, h: (layer ? 70 : 130) + Math.sin(i * 1.7 + layer * 2) * (layer ? 25 : 40) })));
    let wheelAngle = 0;
    let lastCannonX = cannonX;

    function drawBackdrop(): void {
        const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
        sky.addColorStop(0, "#0f0c29");
        sky.addColorStop(0.55, "#302b63");
        sky.addColorStop(1, "#b0517d");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        // Low sun
        const sun = ctx.createRadialGradient(CANVAS_W * 0.72, GROUND - 90, 4, CANVAS_W * 0.72, GROUND - 90, 120);
        sun.addColorStop(0, "rgba(253, 186, 116, 0.9)");
        sun.addColorStop(0.3, "rgba(251, 113, 133, 0.35)");
        sun.addColorStop(1, "rgba(251, 113, 133, 0)");
        ctx.fillStyle = sun;
        ctx.fillRect(0, 0, CANVAS_W, GROUND);
        // Mountain ridges
        ridges.forEach((ridge, layer) => {
            ctx.fillStyle = layer ? "#2a1b4a" : "#3b2560";
            ctx.beginPath();
            ctx.moveTo(0, GROUND);
            for (const pt of ridge) ctx.lineTo(pt.x, GROUND - pt.h);
            ctx.lineTo(CANVAS_W, GROUND);
            ctx.closePath();
            ctx.fill();
        });
        // Ground
        const g = ctx.createLinearGradient(0, GROUND, 0, CANVAS_H);
        g.addColorStop(0, "#1e1538");
        g.addColorStop(1, "#0b0818");
        ctx.fillStyle = g;
        ctx.fillRect(0, GROUND, CANVAS_W, CANVAS_H - GROUND);
        ctx.fillStyle = "rgba(244, 114, 182, 0.5)";
        ctx.fillRect(0, GROUND, CANVAS_W, 2);
    }

    function drawCannon(): void {
        wheelAngle += (cannonX - lastCannonX) / 9;
        lastCannonX = cannonX;
        const baseY = CANNON_Y + 4;
        // Barrel (with muzzle band)
        const bx = cannonX - BARREL_W / 2, by = CANNON_Y - CANNON_R - BARREL_H + 8;
        const bg = ctx.createLinearGradient(bx, 0, bx + BARREL_W, 0);
        bg.addColorStop(0, "#475569");
        bg.addColorStop(0.45, "#e2e8f0");
        bg.addColorStop(1, "#334155");
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.roundRect(bx, by, BARREL_W, BARREL_H + 14, 3);
        ctx.fill();
        ctx.fillStyle = CANVAS_COLORS.blue;
        ctx.fillRect(bx - 2, by, BARREL_W + 4, 5);
        // Turret dome
        const dg = ctx.createRadialGradient(cannonX - 8, CANNON_Y - 10, 2, cannonX, CANNON_Y, CANNON_R);
        dg.addColorStop(0, CANVAS_COLORS.blueLight);
        dg.addColorStop(1, "#1e3a8a");
        ctx.fillStyle = dg;
        ctx.beginPath();
        ctx.arc(cannonX, CANNON_Y, CANNON_R * 0.85, Math.PI, Math.PI * 2);
        ctx.fill();
        // Cart body
        ctx.fillStyle = "#1e293b";
        ctx.beginPath();
        ctx.roundRect(cannonX - CANNON_R - 4, CANNON_Y - 4, (CANNON_R + 4) * 2, 12, 5);
        ctx.fill();
        // Wheels
        for (const wx of [cannonX - CANNON_R + 4, cannonX + CANNON_R - 4]) {
            ctx.fillStyle = "#0f172a";
            ctx.beginPath();
            ctx.arc(wx, baseY + 6, 9, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = "#94a3b8";
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let k = 0; k < 3; k++) {
                const a = wheelAngle + (k * Math.PI) / 3;
                ctx.moveTo(wx - Math.cos(a) * 6, baseY + 6 - Math.sin(a) * 6);
                ctx.lineTo(wx + Math.cos(a) * 6, baseY + 6 + Math.sin(a) * 6);
            }
            ctx.stroke();
        }
    }

    function drawBall(ball: Ball): void {
        const { base, light } = TIER_COLOR[ball.tier];
        const { x, y, r } = ball;
        // Shadow on the ground, smaller and fainter the higher the ball is
        const h = Math.max(0, GROUND - (y + r));
        const k = Math.max(0.25, 1 - h / 500);
        ctx.fillStyle = `rgba(0, 0, 0, ${0.35 * k})`;
        ctx.beginPath();
        ctx.ellipse(x, GROUND + 2, r * k, r * 0.25 * k, 0, 0, Math.PI * 2);
        ctx.fill();
        // Glossy sphere
        const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
        g.addColorStop(0, "#ffffff");
        g.addColorStop(0.18, light);
        g.addColorStop(0.75, base);
        g.addColorStop(1, "rgba(15, 10, 40, 0.95)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        // Rim light
        ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, r - 1.5, Math.PI * 0.15, Math.PI * 0.85);
        ctx.stroke();
        // HP
        ctx.font = canvasFont(Math.max(12, r * 0.65), 800);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = "rgba(15, 10, 40, 0.7)";
        ctx.strokeText(String(ball.hp), x, y + 1);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(String(ball.hp), x, y + 1);
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
    }

    function drawBullet(bullet: Bullet): void {
        ctx.save();
        ctx.shadowColor = "#67e8f9";
        ctx.shadowBlur = 10;
        const g = ctx.createLinearGradient(0, bullet.y - 10, 0, bullet.y + BULLET_R);
        g.addColorStop(0, "rgba(103, 232, 249, 0)");
        g.addColorStop(1, "#ecfeff");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect(bullet.x - BULLET_R * 0.7, bullet.y - 10, BULLET_R * 1.4, 10 + BULLET_R, BULLET_R);
        ctx.fill();
        ctx.restore();
    }

    function render(): void {
        drawBackdrop();
        for (const bullet of bullets) drawBullet(bullet);
        for (const ball of balls) drawBall(ball);
        for (const c of coins) {
            ctx.globalAlpha = c.life < 60 && Math.floor(c.life / 5) % 2 === 0 ? 0.4 : 1;
            const g = ctx.createRadialGradient(c.x - 2, c.y - 2, 1, c.x, c.y, COIN_R);
            g.addColorStop(0, "#fef9c3");
            g.addColorStop(0.6, "#facc15");
            g.addColorStop(1, "#a16207");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(c.x, c.y, COIN_R, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = "#854d0e";
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.globalAlpha = 1;
        }
        drawCannon();
        if (shields > 0 || invuln > 0) {
            ctx.strokeStyle = invuln > 0 && Math.floor(invuln / 5) % 2 === 0 ? "#ffffff" : "rgba(34, 211, 238, 0.7)";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(cannonX, CANNON_Y, CANNON_R + 7, Math.PI, Math.PI * 2);
            ctx.stroke();
        }
    }

    function loop(): void {
        if (!running) return;
        if (pause.paused) {
            rafId = requestAnimationFrame(loop);
            return;
        }
        update();
        if (running) {
            render();
            rafId = requestAnimationFrame(loop);
        }
    }

    function endGame(): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);

        const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, score, "max");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);
        bankCoins();

        render();
        showPopup(`Game Over! Score: ${score} · +${banked} coins`, "Restart");
        playFail();
    }

    let banked = 0;
    function bankCoins(): void {
        banked = coinsThisRun;
        addCoins(GAME_ID, coinsThisRun);
        coinsThisRun = 0;
        showWallet();
    }

    function beginRun(): void {
        shop.close();
        const prog = loadProgress(GAME_ID);
        fireInterval = FIRE_INTERVAL_MS * (1 - levelOf(prog, "rate") * 0.075);
        damage = 1 + levelOf(prog, "damage");
        barrels = 1 + levelOf(prog, "barrels");
        shields = levelOf(prog, "shield");
        coinValue = 1 + levelOf(prog, "value");
        invuln = 0;
        coins = [];
        coinsThisRun = 0;
        cannonX = CANVAS_W / 2;
        balls = [];
        bullets = [];
        score = 0;
        startTime = Date.now();
        lastFireTime = Date.now();
        nextSpawnAt = Date.now() + 700;
        scoreLineEl.textContent = "Score: 0";

        running = true;
        hidePopup();
        if (rafId !== null) cancelAnimationFrame(rafId);
        loop();
    }

    function quit(): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        bankCoins();
        showPopup("Ready?", "Start");
    }

    let dragging = false;

    function pointerToLogicalX(event: PointerEvent): number {
        const rect = canvas.getBoundingClientRect();
        return ((event.clientX - rect.left) / rect.width) * CANVAS_W;
    }

    function handlePointerDown(event: PointerEvent): void {
        dragging = true;
        canvas.setPointerCapture(event.pointerId);
        cannonX = clamp(pointerToLogicalX(event), CANNON_R, CANVAS_W - CANNON_R);
    }

    function handlePointerMove(event: PointerEvent): void {
        if (!dragging) return;
        cannonX = clamp(pointerToLogicalX(event), CANNON_R, CANVAS_W - CANNON_R);
    }

    function handlePointerUp(): void {
        dragging = false;
    }

    function keyToDir(key: string): "left" | "right" | null {
        if (key === "ArrowLeft" || key === "a" || key === "A") return "left";
        if (key === "ArrowRight" || key === "d" || key === "D") return "right";
        return null;
    }

    function handleKeydown(event: KeyboardEvent): void {
        const dir = keyToDir(event.key);
        if (!dir) return;
        if (running) event.preventDefault();
        keysPressed[dir] = true;
    }

    function handleKeyup(event: KeyboardEvent): void {
        const dir = keyToDir(event.key);
        if (dir) keysPressed[dir] = false;
    }

    function handleBlur(): void {
        keysPressed.left = false;
        keysPressed.right = false;
    }

    canvas.addEventListener("pointerdown", handlePointerDown);
    canvas.addEventListener("pointermove", handlePointerMove);
    canvas.addEventListener("pointerup", handlePointerUp);
    canvas.addEventListener("pointercancel", handlePointerUp);
    document.addEventListener("keydown", handleKeydown);
    document.addEventListener("keyup", handleKeyup);
    window.addEventListener("blur", handleBlur);
    actionBtn.addEventListener("click", beginRun);
    quitBtn.addEventListener("click", quit);
    shopBtn.addEventListener("click", () => shop.open());

    showHighScoreOnLoad();
    showWallet();
    render();

    // Survive a reload: same score, difficulty and unbanked coins, paused.
    interface Saved { score: number; elapsed: number; coins: number }
    const saved = loadGame<Saved>("ball-blast");
    if (saved && saved.elapsed >= 0) {
        beginRun();
        score = saved.score | 0;
        coinsThisRun = saved.coins | 0;
        startTime = Date.now() - saved.elapsed;
        scoreLineEl.textContent = `Score: ${score}`;
        pause.pause();
    }
    const keeper = autoSave<Saved>("ball-blast", () => (running
        ? { score, coins: coinsThisRun, elapsed: (pause.paused ? pausedAt : Date.now()) - startTime } : null));

    return () => {
        keeper.stop();
        pause.destroy();
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        canvas.removeEventListener("pointerdown", handlePointerDown);
        canvas.removeEventListener("pointermove", handlePointerMove);
        canvas.removeEventListener("pointerup", handlePointerUp);
        canvas.removeEventListener("pointercancel", handlePointerUp);
        document.removeEventListener("keydown", handleKeydown);
        document.removeEventListener("keyup", handleKeyup);
        window.removeEventListener("blur", handleBlur);
        destroyCanvas();
    };
}
