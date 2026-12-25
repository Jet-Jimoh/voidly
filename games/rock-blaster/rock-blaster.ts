import { getHighScore, updateHighScore } from "../../shared/highscore";
import { $ } from "../../src/dom";
import { bubblyPanel, canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { createTouchPad } from "../../shared/touch-pad";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";

const HIGH_SCORE_KEY = "rock-blaster:best-score";

// Flexible: the wrap-around field reshapes to fit the screen (same area).
let CANVAS_W = 500;
let CANVAS_H = 500;

const SHIP_ROTATE_SPEED = 0.06;
const SHIP_THRUST = 0.15;
const SHIP_MAX_SPEED = 6;
const SHIP_FRICTION = 0.99;
const SHIP_RADIUS = 12;
const RESPAWN_INVULN_MS = 2000;

const BULLET_SPEED = 7;
const BULLET_LIFETIME = 60;
const SHOOT_COOLDOWN_MS = 250;

type AsteroidSize = "large" | "medium" | "small";
const ASTEROID_RADII: Record<AsteroidSize, number> = { large: 40, medium: 24, small: 12 };
const ASTEROID_SCORES: Record<AsteroidSize, number> = { large: 20, medium: 50, small: 100 };
const ASTEROID_SPEED_MIN = 0.5;
const ASTEROID_SPEED_MAX = 1.8;
const START_LIVES = 3;

interface Ship {
    x: number;
    y: number;
    vx: number;
    vy: number;
    angle: number;
}

interface Bullet {
    x: number;
    y: number;
    vx: number;
    vy: number;
    life: number;
}

interface Asteroid {
    x: number;
    y: number;
    vx: number;
    vy: number;
    size: AsteroidSize;
    radius: number;
    vertices: number[];
    hit?: boolean;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Rock Blaster</h1>
    <p>Arrows/WASD to rotate &amp; thrust, Space to fire</p>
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
        min: 0.6, max: 1.8, keep: "area",
        onShape: (w, h) => {
            const kx = w / CANVAS_W, ky = h / CANVAS_H;
            CANVAS_W = w;
            CANVAS_H = h;
            // Keep everything where it was, relative to the field.
            for (const o of [ship, ...asteroids, ...bullets]) { o.x *= kx; o.y *= ky; }
        },
    });
    let pausedAt = 0;
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => running, onPause: () => { pausedAt = Date.now(); stopFiring(); }, onResume: () => { invulnerableUntil += Date.now() - pausedAt; } });
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    let fireInterval: ReturnType<typeof setInterval> | null = null;

    let ship: Ship = { x: CANVAS_W / 2, y: CANVAS_H / 2, vx: 0, vy: 0, angle: 0 };
    let bullets: Bullet[] = [];
    let asteroids: Asteroid[] = [];
    let score = 0;
    let lives = START_LIVES;
    let wave = 0;
    let running = false;
    let rafId: number | null = null;
    let lastShotTime = 0;
    let invulnerableUntil = 0;
    const keysPressed: Record<string, boolean> = {};

    function wrap(value: number, max: number): number {
        if (value < 0) return value + max;
        if (value > max) return value - max;
        return value;
    }

    function createAsteroid(size: AsteroidSize, x?: number, y?: number): Asteroid {
        const radius = ASTEROID_RADII[size];
        const angle = Math.random() * Math.PI * 2;
        const speed = ASTEROID_SPEED_MIN + Math.random() * (ASTEROID_SPEED_MAX - ASTEROID_SPEED_MIN);
        const vertices = Array.from({ length: 10 }, () => 0.7 + Math.random() * 0.4);

        return {
            x: x ?? Math.random() * CANVAS_W,
            y: y ?? Math.random() * CANVAS_H,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            size,
            radius,
            vertices,
        };
    }

    function spawnWave(count: number): void {
        asteroids = [];
        for (let i = 0; i < count; i++) {
            let x: number, y: number;
            do {
                x = Math.random() * CANVAS_W;
                y = Math.random() * CANVAS_H;
            } while (Math.hypot(x - ship.x, y - ship.y) < 120);
            asteroids.push(createAsteroid("large", x, y));
        }
    }

    // Debris and sparks for explosions (purely visual).
    let particles: { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string }[] = [];
    function burst(x: number, y: number, n: number, speed: number, colors: string[]): void {
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, v = Math.random() * speed;
            particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 25 + Math.random() * 30, size: 1.5 + Math.random() * 3, color: colors[i % colors.length] });
        }
    }

    function splitAsteroid(asteroid: Asteroid): void {
        burst(asteroid.x, asteroid.y, Math.round(asteroid.radius * 0.7), 2.5, ["#a8a29e", "#78716c", "#fbbf24", "#d6d3d1"]);
        score += ASTEROID_SCORES[asteroid.size];
        if (asteroid.size === "large") {
            asteroids.push(createAsteroid("medium", asteroid.x, asteroid.y));
            asteroids.push(createAsteroid("medium", asteroid.x, asteroid.y));
        } else if (asteroid.size === "medium") {
            asteroids.push(createAsteroid("small", asteroid.x, asteroid.y));
            asteroids.push(createAsteroid("small", asteroid.x, asteroid.y));
        }
    }

    function isInvulnerable(): boolean {
        return Date.now() < invulnerableUntil;
    }

    function loseLife(): void {
        burst(ship.x, ship.y, 40, 3.5, ["#fde68a", "#f97316", "#60a5fa", "#ffffff"]);
        lives--;
        if (lives <= 0) {
            endGame();
            return;
        }
        ship = { x: CANVAS_W / 2, y: CANVAS_H / 2, vx: 0, vy: 0, angle: 0 };
        invulnerableUntil = Date.now() + RESPAWN_INVULN_MS;
    }

    function shoot(): void {
        if (!running) return;
        const now = Date.now();
        if (now - lastShotTime < SHOOT_COOLDOWN_MS) return;
        lastShotTime = now;

        bullets.push({
            x: ship.x + Math.sin(ship.angle) * SHIP_RADIUS,
            y: ship.y - Math.cos(ship.angle) * SHIP_RADIUS,
            vx: Math.sin(ship.angle) * BULLET_SPEED,
            vy: -Math.cos(ship.angle) * BULLET_SPEED,
            life: BULLET_LIFETIME,
        });
    }

    function updateShip(): void {
        if (keysPressed["ArrowLeft"] || keysPressed["a"]) ship.angle -= SHIP_ROTATE_SPEED;
        if (keysPressed["ArrowRight"] || keysPressed["d"]) ship.angle += SHIP_ROTATE_SPEED;

        if (keysPressed["ArrowUp"] || keysPressed["w"]) {
            ship.vx += Math.sin(ship.angle) * SHIP_THRUST;
            ship.vy -= Math.cos(ship.angle) * SHIP_THRUST;
        }

        ship.vx *= SHIP_FRICTION;
        ship.vy *= SHIP_FRICTION;

        const speed = Math.hypot(ship.vx, ship.vy);
        if (speed > SHIP_MAX_SPEED) {
            ship.vx = (ship.vx / speed) * SHIP_MAX_SPEED;
            ship.vy = (ship.vy / speed) * SHIP_MAX_SPEED;
        }

        ship.x = wrap(ship.x + ship.vx, CANVAS_W);
        ship.y = wrap(ship.y + ship.vy, CANVAS_H);
    }

    function update(): void {
        updateShip();

        bullets.forEach((b) => {
            b.x = wrap(b.x + b.vx, CANVAS_W);
            b.y = wrap(b.y + b.vy, CANVAS_H);
            b.life--;
        });
        bullets = bullets.filter((b) => b.life > 0);

        asteroids.forEach((a) => {
            a.x = wrap(a.x + a.vx, CANVAS_W);
            a.y = wrap(a.y + a.vy, CANVAS_H);
        });

        for (const bullet of bullets) {
            for (const asteroid of asteroids) {
                if (asteroid.hit) continue;
                if (Math.hypot(bullet.x - asteroid.x, bullet.y - asteroid.y) < asteroid.radius) {
                    bullet.life = 0;
                    asteroid.hit = true;
                    splitAsteroid(asteroid);
                    break;
                }
            }
        }
        bullets = bullets.filter((b) => b.life > 0);
        asteroids = asteroids.filter((a) => !a.hit);

        if (!isInvulnerable()) {
            for (const asteroid of asteroids) {
                if (Math.hypot(ship.x - asteroid.x, ship.y - asteroid.y) < asteroid.radius + SHIP_RADIUS) {
                    loseLife();
                    break;
                }
            }
        }

        if (running && asteroids.length === 0) {
            wave++;
            spawnWave(3 + wave);
        }
    }

    // Point at `radius` from the ship, rotated `angleOffset` from its facing direction.
    // --- Rendering ------------------------------------------------------------

    // Fixed starfield in three depths; they drift slightly against the ship's motion.
    const stars = Array.from({ length: 140 }, (_, i) => ({
        x: Math.random() * CANVAS_W,
        y: Math.random() * CANVAS_H,
        depth: i % 3, // 0 far .. 2 near
        tw: Math.random() * Math.PI * 2,
    }));
    let starShiftX = 0, starShiftY = 0;

    function drawSpace(): void {
        const bg = ctx.createRadialGradient(CANVAS_W * 0.3, CANVAS_H * 0.25, 20, CANVAS_W * 0.5, CANVAS_H * 0.5, CANVAS_W * 0.9);
        bg.addColorStop(0, "#1b1440");
        bg.addColorStop(0.6, "#0b0920");
        bg.addColorStop(1, "#05040f");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        // Nebulae
        for (const [x, y, r, c] of [[110, 120, 170, "rgba(168, 85, 247, 0.16)"], [400, 360, 200, "rgba(34, 211, 238, 0.10)"], [380, 90, 120, "rgba(236, 72, 153, 0.10)"]] as const) {
            const g = ctx.createRadialGradient(x, y, 0, x, y, r);
            g.addColorStop(0, c);
            g.addColorStop(1, "rgba(0, 0, 0, 0)");
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        }
        starShiftX -= ship.vx * 0.05;
        starShiftY -= ship.vy * 0.05;
        const t = Date.now() / 600;
        for (const st of stars) {
            const k = (st.depth + 1) * 0.6;
            const x = (((st.x + starShiftX * k) % CANVAS_W) + CANVAS_W) % CANVAS_W;
            const y = (((st.y + starShiftY * k) % CANVAS_H) + CANVAS_H) % CANVAS_H;
            ctx.globalAlpha = 0.35 + st.depth * 0.2 + Math.sin(t + st.tw) * 0.15;
            ctx.fillStyle = st.depth === 2 ? "#e0f2fe" : "#c4b5fd";
            ctx.fillRect(x, y, 0.8 + st.depth * 0.6, 0.8 + st.depth * 0.6);
        }
        ctx.globalAlpha = 1;
    }

    function drawShip(): void {
        if (isInvulnerable() && Math.floor(Date.now() / 100) % 2 === 0) return;
        const thrusting = keysPressed["ArrowUp"] || keysPressed["w"];
        const r = SHIP_RADIUS;
        ctx.save();
        ctx.translate(ship.x, ship.y);
        ctx.rotate(ship.angle); // nose points up (-y) at angle 0
        // Engine flame
        if (thrusting) {
            const len = r * (1.2 + Math.random() * 0.6);
            const fl = ctx.createLinearGradient(0, r * 0.6, 0, r * 0.6 + len);
            fl.addColorStop(0, "rgba(255, 255, 255, 0.95)");
            fl.addColorStop(0.3, "rgba(96, 165, 250, 0.9)");
            fl.addColorStop(1, "rgba(59, 130, 246, 0)");
            ctx.fillStyle = fl;
            ctx.beginPath();
            ctx.moveTo(-r * 0.35, r * 0.6);
            ctx.lineTo(0, r * 0.6 + len);
            ctx.lineTo(r * 0.35, r * 0.6);
            ctx.closePath();
            ctx.fill();
        }
        // Wings
        ctx.lineJoin = "round";
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 1.5;
        ctx.fillStyle = "#1d4ed8";
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.2);
        ctx.lineTo(r * 1.05, r * 0.75);
        ctx.lineTo(r * 0.35, r * 0.6);
        ctx.lineTo(-r * 0.35, r * 0.6);
        ctx.lineTo(-r * 1.05, r * 0.75);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Hull
        const hull = ctx.createLinearGradient(-r * 0.5, 0, r * 0.5, 0);
        hull.addColorStop(0, "#64748b");
        hull.addColorStop(0.45, "#e2e8f0");
        hull.addColorStop(1, "#475569");
        ctx.fillStyle = hull;
        ctx.beginPath();
        ctx.moveTo(0, -r * 1.25);
        ctx.quadraticCurveTo(r * 0.5, -r * 0.2, r * 0.38, r * 0.7);
        ctx.lineTo(-r * 0.38, r * 0.7);
        ctx.quadraticCurveTo(-r * 0.5, -r * 0.2, 0, -r * 1.25);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Cockpit
        const glass = ctx.createLinearGradient(0, -r * 0.7, 0, 0);
        glass.addColorStop(0, "#a5f3fc");
        glass.addColorStop(1, "#0e7490");
        ctx.fillStyle = glass;
        ctx.beginPath();
        ctx.ellipse(0, -r * 0.35, r * 0.18, r * 0.38, 0, 0, Math.PI * 2);
        ctx.fill();
        // Wingtip lights
        ctx.fillStyle = Math.floor(Date.now() / 400) % 2 ? "#f87171" : "#7f1d1d";
        ctx.fillRect(-r * 1.05 - 1, r * 0.7, 2.5, 2.5);
        ctx.fillStyle = Math.floor(Date.now() / 400) % 2 ? "#7f1d1d" : "#4ade80";
        ctx.fillRect(r * 1.05 - 1.5, r * 0.7, 2.5, 2.5);
        ctx.restore();
    }

    /** Rocky asteroid: shaded from the top-left, with craters, slowly spinning. */
    function drawAsteroid(a: Asteroid): void {
        const seed = a.vertices[0] * 1000;
        const spin = (Date.now() / 1000) * (((seed % 7) - 3) * 0.12);
        const step = (Math.PI * 2) / a.vertices.length;
        ctx.save();
        ctx.translate(a.x, a.y);
        ctx.rotate(spin);
        ctx.beginPath();
        a.vertices.forEach((mult, i) => {
            const px = Math.cos(i * step) * a.radius * mult;
            const py = Math.sin(i * step) * a.radius * mult;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        });
        ctx.closePath();
        ctx.restore();
        // Light comes from the top-left regardless of spin.
        const g = ctx.createRadialGradient(a.x - a.radius * 0.4, a.y - a.radius * 0.45, a.radius * 0.1, a.x, a.y, a.radius * 1.15);
        g.addColorStop(0, "#d6d3d1");
        g.addColorStop(0.45, "#8b7f76");
        g.addColorStop(1, "#3f3a36");
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = "#292524";
        ctx.lineWidth = Math.max(1.5, a.radius * 0.06);
        ctx.stroke();
        // Craters
        ctx.save();
        ctx.clip();
        const craters = a.size === "large" ? 5 : a.size === "medium" ? 3 : 2;
        for (let i = 0; i < craters; i++) {
            const ang = spin + seed * 0.37 + i * 2.1;
            const dist = a.radius * (0.2 + ((seed * (i + 3)) % 10) / 22);
            const cr = a.radius * (0.12 + ((seed * (i + 1)) % 7) / 50);
            const cx = a.x + Math.cos(ang) * dist, cy = a.y + Math.sin(ang) * dist;
            ctx.fillStyle = "rgba(41, 37, 36, 0.45)";
            ctx.beginPath();
            ctx.arc(cx, cy, cr, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "rgba(231, 229, 228, 0.25)";
            ctx.beginPath();
            ctx.arc(cx + cr * 0.25, cy + cr * 0.25, cr * 0.7, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    function drawHud(): void {
        bubblyPanel(ctx, 3, 3, CANVAS_W - 6, 24, { fill: "rgba(10, 8, 23, 0.72)", outline: CANVAS_COLORS.purple, radius: 8, lineWidth: 2 });
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(12, 600);
        ctx.textBaseline = "middle";
        ctx.fillText(`Score: ${score}   Lives: ${lives}   Wave: ${wave}`, 10, 15);
        ctx.textBaseline = "alphabetic";
    }

    function render(): void {
        drawSpace();

        for (const q of particles) {
            q.x += q.vx;
            q.y += q.vy;
            q.vx *= 0.97;
            q.vy *= 0.97;
            q.life++;
            ctx.globalAlpha = Math.max(0, 1 - q.life / q.max);
            ctx.fillStyle = q.color;
            ctx.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size);
        }
        ctx.globalAlpha = 1;
        particles = particles.filter((q) => q.life < q.max);

        // Laser bolts, streaked along their travel.
        ctx.lineCap = "round";
        for (const bullet of bullets) {
            const sp = Math.hypot(bullet.vx, bullet.vy) || 1;
            ctx.strokeStyle = "rgba(244, 114, 182, 0.45)";
            ctx.lineWidth = 6;
            ctx.beginPath();
            ctx.moveTo(bullet.x, bullet.y);
            ctx.lineTo(bullet.x - (bullet.vx / sp) * 10, bullet.y - (bullet.vy / sp) * 10);
            ctx.stroke();
            ctx.strokeStyle = "#fdf2f8";
            ctx.lineWidth = 2;
            ctx.stroke();
        }

        asteroids.forEach(drawAsteroid);
        drawShip();
        drawHud();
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
        ship = { x: CANVAS_W / 2, y: CANVAS_H / 2, vx: 0, vy: 0, angle: 0 };
        bullets = [];
        score = 0;
        lives = START_LIVES;
        wave = 0;
        invulnerableUntil = Date.now() + RESPAWN_INVULN_MS;
        spawnWave(4);

        running = true;
        hidePopup();
        if (rafId !== null) cancelAnimationFrame(rafId);
        loop();
    }

    function handleKeydown(event: KeyboardEvent): void {
        keysPressed[event.key] = true;
        if ([" ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "a", "s", "d"].includes(event.key)) {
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
        left: { stick: { axes: "xy", onMove: (x, y) => {
                keysPressed["ArrowLeft"] = x < -0.35;
                keysPressed["ArrowRight"] = x > 0.35;
                keysPressed["ArrowUp"] = y < -0.35; // push up to thrust
            } } },
        right: { buttons: [{ label: "FIRE", aria: "Fire", onDown: startFiring, onUp: stopFiring }] },
    });

    showHighScoreOnLoad();
    render();

    function showHighScoreOnLoad(): void {
        const best = getHighScore(HIGH_SCORE_KEY);
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
    }

    // Survive a reload: same score, lives and wave (the wave starts over), paused.
    interface Saved { score: number; lives: number; wave: number }
    const saved = loadGame<Saved>("rock-blaster");
    if (saved && saved.lives > 0 && saved.wave >= 0) {
        beginRun();
        ({ score, lives, wave } = saved);
        spawnWave(wave === 0 ? 4 : 3 + wave);
        pause.pause();
    }
    const keeper = autoSave<Saved>("rock-blaster", () => (running && lives > 0 ? { score, lives, wave } : null));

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
