import { getHighScore, updateHighScore } from "../../shared/highscore";
import { $ } from "../../src/dom";
import { bubblyPanel, canvasFont, shade, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { createTouchPad } from "../../shared/touch-pad";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";

const HIGH_SCORE_KEY = "galaxy-swarm:best-score";

const CANVAS_W = 480;
let CANVAS_H = 520; // flexible: taller on phones, shorter on wide screens

const PLAYER_W = 36;
const PLAYER_H = 16;
let PLAYER_Y = CANVAS_H - 40;
const PLAYER_SPEED = 6;
const START_LIVES = 3;
const RESPAWN_INVULN_MS = 1500;

const PLAYER_BULLET_SPEED = 7;
const ENEMY_BULLET_SPEED = 3.2;
const SHOOT_COOLDOWN_MS = 300;

const ENEMY_BASE_ROWS = 4;
const ENEMY_MAX_ROWS = 6;
const ENEMY_COLS = 8;
const ENEMY_W = 28;
const ENEMY_H = 18;
const ENEMY_H_GAP = 12;
const ENEMY_V_GAP = 14;
const ENEMY_TOP = 40;
const ENEMY_LEFT = 20;
const ENEMY_STEP_DOWN = 16;
const ROW_COLORS = ["#ec4899", "#8b5cf6", "#3b82f6", "#22d3ee"];
const ROW_SCORES = [40, 30, 20, 10];

const WAVE_BANNER_MS = 1300;

interface Bullet {
    x: number;
    y: number;
    vy: number;
}

type EnemyState = "formation" | "diving";

interface Enemy {
    row: number;
    col: number;
    alive: boolean;
    state: EnemyState;
    bobPhase: number;
    diveStart: number;
    diveDuration: number;
    diveStartX: number;
    diveStartY: number;
    diveTargetX: number;
    hasFiredThisDive: boolean;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Galaxy Swarm</h1>
    <p>Arrows/A-D to move, Space to fire — watch for divers breaking formation</p>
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
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render(), {
        min: 0.55, max: 1.0, keep: "w",
        onShape: (_w, h) => {
            CANVAS_H = h;
            PLAYER_Y = CANVAS_H - 40;
            for (const st of stars) st.y = Math.random() * CANVAS_H;
        },
    });
    let pausedAt = 0;
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => running, onPause: () => { pausedAt = Date.now(); stopFiring(); }, onResume: () => { invulnerableUntil += Date.now() - pausedAt; } });
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    let fireInterval: ReturnType<typeof setInterval> | null = null;

    let playerX = CANVAS_W / 2 - PLAYER_W / 2;
    let playerBullets: Bullet[] = [];
    let enemyBullets: Bullet[] = [];
    let enemies: Enemy[] = [];
    let enemyOffsetX = 0;
    let enemyOffsetY = 0;
    let enemyDir: 1 | -1 = 1;
    let enemySpeed = 0.6;
    let waveBannerUntil = 0;
    let score = 0;
    let lives = START_LIVES;
    let wave = 1;
    let running = false;
    let rafId: number | null = null;
    let lastShotTime = 0;
    let invulnerableUntil = 0;
    const keysPressed: Record<string, boolean> = {};

    function enemyBaseX(col: number): number {
        return ENEMY_LEFT + col * (ENEMY_W + ENEMY_H_GAP);
    }

    function enemyBaseY(row: number): number {
        return ENEMY_TOP + row * (ENEMY_H + ENEMY_V_GAP);
    }

    // Every few waves the formation grows a row — more targets, more shooters,
    // more divers to track at once. Capped so it never outgrows the field.
    function rowsForWave(waveNum: number): number {
        return Math.min(ENEMY_MAX_ROWS, ENEMY_BASE_ROWS + Math.floor((waveNum - 1) / 4));
    }

    // Flat per-frame odds that *some* formation enemy peels off to dive —
    // checked once per frame (not per enemy) so a big formation doesn't
    // multiply the effective odds.
    function diveChance(waveNum: number): number {
        return Math.min(0.035, 0.006 + waveNum * 0.0015);
    }

    function maxConcurrentDivers(waveNum: number): number {
        return Math.min(4, 1 + Math.floor(waveNum / 3));
    }

    function diveDurationMs(waveNum: number): number {
        return Math.max(1000, 1900 - waveNum * 70);
    }

    function formationShotChance(waveNum: number): number {
        return Math.min(0.08, 0.015 * waveNum);
    }

    function waveBannerActive(now: number): boolean {
        return now < waveBannerUntil;
    }

    function spawnWave(): void {
        enemies = [];
        const rows = rowsForWave(wave);
        for (let row = 0; row < rows; row++) {
            for (let col = 0; col < ENEMY_COLS; col++) {
                enemies.push({
                    row,
                    col,
                    alive: true,
                    state: "formation",
                    bobPhase: (row * ENEMY_COLS + col) * 0.5,
                    diveStart: 0,
                    diveDuration: 0,
                    diveStartX: 0,
                    diveStartY: 0,
                    diveTargetX: 0,
                    hasFiredThisDive: false,
                });
            }
        }
        enemyOffsetX = 0;
        enemyOffsetY = 0;
        enemyDir = 1;
        enemySpeed = 0.6 + (wave - 1) * 0.15;
        waveBannerUntil = Date.now() + WAVE_BANNER_MS;
    }

    function isInvulnerable(): boolean {
        return Date.now() < invulnerableUntil;
    }

    function shoot(): void {
        if (!running) return;
        const now = Date.now();
        if (now - lastShotTime < SHOOT_COOLDOWN_MS) return;
        lastShotTime = now;
        playerBullets.push({ x: playerX + PLAYER_W / 2, y: PLAYER_Y, vy: -PLAYER_BULLET_SPEED });
    }

    function updatePlayer(): void {
        if (keysPressed["ArrowLeft"] || keysPressed["a"]) playerX -= PLAYER_SPEED;
        if (keysPressed["ArrowRight"] || keysPressed["d"]) playerX += PLAYER_SPEED;
        playerX = Math.min(Math.max(playerX, 0), CANVAS_W - PLAYER_W);
    }

    // Idle formation position: the shared grid march plus a small individual
    // bob so the block never reads as one solid slab.
    function formationPos(e: Enemy, now: number): { x: number; y: number } {
        const baseX = enemyBaseX(e.col) + enemyOffsetX;
        const baseY = enemyBaseY(e.row) + enemyOffsetY;
        return { x: baseX, y: baseY + Math.sin(now / 260 + e.bobPhase) * 2.5 };
    }

    // Dive path: swoop out past the bottom of the field toward the player's
    // column, then loop back in from the top to rejoin its formation slot.
    function divePos(e: Enemy, now: number): { x: number; y: number } {
        const t = Math.min(1, (now - e.diveStart) / e.diveDuration);
        if (t < 0.5) {
            const p = t / 0.5;
            const swoop = (e.diveTargetX - e.diveStartX) * 0.7;
            const x = e.diveStartX + Math.sin(p * Math.PI * 0.5) * swoop + Math.sin(p * Math.PI * 3) * 14;
            const y = e.diveStartY + p * (CANVAS_H + 60 - e.diveStartY);
            return { x, y };
        }
        const p = (t - 0.5) / 0.5;
        const rejoinX = enemyBaseX(e.col) + enemyOffsetX;
        const rejoinY = enemyBaseY(e.row) + enemyOffsetY;
        const x = e.diveStartX + (rejoinX - e.diveStartX) * p;
        const y = -40 + p * (rejoinY - -40);
        return { x, y };
    }

    function getEnemyPos(e: Enemy, now: number): { x: number; y: number } {
        return e.state === "diving" ? divePos(e, now) : formationPos(e, now);
    }

    function updateEnemies(now: number): void {
        const aliveAll = enemies.filter((e) => e.alive);
        if (aliveAll.length === 0) {
            wave++;
            spawnWave();
            return;
        }

        for (const e of aliveAll) {
            if (e.state === "diving" && now - e.diveStart >= e.diveDuration) {
                e.state = "formation";
            }
        }

        const formationAlive = aliveAll.filter((e) => e.state === "formation");

        if (formationAlive.length > 0) {
            let minX = Infinity, maxX = -Infinity, maxY = -Infinity;
            formationAlive.forEach((e) => {
                const pos = formationPos(e, now);
                minX = Math.min(minX, pos.x);
                maxX = Math.max(maxX, pos.x + ENEMY_W);
                maxY = Math.max(maxY, pos.y + ENEMY_H);
            });

            if ((maxX >= CANVAS_W - 6 && enemyDir > 0) || (minX <= 6 && enemyDir < 0)) {
                enemyDir = enemyDir > 0 ? -1 : 1;
                enemyOffsetY += ENEMY_STEP_DOWN;
            } else {
                enemyOffsetX += enemyDir * enemySpeed;
            }

            if (maxY >= PLAYER_Y) {
                endGame();
                return;
            }

            if (Math.random() < formationShotChance(wave)) {
                const shooter = formationAlive[Math.floor(Math.random() * formationAlive.length)];
                const pos = formationPos(shooter, now);
                enemyBullets.push({ x: pos.x + ENEMY_W / 2, y: pos.y + ENEMY_H, vy: ENEMY_BULLET_SPEED });
            }
        }

        const divingCount = aliveAll.length - formationAlive.length;
        if (
            !waveBannerActive(now) &&
            formationAlive.length > 0 &&
            divingCount < maxConcurrentDivers(wave) &&
            Math.random() < diveChance(wave)
        ) {
            const e = formationAlive[Math.floor(Math.random() * formationAlive.length)];
            const pos = formationPos(e, now);
            e.state = "diving";
            e.diveStart = now;
            e.diveDuration = diveDurationMs(wave);
            e.diveStartX = pos.x;
            e.diveStartY = pos.y;
            e.diveTargetX = playerX + PLAYER_W / 2;
            e.hasFiredThisDive = false;
        }

        for (const e of aliveAll) {
            if (e.state !== "diving" || e.hasFiredThisDive) continue;
            if ((now - e.diveStart) / e.diveDuration >= 0.18) {
                e.hasFiredThisDive = true;
                const pos = divePos(e, now);
                enemyBullets.push({ x: pos.x + ENEMY_W / 2, y: pos.y + ENEMY_H, vy: ENEMY_BULLET_SPEED * 1.3 });
            }
        }
    }

    function loseLife(): void {
        lives--;
        if (lives <= 0) {
            endGame();
            return;
        }
        playerX = CANVAS_W / 2 - PLAYER_W / 2;
        invulnerableUntil = Date.now() + RESPAWN_INVULN_MS;
        enemyBullets = [];
    }

    function update(): void {
        const now = Date.now();
        updatePlayer();
        updateEnemies(now);
        if (!running) return;

        playerBullets.forEach((b) => { b.y += b.vy; });
        playerBullets = playerBullets.filter((b) => b.y > -10);

        enemyBullets.forEach((b) => { b.y += b.vy; });
        enemyBullets = enemyBullets.filter((b) => b.y < CANVAS_H + 10);

        for (const bullet of playerBullets) {
            for (const enemy of enemies) {
                if (!enemy.alive) continue;
                const pos = getEnemyPos(enemy, now);
                if (bullet.x > pos.x && bullet.x < pos.x + ENEMY_W && bullet.y > pos.y && bullet.y < pos.y + ENEMY_H) {
                    enemy.alive = false;
                    boom(pos.x + ENEMY_W / 2, pos.y + ENEMY_H / 2, ROW_COLORS[enemy.row % ROW_COLORS.length]);
                    bullet.y = -100;
                    score += ROW_SCORES[enemy.row % ROW_SCORES.length];
                    break;
                }
            }
        }
        playerBullets = playerBullets.filter((b) => b.y > -10);

        if (!isInvulnerable()) {
            for (const bullet of enemyBullets) {
                if (
                    bullet.x > playerX &&
                    bullet.x < playerX + PLAYER_W &&
                    bullet.y > PLAYER_Y &&
                    bullet.y < PLAYER_Y + PLAYER_H
                ) {
                    bullet.y = CANVAS_H + 100;
                    loseLife();
                    break;
                }
            }
            enemyBullets = enemyBullets.filter((b) => b.y < CANVAS_H + 10);

            // A diver that flies straight into the player costs a life too,
            // same as Galaga — not just its own bullets.
            if (!isInvulnerable()) {
                for (const enemy of enemies) {
                    if (!enemy.alive || enemy.state !== "diving") continue;
                    const pos = getEnemyPos(enemy, now);
                    if (
                        pos.x < playerX + PLAYER_W &&
                        pos.x + ENEMY_W > playerX &&
                        pos.y < PLAYER_Y + PLAYER_H &&
                        pos.y + ENEMY_H > PLAYER_Y
                    ) {
                        enemy.alive = false;
                        loseLife();
                        break;
                    }
                }
            }
        }
    }

    // --- Rendering: deep-space look -----------------------------------------

    const stars = Array.from({ length: 110 }, () => ({ x: Math.random() * CANVAS_W, y: Math.random() * CANVAS_H, z: 0.2 + Math.random() * 0.8 }));
    let debris: { x: number; y: number; vx: number; vy: number; life: number; color: string; size: number }[] = [];
    let lastRender = 0;

    function boom(x: number, y: number, color: string): void {
        for (let i = 0; i < 18; i++) {
            const a = Math.random() * Math.PI * 2, sp = 0.6 + Math.random() * 3;
            debris.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 24 + Math.random() * 16, color: i % 3 === 0 ? "#fde68a" : color, size: 1.5 + Math.random() * 2.5 });
        }
    }

    function drawSpace(dt: number): void {
        const bg = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
        bg.addColorStop(0, "#030212");
        bg.addColorStop(1, "#0d0828");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        // Nebula clouds
        for (const [nx, ny, r, c] of [[110, 150, 160, "rgba(139, 92, 246, 0.10)"], [380, 330, 190, "rgba(236, 72, 153, 0.07)"], [260, 60, 120, "rgba(34, 211, 238, 0.06)"]] as [number, number, number, string][]) {
            const g = ctx.createRadialGradient(nx, ny, 0, nx, ny, r);
            g.addColorStop(0, c);
            g.addColorStop(1, "rgba(0, 0, 0, 0)");
            ctx.fillStyle = g;
            ctx.fillRect(nx - r, ny - r, r * 2, r * 2);
        }
        // Drifting stars (parallax)
        for (const st of stars) {
            st.y += st.z * 0.6 * dt;
            if (st.y > CANVAS_H) { st.y = 0; st.x = Math.random() * CANVAS_W; }
            ctx.fillStyle = `rgba(226, 232, 240, ${0.25 + st.z * 0.6})`;
            const sz = st.z > 0.8 ? 2 : 1;
            ctx.fillRect(st.x, st.y, sz, sz);
        }
    }

    /** Alien bug: body, eyes and beating wings; each row is a different breed. */
    function drawAlien(x: number, y: number, row: number, now: number, diving: boolean): void {
        const base = ROW_COLORS[row % ROW_COLORS.length];
        const cx = x + ENEMY_W / 2, cy = y + ENEMY_H / 2;
        const flap = Math.sin(now / 120 + row) * 0.5 + 0.5;
        ctx.save();
        ctx.translate(cx, cy);
        if (diving) ctx.rotate(Math.sin(now / 90) * 0.3);
        ctx.shadowColor = base;
        ctx.shadowBlur = 10;
        // Wings
        ctx.fillStyle = shade(base, -25);
        for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(side * 4, -2);
            ctx.quadraticCurveTo(side * (16 + flap * 2), -10 - flap * 4, side * 15, 6);
            ctx.closePath();
            ctx.fill();
        }
        // Body
        const g = ctx.createLinearGradient(0, -ENEMY_H / 2, 0, ENEMY_H / 2);
        g.addColorStop(0, shade(base, 35));
        g.addColorStop(1, shade(base, -15));
        ctx.fillStyle = g;
        ctx.beginPath();
        if (row % 4 === 0) ctx.ellipse(0, 0, 8, 9, 0, 0, Math.PI * 2); // round "queen"
        else if (row % 4 === 1) { ctx.moveTo(0, -9); ctx.lineTo(8, 2); ctx.lineTo(0, 9); ctx.lineTo(-8, 2); ctx.closePath(); } // diamond
        else if (row % 4 === 2) ctx.roundRect(-8, -7, 16, 14, 5); // beetle
        else ctx.ellipse(0, 0, 6, 9, 0, 0, Math.PI * 2); // drone
        ctx.fill();
        ctx.shadowBlur = 0;
        // Feelers
        ctx.strokeStyle = shade(base, 40);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-3, -7); ctx.lineTo(-6, -11 - flap * 2);
        ctx.moveTo(3, -7); ctx.lineTo(6, -11 - flap * 2);
        ctx.stroke();
        // Eyes
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(-3, -1, 2.3, 0, Math.PI * 2);
        ctx.arc(3, -1, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0f0a24";
        ctx.beginPath();
        ctx.arc(-3, 0, 1.1, 0, Math.PI * 2);
        ctx.arc(3, 0, 1.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    function drawPlayer(): void {
        if (isInvulnerable() && Math.floor(Date.now() / 100) % 2 === 0) return;
        const cx = playerX + PLAYER_W / 2, top = PLAYER_Y - 6, bot = PLAYER_Y + PLAYER_H;
        // Engine flames
        const fl = 6 + Math.random() * 5;
        for (const ex of [-7, 7]) {
            const g = ctx.createLinearGradient(0, bot - 2, 0, bot + fl);
            g.addColorStop(0, "#fef3c7");
            g.addColorStop(0.5, "#f97316");
            g.addColorStop(1, "rgba(249, 115, 22, 0)");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.moveTo(cx + ex - 3, bot - 2);
            ctx.lineTo(cx + ex + 3, bot - 2);
            ctx.lineTo(cx + ex, bot + fl);
            ctx.closePath();
            ctx.fill();
        }
        ctx.save();
        ctx.shadowColor = "#22d3ee";
        ctx.shadowBlur = 14;
        // Wings
        ctx.fillStyle = "#0e7490";
        ctx.beginPath();
        ctx.moveTo(cx, top + 8);
        ctx.lineTo(playerX - 2, bot);
        ctx.lineTo(playerX + PLAYER_W + 2, bot);
        ctx.closePath();
        ctx.fill();
        // Fuselage
        const g = ctx.createLinearGradient(cx - 6, 0, cx + 6, 0);
        g.addColorStop(0, "#a5f3fc");
        g.addColorStop(0.5, "#ecfeff");
        g.addColorStop(1, "#67e8f9");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(cx, top);
        ctx.quadraticCurveTo(cx + 7, top + 10, cx + 6, bot);
        ctx.lineTo(cx - 6, bot);
        ctx.quadraticCurveTo(cx - 7, top + 10, cx, top);
        ctx.fill();
        ctx.restore();
        // Cockpit
        ctx.fillStyle = "#1e3a8a";
        ctx.beginPath();
        ctx.ellipse(cx, top + 10, 2.6, 4.5, 0, 0, Math.PI * 2);
        ctx.fill();
        // Wing-tip lights
        ctx.fillStyle = "#f43f5e";
        ctx.fillRect(playerX - 2, bot - 3, 3, 3);
        ctx.fillStyle = "#4ade80";
        ctx.fillRect(playerX + PLAYER_W - 1, bot - 3, 3, 3);
    }

    function drawHud(): void {
        bubblyPanel(ctx, 3, 3, CANVAS_W - 6, 24, { fill: "rgba(10, 8, 23, 0.72)", outline: CANVAS_COLORS.purple, radius: 8, lineWidth: 2 });
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(12, 600);
        ctx.textBaseline = "middle";
        ctx.fillText(`Score: ${score}   Lives: ${lives}   Wave: ${wave}`, 10, 15);
    }

    function drawWaveBanner(now: number): void {
        if (!waveBannerActive(now)) return;
        ctx.save();
        ctx.fillStyle = "rgba(5, 4, 15, 0.35)";
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(28, 800);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(`WAVE ${wave}`, CANVAS_W / 2, CANVAS_H / 2);
        ctx.restore();
    }

    function render(): void {
        const now = Date.now();
        const t = performance.now();
        const dt = lastRender ? Math.min(3, (t - lastRender) / 16.7) : 1;
        lastRender = t;
        drawSpace(running ? dt : 0);

        enemies.forEach((e) => {
            if (!e.alive) return;
            const pos = getEnemyPos(e, now);
            drawAlien(pos.x, pos.y, e.row, now, e.state === "diving");
        });

        // Lasers
        ctx.save();
        ctx.shadowBlur = 10;
        ctx.shadowColor = "#67e8f9";
        ctx.fillStyle = "#cffafe";
        playerBullets.forEach((b) => {
            ctx.beginPath();
            ctx.roundRect(b.x - 1.5, b.y - 8, 3, 13, 1.5);
            ctx.fill();
        });
        ctx.shadowColor = "#f43f5e";
        enemyBullets.forEach((b) => {
            const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, 5);
            g.addColorStop(0, "#fff1f2");
            g.addColorStop(1, "#f43f5e");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.ellipse(b.x, b.y, 3, 5, 0, 0, Math.PI * 2);
            ctx.fill();
        });
        ctx.restore();

        // Explosions
        for (const d of debris) {
            d.x += d.vx * dt;
            d.y += d.vy * dt;
            d.vx *= 0.96;
            d.vy *= 0.96;
            d.life -= dt;
            ctx.globalAlpha = Math.max(0, Math.min(1, d.life / 20));
            ctx.fillStyle = d.color;
            ctx.fillRect(d.x - d.size / 2, d.y - d.size / 2, d.size, d.size);
        }
        ctx.globalAlpha = 1;
        debris = debris.filter((d) => d.life > 0);

        drawPlayer();
        drawHud();
        drawWaveBanner(now);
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

    function showPopup(message: string, buttonLabel: string): void {
        popupMessageEl.textContent = message;
        actionBtn.textContent = buttonLabel;
        popupEl.classList.remove("hidden");
    }

    function hidePopup(): void {
        popupEl.classList.add("hidden");
    }

    function endGame(): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);

        const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, score, "max");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);

        render();
        showPopup(`Game Over! Score: ${score}`, "Restart");
    }

    function beginRun(): void {
        playerX = CANVAS_W / 2 - PLAYER_W / 2;
        playerBullets = [];
        enemyBullets = [];
        score = 0;
        lives = START_LIVES;
        wave = 1;
        invulnerableUntil = Date.now() + RESPAWN_INVULN_MS;
        spawnWave();

        running = true;
        hidePopup();
        if (rafId !== null) cancelAnimationFrame(rafId);
        loop();
    }

    function handleKeydown(event: KeyboardEvent): void {
        keysPressed[event.key] = true;
        if ([" ", "ArrowLeft", "ArrowRight", "a", "d"].includes(event.key)) {
            event.preventDefault();
        }
        if (event.key === " ") shoot();
    }

    function handleKeyup(event: KeyboardEvent): void {
        keysPressed[event.key] = false;
    }

    function startFiring(): void {
        shoot();
        if (fireInterval) clearInterval(fireInterval);
        fireInterval = setInterval(shoot, 100);
    }

    function stopFiring(): void {
        if (fireInterval) {
            clearInterval(fireInterval);
            fireInterval = null;
        }
    }

    document.addEventListener("keydown", handleKeydown);
    document.addEventListener("keyup", handleKeyup);
    actionBtn.addEventListener("click", beginRun);
    const pad = createTouchPad(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), {
        left: { stick: { axes: "x", onMove: (x) => {
                keysPressed["ArrowLeft"] = x < -0.3;
                keysPressed["ArrowRight"] = x > 0.3;
            } } },
        right: { buttons: [{ label: "FIRE", aria: "Fire", onDown: startFiring, onUp: stopFiring }] },
    });

    const best = getHighScore(HIGH_SCORE_KEY);
    highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
    render();

    // Survive a reload: same score, lives and wave (the wave starts over), paused.
    interface Saved { score: number; lives: number; wave: number }
    const saved = loadGame<Saved>("galaxy-swarm");
    if (saved && saved.lives > 0 && saved.wave >= 1) {
        beginRun();
        ({ score, lives, wave } = saved);
        spawnWave();
        pause.pause();
    }
    const keeper = autoSave<Saved>("galaxy-swarm", () => (running && lives > 0 ? { score, lives, wave } : null));

    return () => {
        keeper.stop();
        pause.destroy();
        pad.destroy();
        stopFiring();
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        stopFiring();
        document.removeEventListener("keydown", handleKeydown);
        document.removeEventListener("keyup", handleKeyup);
        destroyCanvas();
    };
}
