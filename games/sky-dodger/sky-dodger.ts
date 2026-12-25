import { getHighScore, updateHighScore } from "../../shared/highscore";
import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";

const HIGH_SCORE_KEY = "sky-dodger:best-score";

let CANVAS_W = 400; // flexible: you see further ahead on wide screens
const CANVAS_H = 600;
const GRAVITY = 0.35;
const FLAP_VELOCITY = -6.5;
const BIRD_X = 90;
const BIRD_R = 12;
const PIPE_WIDTH = 60;
const PIPE_GAP = 150;
const PIPE_SPACING = 220;
const PIPE_SPEED = 2.6;
const GROUND_H = 18; // grass strip along the bottom (it's solid)

interface Pipe {
    x: number;
    gapY: number;
    passed: boolean;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Sky Dodger</h1>
    <p>Click, tap, or press Space to flap and dodge the pillars</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="400" height="600"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready to fly?</p>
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
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render(), { min: 0.58, max: 1.8, keep: "h", onShape: (w) => { CANVAS_W = w; } });
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => running });
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");

    let birdY = CANVAS_H / 2;
    let velocity = 0;
    let pipes: Pipe[] = [];
    let score = 0;
    let running = false;
    let popupVisible = true;
    let rafId: number | null = null;
    let scroll = 0; // distance flown, for parallax scenery
    let frame = 0;

    function randomGapY(): number {
        const margin = 60;
        return margin + Math.random() * (CANVAS_H - GROUND_H - margin * 2 - PIPE_GAP);
    }

    function resetState(): void {
        birdY = CANVAS_H / 2;
        velocity = 0;
        pipes = [{ x: CANVAS_W + 100, gapY: randomGapY(), passed: false }];
        score = 0;

        const best = getHighScore(HIGH_SCORE_KEY);
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
        highScoreEl.classList.remove("is-new-record");

        render();
    }

    function showPopup(message: string, buttonLabel: string): void {
        popupMessageEl.textContent = message;
        actionBtn.textContent = buttonLabel;
        popupEl.classList.remove("hidden");
        popupVisible = true;
    }

    function hidePopup(): void {
        popupEl.classList.add("hidden");
        popupVisible = false;
    }

    // The popup's own button only resets the field and gets it ready — it
    // does not start flying. The player's next click/tap/Space is the first jump.
    function resetAndWait(): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        resetState();
        hidePopup();
    }

    function flap(): void {
        velocity = FLAP_VELOCITY;
    }

    function beginRun(): void {
        running = true;
        flap();
        if (rafId !== null) cancelAnimationFrame(rafId);
        loop();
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

    function update(): void {
        scroll += PIPE_SPEED;
        frame++;
        velocity += GRAVITY;
        birdY += velocity;

        if (birdY - BIRD_R < 0) {
            birdY = BIRD_R;
            velocity = 0;
        }
        if (birdY + BIRD_R >= CANVAS_H - GROUND_H) {
            endGame();
            return;
        }

        for (const pipe of pipes) {
            pipe.x -= PIPE_SPEED;
        }

        if (pipes.length === 0 || pipes[pipes.length - 1].x <= CANVAS_W - PIPE_SPACING) {
            pipes.push({ x: CANVAS_W, gapY: randomGapY(), passed: false });
        }

        pipes = pipes.filter((p) => p.x + PIPE_WIDTH > 0);

        for (const pipe of pipes) {
            const inXRange = BIRD_X + BIRD_R > pipe.x && BIRD_X - BIRD_R < pipe.x + PIPE_WIDTH;
            const inGap = birdY - BIRD_R > pipe.gapY && birdY + BIRD_R < pipe.gapY + PIPE_GAP;
            if (inXRange && !inGap) {
                endGame();
                return;
            }

            if (!pipe.passed && pipe.x + PIPE_WIDTH < BIRD_X) {
                pipe.passed = true;
                score++;
            }
        }
    }

    function drawHud(): void {
        ctx.font = canvasFont(30, 700);
        ctx.textBaseline = "top";
        ctx.textAlign = "center";
        ctx.lineWidth = 5;
        ctx.strokeStyle = "rgba(30, 20, 60, 0.8)";
        ctx.strokeText(String(score), CANVAS_W / 2, 18);
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.fillText(String(score), CANVAS_W / 2, 18);
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
    }

    // --- Scenery (parallax: sky, sun, clouds, mountains, city, grass) -------

    const wrap = (v: number, m: number): number => ((v % m) + m) % m;

    function drawSky(): void {
        const sky = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
        sky.addColorStop(0, "#2b1b5a");
        sky.addColorStop(0.45, "#7a3f8f");
        sky.addColorStop(0.75, "#e0787a");
        sky.addColorStop(1, "#f6b37a");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        // Sun
        const sunX = CANVAS_W * 0.72, sunY = CANVAS_H * 0.62;
        const glow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 140);
        glow.addColorStop(0, "rgba(255, 230, 160, 0.9)");
        glow.addColorStop(0.3, "rgba(255, 200, 120, 0.35)");
        glow.addColorStop(1, "rgba(255, 180, 120, 0)");
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        ctx.fillStyle = "#ffe6a8";
        ctx.beginPath();
        ctx.arc(sunX, sunY, 42, 0, Math.PI * 2);
        ctx.fill();
        // Clouds (slow)
        for (let i = 0; i < 5; i++) {
            const span = CANVAS_W + 200;
            const x = wrap(i * 170 - scroll * 0.15, span) - 100;
            const y = 50 + ((i * 83) % 180);
            ctx.fillStyle = "rgba(255, 240, 245, 0.55)";
            for (const [ox, oy, r] of [[0, 0, 22], [20, 5, 17], [-20, 7, 15], [6, -9, 16]]) {
                ctx.beginPath();
                ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        // Far mountains
        ridge(0.2, CANVAS_H - 150, 70, "#5b3a7a", 0.008);
        // City skyline
        ctx.fillStyle = "#3c2758";
        for (let i = 0; i < 16; i++) {
            const span = 34 * 16;
            const x = wrap(i * 34 - scroll * 0.4, span) - 34;
            const h = 50 + ((i * 47) % 70);
            ctx.fillRect(x, CANVAS_H - GROUND_H - h, 28, h);
            ctx.fillStyle = "rgba(255, 214, 140, 0.55)";
            for (let wy = CANVAS_H - GROUND_H - h + 8; wy < CANVAS_H - GROUND_H - 8; wy += 12) {
                if ((i + wy) % 3 === 0) ctx.fillRect(x + 6, wy, 4, 5);
                if ((i * 7 + wy) % 4 === 0) ctx.fillRect(x + 17, wy, 4, 5);
            }
            ctx.fillStyle = "#3c2758";
        }
    }

    function ridge(parallax: number, base: number, amp: number, color: string, freq: number): void {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, CANVAS_H);
        for (let x = 0; x <= CANVAS_W; x += 8) {
            const wx = x + scroll * parallax;
            ctx.lineTo(x, base - Math.abs(Math.sin(wx * freq)) * amp - Math.sin(wx * freq * 2.3) * amp * 0.25);
        }
        ctx.lineTo(CANVAS_W, CANVAS_H);
        ctx.fill();
    }

    function drawGround(): void {
        const y = CANVAS_H - GROUND_H;
        ctx.fillStyle = "#3f8f3a";
        ctx.fillRect(0, y, CANVAS_W, GROUND_H);
        ctx.fillStyle = "#5fb34f";
        ctx.fillRect(0, y, CANVAS_W, 4);
        ctx.fillStyle = "#2f6f2b";
        for (let i = 0; i < 30; i++) {
            const x = wrap(i * 24 - scroll, CANVAS_W + 24) - 12;
            ctx.fillRect(x, y + 8, 12, 3);
        }
    }

    /** A stone pillar with brickwork and a capstone at its open end. */
    function drawPillar(x: number, y: number, w: number, h: number, capAtBottom: boolean): void {
        if (h <= 0) return;
        const g = ctx.createLinearGradient(x, 0, x + w, 0);
        g.addColorStop(0, "#5b4a7d");
        g.addColorStop(0.35, "#9c88c9");
        g.addColorStop(0.7, "#7a66a8");
        g.addColorStop(1, "#4a3b68");
        ctx.fillStyle = g;
        ctx.fillRect(x, y, w, h);
        // Bricks
        ctx.strokeStyle = "rgba(40, 28, 70, 0.45)";
        ctx.lineWidth = 1.5;
        const top = capAtBottom ? y + h : y;
        for (let row = 0; row * 16 < h; row++) {
            const by = capAtBottom ? top - (row + 1) * 16 : top + row * 16;
            ctx.beginPath();
            ctx.moveTo(x, by);
            ctx.lineTo(x + w, by);
            const off = row % 2 === 0 ? 0 : w / 2;
            for (let bx = x + off; bx < x + w; bx += w / 2) {
                ctx.moveTo(bx, by);
                ctx.lineTo(bx, by + 16);
            }
            ctx.stroke();
        }
        // Capstone
        const capY = capAtBottom ? y + h - 16 : y;
        const cg = ctx.createLinearGradient(x - 6, 0, x + w + 6, 0);
        cg.addColorStop(0, "#6c5a92");
        cg.addColorStop(0.4, "#c8b8ee");
        cg.addColorStop(1, "#5b4a7d");
        ctx.fillStyle = cg;
        ctx.fillRect(x - 6, capY, w + 12, 16);
        ctx.strokeStyle = "rgba(30, 20, 55, 0.7)";
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 6, capY, w + 12, 16);
        ctx.strokeRect(x, y, w, h);
    }

    /** The bird: tilts with its speed and beats its wings. */
    function drawBird(): void {
        const tilt = Math.max(-0.5, Math.min(1.1, velocity * 0.08));
        const flapPhase = running ? Math.sin(frame * 0.5) : Math.sin(Date.now() / 120);
        ctx.save();
        ctx.translate(BIRD_X, birdY);
        ctx.rotate(tilt);
        // Shadow-ish outline + body
        const body = ctx.createRadialGradient(-4, -5, 2, 0, 0, BIRD_R * 1.4);
        body.addColorStop(0, "#fff7c2");
        body.addColorStop(0.5, "#fbbf24");
        body.addColorStop(1, "#d97706");
        ctx.fillStyle = body;
        ctx.strokeStyle = "#7c2d12";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 0, BIRD_R * 1.15, BIRD_R, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Tail feathers
        ctx.fillStyle = "#b45309";
        ctx.beginPath();
        ctx.moveTo(-BIRD_R * 1.05, -2);
        ctx.lineTo(-BIRD_R * 1.7, -7);
        ctx.lineTo(-BIRD_R * 1.55, 1);
        ctx.lineTo(-BIRD_R * 1.75, 6);
        ctx.lineTo(-BIRD_R * 1.05, 3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Belly
        ctx.fillStyle = "#fef3c7";
        ctx.beginPath();
        ctx.ellipse(2, BIRD_R * 0.4, BIRD_R * 0.7, BIRD_R * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        // Wing (flaps)
        ctx.save();
        ctx.translate(-3, 0);
        ctx.rotate(-0.3 + flapPhase * 0.7);
        ctx.fillStyle = "#f59e0b";
        ctx.beginPath();
        ctx.ellipse(-4, -2, BIRD_R * 0.85, BIRD_R * 0.45, -0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        // Eye
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(BIRD_R * 0.45, -BIRD_R * 0.35, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#111827";
        ctx.beginPath();
        ctx.arc(BIRD_R * 0.55, -BIRD_R * 0.35, 2, 0, Math.PI * 2);
        ctx.fill();
        // Beak
        ctx.fillStyle = "#f97316";
        ctx.beginPath();
        ctx.moveTo(BIRD_R * 0.95, -3);
        ctx.lineTo(BIRD_R * 1.6, 1);
        ctx.lineTo(BIRD_R * 0.95, 4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }

    function render(): void {
        drawSky();
        for (const pipe of pipes) {
            drawPillar(pipe.x, 0, PIPE_WIDTH, pipe.gapY, true);
            drawPillar(pipe.x, pipe.gapY + PIPE_GAP, PIPE_WIDTH, CANVAS_H - GROUND_H - (pipe.gapY + PIPE_GAP), false);
        }
        drawGround();
        drawBird();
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

    // A click/tap or Space press flaps mid-run, and is the "first jump" that
    // actually starts flying once the popup has been dismissed and reset.
    function handleInput(): void {
        if (popupVisible) return;
        if (running) {
            flap();
        } else {
            beginRun();
        }
    }

    function handleKeydown(event: KeyboardEvent): void {
        if (event.key === " ") {
            event.preventDefault();
            handleInput();
        }
    }

    function handlePointerDown(): void {
        handleInput();
    }

    document.addEventListener("keydown", handleKeydown);
    canvas.addEventListener("pointerdown", handlePointerDown);
    actionBtn.addEventListener("click", resetAndWait);

    resetState();

    // Survive a reload: keep the score and wait at a fresh start for your next tap.
    const saved = loadGame<{ score: number }>("sky-dodger");
    if (saved && saved.score > 0) {
        resetAndWait();
        score = saved.score | 0;
        render();
    }
    // Kept while flying, and while waiting to carry on from a reload.
    const keeper = autoSave("sky-dodger", () => (running || (popupVisible === false && score > 0) ? { score } : null));

    return () => {
        keeper.stop();
        pause.destroy();
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        document.removeEventListener("keydown", handleKeydown);
        destroyCanvas();
    };
}
