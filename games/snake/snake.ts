import { getHighScore, updateHighScore } from "../../shared/highscore";
import { $ } from "../../src/dom";
import { setupResponsiveCanvas } from "../../shared/canvas-theme";
import { createTouchPad } from "../../shared/touch-pad";
import { createPause } from "../../shared/pause";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";

interface Point {
    x: number;
    y: number;
}

const HIGH_SCORE_KEY = "snake:best-score";
let CANVAS_W = 700;
let CANVAS_H = 500; // flexible: the board gains or loses rows to fit the screen

const TEMPLATE = `
<div class="page-shell">
    <h1>Snake Game</h1>
    <p>Use Arrow Keys or WASD to move</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="700" height="500"></canvas>
    </div>
    <p id="score">Score: 0</p>
    <p id="highScore" class="high-score">Best: 0</p>
    <div class="controls-row">
        <button id="actionBtn">Start</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => redraw(), {
        min: 0.62, max: 1.9, keep: "w", step: 20,
        onShape: (_w, h) => {
            CANVAS_H = h;
            if (!gameRunning) snake = createStartSnake();
            if (apple.y >= CANVAS_H) apple = getRandomApple();
        },
    });
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => gameRunning });
    const scoreEl = $<HTMLParagraphElement>(shadow, "#score");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");

    const gridSize = 20;
    // Head plus this many tail segments trailing behind it (to the left,
    // since every run starts heading right).
    const START_TAIL_LENGTH = 3;
    let snake: Point[] = createStartSnake();
    let direction = "RIGHT";
    let nextDirection = "RIGHT";
    let apple: Point = getRandomApple();
    let score = 0;
    let gameRunning = false;
    let gameInterval: ReturnType<typeof setInterval> | null = null;

    function createStartSnake(): Point[] {
        const head: Point = { x: 340, y: Math.floor(CANVAS_H / 2 / gridSize) * gridSize };
        return Array.from({ length: START_TAIL_LENGTH + 1 }, (_, i) => ({ x: head.x - i * gridSize, y: head.y }));
    }

    // Never drop the apple onto the snake itself.
    function getRandomApple(): Point {
        let point: Point;
        do {
            point = {
                x: Math.floor(Math.random() * (CANVAS_W / gridSize)) * gridSize,
                y: Math.floor(Math.random() * (CANVAS_H / gridSize)) * gridSize,
            };
        } while (snake.some((seg) => seg.x === point.x && seg.y === point.y));
        return point;
    }

    // --- Rendering ------------------------------------------------------------

    /** Checkered lawn with a dark hedge edge and a soft vignette. */
    function drawBoard(): void {
        for (let y = 0; y < CANVAS_H; y += gridSize) {
            for (let x = 0; x < CANVAS_W; x += gridSize) {
                ctx.fillStyle = ((x + y) / gridSize) % 2 === 0 ? "#4a9c3a" : "#43902f";
                ctx.fillRect(x, y, gridSize, gridSize);
            }
        }
        // Grass tufts, fixed per cell so they don't flicker.
        ctx.strokeStyle = "rgba(20, 60, 15, 0.35)";
        ctx.lineWidth = 1.2;
        for (let i = 0; i < 160; i++) {
            const x = (i * 97.3) % CANVAS_W, y = (i * 61.7 + (i % 7) * 13) % CANVAS_H;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x - 2, y - 5);
            ctx.moveTo(x, y);
            ctx.lineTo(x + 2, y - 4);
            ctx.stroke();
        }
        const vignette = ctx.createRadialGradient(CANVAS_W / 2, CANVAS_H / 2, CANVAS_H * 0.3, CANVAS_W / 2, CANVAS_H / 2, CANVAS_W * 0.7);
        vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
        vignette.addColorStop(1, "rgba(0, 30, 0, 0.35)");
        ctx.fillStyle = vignette;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        ctx.strokeStyle = "#1f4d17";
        ctx.lineWidth = 6;
        ctx.strokeRect(3, 3, CANVAS_W - 6, CANVAS_H - 6);
    }

    const center = (p: Point): Point => ({ x: p.x + gridSize / 2, y: p.y + gridSize / 2 });

    /** One smooth body through the segment centers, thinning toward the tail. */
    function drawSnake(): void {
        const pts = snake.map(center);
        const n = pts.length;
        // Shadow
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(0, 0, 0, 0.25)";
        ctx.lineWidth = gridSize * 0.8;
        ctx.beginPath();
        pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x + 3, p.y + 4) : ctx.lineTo(p.x + 3, p.y + 4)));
        ctx.stroke();
        // Body: draw tail-to-head segment by segment so it can taper.
        for (let i = n - 1; i > 0; i--) {
            const a = pts[i], b = pts[i - 1];
            const w = gridSize * (0.5 + 0.32 * (1 - i / n));
            ctx.strokeStyle = "#14532d";
            ctx.lineWidth = w + 3;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
        }
        for (let i = n - 1; i > 0; i--) {
            const a = pts[i], b = pts[i - 1];
            const w = gridSize * (0.5 + 0.32 * (1 - i / n));
            ctx.strokeStyle = i % 2 === 0 ? "#22c55e" : "#16a34a";
            ctx.lineWidth = w;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
            // Scale pattern: a darker diamond on each segment, a light ridge highlight.
            const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
            ctx.fillStyle = "rgba(20, 83, 45, 0.55)";
            ctx.beginPath();
            ctx.moveTo(mx, my - w * 0.28);
            ctx.lineTo(mx + w * 0.22, my);
            ctx.lineTo(mx, my + w * 0.28);
            ctx.lineTo(mx - w * 0.22, my);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "rgba(220, 252, 231, 0.35)";
            ctx.beginPath();
            ctx.arc(mx - w * 0.15, my - w * 0.18, w * 0.1, 0, Math.PI * 2);
            ctx.fill();
        }
        drawHead(pts[0], n > 1 ? pts[1] : { x: pts[0].x - 1, y: pts[0].y });
    }

    function drawHead(h: Point, neck: Point): void {
        const ang = Math.atan2(h.y - neck.y, h.x - neck.x);
        ctx.save();
        ctx.translate(h.x, h.y);
        ctx.rotate(ang);
        const r = gridSize * 0.52;
        // Tongue flicks out every so often.
        if (Math.floor(Date.now() / 220) % 5 === 0) {
            ctx.strokeStyle = "#dc2626";
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(r * 0.9, 0);
            ctx.lineTo(r * 1.6, 0);
            ctx.lineTo(r * 1.85, -r * 0.2);
            ctx.moveTo(r * 1.6, 0);
            ctx.lineTo(r * 1.85, r * 0.2);
            ctx.stroke();
        }
        const g = ctx.createRadialGradient(-r * 0.2, -r * 0.3, 1, 0, 0, r * 1.2);
        g.addColorStop(0, "#4ade80");
        g.addColorStop(1, "#15803d");
        ctx.fillStyle = g;
        ctx.strokeStyle = "#14532d";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(r * 0.15, 0, r * 1.05, r * 0.85, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        for (const side of [-1, 1]) {
            ctx.fillStyle = "#fefce8";
            ctx.beginPath();
            ctx.arc(r * 0.45, side * r * 0.42, r * 0.28, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#111827";
            ctx.beginPath();
            ctx.ellipse(r * 0.52, side * r * 0.42, r * 0.09, r * 0.2, 0, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    function drawApple(): void {
        const cx = apple.x + gridSize / 2;
        const cy = apple.y + gridSize / 2 + 1;
        const r = gridSize * 0.42;
        // Gentle bob so it catches the eye.
        const bob = Math.sin(Date.now() / 250) * 1.2;
        ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
        ctx.beginPath();
        ctx.ellipse(cx + 2, cy + r * 0.9, r * 0.9, r * 0.35, 0, 0, Math.PI * 2);
        ctx.fill();
        const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4 + bob, 1, cx, cy + bob, r * 1.2);
        g.addColorStop(0, "#fca5a5");
        g.addColorStop(0.35, "#ef4444");
        g.addColorStop(1, "#7f1d1d");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx - r * 0.3, cy + bob, r * 0.75, 0, Math.PI * 2);
        ctx.arc(cx + r * 0.3, cy + bob, r * 0.75, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#5b3410";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy - r * 0.6 + bob);
        ctx.quadraticCurveTo(cx + 1, cy - r * 1.1 + bob, cx + 3, cy - r * 1.3 + bob);
        ctx.stroke();
        ctx.fillStyle = "#22c55e";
        ctx.beginPath();
        ctx.ellipse(cx + 6, cy - r * 1.05 + bob, 4.5, 2.2, -0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(255, 255, 255, 0.6)";
        ctx.beginPath();
        ctx.ellipse(cx - r * 0.45, cy - r * 0.3 + bob, r * 0.18, r * 0.28, -0.5, 0, Math.PI * 2);
        ctx.fill();
    }

    function moveSnake(): void {
        if (!gameRunning) return;

        const head: Point = { ...snake[0] };
        direction = nextDirection;

        switch (direction) {
            case "UP": head.y -= gridSize; break;
            case "DOWN": head.y += gridSize; break;
            case "LEFT": head.x -= gridSize; break;
            case "RIGHT": head.x += gridSize; break;
        }

        if (head.x < 0 || head.y < 0 || head.x >= CANVAS_W || head.y >= CANVAS_H) {
            endGame();
            return;
        }

        for (let i = 1; i < snake.length; i++) {
            if (snake[i].x === head.x && snake[i].y === head.y) {
                endGame();
                return;
            }
        }

        const ateApple = head.x === apple.x && head.y === apple.y;
        if (!ateApple) snake.pop();
        snake.unshift(head);
        if (ateApple) {
            score++;
            // Placed after the head moves so the new apple can't land under it.
            apple = getRandomApple();
        }
    }

    function endGame(): void {
        gameRunning = false;
        if (gameInterval) clearInterval(gameInterval);
        scoreEl.textContent = `Game Over! Final Score: ${score}`;

        const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, score, "max");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);
    }

    function beginRun(): void {
        if (gameInterval) clearInterval(gameInterval);
        snake = createStartSnake();
        direction = "RIGHT";
        nextDirection = "RIGHT";
        apple = getRandomApple();
        score = 0;
        scoreEl.textContent = "Score: 0";
        highScoreEl.classList.remove("is-new-record");
        highScoreEl.textContent = `Best: ${getHighScore(HIGH_SCORE_KEY) ?? 0}`;

        gameRunning = true;
        gameInterval = setInterval(updateGame, 150);
        actionBtn.textContent = "Restart";
    }

    function redraw(): void {
        drawBoard();
        drawApple();
        drawSnake();
    }

    // Animate between moves (apple bob, tongue flick).
    let rafId = 0;
    const animate = (): void => {
        redraw();
        rafId = requestAnimationFrame(animate);
    };
    rafId = requestAnimationFrame(animate);

    function updateGame(): void {
        if (pause.paused) return;
        moveSnake();
        scoreEl.textContent = `Score: ${score}`;
    }

    function setDirection(dir: "UP" | "DOWN" | "LEFT" | "RIGHT"): void {
        if (dir === "UP" && direction !== "DOWN") nextDirection = "UP";
        else if (dir === "DOWN" && direction !== "UP") nextDirection = "DOWN";
        else if (dir === "LEFT" && direction !== "RIGHT") nextDirection = "LEFT";
        else if (dir === "RIGHT" && direction !== "LEFT") nextDirection = "RIGHT";
    }

    function changeDirection(event: KeyboardEvent): void {
        const key = event.key;

        if (key === "ArrowUp" || key === "w") setDirection("UP");
        else if (key === "ArrowDown" || key === "s") setDirection("DOWN");
        else if (key === "ArrowLeft" || key === "a") setDirection("LEFT");
        else if (key === "ArrowRight" || key === "d") setDirection("RIGHT");
    }

    document.addEventListener("keydown", changeDirection);
    actionBtn.addEventListener("click", beginRun);
    // Touch: steer with the joystick (strongest axis wins).
    const pad = createTouchPad(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), {
        left: {
            stick: {
                onMove: (x, y) => {
                    if (Math.max(Math.abs(x), Math.abs(y)) < 0.45) return;
                    if (Math.abs(x) > Math.abs(y)) setDirection(x > 0 ? "RIGHT" : "LEFT");
                    else setDirection(y > 0 ? "DOWN" : "UP");
                },
            },
        },
    });

    highScoreEl.textContent = `Best: ${getHighScore(HIGH_SCORE_KEY) ?? 0}`;

    // Survive a reload: carry on the same snake, paused.
    interface Saved { snake: Point[]; direction: string; apple: Point; score: number }
    const saved = loadGame<Saved>("snake");
    if (saved && Array.isArray(saved.snake) && saved.snake.length > 0 && saved.apple) {
        beginRun();
        ({ snake, direction, apple, score } = saved);
        nextDirection = direction;
        scoreEl.textContent = `Score: ${score}`;
        pause.pause();
    }
    const keeper = autoSave<Saved>("snake", () => (gameRunning ? { snake, direction, apple, score } : null), 1000);

    return () => {
        keeper.stop();
        pause.destroy();
        cancelAnimationFrame(rafId);
        pad.destroy();
        if (gameInterval) clearInterval(gameInterval);
        document.removeEventListener("keydown", changeDirection);
        destroyCanvas();
    };
}
