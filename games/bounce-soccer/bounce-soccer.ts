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
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { wireDifficultyButtons, type Difficulty } from "../../shared/difficulty";
import { createTouchPad, type TouchPad, type PadSide } from "../../shared/touch-pad";
import { createPause } from "../../shared/pause";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";

// Side-on (x-y) soccer: big bouncy heads run, jump and kick a ball with
// gravity. Player 1 defends the left goal, Player 2 / the bot the right.
// Physics runs at a fixed 60 steps per second regardless of display rate.

const CANVAS_W = 800;
const CANVAS_H = 450;
const GROUND_Y = 400;

const GOAL_DEPTH = 64; // how far the goal mouth reaches in from each side wall
const CROSSBAR_Y = 246; // top of the crossbar
const CROSSBAR_H = 10;

const GRAVITY = 0.5;
const PLAYER_R = 30;
const PLAYER_SPEED = 4.4;
const PLAYER_JUMP_V = 11;
const FOOT_R = 11;
const KICK_FRAMES = 16;
const KICK_ACTIVE_UNTIL = 0.65; // fraction of the swing where the foot can hit
const KICK_POWER_X = 9.5;
const KICK_POWER_Y = 6.5;

const BALL_R = 15;
const BALL_GRAVITY = 0.38;
const BALL_AIR_DRAG = 0.997;
const BALL_GROUND_FRICTION = 0.985;
const BALL_BOUNCE = 0.72;
const BALL_WALL_BOUNCE = 0.8;
const BALL_MAX_SPEED = 17;
const BALL_HEAD_BOUNCE = 0.85;

const WIN_SCORE = 5;
const GOAL_PAUSE_FRAMES = 75;
const STEP_MS = 1000 / 60;
const TALLY_KEY_PREFIX = "ai-games:bounce-soccer:tally";

// Bot tuning: how fast it runs (fraction of full speed), how many frames
// it waits before reacting to a new situation, and how often it actually
// takes a kick/jump chance when one comes up.
const BOT_SPEED: Record<Difficulty, number> = { easy: 0.6, medium: 0.82, hard: 1 };
const BOT_REACTION_FRAMES: Record<Difficulty, number> = { easy: 18, medium: 9, hard: 3 };
const BOT_ACTION_CHANCE: Record<Difficulty, number> = { easy: 0.05, medium: 0.14, hard: 0.35 };

type Mode = "1p" | "2p";

interface Input {
    left: boolean;
    right: boolean;
    jump: boolean;
    kickQueued: boolean;
}

interface Player {
    x: number;
    y: number;
    vx: number;
    vy: number;
    facing: 1 | -1;
    grounded: boolean;
    kickFrame: number; // 0 = not kicking, otherwise frames into the swing
    kickHit: boolean; // already connected during this swing
    homeX: number;
    color: string;
    colorLight: string;
}

interface Ball {
    x: number;
    y: number;
    vx: number;
    vy: number;
    angle: number; // visual rotation only
}

interface Tally {
    p1: number;
    p2: number;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Bounce Soccer</h1>
    <p id="modeHint"></p>
    <p id="score">0 – 0</p>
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
    const modeHintEl = $<HTMLParagraphElement>(shadow, "#modeHint");
    const scoreEl = $<HTMLParagraphElement>(shadow, "#score");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const tallyEl = $<HTMLParagraphElement>(shadow, "#tally");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const quitBtn = $<HTMLButtonElement>(shadow, "#quitBtn");
    const mode1pBtn = $<HTMLButtonElement>(shadow, "#mode1pBtn");
    const mode2pBtn = $<HTMLButtonElement>(shadow, "#mode2pBtn");
    const difficultyRowEl = $<HTMLDivElement>(shadow, "#difficultyRow");

    let mode: Mode = "1p";
    let difficulty: Difficulty = "medium";
    let tally = loadTally();
    let score = { p1: 0, p2: 0 };
    let running = false;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    let goalPause = 0;
    let goalBanner = "";
    let ballIdleOnBarFrames = 0;

    const p1: Player = makePlayer(CANVAS_W * 0.25, 1, CANVAS_COLORS.blue, CANVAS_COLORS.blueLight);
    const p2: Player = makePlayer(CANVAS_W * 0.75, -1, CANVAS_COLORS.purple, CANVAS_COLORS.purpleLight);
    const ball: Ball = { x: CANVAS_W / 2, y: 120, vx: 0, vy: 0, angle: 0 };
    const input1: Input = { left: false, right: false, jump: false, kickQueued: false };
    const input2: Input = { left: false, right: false, jump: false, kickQueued: false };

    // Bot memory: it re-plans only every few frames (reaction delay).
    let botPlanTimer = 0;
    let botPlan: Omit<Input, "kickQueued"> & { wantKick: boolean } = { left: false, right: false, jump: false, wantKick: false };

    const highlightDifficulty = wireDifficultyButtons(
        {
            easy: $<HTMLButtonElement>(shadow, "#diffEasyBtn"),
            medium: $<HTMLButtonElement>(shadow, "#diffMediumBtn"),
            hard: $<HTMLButtonElement>(shadow, "#diffHardBtn"),
        },
        (next) => {
            difficulty = next;
            highlightDifficulty(difficulty);
            stopMatch();
            tally = loadTally();
            renderTally();
            resetMatch();
            showPopup("Ready?", "Start");
        }
    );

    function makePlayer(homeX: number, facing: 1 | -1, color: string, colorLight: string): Player {
        return {
            x: homeX, y: GROUND_Y - PLAYER_R, vx: 0, vy: 0, facing, grounded: true,
            kickFrame: 0, kickHit: false, homeX, color, colorLight,
        };
    }

    // --- Tally / UI ---------------------------------------------------------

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
        try {
            localStorage.setItem(tallyKey(), JSON.stringify(tally));
        } catch {
            // Storage unavailable — tally just won't persist.
        }
    }

    function renderTally(): void {
        const a = mode === "1p" ? "You" : "Player 1";
        const b = mode === "1p" ? "Bot" : "Player 2";
        tallyEl.textContent = `${a}: ${tally.p1} | ${b}: ${tally.p2}`;
    }

    function renderScore(): void {
        scoreEl.textContent = `${score.p1} – ${score.p2}`;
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

    // --- Setup --------------------------------------------------------------

    function resetPositions(): void {
        for (const p of [p1, p2]) {
            p.x = p.homeX;
            p.y = GROUND_Y - PLAYER_R;
            p.vx = 0;
            p.vy = 0;
            p.grounded = true;
            p.kickFrame = 0;
            p.kickHit = false;
        }
        // Drop the ball from above center with a small random nudge so
        // kickoffs aren't identical.
        ball.x = CANVAS_W / 2;
        ball.y = 110;
        ball.vx = (Math.random() - 0.5) * 2;
        ball.vy = 0;
        ballIdleOnBarFrames = 0;
        botPlanTimer = 0;
    }

    function resetMatch(): void {
        score = { p1: 0, p2: 0 };
        goalPause = 0;
        goalBanner = "";
        renderScore();
        resetPositions();
        render();
    }

    // --- Physics ------------------------------------------------------------

    function clamp(v: number, min: number, max: number): number {
        return Math.min(Math.max(v, min), max);
    }

    function footPosition(p: Player): { x: number; y: number } {
        // Swing out and up then back: s goes 0 → 1 → 0 over the kick.
        const t = p.kickFrame > 0 ? p.kickFrame / KICK_FRAMES : 0;
        const s = Math.sin(Math.PI * t);
        return {
            x: p.x + p.facing * PLAYER_R * (0.45 + 0.85 * s),
            y: p.y + PLAYER_R * (0.95 - 0.75 * s),
        };
    }

    function updatePlayer(p: Player, inp: Input, speedScale = 1): void {
        const dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        p.vx = dir * PLAYER_SPEED * speedScale;
        if (inp.jump && p.grounded) {
            p.vy = -PLAYER_JUMP_V;
            p.grounded = false;
        }
        if (inp.kickQueued && p.kickFrame === 0) {
            p.kickFrame = 1;
            p.kickHit = false;
        }
        inp.kickQueued = false;

        p.vy += GRAVITY;
        p.x += p.vx;
        p.y += p.vy;

        p.grounded = false;
        if (p.y + PLAYER_R >= GROUND_Y) {
            p.y = GROUND_Y - PLAYER_R;
            p.vy = 0;
            p.grounded = true;
        }
        if (p.y - PLAYER_R < 0) {
            p.y = PLAYER_R;
            p.vy = Math.max(p.vy, 0);
        }
        p.x = clamp(p.x, PLAYER_R, CANVAS_W - PLAYER_R);

        // Crossbars are solid for players too (you can stand on them).
        for (const bar of crossbars()) {
            const hit = circleRectContact(p.x, p.y, PLAYER_R, bar);
            if (!hit) continue;
            p.x += hit.nx * hit.depth;
            p.y += hit.ny * hit.depth;
            if (hit.ny < -0.5 && p.vy > 0) { p.vy = 0; p.grounded = true; }
            if (hit.ny > 0.5 && p.vy < 0) p.vy = 0;
        }

        if (p.kickFrame > 0) {
            p.kickFrame++;
            if (p.kickFrame > KICK_FRAMES) p.kickFrame = 0;
        }
    }

    function separatePlayers(): void {
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dist = Math.hypot(dx, dy);
        const minDist = PLAYER_R * 2;
        if (dist === 0 || dist >= minDist) return;
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;

        // Landing on the other player's head: the upper one gets a footing.
        if (Math.abs(ny) > 0.6) {
            const upper = ny > 0 ? p1 : p2;
            const lower = ny > 0 ? p2 : p1;
            upper.y -= overlap;
            if (upper.vy > 0) { upper.vy = 0; upper.grounded = true; }
            lower.vy = Math.max(lower.vy, 0);
            return;
        }
        p1.x -= nx * overlap / 2;
        p2.x += nx * overlap / 2;
        p1.x = clamp(p1.x, PLAYER_R, CANVAS_W - PLAYER_R);
        p2.x = clamp(p2.x, PLAYER_R, CANVAS_W - PLAYER_R);
    }

    interface Rect { x: number; y: number; w: number; h: number }

    function crossbars(): Rect[] {
        return [
            { x: 0, y: CROSSBAR_Y, w: GOAL_DEPTH + 6, h: CROSSBAR_H },
            { x: CANVAS_W - GOAL_DEPTH - 6, y: CROSSBAR_Y, w: GOAL_DEPTH + 6, h: CROSSBAR_H },
        ];
    }

    function circleRectContact(cx: number, cy: number, r: number, rect: Rect): { nx: number; ny: number; depth: number } | null {
        const px = clamp(cx, rect.x, rect.x + rect.w);
        const py = clamp(cy, rect.y, rect.y + rect.h);
        const dx = cx - px;
        const dy = cy - py;
        const dist = Math.hypot(dx, dy);
        if (dist >= r) return null;
        if (dist === 0) return { nx: 0, ny: cy < rect.y + rect.h / 2 ? -1 : 1, depth: r };
        return { nx: dx / dist, ny: dy / dist, depth: r - dist };
    }

    function limitBallSpeed(): void {
        const speed = Math.hypot(ball.vx, ball.vy);
        if (speed > BALL_MAX_SPEED) {
            ball.vx = (ball.vx / speed) * BALL_MAX_SPEED;
            ball.vy = (ball.vy / speed) * BALL_MAX_SPEED;
        }
    }

    function collideBallWithPlayer(p: Player): void {
        // Body / head: bounce off, picking up the player's own motion so
        // jumping into the ball makes a header.
        const dx = ball.x - p.x;
        const dy = ball.y - p.y;
        const dist = Math.hypot(dx, dy);
        const minDist = PLAYER_R + BALL_R;
        if (dist > 0 && dist < minDist) {
            const nx = dx / dist;
            const ny = dy / dist;
            ball.x += nx * (minDist - dist);
            ball.y += ny * (minDist - dist);
            const relVx = ball.vx - p.vx;
            const relVy = ball.vy - p.vy;
            const along = relVx * nx + relVy * ny;
            if (along < 0) {
                ball.vx -= (1 + BALL_HEAD_BOUNCE) * along * nx;
                ball.vy -= (1 + BALL_HEAD_BOUNCE) * along * ny;
                if (along < -2.5) playPop(); // real impacts only, not resting contact
            }
            // Always leave with at least a little push so it never sticks.
            const outSpeed = ball.vx * nx + ball.vy * ny;
            if (outSpeed < 2) {
                ball.vx += nx * (2 - outSpeed);
                ball.vy += ny * (2 - outSpeed);
            }
        }

        // Kick: during the active part of the swing, the foot launches the
        // ball forward and up — more lift the higher the ball sits on the foot.
        if (p.kickFrame > 0 && !p.kickHit && p.kickFrame / KICK_FRAMES <= KICK_ACTIVE_UNTIL) {
            const foot = footPosition(p);
            const fdx = ball.x - foot.x;
            const fdy = ball.y - foot.y;
            if (Math.hypot(fdx, fdy) < FOOT_R + BALL_R + 8) {
                const lift = clamp(-fdy / (FOOT_R + BALL_R), -0.3, 1);
                ball.vx = p.facing * KICK_POWER_X + p.vx * 0.5;
                ball.vy = -KICK_POWER_Y * (0.7 + lift * 0.8) + Math.min(p.vy, 0) * 0.4;
                p.kickHit = true;
                playPop();
            }
        }
        limitBallSpeed();
    }

    function updateBall(): "left" | "right" | null {
        ball.vy += BALL_GRAVITY;
        ball.vx *= BALL_AIR_DRAG;
        ball.vy *= BALL_AIR_DRAG;
        ball.x += ball.vx;
        ball.y += ball.vy;
        ball.angle += ball.vx / BALL_R;

        if (ball.y + BALL_R > GROUND_Y) {
            ball.y = GROUND_Y - BALL_R;
            ball.vy = Math.abs(ball.vy) > 1.2 ? -ball.vy * BALL_BOUNCE : 0;
            ball.vx *= BALL_GROUND_FRICTION;
        }
        if (ball.y - BALL_R < 0) {
            ball.y = BALL_R;
            ball.vy = Math.abs(ball.vy) * BALL_WALL_BOUNCE;
        }
        if (ball.x - BALL_R < 0) {
            ball.x = BALL_R;
            ball.vx = Math.abs(ball.vx) * BALL_WALL_BOUNCE;
        }
        if (ball.x + BALL_R > CANVAS_W) {
            ball.x = CANVAS_W - BALL_R;
            ball.vx = -Math.abs(ball.vx) * BALL_WALL_BOUNCE;
        }

        let onBar = false;
        for (const bar of crossbars()) {
            const hit = circleRectContact(ball.x, ball.y, BALL_R, bar);
            if (!hit) continue;
            ball.x += hit.nx * hit.depth;
            ball.y += hit.ny * hit.depth;
            const along = ball.vx * hit.nx + ball.vy * hit.ny;
            if (along < 0) {
                ball.vx -= (1 + BALL_WALL_BOUNCE) * along * hit.nx;
                ball.vy -= (1 + BALL_WALL_BOUNCE) * along * hit.ny;
            }
            if (hit.ny < -0.5) onBar = true;
        }

        // A ball that comes to rest on top of a crossbar gets rolled back
        // toward the field after a moment so play never stalls there.
        if (onBar && Math.hypot(ball.vx, ball.vy) < 1.2) {
            ballIdleOnBarFrames++;
            if (ballIdleOnBarFrames > 45) {
                ball.vx = ball.x < CANVAS_W / 2 ? 2.5 : -2.5;
                ball.vy = -2;
                ballIdleOnBarFrames = 0;
            }
        } else {
            ballIdleOnBarFrames = 0;
        }

        // Goal = the whole ball over the goal line, under the crossbar.
        if (ball.y > CROSSBAR_Y + CROSSBAR_H) {
            if (ball.x + BALL_R < GOAL_DEPTH) return "left";
            if (ball.x - BALL_R > CANVAS_W - GOAL_DEPTH) return "right";
        }
        return null;
    }

    // --- Bot (controls p2, defends the right goal, attacks left) -------------

    function planBot(): void {
        const reach = PLAYER_R + BALL_R;
        const ballBehind = ball.x > p2.x + 8; // between the bot and its own goal
        const ballClose = Math.abs(ball.x - p2.x) < reach + 30;
        const ballAbove = ball.y < p2.y - PLAYER_R * 0.4;

        // Go for the ball when it's on our side, behind us, nearly dead, or
        // simply closer to us than to the opponent (a loose ball is a chance).
        const ballSlow = Math.hypot(ball.vx, ball.vy) < 1.5;
        const weAreCloser = Math.abs(ball.x - p2.x) < Math.abs(ball.x - p1.x) + 40;
        let targetX: number;
        if (ball.x > CANVAS_W * 0.4 || ballBehind || ballSlow || weAreCloser) {
            // Get on the goal side of the ball so contact pushes it toward
            // the opponent; if it's behind us, hurry back past it.
            targetX = ball.x + reach * (ballBehind ? 1.4 : 0.55);
        } else {
            // Ball deep in the opponent's half: hold a midfield spot,
            // shading toward the ball.
            targetX = Math.max(CANVAS_W * 0.58, ball.x + 160);
        }
        // Don't park inside the own goal unless chasing the ball there.
        targetX = clamp(targetX, PLAYER_R, CANVAS_W - PLAYER_R);

        const dx = targetX - p2.x;
        botPlan.left = dx < -6;
        botPlan.right = dx > 6;

        // Jump over a low ball that's behind us (rather than shoving it into
        // our own goal), or go up for a header when it's dropping on us.
        const lowBallBehindClose = ballBehind && ball.y > p2.y - PLAYER_R && Math.abs(ball.x - p2.x) < reach + 25;
        const headerChance = ballAbove && ballClose && ball.y > p2.y - 170 && ball.vy > -3;
        botPlan.jump = lowBallBehindClose || (headerChance && Math.random() < BOT_ACTION_CHANCE[difficulty] * 4);

        // Kick when the ball is in front of the foot (to the bot's left).
        const foot = footPosition(p2);
        const inKickRange = ball.x < p2.x + 4 && ball.x > p2.x - reach - 40 && Math.abs(ball.y - foot.y) < 55;
        botPlan.wantKick = inKickRange && Math.random() < BOT_ACTION_CHANCE[difficulty] * 5;
    }

    function updateBotInput(): void {
        botPlanTimer--;
        if (botPlanTimer <= 0) {
            planBot();
            botPlanTimer = BOT_REACTION_FRAMES[difficulty];
        }
        input2.left = botPlan.left;
        input2.right = botPlan.right;
        input2.jump = botPlan.jump;
        // Kicks are rolled every frame the ball is in range (not just on
        // re-plan) so they land at the right moment.
        const foot = footPosition(p2);
        const reach = PLAYER_R + BALL_R;
        const inKickRange = ball.x < p2.x + 4 && ball.x > p2.x - reach - 40 && Math.abs(ball.y - foot.y) < 55;
        if (botPlan.wantKick || (inKickRange && Math.random() < BOT_ACTION_CHANCE[difficulty])) {
            input2.kickQueued = true;
            botPlan.wantKick = false;
        }
    }

    // --- Main loop ----------------------------------------------------------

    function step(): void {
        if (goalPause > 0) {
            goalPause--;
            if (goalPause === 0) {
                goalBanner = "";
                if (score.p1 >= WIN_SCORE || score.p2 >= WIN_SCORE) {
                    endMatch(score.p1 > score.p2 ? 1 : 2);
                    return;
                }
                resetPositions();
            }
            return;
        }

        if (mode === "1p") updateBotInput();
        updatePlayer(p1, input1);
        updatePlayer(p2, input2, mode === "1p" ? BOT_SPEED[difficulty] : 1);
        separatePlayers();

        const goal = updateBall();
        collideBallWithPlayer(p1);
        collideBallWithPlayer(p2);

        if (goal) {
            // Ball in the left goal = Player 2 scores, and vice versa.
            const scorer: 1 | 2 = goal === "left" ? 2 : 1;
            if (scorer === 1) score.p1++;
            else score.p2++;
            renderScore();
            const label = mode === "1p" ? (scorer === 1 ? "You" : "Bot") : `Player ${scorer}`;
            goalBanner = `GOAL! ${label} scored`;
            goalPause = GOAL_PAUSE_FRAMES;
            if (mode === "1p" && scorer === 2) playFail();
            else playSuccess();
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

    function endMatch(winner: 1 | 2): void {
        stopMatch();
        if (winner === 1) tally.p1++;
        else tally.p2++;
        saveTally();
        renderTally();
        const label = mode === "1p" ? (winner === 1 ? "You" : "Bot") : `Player ${winner}`;
        const verb = label === "You" ? "win" : "wins";
        render();
        showPopup(`${label} ${verb}! ${score.p1}-${score.p2}`, "Play Again");
        if (mode === "1p" && winner === 2) playFail();
        else playSuccess();
    }

    function stopMatch(): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
        clearInputs();
    }

    function beginMatch(): void {
        stopMatch();
        resetMatch();
        hidePopup();
        running = true;
        lastTime = 0;
        accumulator = 0;
        rafId = requestAnimationFrame(frame);
    }

    function quit(): void {
        stopMatch();
        resetMatch();
        showPopup("Ready?", "Start");
    }

    // --- Rendering ----------------------------------------------------------

    function drawField(): void {
        const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
        sky.addColorStop(0, "#0d0a24");
        sky.addColorStop(1, "#1f1a48");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, CANVAS_W, GROUND_Y);

        // Soft stadium-light glows.
        for (const x of [CANVAS_W * 0.2, CANVAS_W * 0.8]) {
            const glow = ctx.createRadialGradient(x, 30, 0, x, 30, 220);
            glow.addColorStop(0, "rgba(183, 148, 246, 0.18)");
            glow.addColorStop(1, "rgba(183, 148, 246, 0)");
            ctx.fillStyle = glow;
            ctx.fillRect(0, 0, CANVAS_W, GROUND_Y);
        }

        const turf = ctx.createLinearGradient(0, GROUND_Y, 0, CANVAS_H);
        turf.addColorStop(0, "#1c7a6a");
        turf.addColorStop(1, "#0f4a44");
        ctx.fillStyle = turf;
        ctx.fillRect(0, GROUND_Y, CANVAS_W, CANVAS_H - GROUND_Y);
        ctx.fillStyle = "rgba(242, 240, 251, 0.5)";
        ctx.fillRect(0, GROUND_Y, CANVAS_W, 3);
        ctx.fillRect(CANVAS_W / 2 - 1.5, GROUND_Y, 3, CANVAS_H - GROUND_Y);
    }

    function drawGoal(side: "left" | "right"): void {
        const x0 = side === "left" ? 0 : CANVAS_W - GOAL_DEPTH;
        const top = CROSSBAR_Y + CROSSBAR_H;
        // Net
        ctx.save();
        ctx.strokeStyle = "rgba(242, 240, 251, 0.22)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = x0; x <= x0 + GOAL_DEPTH; x += 10) {
            ctx.moveTo(x, top);
            ctx.lineTo(x, GROUND_Y);
        }
        for (let y = top; y <= GROUND_Y; y += 10) {
            ctx.moveTo(x0, y);
            ctx.lineTo(x0 + GOAL_DEPTH, y);
        }
        ctx.stroke();
        ctx.restore();

        // Post at the goal mouth + crossbar.
        const postX = side === "left" ? GOAL_DEPTH : CANVAS_W - GOAL_DEPTH - 6;
        bubblyRect(ctx, postX, top, 6, GROUND_Y - top, { fill: "#f2f0fb", radius: 2, lineWidth: 2 });
        const bar = crossbars()[side === "left" ? 0 : 1];
        bubblyRect(ctx, bar.x, bar.y, bar.w, bar.h, { fill: "#f2f0fb", radius: 4, lineWidth: 2.5 });
    }

    function drawPlayer(p: Player): void {
        // Shadow
        ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
        ctx.beginPath();
        const shadowScale = clamp(1 - (GROUND_Y - PLAYER_R - p.y) / 300, 0.4, 1);
        ctx.ellipse(p.x, GROUND_Y + 2, PLAYER_R * 0.9 * shadowScale, 5 * shadowScale, 0, 0, Math.PI * 2);
        ctx.fill();

        // Shoe (the kicking foot).
        const foot = footPosition(p);
        bubblyRect(ctx, foot.x - FOOT_R * 1.2, foot.y - FOOT_R * 0.7, FOOT_R * 2.4, FOOT_R * 1.4, {
            fill: diagonalGradient(ctx, foot.x - FOOT_R, foot.y - FOOT_R, FOOT_R * 2, FOOT_R * 2, "#f2f0fb", "#b8b3d6"),
            radius: FOOT_R * 0.6,
            lineWidth: 2.5,
        });

        // Head
        bubblyCircle(ctx, p.x, p.y, PLAYER_R, {
            fill: diagonalGradient(ctx, p.x - PLAYER_R, p.y - PLAYER_R, PLAYER_R * 2, PLAYER_R * 2, p.colorLight, p.color),
            lineWidth: 3.5,
        });

        // Eyes look toward the ball.
        const lookX = clamp((ball.x - p.x) / 200, -1, 1);
        const lookY = clamp((ball.y - p.y) / 200, -1, 1);
        for (const side of [-1, 1]) {
            const ex = p.x + p.facing * 9 + side * 9;
            const ey = p.y - 6;
            ctx.fillStyle = "#f2f0fb";
            ctx.beginPath();
            ctx.arc(ex, ey, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#0a0817";
            ctx.beginPath();
            ctx.arc(ex + lookX * 3, ey + lookY * 3, 3.4, 0, Math.PI * 2);
            ctx.fill();
        }
        // Mouth
        ctx.strokeStyle = "rgba(10, 8, 23, 0.7)";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(p.x + p.facing * 8, p.y + 10, 7, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
    }

    function drawBall(): void {
        bubblyCircle(ctx, ball.x, ball.y, BALL_R, {
            fill: radialGradient(ctx, ball.x - 4, ball.y - 4, BALL_R * 1.4, "#ffffff", "#c9c4e6"),
            lineWidth: 2.5,
        });
        // Rotating panels so the spin reads.
        ctx.save();
        ctx.translate(ball.x, ball.y);
        ctx.rotate(ball.angle);
        ctx.fillStyle = "#2a2350";
        for (let i = 0; i < 5; i++) {
            const a = (i / 5) * Math.PI * 2;
            ctx.beginPath();
            ctx.arc(Math.cos(a) * BALL_R * 0.62, Math.sin(a) * BALL_R * 0.62, BALL_R * 0.22, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(0, 0, BALL_R * 0.26, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    function render(): void {
        drawField();
        drawGoal("left");
        drawGoal("right");
        drawPlayer(p1);
        drawPlayer(p2);
        drawBall();

        if (goalBanner) {
            ctx.fillStyle = "rgba(10, 8, 23, 0.55)";
            ctx.fillRect(0, CANVAS_H / 2 - 50, CANVAS_W, 80);
            ctx.fillStyle = CANVAS_COLORS.warning;
            ctx.font = canvasFont(40, 700);
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(goalBanner, CANVAS_W / 2, CANVAS_H / 2 - 10);
            ctx.textAlign = "left";
            ctx.textBaseline = "alphabetic";
        }
    }

    // --- Input --------------------------------------------------------------

    function clearInputs(): void {
        for (const inp of [input1, input2]) {
            inp.left = inp.right = inp.jump = inp.kickQueued = false;
        }
    }

    // In 1-player mode both key sets drive you; in 2-player mode WASD+Space
    // is Player 1 and the arrows+Enter are Player 2.
    function inputForKey(code: string): { inp: Input; action: "left" | "right" | "jump" | "kick" } | null {
        const p2Keys = mode === "2p";
        switch (code) {
            case "KeyA": return { inp: input1, action: "left" };
            case "KeyD": return { inp: input1, action: "right" };
            case "KeyW": return { inp: input1, action: "jump" };
            case "KeyS":
            case "Space": return { inp: input1, action: "kick" };
            case "ArrowLeft": return { inp: p2Keys ? input2 : input1, action: "left" };
            case "ArrowRight": return { inp: p2Keys ? input2 : input1, action: "right" };
            case "ArrowUp": return { inp: p2Keys ? input2 : input1, action: "jump" };
            case "ArrowDown":
            case "Enter":
            case "NumpadEnter": return { inp: p2Keys ? input2 : input1, action: "kick" };
            default: return null;
        }
    }

    function handleKey(event: KeyboardEvent, down: boolean): void {
        if (!running) return;
        const target = inputForKey(event.code);
        if (!target) return;
        event.preventDefault();
        if (target.action === "kick") {
            if (down && !event.repeat) target.inp.kickQueued = true;
        } else {
            target.inp[target.action] = down;
        }
    }

    const onKeyDown = (e: KeyboardEvent): void => handleKey(e, true);
    const onKeyUp = (e: KeyboardEvent): void => handleKey(e, false);

    // Touch: a run stick plus kick/jump buttons per player (2-player: one
    // set on each side of the screen).
    let pad: TouchPad | null = null;
    function soccerSide(inp: Input): PadSide {
        return {
            stick: { axes: "x", onMove: (x) => { inp.left = x < -0.3; inp.right = x > 0.3; } },
            buttons: [
                { label: "⚽", aria: "Kick", onDown: () => { if (running) inp.kickQueued = true; } },
                { label: "▲", aria: "Jump", size: "small", onDown: () => { inp.jump = true; }, onUp: () => { inp.jump = false; } },
            ],
        };
    }
    function buildPad(): void {
        pad?.destroy();
        const p1 = soccerSide(input1);
        pad = createTouchPad(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), mode === "2p"
            ? { left: p1, right: soccerSide(input2) }
            : { left: { stick: p1.stick }, right: { buttons: p1.buttons } });
    }

    function blurReset(): void {
        clearInputs();
    }

    // --- Mode ---------------------------------------------------------------

    function setMode(next: Mode): void {
        mode = next;
        mode1pBtn.classList.toggle("active", mode === "1p");
        mode2pBtn.classList.toggle("active", mode === "2p");
        difficultyRowEl.classList.toggle("hidden", mode !== "1p");
        buildPad();
        modeHintEl.textContent = mode === "1p"
            ? `You're blue: A/D or ←/→ to run, W or ↑ to jump, Space or ↓ to kick — first to ${WIN_SCORE}`
            : `Player 1 (blue): A/D, W jump, Space kick — Player 2 (purple): ←/→, ↑ jump, ↓ kick — first to ${WIN_SCORE}`;
        stopMatch();
        tally = loadTally();
        renderTally();
        resetMatch();
        showPopup("Ready?", "Start");
    }

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", blurReset);
    actionBtn.addEventListener("click", beginMatch);
    quitBtn.addEventListener("click", quit);
    mode1pBtn.addEventListener("click", () => setMode("1p"));
    mode2pBtn.addEventListener("click", () => setMode("2p"));

    highlightDifficulty(difficulty);
    setMode("1p");

    // Survive a reload: same match and score, back in from kick-off.
    interface Saved { mode: Mode; difficulty: Difficulty; score: { p1: number; p2: number } }
    const saved = loadGame<Saved>("bounce-soccer");
    if (saved && saved.score && (saved.mode === "1p" || saved.mode === "2p")) {
        difficulty = saved.difficulty ?? difficulty;
        highlightDifficulty(difficulty);
        setMode(saved.mode);
        beginMatch();
        score = { ...saved.score };
        renderScore();
    }
    const keeper = autoSave<Saved>("bounce-soccer", () => (running ? { mode, difficulty, score } : null));

    return () => {
        keeper.stop();
        pause.destroy();
        pad?.destroy();
        stopMatch();
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", blurReset);
        destroyCanvas();
    };
}
