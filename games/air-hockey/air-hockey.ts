import { $ } from "../../src/dom";
import {
    canvasFont,
    setupResponsiveCanvas,
    CANVAS_COLORS,
} from "../../shared/canvas-theme";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { wireDifficultyButtons, type Difficulty } from "../../shared/difficulty";
import { createPause } from "../../shared/pause";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";

const CANVAS_W = 400;
const CANVAS_H = 600;
const CENTER_Y = CANVAS_H / 2;

const GOAL_WIDTH = 170;
const GOAL_LEFT = (CANVAS_W - GOAL_WIDTH) / 2;
const GOAL_RIGHT = GOAL_LEFT + GOAL_WIDTH;
const GOAL_BAR_DEPTH = 12;

const MALLET_R = 26;
const PUCK_R = 15;
const PUCK_FRICTION = 0.993;
const MAX_PUCK_SPEED = 15;
const WIN_SCORE = 7;

// Same lesson as Pong's bot paddle: chase a smoothly-moving target (the
// puck's actual position) every frame, but only re-roll the aim misjudge
// once per approach (when the puck crosses into the bot's half) instead of
// every frame — re-rolling constantly is what makes a bot paddle vibrate.
const BOT_MAX_SPEED: Record<Difficulty, number> = { easy: 3, medium: 5, hard: 7.5 };
const BOT_AIM_ERROR: Record<Difficulty, number> = { easy: 40, medium: 18, hard: 6 };
const TALLY_KEY_PREFIX = "ai-games:air-hockey:tally";

// Anti-pin: chasing the puck's exact position means the bot can trap it
// against a wall or in a corner, shoving it into the wall every frame. If
// the bot stays in contact with a wall-hugging puck for PIN_DETECT_FRAMES,
// it backs off for PIN_RETREAT_FRAMES so the puck can bounce free.
const PIN_DETECT_FRAMES = 20;
const PIN_RETREAT_FRAMES = 40;
const PIN_WALL_MARGIN = 4;
const PIN_RETREAT_DISTANCE = 90;

// Getting around the puck: the bot lines up on the far side of the puck from
// the opponent's goal before striking, instead of charging straight at it
// (which from the wrong side knocks the puck toward its own goal). These
// are in logical px: extra gap kept while circling, how far off the
// puck→goal line still counts as "lined up", and how far past the puck the
// bot drives when it strikes.
const BOT_CIRCLE_CLEARANCE = 10;
const BOT_ALIGN_TOLERANCE = 0.55 * (MALLET_R + PUCK_R);
const BOT_STRIKE_THROUGH = 40;

type Mode = "1p" | "2p";
type MalletSide = "bottom" | "top";

interface Tally {
    p1: number;
    p2: number;
}

interface Mallet {
    x: number;
    y: number;
    prevX: number;
    prevY: number;
    r: number;
}

interface Puck {
    x: number;
    y: number;
    vx: number;
    vy: number;
    r: number;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Air Hockey</h1>
    <p id="modeHint">Drag your mallet (blue) to hit the puck — first to ${WIN_SCORE} wins</p>
    <p id="score">0 – 0</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready?</p>
                <p id="tally">Player 1: 0 | Player 2: 0</p>
                <div class="controls-row">
                    <button id="mode1pBtn" class="mode-btn">1 Player</button>
                    <button id="mode2pBtn" class="mode-btn">2 Player</button>
                </div>
                <div class="controls-row" id="difficultyRow">
                    <button id="diffEasyBtn" class="mode-btn">Easy</button>
                    <button id="diffMediumBtn" class="mode-btn">Medium</button>
                    <button id="diffHardBtn" class="mode-btn">Hard</button>
                </div>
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
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => running });
    const modeHintEl = $<HTMLParagraphElement>(shadow, "#modeHint");
    const scoreEl = $<HTMLParagraphElement>(shadow, "#score");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const tallyEl = $<HTMLParagraphElement>(shadow, "#tally");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const mode1pBtn = $<HTMLButtonElement>(shadow, "#mode1pBtn");
    const mode2pBtn = $<HTMLButtonElement>(shadow, "#mode2pBtn");
    const difficultyRowEl = $<HTMLDivElement>(shadow, "#difficultyRow");
    const quitBtn = $<HTMLButtonElement>(shadow, "#quitBtn");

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

    const bottomMallet: Mallet = { x: CANVAS_W / 2, y: CANVAS_H - 70, prevX: CANVAS_W / 2, prevY: CANVAS_H - 70, r: MALLET_R };
    const topMallet: Mallet = { x: CANVAS_W / 2, y: 70, prevX: CANVAS_W / 2, prevY: 70, r: MALLET_R };
    const puck: Puck = { x: CANVAS_W / 2, y: CENTER_Y, vx: 0, vy: 0, r: PUCK_R };

    let score = { p1: 0, p2: 0 };
    let running = false;
    let rafId: number | null = null;
    let botAimError = 0;
    let puckWasInTopHalf = false;
    let botPinFrames = 0;
    let botRetreatFrames = 0;
    // Deadlock breaker for the attack logic: if the bot and puck both sit
    // still too long, skip to the bot's next-preferred shot direction.
    let botIdleFrames = 0;
    let botShotSkip = 0;
    let countdownValue: number | null = null;
    let countdownTimer: ReturnType<typeof setTimeout> | null = null;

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

    function clamp(value: number, min: number, max: number): number {
        return Math.min(Math.max(value, min), max);
    }

    function resetPositions(): void {
        bottomMallet.x = CANVAS_W / 2;
        bottomMallet.y = CANVAS_H - 70;
        bottomMallet.prevX = bottomMallet.x;
        bottomMallet.prevY = bottomMallet.y;
        topMallet.x = CANVAS_W / 2;
        topMallet.y = 70;
        topMallet.prevX = topMallet.x;
        topMallet.prevY = topMallet.y;
        puck.x = CANVAS_W / 2;
        puck.y = CENTER_Y;
        puck.vx = 0;
        puck.vy = 0;
        botPinFrames = 0;
        botRetreatFrames = 0;
        botIdleFrames = 0;
        botShotSkip = 0;
    }

    function launchPuck(): void {
        puck.vx = 0;
        puck.vy = (Math.random() < 0.5 ? 1 : -1) * 2.5;
        puckWasInTopHalf = puck.vy < 0;
    }

    function clearCountdownTimer(): void {
        if (countdownTimer !== null) {
            clearTimeout(countdownTimer);
            countdownTimer = null;
        }
    }

    // Freezes the puck at center showing 3, 2, 1 before handing off to
    // onComplete (which actually launches it) — runs on its own timer rather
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
        score = { p1: 0, p2: 0 };
        renderScore();
        resetPositions();
        render();
    }

    // Bot chases the puck's real (smoothly-moving) position — never a
    // per-frame-randomized one — and only re-rolls its aim error when the
    // puck starts heading toward its half, mirroring the fix for Pong's
    // vibrating bot paddle.
    function maybeRerollBotAim(): void {
        const inTopHalf = puck.y < CENTER_Y;
        if (inTopHalf && !puckWasInTopHalf) {
            botAimError = (Math.random() - 0.5) * 2 * BOT_AIM_ERROR[difficulty];
        }
        puckWasInTopHalf = inTopHalf;
    }

    function puckAgainstWall(): boolean {
        return puck.x - puck.r <= PIN_WALL_MARGIN
            || puck.x + puck.r >= CANVAS_W - PIN_WALL_MARGIN
            || puck.y - puck.r <= PIN_WALL_MARGIN;
    }

    // Tracks how long the bot has had the puck pinned against a wall and
    // flips it into a short retreat once that goes on too long.
    function updateBotPinState(): void {
        if (botRetreatFrames > 0) {
            botRetreatFrames--;
            return;
        }
        const touching = Math.hypot(puck.x - topMallet.x, puck.y - topMallet.y) <= topMallet.r + puck.r + 2;
        if (touching && puckAgainstWall()) {
            botPinFrames++;
            if (botPinFrames >= PIN_DETECT_FRAMES) {
                botPinFrames = 0;
                botRetreatFrames = PIN_RETREAT_FRAMES;
            }
        } else {
            botPinFrames = 0;
        }
    }

    function insideBotZone(x: number, y: number): boolean {
        return x >= MALLET_R && x <= CANVAS_W - MALLET_R && y >= MALLET_R && y <= CENTER_Y - MALLET_R;
    }

    // Where the bot should head while the puck is in its half. It works in
    // the frame of a chosen shot direction: "along" (negative = behind the
    // puck, where it wants to be) and "side" (off the shot line). Moving
    // between three safe lanes means its path never clips the puck:
    //   1. in front of / overlapping the puck → step straight sideways,
    //   2. clear to the side → slide back along that side lane,
    //   3. behind → line up on the shot line, then drive through the puck.
    function botAttackTarget(): [number, number] {
        const contact = MALLET_R + PUCK_R;
        const clearance = contact + BOT_CIRCLE_CLEARANCE;
        const relX = topMallet.x - puck.x;
        const relY = topMallet.y - puck.y;

        // Shot directions in order of preference: at the opponent's goal
        // (with this approach's aim error), straight downfield, then angled
        // toward the rink's center, flattening out to a pure sideways clear
        // when the puck is too close to the back wall to get behind it.
        // Directions toward the nearer side wall come last — hitting a puck
        // into a wall just rebounds it back up toward our own goal.
        const goalX = clamp(CANVAS_W / 2 + botAimError, GOAL_LEFT + PUCK_R, GOAL_RIGHT - PUCK_R);
        // Up near our own back wall, "toward center" would carry the puck
        // across our own goal mouth, so clear it out toward the nearer side.
        const inFrontOfOwnGoal = puck.y < 2 * contact && puck.x > GOAL_LEFT - contact && puck.x < GOAL_RIGHT + contact;
        const centerSign = (puck.x < CANVAS_W / 2) !== inFrontOfOwnGoal ? 1 : -1;
        const candidates: [number, number][] = [
            [goalX - puck.x, CANVAS_H - puck.y],
            [0, 1],
            [centerSign, 1],
            [centerSign, 0.4],
            [centerSign, 0],
            [-centerSign, 1],
            [-centerSign, 0.4],
            [-centerSign, 0],
        ];
        // The ideal strike point may sit outside the bot's reachable area
        // (e.g. puck flush against a wall). Clamp it in, and accept the shot
        // if the angle from the clamped point still lands close to the one
        // intended — that lets the bot slide a wall-hugging puck down the wall.
        let dirX = 0;
        let dirY = 1;
        let strikeDist = contact + 4;
        let found = false;
        for (const [cx, cy] of candidates.slice(botShotSkip)) {
            const len = Math.hypot(cx, cy) || 1;
            const nx = cx / len;
            const ny = cy / len;
            const sx = clamp(puck.x - nx * (contact + 4), MALLET_R, CANVAS_W - MALLET_R);
            const sy = clamp(puck.y - ny * (contact + 4), MALLET_R, CENTER_Y - MALLET_R);
            const ex = puck.x - sx;
            const ey = puck.y - sy;
            const eLen = Math.hypot(ex, ey);
            // Needs a full mallet+puck width of room, or the "strike point"
            // would have the mallet sitting on top of the puck.
            if (eLen >= contact && (ex * nx + ey * ny) / eLen > 0.85) {
                dirX = ex / eLen;
                dirY = ey / eLen;
                strikeDist = eLen;
                found = true;
                break;
            }
        }
        // Wedged in a corner with no room on any side: just go at it (the
        // anti-pin retreat takes over if that traps it).
        if (!found) {
            return [clamp(puck.x, MALLET_R, CANVAS_W - MALLET_R), clamp(puck.y, MALLET_R, CENTER_Y - MALLET_R)];
        }

        const perpX = -dirY;
        const perpY = dirX;
        const along = relX * dirX + relY * dirY;
        const side = relX * perpX + relY * perpY;
        const at = (a: number, sd: number): [number, number] => [
            puck.x + dirX * a + perpX * sd,
            puck.y + dirY * a + perpY * sd,
        ];

        // 3. Behind the puck. (Against a wall the strike point can be
        // closer than a full mallet+puck width, so "behind" scales with it.)
        if (along <= -(Math.min(contact, strikeDist) - 2)) {
            if (Math.abs(side) < BOT_ALIGN_TOLERANCE) return at(BOT_STRIKE_THROUGH, 0);
            return at(-strikeDist, 0);
        }

        // Pick the side lane: the side the mallet is already on, unless that
        // lane runs into a wall.
        let laneSign = side >= 0 ? 1 : -1;
        const laneOk = (sign: number): boolean =>
            insideBotZone(...at(-strikeDist, sign * clearance)) && insideBotZone(...at(Math.max(along, 0), sign * clearance));
        if (!laneOk(laneSign) && laneOk(-laneSign)) laneSign = -laneSign;

        // 2. Clear to the side: slide back past the puck.
        if (side * laneSign >= clearance - 2) return at(-strikeDist, laneSign * clearance);

        // 1. In front of / beside the puck: step out sideways first. If the
        // chosen lane is on the far side, keep a full clearance in front of
        // the puck while crossing over so the mallet doesn't sweep through it.
        const crossing = side * laneSign < 0 && Math.abs(side) > 2;
        return at(Math.max(along, crossing ? clearance : 0), laneSign * (clearance + 2));
    }

    function updateBotIdleState(): void {
        const malletMoving = Math.hypot(topMallet.x - topMallet.prevX, topMallet.y - topMallet.prevY) > 0.3;
        const puckMoving = Math.hypot(puck.vx, puck.vy) > 0.3;
        if (puckMoving && Math.hypot(puck.vx, puck.vy) > 2) botShotSkip = 0;
        if (malletMoving || puckMoving) {
            botIdleFrames = 0;
            return;
        }
        botIdleFrames++;
        if (botIdleFrames >= 40) {
            botIdleFrames = 0;
            botShotSkip++;
        }
    }

    function updateBotMallet(): void {
        maybeRerollBotAim();
        updateBotPinState();
        const maxSpeed = BOT_MAX_SPEED[difficulty];
        let targetX: number;
        let targetY: number;
        if (botRetreatFrames > 0) {
            // Back straight away from the puck (toward open ice) to release it.
            let awayX = topMallet.x - puck.x;
            let awayY = topMallet.y - puck.y;
            const awayLen = Math.hypot(awayX, awayY);
            if (awayLen > 0) { awayX /= awayLen; awayY /= awayLen; } else { awayX = 0; awayY = 1; }
            // Bias toward the rink center so a mallet wedged along a wall
            // doesn't just slide along it.
            awayX += (CANVAS_W / 2 - puck.x) / CANVAS_W;
            awayY += 0.5;
            const biasLen = Math.hypot(awayX, awayY);
            targetX = clamp(puck.x + (awayX / biasLen) * PIN_RETREAT_DISTANCE, MALLET_R, CANVAS_W - MALLET_R);
            targetY = clamp(puck.y + (awayY / biasLen) * PIN_RETREAT_DISTANCE, MALLET_R, CENTER_Y - MALLET_R);
        } else if (puck.y < CENTER_Y) {
            updateBotIdleState();
            [targetX, targetY] = botAttackTarget();
        } else {
            targetX = clamp(puck.x + botAimError, MALLET_R, CANVAS_W - MALLET_R);
            targetY = CENTER_Y * 0.55;
        }
        const dx = targetX - topMallet.x;
        const dy = targetY - topMallet.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0) {
            const step = Math.min(dist, maxSpeed);
            topMallet.x += (dx / dist) * step;
            topMallet.y += (dy / dist) * step;
        }
        topMallet.x = clamp(topMallet.x, MALLET_R, CANVAS_W - MALLET_R);
        topMallet.y = clamp(topMallet.y, MALLET_R, CENTER_Y - MALLET_R);
    }

    function inGoalMouth(): boolean {
        return puck.x > GOAL_LEFT + PUCK_R * 0.4 && puck.x < GOAL_RIGHT - PUCK_R * 0.4;
    }

    function resolveMalletPuck(mallet: Mallet): void {
        const mvx = mallet.x - mallet.prevX;
        const mvy = mallet.y - mallet.prevY;
        const dx = puck.x - mallet.x;
        const dy = puck.y - mallet.y;
        const dist = Math.hypot(dx, dy);
        const minDist = mallet.r + puck.r;
        if (dist > 0 && dist < minDist) {
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = minDist - dist;
            puck.x += nx * overlap;
            puck.y += ny * overlap;

            const malletSpeed = Math.hypot(mvx, mvy);
            const puckSpeed = Math.hypot(puck.vx, puck.vy);
            const outSpeed = Math.max(puckSpeed, malletSpeed * 1.6, 3);
            puck.vx = nx * outSpeed + mvx * 0.5;
            puck.vy = ny * outSpeed + mvy * 0.5;

            const newSpeed = Math.hypot(puck.vx, puck.vy);
            if (newSpeed > MAX_PUCK_SPEED) {
                puck.vx = (puck.vx / newSpeed) * MAX_PUCK_SPEED;
                puck.vy = (puck.vy / newSpeed) * MAX_PUCK_SPEED;
            }
        }
    }

    function handleGoal(scoringSide: "top" | "bottom"): void {
        // Puck crossing the TOP goal line means the bottom player (P1) shot it in.
        const scorer: 1 | 2 = scoringSide === "top" ? 1 : 2;
        if (scorer === 1) score.p1++;
        else score.p2++;
        renderScore();
        playPop();

        if (score.p1 >= WIN_SCORE || score.p2 >= WIN_SCORE) {
            endMatch(score.p1 > score.p2 ? 1 : 2);
            return;
        }

        resetPositions();
        startCountdown(launchPuck);
    }

    function endMatch(winner: 1 | 2): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);

        if (winner === 1) tally.p1++;
        else tally.p2++;
        saveTally();
        renderTally();

        const label = mode === "1p" ? (winner === 1 ? "You" : "Bot") : `Player ${winner}`;
        const verb = label === "You" ? "win" : "wins";
        render();
        showPopup(`${label} ${verb}! ${score.p1}-${score.p2}`, "Restart");

        if (mode === "1p") {
            if (winner === 1) playSuccess();
            else playFail();
        } else {
            playSuccess();
        }
    }

    function update(): void {
        if (mode === "1p") updateBotMallet();

        if (countdownValue !== null) {
            resolveEndOfFrame();
            return;
        }

        puck.x += puck.vx;
        puck.y += puck.vy;
        puck.vx *= PUCK_FRICTION;
        puck.vy *= PUCK_FRICTION;

        if (puck.x - puck.r < 0) { puck.x = puck.r; puck.vx = Math.abs(puck.vx); }
        if (puck.x + puck.r > CANVAS_W) { puck.x = CANVAS_W - puck.r; puck.vx = -Math.abs(puck.vx); }

        if (puck.y - puck.r < 0) {
            if (inGoalMouth()) { handleGoal("top"); resolveEndOfFrame(); return; }
            puck.y = puck.r;
            puck.vy = Math.abs(puck.vy);
        } else if (puck.y + puck.r > CANVAS_H) {
            if (inGoalMouth()) { handleGoal("bottom"); resolveEndOfFrame(); return; }
            puck.y = CANVAS_H - puck.r;
            puck.vy = -Math.abs(puck.vy);
        }

        resolveMalletPuck(bottomMallet);
        resolveMalletPuck(topMallet);
        resolveEndOfFrame();
    }

    function resolveEndOfFrame(): void {
        bottomMallet.prevX = bottomMallet.x;
        bottomMallet.prevY = bottomMallet.y;
        topMallet.prevX = topMallet.x;
        topMallet.prevY = topMallet.y;
    }

    // --- Rendering: a real air-hockey table ----------------------------------

    const puckTrail: { x: number; y: number }[] = [];
    let lastTrailAt = 0;

    function drawField(): void {
        // Rails (the table's outer frame shows as the canvas edge)
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        // Glossy white playing surface
        const surf = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
        surf.addColorStop(0, "#f8fafc");
        surf.addColorStop(0.5, "#e2e8f0");
        surf.addColorStop(1, "#f1f5f9");
        ctx.fillStyle = surf;
        ctx.beginPath();
        ctx.roundRect(4, 4, CANVAS_W - 8, CANVAS_H - 8, 26);
        ctx.fill();
        // Air holes
        ctx.fillStyle = "rgba(100, 116, 139, 0.28)";
        for (let y = 22; y < CANVAS_H - 12; y += 18) {
            for (let x = 20 + ((y / 18) % 2) * 9; x < CANVAS_W - 12; x += 18) ctx.fillRect(x, y, 1.6, 1.6);
        }
        // Markings: red centre line, blue face-off circles and creases
        ctx.strokeStyle = "rgba(220, 38, 38, 0.75)";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(4, CENTER_Y);
        ctx.lineTo(CANVAS_W - 4, CENTER_Y);
        ctx.stroke();
        ctx.strokeStyle = "rgba(37, 99, 235, 0.55)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(CANVAS_W / 2, CENTER_Y, 55, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = "rgba(37, 99, 235, 0.6)";
        ctx.beginPath();
        ctx.arc(CANVAS_W / 2, CENTER_Y, 6, 0, Math.PI * 2);
        ctx.fill();
        for (const [gy, dir] of [[0, 1], [CANVAS_H, -1]] as [number, number][]) {
            // Goal crease
            ctx.strokeStyle = "rgba(37, 99, 235, 0.45)";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(CANVAS_W / 2, gy, GOAL_WIDTH / 2 + 18, dir > 0 ? 0 : Math.PI, dir > 0 ? Math.PI : Math.PI * 2);
            ctx.stroke();
            // Blue line
            ctx.strokeStyle = "rgba(37, 99, 235, 0.35)";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(4, gy + dir * CANVAS_H * 0.3);
            ctx.lineTo(CANVAS_W - 4, gy + dir * CANVAS_H * 0.3);
            ctx.stroke();
        }
        // Goal slots: dark openings in the rail
        for (const [y, color] of [[0, CANVAS_COLORS.purpleLight], [CANVAS_H - GOAL_BAR_DEPTH, CANVAS_COLORS.blueLight]] as [number, string][]) {
            const g = ctx.createLinearGradient(0, y, 0, y + GOAL_BAR_DEPTH);
            g.addColorStop(0, y === 0 ? "#020617" : "#1e293b");
            g.addColorStop(1, y === 0 ? "#1e293b" : "#020617");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.roundRect(GOAL_LEFT, y, GOAL_WIDTH, GOAL_BAR_DEPTH, 4);
            ctx.fill();
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.stroke();
        }
        // Subtle light reflection across the table
        const shine = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H * 0.6);
        shine.addColorStop(0, "rgba(255, 255, 255, 0)");
        shine.addColorStop(0.45, "rgba(255, 255, 255, 0.35)");
        shine.addColorStop(0.55, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = shine;
        ctx.fillRect(4, 4, CANVAS_W - 8, CANVAS_H - 8);
    }

    function drawMallet(mallet: Mallet, base: string, light: string): void {
        const { x, y, r } = mallet;
        // Shadow
        ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
        ctx.beginPath();
        ctx.ellipse(x + 4, y + 6, r, r * 0.9, 0, 0, Math.PI * 2);
        ctx.fill();
        // Outer disc
        const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.2, x, y, r);
        g.addColorStop(0, light);
        g.addColorStop(1, base);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(15, 23, 42, 0.45)";
        ctx.lineWidth = 2;
        ctx.stroke();
        // Inner ring and raised handle knob
        ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, r * 0.68, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = "rgba(15, 23, 42, 0.25)";
        ctx.beginPath();
        ctx.arc(x + 2, y + 3, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
        const k = ctx.createRadialGradient(x - r * 0.15, y - r * 0.2, 1, x, y, r * 0.42);
        k.addColorStop(0, "#ffffff");
        k.addColorStop(1, light);
        ctx.fillStyle = k;
        ctx.beginPath();
        ctx.arc(x, y - 1, r * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = base;
        ctx.lineWidth = 1.5;
        ctx.stroke();
    }

    function drawPuck(): void {
        const now = performance.now();
        if (now - lastTrailAt > 16) {
            lastTrailAt = now;
            puckTrail.push({ x: puck.x, y: puck.y });
            if (puckTrail.length > 8) puckTrail.shift();
        }
        const fast = Math.hypot(puck.vx, puck.vy) > 4;
        if (fast) {
            puckTrail.forEach((t, i) => {
                ctx.fillStyle = `rgba(239, 68, 68, ${((i + 1) / puckTrail.length) * 0.18})`;
                ctx.beginPath();
                ctx.arc(t.x, t.y, puck.r * 0.9, 0, Math.PI * 2);
                ctx.fill();
            });
        }
        const { x, y, r } = puck;
        ctx.fillStyle = "rgba(15, 23, 42, 0.3)";
        ctx.beginPath();
        ctx.ellipse(x + 3, y + 4, r, r * 0.85, 0, 0, Math.PI * 2);
        ctx.fill();
        const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, 1, x, y, r);
        g.addColorStop(0, "#fb7185");
        g.addColorStop(1, "#b91c1c");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#7f1d1d";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, r * 0.6, 0, Math.PI * 2);
        ctx.stroke();
    }

    function drawHud(): void {
        // Scoreboard chips by each goal
        ctx.font = canvasFont(20, 800);
        ctx.textBaseline = "middle";
        ctx.textAlign = "center";
        for (const [val, y, color] of [[score.p2, 40, CANVAS_COLORS.purple], [score.p1, CANVAS_H - 40, CANVAS_COLORS.blue]] as [number, number, string][]) {
            ctx.fillStyle = "rgba(15, 23, 42, 0.8)";
            ctx.beginPath();
            ctx.roundRect(14, y - 16, 44, 32, 10);
            ctx.fill();
            ctx.fillStyle = color === CANVAS_COLORS.purple ? CANVAS_COLORS.purpleLight : CANVAS_COLORS.blueLight;
            ctx.fillText(String(val), 36, y + 1);
        }
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
    }

    function render(): void {
        drawField();
        drawPuck();
        drawMallet(topMallet, CANVAS_COLORS.purple, CANVAS_COLORS.purpleLight);
        drawMallet(bottomMallet, CANVAS_COLORS.blue, CANVAS_COLORS.blueLight);
        drawHud();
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
        startCountdown(launchPuck);
        loop();
    }

    function quit(): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        clearCountdownTimer();
        countdownValue = null;
        showPopup("Ready?", "Start");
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
            ? `Drag your mallet (blue) to hit the puck — beat the bot to ${WIN_SCORE}`
            : `Bottom player: blue — top player: purple — first to ${WIN_SCORE} wins`;

        tally = loadTally();
        renderTally();
        resetMatch();
        showPopup("Ready?", "Start");
    }

    // Pointer-drag control: each player drags their own mallet, constrained
    // to their own half of the table. Multi-touch keyed by pointerId so 2P
    // mode can have both mallets dragged at once (same pattern as Pong's
    // paddleTouches map).
    const activeDrags = new Map<number, MalletSide>();

    function pointerToLogical(event: PointerEvent): { x: number; y: number } {
        const rect = canvas.getBoundingClientRect();
        return {
            x: ((event.clientX - rect.left) / rect.width) * CANVAS_W,
            y: ((event.clientY - rect.top) / rect.height) * CANVAS_H,
        };
    }

    function moveMalletTo(side: MalletSide, x: number, y: number): void {
        const mallet = side === "bottom" ? bottomMallet : topMallet;
        mallet.x = clamp(x, mallet.r, CANVAS_W - mallet.r);
        mallet.y = side === "bottom"
            ? clamp(y, CENTER_Y + mallet.r, CANVAS_H - mallet.r)
            : clamp(y, mallet.r, CENTER_Y - mallet.r);
    }

    function handlePointerDown(event: PointerEvent): void {
        const pos = pointerToLogical(event);
        const side: MalletSide = pos.y >= CENTER_Y ? "bottom" : "top";
        if (side === "top" && mode === "1p") return;
        activeDrags.set(event.pointerId, side);
        canvas.setPointerCapture(event.pointerId);
        moveMalletTo(side, pos.x, pos.y);
    }

    function handlePointerMove(event: PointerEvent): void {
        const side = activeDrags.get(event.pointerId);
        if (!side) return;
        const pos = pointerToLogical(event);
        moveMalletTo(side, pos.x, pos.y);
    }

    function handlePointerUp(event: PointerEvent): void {
        activeDrags.delete(event.pointerId);
    }

    canvas.addEventListener("pointerdown", handlePointerDown);
    canvas.addEventListener("pointermove", handlePointerMove);
    canvas.addEventListener("pointerup", handlePointerUp);
    canvas.addEventListener("pointercancel", handlePointerUp);
    actionBtn.addEventListener("click", beginRun);
    quitBtn.addEventListener("click", quit);
    mode1pBtn.addEventListener("click", () => setMode("1p"));
    mode2pBtn.addEventListener("click", () => setMode("2p"));

    mode2pBtn.classList.add("active");
    difficultyRowEl.classList.add("hidden");
    highlightDifficulty(difficulty);
    renderTally();
    resetMatch();

    // Survive a reload: same match and score, back in with a fresh face-off.
    interface Saved { mode: Mode; difficulty: Difficulty; score: { p1: number; p2: number } }
    const saved = loadGame<Saved>("air-hockey");
    if (saved && saved.score && (saved.mode === "1p" || saved.mode === "2p")) {
        difficulty = saved.difficulty ?? difficulty;
        highlightDifficulty(difficulty);
        setMode(saved.mode);
        beginRun();
        score = { ...saved.score };
        renderScore();
    }
    const keeper = autoSave<Saved>("air-hockey", () => (running ? { mode, difficulty, score } : null));

    return () => {
        keeper.stop();
        pause.destroy();
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        clearCountdownTimer();
        canvas.removeEventListener("pointerdown", handlePointerDown);
        canvas.removeEventListener("pointermove", handlePointerMove);
        canvas.removeEventListener("pointerup", handlePointerUp);
        canvas.removeEventListener("pointercancel", handlePointerUp);
        destroyCanvas();
    };
}
