import { $ } from "../../src/dom";
import {
    bubblyCircle,
    bubblyRect,
    diagonalGradient,
    radialGradient,
    canvasFont,
    setupResponsiveCanvas,
    CANVAS_COLORS,
} from "../../shared/canvas-theme";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playSuccess, playPop, playFail } from "../../shared/sound";
import { createPause } from "../../shared/pause";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createTouchPad } from "../../shared/touch-pad";

// Side-view basketball shootout: drag back from anywhere to shoot (like a
// slingshot). You get the ball back where it first hits the floor, and can
// walk it left/right (A/D, arrows or the joystick) before shooting.
// 2 points a basket, 3 from behind the line, +1 for a swish.
// Three makes in a row sets you on fire (double points) until you miss.

const CANVAS_W = 800;
const CANVAS_H = 450;
const FLOOR_Y = 420;
const THREE_POINT_X = 300; // shots taken from left of this line are worth 3

const BALL_R = 15;
const GRAVITY = 0.45;
const AIR_DRAG = 0.999;
const FLOOR_BOUNCE = 0.6;
const RIM_BOUNCE = 0.55;
const BOARD_BOUNCE = 0.65;
const MAX_PULL = 160;
const MIN_PULL = 10;
const MAX_LAUNCH_SPEED = 21;

export const HOOP_X = 640; // front rim
export const RIM_WIDTH = 56; // front rim → back rim
const RIM_POINT_R = 4;
const BOARD_OFFSET = 60; // backboard starts this far right of the front rim
const BOARD_W = 9;
const BOARD_ABOVE = 100;
const BOARD_BELOW = 14;

const ROUND_SECONDS = 60;
const BALL_TIMEOUT_FRAMES = 60 * 4; // new ball this long after a shot regardless
const WALK_SPEED = 4.5; // px per frame while carrying the ball
const MIN_BALL_X = 40;
const MAX_BALL_X = HOOP_X - 30;
const STEP_MS = 1000 / 60;
const HIGH_SCORE_KEY = "basketball:best-score";
const TALLY_KEY = "ai-games:basketball:tally:2p";

export interface ShotBall {
    x: number;
    y: number;
    vx: number;
    vy: number;
    touchedRim: boolean;
    scored: boolean;
}

export interface Hoop { x: number; y: number }

function clamp(v: number, min: number, max: number): number {
    return Math.min(Math.max(v, min), max);
}

function boardRect(hoop: Hoop): { x: number; y: number; w: number; h: number } {
    return { x: hoop.x + BOARD_OFFSET, y: hoop.y - BOARD_ABOVE, w: BOARD_W, h: BOARD_ABOVE + BOARD_BELOW };
}

function rimPoints(hoop: Hoop): { x: number; y: number }[] {
    return [{ x: hoop.x, y: hoop.y }, { x: hoop.x + RIM_WIDTH, y: hoop.y }];
}

export function launchVelocity(pullX: number, pullY: number): { vx: number; vy: number } | null {
    const dist = Math.hypot(pullX, pullY);
    if (dist < MIN_PULL) return null;
    const power = Math.min(dist, MAX_PULL) / MAX_PULL;
    return { vx: (-pullX / dist) * power * MAX_LAUNCH_SPEED, vy: (-pullY / dist) * power * MAX_LAUNCH_SPEED };
}

/** One physics frame. Returns true on the frame the ball drops through the hoop. Exported for simulation checks. */
export function stepShot(ball: ShotBall, hoop: Hoop): boolean {
    const prevY = ball.y;
    ball.vy += GRAVITY;
    ball.vx *= AIR_DRAG;
    ball.vy *= AIR_DRAG;
    ball.x += ball.vx;
    ball.y += ball.vy;

    // Rim ends: small solid circles.
    for (const p of rimPoints(hoop)) {
        const dx = ball.x - p.x;
        const dy = ball.y - p.y;
        const dist = Math.hypot(dx, dy);
        const min = BALL_R + RIM_POINT_R;
        if (dist > 0 && dist < min) {
            const nx = dx / dist;
            const ny = dy / dist;
            ball.x = p.x + nx * min;
            ball.y = p.y + ny * min;
            const along = ball.vx * nx + ball.vy * ny;
            if (along < 0) {
                ball.vx -= (1 + RIM_BOUNCE) * along * nx;
                ball.vy -= (1 + RIM_BOUNCE) * along * ny;
            }
            ball.touchedRim = true;
        }
    }

    // Backboard
    const b = boardRect(hoop);
    const px = clamp(ball.x, b.x, b.x + b.w);
    const py = clamp(ball.y, b.y, b.y + b.h);
    const bdx = ball.x - px;
    const bdy = ball.y - py;
    const bd = Math.hypot(bdx, bdy);
    if (bd < BALL_R) {
        const nx = bd === 0 ? -1 : bdx / bd;
        const ny = bd === 0 ? 0 : bdy / bd;
        ball.x += nx * (BALL_R - bd);
        ball.y += ny * (BALL_R - bd);
        const along = ball.vx * nx + ball.vy * ny;
        if (along < 0) {
            ball.vx -= (1 + BOARD_BOUNCE) * along * nx;
            ball.vy -= (1 + BOARD_BOUNCE) * along * ny;
        }
        ball.touchedRim = true; // off the glass doesn't count as a swish
    }

    if (ball.y + BALL_R > FLOOR_Y) {
        ball.y = FLOOR_Y - BALL_R;
        ball.vy = Math.abs(ball.vy) > 1.5 ? -ball.vy * FLOOR_BOUNCE : 0;
        ball.vx *= 0.97;
    }
    if (ball.x - BALL_R < 0) {
        ball.x = BALL_R;
        ball.vx = Math.abs(ball.vx) * 0.6;
    }

    // Basket: center passes down through the rim line between the rim ends.
    if (!ball.scored && ball.vy > 0 && prevY <= hoop.y && ball.y > hoop.y
        && ball.x > hoop.x + RIM_POINT_R && ball.x < hoop.x + RIM_WIDTH - RIM_POINT_R) {
        ball.scored = true;
        return true;
    }
    return false;
}

type Mode = "1p" | "2p";
interface Tally { p1: number; p2: number }

const TEMPLATE = `
<div class="page-shell">
    <h1>Basketball</h1>
    <p id="modeHint">Drag back anywhere to shoot · A/D, arrows or the joystick to move with the ball · 3 points from behind the line, +1 for a swish</p>
    <div class="hud">
        <p id="scoreLine">Score: 0</p>
        <p id="timeLine">Time: ${ROUND_SECONDS}</p>
    </div>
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
    <div class="controls-row">
        <button id="mode1pBtn" class="mode-btn">1 Player</button>
        <button id="mode2pBtn" class="mode-btn">2 Player</button>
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
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => running });
    const scoreLineEl = $<HTMLParagraphElement>(shadow, "#scoreLine");
    const timeLineEl = $<HTMLParagraphElement>(shadow, "#timeLine");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const quitBtn = $<HTMLButtonElement>(shadow, "#quitBtn");
    const mode1pBtn = $<HTMLButtonElement>(shadow, "#mode1pBtn");
    const mode2pBtn = $<HTMLButtonElement>(shadow, "#mode2pBtn");

    let mode: Mode = "1p";
    let running = false;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;

    let score = 0;
    let streak = 0;
    let framesLeft = ROUND_SECONDS * 60;
    // Time ran out with a shot in the air: play that shot out (worth double).
    let buzzer = false;
    let buzzerScored = false;
    let buzzerEndIn = 0;
    let hoopPhase = 0;
    const hoop: Hoop = { x: HOOP_X, y: 210 };
    let ball: ShotBall = newBallAt(150);
    let ready = true; // ball is waiting to be shot
    let shotFromX = 0;
    let shotFrames = 0;
    let aiming = false;
    let dragStart: { x: number; y: number } | null = null;
    let pull = { x: 0, y: 0 };
    let floatText: { text: string; x: number; y: number; t: number; color: string } | null = null;
    let netSwing = 0;
    let walk = 0; // -1 left, 1 right, 0 still (keys / joystick)
    const keysDown = new Set<string>();

    // 2-player: rounds run back to back; scores collected here.
    let roundScores: number[] = [];
    let currentPlayer = 0;

    function newBallAt(x: number): ShotBall {
        return { x, y: FLOOR_Y - BALL_R - 40, vx: 0, vy: 0, touchedRim: false, scored: false };
    }

    /** You collect the ball here (where it came down). */
    function takeBallAt(x: number): void {
        ball = newBallAt(clamp(x, MIN_BALL_X, MAX_BALL_X));
        ready = true;
        shotFrames = 0;
    }

    function spawnBall(): void {
        // Random spot on the left two-thirds of the court; about a third of
        // spots are behind the 3-point line.
        const x = 70 + Math.random() * (HOOP_X - 220);
        ball = newBallAt(x);
        ready = true;
        shotFrames = 0;
    }

    function loadTally(): Tally {
        try {
            const raw = localStorage.getItem(TALLY_KEY);
            return raw ? (JSON.parse(raw) as Tally) : { p1: 0, p2: 0 };
        } catch {
            return { p1: 0, p2: 0 };
        }
    }

    function saveTally(t: Tally): void {
        try {
            localStorage.setItem(TALLY_KEY, JSON.stringify(t));
        } catch {
            // ignore
        }
    }

    function showBest(): void {
        if (mode === "1p") {
            const best = getHighScore(HIGH_SCORE_KEY);
            highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
        } else {
            const t = loadTally();
            highScoreEl.textContent = `Player 1: ${t.p1} | Player 2: ${t.p2}`;
        }
        highScoreEl.classList.remove("is-new-record");
    }

    function updateHud(): void {
        const who = mode === "2p" ? `P${currentPlayer + 1} · ` : "";
        scoreLineEl.textContent = `${who}Score: ${score}${streak >= 3 ? " 🔥" : ""}`;
        timeLineEl.textContent = `Time: ${Math.ceil(framesLeft / 60)}`;
    }

    // --- Game flow -----------------------------------------------------------

    function resetRound(): void {
        score = 0;
        streak = 0;
        framesLeft = ROUND_SECONDS * 60;
        buzzer = false;
        buzzerScored = false;
        buzzerEndIn = 0;
        hoopPhase = 0;
        hoop.y = 210;
        floatText = null;
        aiming = false;
        spawnBall();
        updateHud();
    }

    function startRound(): void {
        resetRound();
        popupEl.classList.add("hidden");
        quitBtn.classList.remove("hidden");
        running = true;
        lastTime = 0;
        accumulator = 0;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(frame);
    }

    function beginGame(): void {
        roundScores = [];
        currentPlayer = 0;
        startRound();
    }

    function stopLoop(): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
    }

    function endRound(): void {
        stopLoop();
        aiming = false;
        render();
        quitBtn.classList.add("hidden");

        if (mode === "1p") {
            const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, score, "max");
            highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
            highScoreEl.classList.toggle("is-new-record", isNewRecord);
            showPopup(`Time! You scored ${score}${buzzerScored ? " (buzzer beater!)" : ""}`, "Play Again");
            playSuccess();
            return;
        }

        roundScores.push(score);
        if (currentPlayer === 0) {
            currentPlayer = 1;
            showPopup(`Player 1 scored ${score}${buzzerScored ? " (buzzer beater!)" : ""}. Player 2, you're up!`, "Start P2");
            return;
        }
        const [a, b] = roundScores;
        const t = loadTally();
        let msg: string;
        if (a === b) msg = `Tie game, ${a}-${b}!`;
        else {
            const winner = a > b ? 1 : 2;
            if (winner === 1) t.p1++;
            else t.p2++;
            saveTally(t);
            msg = `Player ${winner} wins, ${Math.max(a, b)} to ${Math.min(a, b)}!`;
        }
        highScoreEl.textContent = `Player 1: ${t.p1} | Player 2: ${t.p2}`;
        currentPlayer = 0;
        roundScores = [];
        showPopup(msg, "Play Again");
        playSuccess();
    }

    function onAction(): void {
        // Mid-way through a 2-player game the button starts Player 2's round.
        if (mode === "2p" && currentPlayer === 1 && roundScores.length === 1) startRound();
        else beginGame();
    }

    function showPopup(message: string, label: string): void {
        popupMessageEl.textContent = message;
        actionBtn.textContent = label;
        popupEl.classList.remove("hidden");
    }

    function quit(): void {
        stopLoop();
        roundScores = [];
        currentPlayer = 0;
        resetRound();
        quitBtn.classList.add("hidden");
        showBest();
        showPopup("Ready?", "Start");
        render();
    }

    function shoot(): void {
        const v = launchVelocity(pull.x, pull.y);
        aiming = false;
        if (!v) return;
        ball.vx = v.vx;
        ball.vy = v.vy;
        shotFromX = ball.x;
        ready = false;
        shotFrames = 0;
        playPop();
    }

    function step(): void {
        if (!buzzer) {
            framesLeft--;
            if (framesLeft <= 0) {
                framesLeft = 0;
                updateHud();
                if (ready) {
                    endRound();
                    return;
                }
                // A shot is already up — let it finish.
                buzzer = true;
                aiming = false;
                timeLineEl.textContent = "Buzzer!";
            } else if (framesLeft % 30 === 0) updateHud();
        } else if (buzzerEndIn > 0 && --buzzerEndIn === 0) {
            endRound();
            return;
        }

        // Hoop starts drifting once you've proven you can score.
        if (score >= 10) {
            hoopPhase += score >= 25 ? 0.03 : 0.018;
            hoop.y = 210 + Math.sin(hoopPhase) * (score >= 25 ? 70 : 45);
        }
        if (netSwing > 0) netSwing--;
        if (floatText) {
            floatText.t++;
            floatText.y -= 0.6;
            if (floatText.t > 70) floatText = null;
        }

        if (ready) {
            if (walk !== 0 && !aiming) ball.x = clamp(ball.x + walk * WALK_SPEED, MIN_BALL_X, MAX_BALL_X);
            return;
        }
        shotFrames++;
        const wasAirborne = ball.y + BALL_R < FLOOR_Y - 0.5;
        if (stepShot(ball, hoop)) {
            const base = shotFromX < THREE_POINT_X ? 3 : 2;
            const swish = !ball.touchedRim;
            streak++;
            const onFire = streak > 3; // the 4th make onward is doubled
            const points = (base + (swish ? 1 : 0)) * (onFire ? 2 : 1) * (buzzer ? 2 : 1);
            score += points;
            netSwing = 20;
            const label = `${buzzer ? "Buzzer beater! " : swish ? "Swish! " : ""}+${points}${onFire ? " 🔥" : ""}`;
            if (buzzer) {
                buzzerScored = true;
                buzzerEndIn = 75; // let the celebration show before the final popup
            }
            floatText = { text: label, x: hoop.x + RIM_WIDTH / 2, y: hoop.y - 30, t: 0, color: swish ? CANVAS_COLORS.cyan : CANVAS_COLORS.warning };
            playSuccess();
            updateHud();
        }

        const offscreen = ball.x - BALL_R > CANVAS_W || ball.x + BALL_R < 0;
        const settled = ball.y >= FLOOR_Y - BALL_R - 0.5 && Math.abs(ball.vx) < 0.4 && ball.vy === 0;
        // First bounce on the floor: you grab it right there.
        const landed = wasAirborne && ball.y + BALL_R >= FLOOR_Y - 0.5;
        if (offscreen || settled || landed || shotFrames > BALL_TIMEOUT_FRAMES) {
            if (!ball.scored) {
                if (streak >= 3) playFail();
                streak = 0;
                updateHud();
            }
            if (buzzer) {
                if (buzzerEndIn === 0) endRound();
                return;
            }
            if (offscreen) takeBallAt(ball.x < 0 ? MIN_BALL_X : MAX_BALL_X);
            else takeBallAt(ball.x);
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
        let steps = 0;
        while (accumulator >= STEP_MS && steps < 5 && running) {
            step();
            accumulator -= STEP_MS;
            steps++;
        }
        render();
        if (running) rafId = requestAnimationFrame(frame);
    }

    // --- Rendering ---------------------------------------------------------

    function render(): void {
        const wall = ctx.createLinearGradient(0, 0, 0, FLOOR_Y);
        wall.addColorStop(0, "#0d0a24");
        wall.addColorStop(1, "#231b4f");
        ctx.fillStyle = wall;
        ctx.fillRect(0, 0, CANVAS_W, FLOOR_Y);

        // Hardwood floor
        const floor = ctx.createLinearGradient(0, FLOOR_Y, 0, CANVAS_H);
        floor.addColorStop(0, "#b5793f");
        floor.addColorStop(1, "#7c4f27");
        ctx.fillStyle = floor;
        ctx.fillRect(0, FLOOR_Y, CANVAS_W, CANVAS_H - FLOOR_Y);
        ctx.fillStyle = "rgba(242, 240, 251, 0.7)";
        ctx.fillRect(THREE_POINT_X - 2, FLOOR_Y, 4, CANVAS_H - FLOOR_Y);
        ctx.font = canvasFont(12, 700);
        ctx.fillText("3PT", THREE_POINT_X - 34, FLOOR_Y + 20);

        // Pole + backboard
        const b = boardRect(hoop);
        bubblyRect(ctx, b.x + BOARD_W + 22, b.y + 30, 12, FLOOR_Y - b.y - 30, { fill: "#4b4370", radius: 4, lineWidth: 2.5 });
        bubblyRect(ctx, b.x + BOARD_W, hoop.y - 10, 26, 8, { fill: "#4b4370", radius: 3, lineWidth: 2 });
        bubblyRect(ctx, b.x, b.y, b.w, b.h, { fill: diagonalGradient(ctx, b.x, b.y, b.w, b.h, "#f2f0fb", "#b8b3d6"), radius: 3, lineWidth: 2.5 });

        // Net
        const sway = Math.sin(netSwing * 0.6) * netSwing * 0.25;
        ctx.strokeStyle = "rgba(242, 240, 251, 0.75)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        const netBottom = hoop.y + 42 + (netSwing > 0 ? 6 : 0);
        for (let i = 0; i <= 4; i++) {
            const topX = hoop.x + (RIM_WIDTH * i) / 4;
            const botX = hoop.x + 12 + ((RIM_WIDTH - 24) * i) / 4 + sway;
            ctx.moveTo(topX, hoop.y);
            ctx.lineTo(botX, netBottom);
        }
        for (let k = 1; k <= 2; k++) {
            const y = hoop.y + ((netBottom - hoop.y) * k) / 3;
            const inset = 4 * k;
            ctx.moveTo(hoop.x + inset + sway * (k / 3), y);
            ctx.lineTo(hoop.x + RIM_WIDTH - inset + sway * (k / 3), y);
        }
        ctx.stroke();

        // Ball (drawn before the rim's front edge so it looks like it goes through)
        drawBall();

        // Rim
        ctx.strokeStyle = CANVAS_COLORS.danger;
        ctx.lineWidth = 6;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(hoop.x, hoop.y);
        ctx.lineTo(hoop.x + RIM_WIDTH, hoop.y);
        ctx.stroke();

        // Aim preview: the first stretch of the arc (no collisions).
        if (aiming) {
            const v = launchVelocity(pull.x, pull.y);
            if (v) {
                let x = ball.x, y = ball.y, vx = v.vx, vy = v.vy;
                ctx.fillStyle = "rgba(242, 240, 251, 0.8)";
                for (let i = 0; i < 26; i++) {
                    for (let k = 0; k < 2; k++) {
                        vy += GRAVITY;
                        vx *= AIR_DRAG;
                        vy *= AIR_DRAG;
                        x += vx;
                        y += vy;
                    }
                    ctx.globalAlpha = 1 - i / 26;
                    ctx.beginPath();
                    ctx.arc(x, y, 3, 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.globalAlpha = 1;
            }
        }

        if (floatText) {
            ctx.globalAlpha = Math.max(0, 1 - floatText.t / 70);
            ctx.fillStyle = floatText.color;
            ctx.font = canvasFont(26, 700);
            ctx.textAlign = "center";
            ctx.fillText(floatText.text, floatText.x, floatText.y);
            ctx.textAlign = "left";
            ctx.globalAlpha = 1;
        }
    }

    function drawBall(): void {
        if (ready) {
            // Spot marker under a waiting ball.
            ctx.fillStyle = ball.x < THREE_POINT_X ? "rgba(34, 211, 238, 0.5)" : "rgba(242, 240, 251, 0.3)";
            ctx.beginPath();
            ctx.ellipse(ball.x, FLOOR_Y + 3, 22, 5, 0, 0, Math.PI * 2);
            ctx.fill();
        }
        const glow = streak >= 3;
        if (glow) {
            ctx.fillStyle = "rgba(251, 146, 60, 0.35)";
            ctx.beginPath();
            ctx.arc(ball.x, ball.y, BALL_R + 8, 0, Math.PI * 2);
            ctx.fill();
        }
        bubblyCircle(ctx, ball.x, ball.y, BALL_R, {
            fill: radialGradient(ctx, ball.x - 5, ball.y - 5, BALL_R * 1.5, "#fdba74", "#ea580c"),
            lineWidth: 2.5,
        });
        ctx.strokeStyle = "rgba(10, 8, 23, 0.6)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(ball.x - BALL_R, ball.y);
        ctx.lineTo(ball.x + BALL_R, ball.y);
        ctx.moveTo(ball.x, ball.y - BALL_R);
        ctx.lineTo(ball.x, ball.y + BALL_R);
        ctx.stroke();
    }

    // --- Input ---------------------------------------------------------------

    function toLogical(event: PointerEvent): { x: number; y: number } {
        const rect = canvas.getBoundingClientRect();
        return {
            x: ((event.clientX - rect.left) / rect.width) * CANVAS_W,
            y: ((event.clientY - rect.top) / rect.height) * CANVAS_H,
        };
    }

    function onPointerDown(event: PointerEvent): void {
        if (!running || !ready) return;
        canvas.setPointerCapture(event.pointerId);
        dragStart = toLogical(event);
        pull = { x: 0, y: 0 };
        aiming = true;
    }

    function onPointerMove(event: PointerEvent): void {
        if (!aiming || !dragStart) return;
        const p = toLogical(event);
        pull = { x: p.x - dragStart.x, y: p.y - dragStart.y };
    }

    function onPointerUp(): void {
        if (!aiming) return;
        dragStart = null;
        if (running && ready) shoot();
        aiming = false;
    }

    function onPointerCancel(): void {
        aiming = false;
        dragStart = null;
    }

    function setMode(next: Mode): void {
        mode = next;
        mode1pBtn.classList.toggle("active", mode === "1p");
        mode2pBtn.classList.toggle("active", mode === "2p");
        quit();
    }

    function updateWalk(): void {
        const l = keysDown.has("ArrowLeft") || keysDown.has("KeyA");
        const r = keysDown.has("ArrowRight") || keysDown.has("KeyD");
        walk = l === r ? 0 : l ? -1 : 1;
    }
    const WALK_KEYS = ["ArrowLeft", "ArrowRight", "KeyA", "KeyD"];
    function onKeyDown(e: KeyboardEvent): void {
        if (!WALK_KEYS.includes(e.code)) return;
        e.preventDefault();
        keysDown.add(e.code);
        updateWalk();
    }
    function onKeyUp(e: KeyboardEvent): void {
        if (!keysDown.delete(e.code)) return;
        updateWalk();
    }
    const onBlur = (): void => { keysDown.clear(); updateWalk(); };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    const pad = createTouchPad(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), {
        left: { stick: { axes: "x", onMove: (x) => { walk = x < -0.3 ? -1 : x > 0.3 ? 1 : 0; } } },
    });

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerCancel);
    actionBtn.addEventListener("click", onAction);
    quitBtn.addEventListener("click", quit);
    mode1pBtn.addEventListener("click", () => setMode("1p"));
    mode2pBtn.addEventListener("click", () => setMode("2p"));

    setMode("1p");

    // Survive a reload: same round, score and clock, paused.
    interface Saved { mode: Mode; roundScores: number[]; currentPlayer: number; score: number; streak: number; framesLeft: number }
    const saved = loadGame<Saved>("basketball");
    if (saved && (saved.mode === "1p" || saved.mode === "2p") && saved.framesLeft > 0) {
        setMode(saved.mode);
        roundScores = [...(saved.roundScores ?? [])];
        currentPlayer = saved.currentPlayer | 0;
        startRound();
        ({ score, streak, framesLeft } = saved);
        updateHud();
        pause.pause();
    }
    const keeper = autoSave<Saved>("basketball", () => (running && !buzzer ? { mode, roundScores, currentPlayer, score, streak, framesLeft } : null));

    return () => {
        keeper.stop();
        pause.destroy();
        pad.destroy();
        stopLoop();
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
