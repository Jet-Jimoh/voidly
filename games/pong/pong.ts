import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { playSuccess, playFail } from "../../shared/sound";
import { wireDifficultyButtons, type Difficulty } from "../../shared/difficulty";
import { createPause } from "../../shared/pause";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";

const CANVAS_W = 600;
const CANVAS_H = 400;
const PADDLE_W = 10;
const PADDLE_H = 80;
const PADDLE_MARGIN = 20;
const BALL_R = 8;
const PADDLE_SPEED = 6;
// Top speed the bot's paddle can move per frame — this alone makes easy
// feel sluggish and hard feel snappy. BOT_AIM_ERROR is a one-time misjudge
// of where the ball's headed, rerolled only when the ball starts traveling
// toward the bot (not every frame — re-rolling every frame is what caused
// the paddle to vibrate, since the target point would jump around faster
// than the paddle could settle on it).
const BOT_MAX_SPEED: Record<Difficulty, number> = { easy: 3.5, medium: 5, hard: 7.5 };
const BOT_AIM_ERROR: Record<Difficulty, number> = { easy: 42, medium: 16, hard: 3 };
const BALL_BASE_SPEED = 5;
const MAX_BALL_SPEED = 11;
const WIN_SCORE = 7;
const TALLY_KEY_PREFIX = "ai-games:pong:tally";

type Mode = "1p" | "2p";

interface Tally {
    p1: number;
    p2: number;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Pong</h1>
    <p id="modeHint">Drag your side, or Player 1: W/S — Player 2: Arrow Up/Down — first to ${WIN_SCORE} wins</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready?</p>
                <p id="tally">Player 1: 0 | Player 2: 0</p>
                <button id="actionBtn" class="btn-danger">Start</button>
            </div>
        </div>
    </div>
    <div class="controls-row">
        <button id="mode1pBtn" class="mode-btn">1 Player</button>
        <button id="mode2pBtn" class="mode-btn">2 Player</button>
    </div>
    <div class="controls-row" id="difficultyRow">
        <button id="diffEasyBtn" class="mode-btn">Easy</button>
        <button id="diffMediumBtn" class="mode-btn">Medium</button>
        <button id="diffHardBtn" class="mode-btn">Hard</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render());
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => running });
    const modeHintEl = $<HTMLParagraphElement>(shadow, "#modeHint");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const tallyEl = $<HTMLParagraphElement>(shadow, "#tally");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const mode1pBtn = $<HTMLButtonElement>(shadow, "#mode1pBtn");
    const mode2pBtn = $<HTMLButtonElement>(shadow, "#mode2pBtn");
    const difficultyRowEl = $<HTMLDivElement>(shadow, "#difficultyRow");

    let mode: Mode = "2p";
    let difficulty: Difficulty = "medium";
    let tally = loadTally();

    const highlightDifficulty = wireDifficultyButtons(
        {
            easy: $<HTMLButtonElement>(shadow, "#diffEasyBtn"),
            medium: $<HTMLButtonElement>(shadow, "#diffMediumBtn"),
            hard: $<HTMLButtonElement>(shadow, "#diffHardBtn"),
        },
        (next) => {
            difficulty = next;
            highlightDifficulty(difficulty);
            tally = loadTally();
            renderTally();
            running = false;
            if (rafId !== null) cancelAnimationFrame(rafId);
            clearCountdownTimer();
            countdownValue = null;
            resetMatch();
            showPopup("Ready?", "Start");
        }
    );
    let leftPaddleY = (CANVAS_H - PADDLE_H) / 2;
    let rightPaddleY = (CANVAS_H - PADDLE_H) / 2;
    let ballX = CANVAS_W / 2;
    let ballY = CANVAS_H / 2;
    let ballDX = 0;
    let ballDY = 0;
    let botAimError = 0;
    let ballWasHeadingRight = false;
    let leftScore = 0;
    let rightScore = 0;
    let running = false;
    let rafId: number | null = null;
    let countdownValue: number | null = null;
    let countdownTimer: ReturnType<typeof setTimeout> | null = null;
    const keysPressed: Record<string, boolean> = {};

    function tallyKey(): string {
        return mode === "1p" ? `${TALLY_KEY_PREFIX}:1p:${difficulty}` : `${TALLY_KEY_PREFIX}:2p`;
    }

    function loadTally(): Tally {
        try {
            const raw = localStorage.getItem(tallyKey());
            if (!raw) return { p1: 0, p2: 0 };
            return JSON.parse(raw) as Tally;
        } catch {
            return { p1: 0, p2: 0 };
        }
    }

    function saveTally(): void {
        localStorage.setItem(tallyKey(), JSON.stringify(tally));
    }

    function renderTally(): void {
        const p1Label = mode === "1p" ? "You" : "Player 1";
        const p2Label = mode === "1p" ? "Bot" : "Player 2";
        tallyEl.textContent = `${p1Label}: ${tally.p1} | ${p2Label}: ${tally.p2}`;
    }

    function showPopup(message: string, buttonLabel: string): void {
        popupMessageEl.textContent = message;
        actionBtn.textContent = buttonLabel;
        popupEl.classList.remove("hidden");
    }

    function hidePopup(): void {
        popupEl.classList.add("hidden");
    }

    function clamp(value: number, min: number, max: number): number {
        return Math.min(Math.max(value, min), max);
    }

    function centerBall(): void {
        ballX = CANVAS_W / 2;
        ballY = CANVAS_H / 2;
        ballDX = 0;
        ballDY = 0;
    }

    function serveBall(direction: 1 | -1): void {
        ballX = CANVAS_W / 2;
        ballY = CANVAS_H / 2;
        const angle = (Math.random() - 0.5) * 0.6;
        ballDX = direction * BALL_BASE_SPEED * Math.cos(angle);
        ballDY = BALL_BASE_SPEED * Math.sin(angle);
    }

    function clearCountdownTimer(): void {
        if (countdownTimer !== null) {
            clearTimeout(countdownTimer);
            countdownTimer = null;
        }
    }

    // Freezes the ball at center showing 3, 2, 1 before handing off to
    // onComplete (which actually serves it) — runs on its own timer rather
    // than counting frames so it stays exact regardless of frame rate.
    function startCountdown(onComplete: () => void): void {
        clearCountdownTimer();
        countdownValue = 3;
        render();
        countdownTimer = setTimeout(function tick() {
            countdownValue = (countdownValue ?? 1) - 1;
            if (countdownValue <= 0) {
                countdownValue = null;
                countdownTimer = null;
                onComplete();
            } else {
                render();
                countdownTimer = setTimeout(tick, 700);
            }
        }, 700);
    }

    function resetMatch(): void {
        leftScore = 0;
        rightScore = 0;
        leftPaddleY = (CANVAS_H - PADDLE_H) / 2;
        rightPaddleY = (CANVAS_H - PADDLE_H) / 2;
        ballWasHeadingRight = false;
        centerBall();
        render();
    }

    function bounceOffPaddle(paddleY: number, dir: 1 | -1): void {
        const hitPos = (ballY - paddleY) / PADDLE_H;
        const angle = (hitPos - 0.5) * (Math.PI * 0.35);
        const speed = Math.min(Math.hypot(ballDX, ballDY) * 1.05, MAX_BALL_SPEED);
        ballDX = dir * speed * Math.cos(angle);
        ballDY = speed * Math.sin(angle);
    }

    // Rerolls the bot's aim misjudge only at the moment the ball starts
    // heading toward it — not every frame, which is what made the paddle
    // vibrate (the target point would jump around faster than the paddle
    // could ever settle on it).
    function maybeRerollBotAim(): void {
        const headingRight = ballDX > 0;
        if (headingRight && !ballWasHeadingRight) {
            botAimError = (Math.random() - 0.5) * 2 * BOT_AIM_ERROR[difficulty];
        }
        ballWasHeadingRight = headingRight;
    }

    function updateBotPaddle(): void {
        const maxSpeed = BOT_MAX_SPEED[difficulty];
        const target = clamp(ballY + botAimError - PADDLE_H / 2, 0, CANVAS_H - PADDLE_H);
        const step = clamp(target - rightPaddleY, -maxSpeed, maxSpeed);
        rightPaddleY += step;
    }

    function update(): void {
        if (keysPressed["w"] || keysPressed["W"]) leftPaddleY -= PADDLE_SPEED;
        if (keysPressed["s"] || keysPressed["S"]) leftPaddleY += PADDLE_SPEED;

        if (mode === "2p") {
            if (keysPressed["ArrowUp"]) rightPaddleY -= PADDLE_SPEED;
            if (keysPressed["ArrowDown"]) rightPaddleY += PADDLE_SPEED;
        } else {
            if (keysPressed["ArrowUp"]) leftPaddleY -= PADDLE_SPEED;
            if (keysPressed["ArrowDown"]) leftPaddleY += PADDLE_SPEED;
            maybeRerollBotAim();
            updateBotPaddle();
        }

        leftPaddleY = clamp(leftPaddleY, 0, CANVAS_H - PADDLE_H);
        rightPaddleY = clamp(rightPaddleY, 0, CANVAS_H - PADDLE_H);

        if (countdownValue !== null) return;

        ballX += ballDX;
        ballY += ballDY;

        if (ballY - BALL_R <= 0 || ballY + BALL_R >= CANVAS_H) {
            ballDY *= -1;
            ballY = clamp(ballY, BALL_R, CANVAS_H - BALL_R);
        }

        if (
            ballDX < 0 &&
            ballX - BALL_R <= PADDLE_MARGIN + PADDLE_W &&
            ballX - BALL_R >= PADDLE_MARGIN &&
            ballY >= leftPaddleY &&
            ballY <= leftPaddleY + PADDLE_H
        ) {
            bounceOffPaddle(leftPaddleY, 1);
        }

        if (
            ballDX > 0 &&
            ballX + BALL_R >= CANVAS_W - PADDLE_MARGIN - PADDLE_W &&
            ballX + BALL_R <= CANVAS_W - PADDLE_MARGIN &&
            ballY >= rightPaddleY &&
            ballY <= rightPaddleY + PADDLE_H
        ) {
            bounceOffPaddle(rightPaddleY, -1);
        }

        if (ballX < 0) {
            rightScore++;
            handlePoint();
        } else if (ballX > CANVAS_W) {
            leftScore++;
            handlePoint();
        }
    }

    function handlePoint(): void {
        if (leftScore >= WIN_SCORE || rightScore >= WIN_SCORE) {
            endGame(leftScore > rightScore);
            return;
        }
        const direction: 1 | -1 = ballX < 0 ? 1 : -1;
        centerBall();
        startCountdown(() => serveBall(direction));
    }

    function endGame(leftWon: boolean): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);

        if (leftWon) tally.p1++;
        else tally.p2++;
        saveTally();
        renderTally();

        const winnerLabel = mode === "1p" ? (leftWon ? "You" : "Bot") : leftWon ? "Player 1" : "Player 2";
        const verb = winnerLabel === "You" ? "win" : "wins";
        render();
        showPopup(`${winnerLabel} ${verb}! ${leftScore}-${rightScore}`, "Restart");

        if (mode === "1p") {
            if (leftWon) playSuccess();
            else playFail();
        } else {
            playSuccess();
        }
    }

    // --- Rendering: neon arcade table -----------------------------------------

    const trail: { x: number; y: number }[] = [];
    let sparks: { x: number; y: number; vx: number; vy: number; life: number; color: string }[] = [];
    let lastDX = 0;
    let lastFrameAt = 0;
    const LEFT_COLOR = "#38bdf8";
    const RIGHT_COLOR = "#c084fc";

    function drawHud(): void {
        // Big translucent scores on each half
        ctx.textBaseline = "top";
        ctx.textAlign = "center";
        ctx.font = canvasFont(64, 800);
        ctx.shadowBlur = 18;
        ctx.shadowColor = LEFT_COLOR;
        ctx.fillStyle = "rgba(56, 189, 248, 0.35)";
        ctx.fillText(String(leftScore), CANVAS_W / 4, 18);
        ctx.shadowColor = RIGHT_COLOR;
        ctx.fillStyle = "rgba(192, 132, 252, 0.35)";
        ctx.fillText(String(rightScore), (CANVAS_W * 3) / 4, 18);
        ctx.shadowBlur = 0;
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
    }

    function glowPaddle(x: number, y: number, color: string, light: string): void {
        ctx.save();
        ctx.shadowColor = color;
        ctx.shadowBlur = 22;
        const g = ctx.createLinearGradient(x, 0, x + PADDLE_W, 0);
        g.addColorStop(0, light);
        g.addColorStop(1, color);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect(x, y, PADDLE_W, PADDLE_H, PADDLE_W / 2);
        ctx.fill();
        ctx.restore();
        // Bright core line
        ctx.fillStyle = "rgba(255, 255, 255, 0.7)";
        ctx.beginPath();
        ctx.roundRect(x + PADDLE_W / 2 - 1.5, y + 8, 3, PADDLE_H - 16, 1.5);
        ctx.fill();
    }

    function render(): void {
        const now = performance.now();
        const moving = running && (ballDX !== 0 || ballDY !== 0);
        // Hits: the ball changed direction since the last frame → sparks.
        if (moving && lastDX !== 0 && Math.sign(ballDX) !== Math.sign(lastDX)) {
            const color = ballDX > 0 ? LEFT_COLOR : RIGHT_COLOR;
            for (let i = 0; i < 14; i++) {
                const a = (Math.random() - 0.5) * 2.2 + (ballDX > 0 ? 0 : Math.PI);
                const sp = 1 + Math.random() * 3.5;
                sparks.push({ x: ballX, y: ballY, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 22 + Math.random() * 10, color });
            }
        }
        lastDX = ballDX;
        if (now - lastFrameAt > 12) {
            lastFrameAt = now;
            if (moving) trail.push({ x: ballX, y: ballY });
            while (trail.length > (moving ? 12 : 0)) trail.shift();
            for (const s2 of sparks) { s2.x += s2.vx; s2.y += s2.vy; s2.vx *= 0.94; s2.vy *= 0.94; s2.life--; }
            sparks = sparks.filter((s2) => s2.life > 0);
        }

        // Table
        const bg = ctx.createRadialGradient(CANVAS_W / 2, CANVAS_H / 2, 40, CANVAS_W / 2, CANVAS_H / 2, CANVAS_W * 0.7);
        bg.addColorStop(0, "#14123a");
        bg.addColorStop(1, "#05040f");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        ctx.strokeStyle = "rgba(129, 140, 248, 0.07)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = 0; x <= CANVAS_W; x += 30) { ctx.moveTo(x, 0); ctx.lineTo(x, CANVAS_H); }
        for (let y = 0; y <= CANVAS_H; y += 30) { ctx.moveTo(0, y); ctx.lineTo(CANVAS_W, y); }
        ctx.stroke();
        // Glowing rails top and bottom
        for (const y of [3, CANVAS_H - 3]) {
            ctx.strokeStyle = "rgba(167, 139, 250, 0.6)";
            ctx.shadowColor = "#a78bfa";
            ctx.shadowBlur = 12;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(CANVAS_W, y);
            ctx.stroke();
        }
        ctx.shadowBlur = 0;
        // Centre line and circle
        ctx.strokeStyle = "rgba(226, 232, 240, 0.22)";
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 12]);
        ctx.beginPath();
        ctx.moveTo(CANVAS_W / 2, 0);
        ctx.lineTo(CANVAS_W / 2, CANVAS_H);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(CANVAS_W / 2, CANVAS_H / 2, 46, 0, Math.PI * 2);
        ctx.stroke();

        drawHud();

        glowPaddle(PADDLE_MARGIN, leftPaddleY, LEFT_COLOR, "#bae6fd");
        glowPaddle(CANVAS_W - PADDLE_MARGIN - PADDLE_W, rightPaddleY, RIGHT_COLOR, "#e9d5ff");

        // Ball trail
        trail.forEach((t, i) => {
            const f = (i + 1) / trail.length;
            ctx.fillStyle = `rgba(103, 232, 249, ${f * 0.35})`;
            ctx.beginPath();
            ctx.arc(t.x, t.y, BALL_R * (0.4 + 0.6 * f), 0, Math.PI * 2);
            ctx.fill();
        });
        // Sparks
        for (const s2 of sparks) {
            ctx.globalAlpha = Math.min(1, s2.life / 20);
            ctx.fillStyle = s2.color;
            ctx.fillRect(s2.x - 1.5, s2.y - 1.5, 3, 3);
        }
        ctx.globalAlpha = 1;
        // Ball
        ctx.save();
        ctx.shadowColor = "#67e8f9";
        ctx.shadowBlur = 20;
        const bg2 = ctx.createRadialGradient(ballX - 2, ballY - 2, 1, ballX, ballY, BALL_R);
        bg2.addColorStop(0, "#ffffff");
        bg2.addColorStop(1, "#67e8f9");
        ctx.fillStyle = bg2;
        ctx.beginPath();
        ctx.arc(ballX, ballY, BALL_R, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        drawCountdown();
    }

    function drawCountdown(): void {
        if (countdownValue === null) return;
        ctx.fillStyle = "rgba(5, 4, 15, 0.55)";
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(72, 800);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(countdownValue), CANVAS_W / 2, CANVAS_H / 2);
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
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

    function beginRun(): void {
        resetMatch();
        running = true;
        hidePopup();
        if (rafId !== null) cancelAnimationFrame(rafId);
        startCountdown(() => serveBall(Math.random() < 0.5 ? 1 : -1));
        loop();
    }

    function setMode(next: Mode): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        clearCountdownTimer();
        countdownValue = null;

        mode = next;
        mode1pBtn.classList.toggle("active", mode === "1p");
        mode2pBtn.classList.toggle("active", mode === "2p");
        difficultyRowEl.classList.toggle("hidden", mode !== "1p");
        modeHintEl.textContent = mode === "1p"
            ? "Drag on the board, or use W/S or Arrow Up/Down — beat the bot to " + WIN_SCORE
            : `Drag your side, or Player 1: W/S — Player 2: Arrow Up/Down — first to ${WIN_SCORE} wins`;

        tally = loadTally();
        renderTally();
        resetMatch();
        showPopup("Ready?", "Start");
    }

    function handleKeydown(event: KeyboardEvent): void {
        keysPressed[event.key] = true;
        if ([" ", "ArrowUp", "ArrowDown", "w", "s", "W", "S"].includes(event.key)) {
            event.preventDefault();
        }
    }

    function handleKeyup(event: KeyboardEvent): void {
        keysPressed[event.key] = false;
    }

    // Touch/mouse paddle control: drag on your half of the board and the
    // paddle follows your finger's Y position — there's no keyboard on a
    // touchscreen, and dragging feels far more natural than tap-buttons for
    // continuous paddle movement. Left half always controls the left paddle;
    // the right half only responds in 2P (the bot owns it in 1P).
    const paddleTouches = new Map<number, "left" | "right">();

    function pointerToCanvasXY(event: PointerEvent): { x: number; y: number } {
        const rect = canvas.getBoundingClientRect();
        return {
            x: ((event.clientX - rect.left) / rect.width) * CANVAS_W,
            y: ((event.clientY - rect.top) / rect.height) * CANVAS_H,
        };
    }

    function movePaddleTo(side: "left" | "right", y: number): void {
        const target = clamp(y - PADDLE_H / 2, 0, CANVAS_H - PADDLE_H);
        if (side === "left") leftPaddleY = target;
        else rightPaddleY = target;
    }

    function handleCanvasPointerDown(event: PointerEvent): void {
        const pos = pointerToCanvasXY(event);
        const side: "left" | "right" = pos.x < CANVAS_W / 2 ? "left" : "right";
        if (side === "right" && mode === "1p") return;
        paddleTouches.set(event.pointerId, side);
        canvas.setPointerCapture(event.pointerId);
        movePaddleTo(side, pos.y);
    }

    function handleCanvasPointerMove(event: PointerEvent): void {
        const side = paddleTouches.get(event.pointerId);
        if (!side) return;
        movePaddleTo(side, pointerToCanvasXY(event).y);
    }

    function handleCanvasPointerUp(event: PointerEvent): void {
        paddleTouches.delete(event.pointerId);
    }

    document.addEventListener("keydown", handleKeydown);
    document.addEventListener("keyup", handleKeyup);
    canvas.addEventListener("pointerdown", handleCanvasPointerDown);
    canvas.addEventListener("pointermove", handleCanvasPointerMove);
    canvas.addEventListener("pointerup", handleCanvasPointerUp);
    canvas.addEventListener("pointercancel", handleCanvasPointerUp);
    actionBtn.addEventListener("click", beginRun);
    mode1pBtn.addEventListener("click", () => setMode("1p"));
    mode2pBtn.addEventListener("click", () => setMode("2p"));

    mode2pBtn.classList.add("active");
    difficultyRowEl.classList.add("hidden");
    highlightDifficulty(difficulty);
    renderTally();
    resetMatch();

    // Survive a reload: same match and score, back in with a fresh serve.
    interface Saved { mode: Mode; difficulty: Difficulty; left: number; right: number }
    const saved = loadGame<Saved>("pong");
    if (saved && (saved.mode === "1p" || saved.mode === "2p")) {
        difficulty = saved.difficulty ?? difficulty;
        highlightDifficulty(difficulty);
        setMode(saved.mode);
        beginRun();
        leftScore = saved.left | 0;
        rightScore = saved.right | 0;
        render();
    }
    const keeper = autoSave<Saved>("pong", () => (running ? { mode, difficulty, left: leftScore, right: rightScore } : null));

    return () => {
        keeper.stop();
        pause.destroy();
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        clearCountdownTimer();
        document.removeEventListener("keydown", handleKeydown);
        document.removeEventListener("keyup", handleKeyup);
        canvas.removeEventListener("pointerdown", handleCanvasPointerDown);
        canvas.removeEventListener("pointermove", handleCanvasPointerMove);
        canvas.removeEventListener("pointerup", handleCanvasPointerUp);
        canvas.removeEventListener("pointercancel", handleCanvasPointerUp);
        destroyCanvas();
    };
}
