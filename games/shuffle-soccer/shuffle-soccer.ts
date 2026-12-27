import { $ } from "../../src/dom";
import { CANVAS_COLORS } from "../../shared/canvas-theme";
import { shadeColor, softShadow, sphereGradient, texture } from "../../shared/realism";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { wireDifficultyButtons, type Difficulty } from "../../shared/difficulty";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { takeOnlineRoom } from "../../shared/online";
import { OnlineMatch } from "../../shared/online-match";

// Gameplay always stays in this portrait coordinate space — goals fixed at
// y=0 and y=CANVAS_H — regardless of display orientation. On wide screens
// the canvas is rendered rotated (see setupOrientedCanvas) so the field
// *looks* landscape, without any physics/formation/goal code needing to
// know or care which way it's actually drawn.
const CANVAS_W = 400;
const CANVAS_H = 640;
const LANDSCAPE_QUERY = "(min-width: 700px)";

const GOAL_WIDTH = 124; // smaller goals, pieces and ball make the pitch play bigger
const GOAL_LEFT = (CANVAS_W - GOAL_WIDTH) / 2;
const GOAL_RIGHT = GOAL_LEFT + GOAL_WIDTH;
const GOAL_BAR_DEPTH = 11;

const PIECE_R = 14;
const BALL_R = 10;

const PIECE_FRICTION = 0.97;
const BALL_FRICTION = 0.99;
const STOP_SPEED = 0.06;

const MAX_PULL = 100;
const MIN_PULL = 12;
const MAX_LAUNCH_SPEED = 15;

// How far off the bot's aim can wobble (radians), how weak its shots can be
// (fraction of max power), and how often it grabs a random piece instead of
// the one closest to the ideal contact point.
const BOT_JITTER: Record<Difficulty, number> = { easy: 0.7, medium: 0.3, hard: 0.12 };
const BOT_POWER_MIN: Record<Difficulty, number> = { easy: 0.55, medium: 0.8, hard: 0.92 };
const BOT_MISPICK_CHANCE: Record<Difficulty, number> = { easy: 0.4, medium: 0.1, hard: 0 };

const WIN_SCORE = 3;
const BOT_THINK_MS = 550;
const TALLY_KEY_PREFIX = "ai-games:shuffle-soccer:tally";

// Starting layouts for the six pieces per team, written from player 1's
// point of view: `fromOwnGoal` is distance up from your own goal line,
// `dx` is horizontal offset from the field's center line. Player 2 gets the
// same formation mirrored top-to-bottom. One formation is picked at random
// at every kickoff, and both teams always share it so kickoffs stay fair.
// Positions only matter at kickoff; once play starts every piece behaves
// identically.
//
// Placement limits: fromOwnGoal <= ~285 keeps pieces clear of the ball at
// center spot (and of the mirrored opposing piece); |dx| <= 180 keeps them
// on the field; pieces in the same row need >= 40 apart (2 * PIECE_R).
interface FormationSlot {
    fromOwnGoal: number;
    dx: number;
}

const FORMATIONS: FormationSlot[][] = [
    // 2-2-2 classic: defenders wide in front of the goal mouth, strikers narrow.
    [
        { fromOwnGoal: 24, dx: -55 }, { fromOwnGoal: 24, dx: 55 },
        { fromOwnGoal: 160, dx: -60 }, { fromOwnGoal: 160, dx: 60 },
        { fromOwnGoal: 280, dx: -40 }, { fromOwnGoal: 280, dx: 40 },
    ],
    // 3-2-1 fortress: a three-piece wall across the goal, one lone striker.
    [
        { fromOwnGoal: 34, dx: -65 }, { fromOwnGoal: 34, dx: 0 }, { fromOwnGoal: 34, dx: 65 },
        { fromOwnGoal: 170, dx: -85 }, { fromOwnGoal: 170, dx: 85 },
        { fromOwnGoal: 272, dx: 0 },
    ],
    // 1-2-3 attack: a single keeper, then a wide front line of three.
    [
        { fromOwnGoal: 28, dx: 0 },
        { fromOwnGoal: 150, dx: -55 }, { fromOwnGoal: 150, dx: 55 },
        { fromOwnGoal: 262, dx: -100 }, { fromOwnGoal: 262, dx: 0 }, { fromOwnGoal: 262, dx: 100 },
    ],
];

type Owner = 1 | 2;
type Mode = "1p" | "2p";

// Online with a friend (played as the 2-player game): a launch, and the pitch after it.
interface OnlineShot { i: number; vx: number; vy: number }
interface OnlinePitch { p: number[][]; b: [number, number]; t: Owner; s: [number, number] }

type Phase = "aiming" | "dragging" | "simulating" | "bot-thinking" | "gameover";

interface Body {
    x: number;
    y: number;
    vx: number;
    vy: number;
    r: number;
}

interface Piece extends Body {
    owner: Owner;
}

interface Tally {
    p1: number;
    p2: number;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Shuffle Soccer</h1>
    <p id="modeHint">Drag a piece back, then release to launch it at the ball</p>
    <p id="turn">Player 1's turn</p>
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
    <p id="message"></p>
    <div class="controls-row">
        <button id="quitBtn" class="btn-danger hidden">Quit</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const ctx = canvas.getContext("2d")!;
    const landscapeMedia = window.matchMedia(LANDSCAPE_QUERY);
    let isLandscape = landscapeMedia.matches;

    // Sizes the backing pixel buffer to the canvas's actual on-screen size
    // (crisp at any DPR, matching setupResponsiveCanvas elsewhere), then
    // picks the draw transform: identity+scale in portrait, or a 90°-style
    // swap (x'=y, y'=x) in landscape so the portrait-space field renders
    // sideways. Every draw call still just uses the normal portrait logical
    // coordinates — the transform handles the rest.
    function resizeCanvas(): void {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const logicalDisplayW = isLandscape ? CANVAS_H : CANVAS_W;
        const logicalDisplayH = isLandscape ? CANVAS_W : CANVAS_H;
        const displayWidth = rect.width || logicalDisplayW;
        const displayHeight = rect.height || logicalDisplayH;
        canvas.width = Math.max(1, Math.round(displayWidth * dpr));
        canvas.height = Math.max(1, Math.round(displayHeight * dpr));

        if (isLandscape) {
            // Mirrored so Player 1's goal (portrait y=CANVAS_H) lands on the
            // left of the screen and Player 2/bot's (y=0) on the right —
            // without this, the plain swap would put the main player on the
            // right, which reads backwards.
            const scaleX = canvas.width / CANVAS_H;
            const scaleY = canvas.height / CANVAS_W;
            ctx.setTransform(0, scaleY, -scaleX, 0, canvas.width, 0);
        } else {
            const scaleX = canvas.width / CANVAS_W;
            const scaleY = canvas.height / CANVAS_H;
            ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
        }
    }

    resizeCanvas();

    function handleViewportChange(): void {
        isLandscape = landscapeMedia.matches;
        resizeCanvas();
        render();
    }

    window.addEventListener("resize", handleViewportChange);
    const destroyCanvas = (): void => window.removeEventListener("resize", handleViewportChange);

    const modeHintEl = $<HTMLParagraphElement>(shadow, "#modeHint");
    const turnEl = $<HTMLParagraphElement>(shadow, "#turn");
    const scoreEl = $<HTMLParagraphElement>(shadow, "#score");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const messageEl = $<HTMLParagraphElement>(shadow, "#message");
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
            newRound();
            showPopup("Ready?", "Start");
        }
    );
    let match: OnlineMatch<OnlineShot, OnlinePitch> | null = null;
    let luck: () => number = Math.random; // which formation comes next
    let pieces: Piece[] = makePieces();
    const ball: Body = { x: CANVAS_W / 2, y: CANVAS_H / 2, vx: 0, vy: 0, r: BALL_R };
    let currentPlayer: Owner = 1;
    let score = { p1: 0, p2: 0 };
    let phase: Phase = "aiming";
    let rafId: number | null = null;
    let botTimer: ReturnType<typeof setTimeout> | null = null;

    let draggingPiece: Piece | null = null;
    let dragPointerId: number | null = null;
    let dragOriginX = 0;
    let dragOriginY = 0;
    let dragCurrentX = 0;
    let dragCurrentY = 0;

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

    function makePieces(): Piece[] {
        const centerX = CANVAS_W / 2;
        const result: Piece[] = [];

        const formation = FORMATIONS[Math.floor(luck() * FORMATIONS.length)];
        for (const { fromOwnGoal, dx } of formation) {
            const x = centerX + dx;
            result.push({ x, y: CANVAS_H - fromOwnGoal, vx: 0, vy: 0, r: PIECE_R, owner: 1 });
            result.push({ x, y: fromOwnGoal, vx: 0, vy: 0, r: PIECE_R, owner: 2 });
        }

        return result;
    }

    function allBodies(): Body[] {
        return [...pieces, ball];
    }

    function resetBall(): void {
        ball.x = CANVAS_W / 2;
        ball.y = CANVAS_H / 2;
        ball.vx = 0;
        ball.vy = 0;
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

    function updateTurnIndicator(): void {
        if (phase === "gameover") return;
        match?.status(currentPlayer - 1);
        turnEl.textContent = match ? (match.you === currentPlayer - 1 ? "Your turn" : `${match.other}'s turn`) : mode === "1p"
            ? (currentPlayer === 1 ? "Your turn" : "Bot's turn")
            : `Player ${currentPlayer}'s turn`;
        turnEl.style.color = currentPlayer === 1 ? "var(--accent-blue-light)" : "var(--accent-purple-light)";
    }

    function ballInGoalMouth(): boolean {
        return ball.x > GOAL_LEFT + BALL_R * 0.4 && ball.x < GOAL_RIGHT - BALL_R * 0.4;
    }

    function bouncePieceWalls(p: Piece): void {
        if (p.x - p.r < 0) { p.x = p.r; p.vx = Math.abs(p.vx); }
        if (p.x + p.r > CANVAS_W) { p.x = CANVAS_W - p.r; p.vx = -Math.abs(p.vx); }
        if (p.y - p.r < 0) { p.y = p.r; p.vy = Math.abs(p.vy); }
        if (p.y + p.r > CANVAS_H) { p.y = CANVAS_H - p.r; p.vy = -Math.abs(p.vy); }
    }

    function resolveCollisions(): void {
        const bodies = allBodies();
        for (let i = 0; i < bodies.length; i++) {
            for (let j = i + 1; j < bodies.length; j++) {
                const a = bodies[i];
                const b = bodies[j];
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const dist = Math.hypot(dx, dy);
                const minDist = a.r + b.r;
                if (dist > 0 && dist < minDist) {
                    const overlap = (minDist - dist) / 2;
                    const nx = dx / dist;
                    const ny = dy / dist;
                    a.x -= nx * overlap;
                    a.y -= ny * overlap;
                    b.x += nx * overlap;
                    b.y += ny * overlap;

                    const relVx = b.vx - a.vx;
                    const relVy = b.vy - a.vy;
                    const velAlongNormal = relVx * nx + relVy * ny;
                    if (velAlongNormal < 0) {
                        a.vx += velAlongNormal * nx;
                        a.vy += velAlongNormal * ny;
                        b.vx -= velAlongNormal * nx;
                        b.vy -= velAlongNormal * ny;
                    }
                }
            }
        }
    }

    function stepPhysics(): "top" | "bottom" | null {
        for (const p of pieces) {
            p.x += p.vx;
            p.y += p.vy;
        }
        ball.x += ball.vx;
        ball.y += ball.vy;

        for (const p of pieces) bouncePieceWalls(p);

        if (ball.x - BALL_R < 0) { ball.x = BALL_R; ball.vx = Math.abs(ball.vx); }
        if (ball.x + BALL_R > CANVAS_W) { ball.x = CANVAS_W - BALL_R; ball.vx = -Math.abs(ball.vx); }

        let goal: "top" | "bottom" | null = null;
        if (ball.y - BALL_R < 0) {
            if (ballInGoalMouth()) goal = "top";
            else { ball.y = BALL_R; ball.vy = Math.abs(ball.vy); }
        } else if (ball.y + BALL_R > CANVAS_H) {
            if (ballInGoalMouth()) goal = "bottom";
            else { ball.y = CANVAS_H - BALL_R; ball.vy = -Math.abs(ball.vy); }
        }

        resolveCollisions();

        for (const p of pieces) {
            p.vx *= PIECE_FRICTION;
            p.vy *= PIECE_FRICTION;
        }
        ball.vx *= BALL_FRICTION;
        ball.vy *= BALL_FRICTION;

        return goal;
    }

    function allSettled(): boolean {
        return allBodies().every((b) => Math.hypot(b.vx, b.vy) < STOP_SPEED);
    }

    function snapToRest(): void {
        for (const b of allBodies()) {
            b.vx = 0;
            b.vy = 0;
        }
    }

    function endGame(winner: Owner): void {
        phase = "gameover";
        if (match) {
            if (match.settled(pitchNow(), currentPlayer - 1, true)) showOnlineEnd();
            return;
        }
        clearGame(SAVE_ID);
        if (winner === 1) tally.p1++;
        else tally.p2++;
        saveTally();
        renderTally();

        const label = mode === "1p" ? (winner === 1 ? "You" : "Bot") : `Player ${winner}`;
        const verb = label === "You" ? "win" : "wins";
        showPopup(`${label} ${verb}! ${score.p1}-${score.p2}`, "Restart");

        if (mode === "1p") {
            if (winner === 1) playSuccess();
            else playFail();
        } else {
            playSuccess();
        }
    }

    function switchTurn(): void {
        currentPlayer = currentPlayer === 1 ? 2 : 1;
        startTurnPhase();
        persist();
    }

    function startTurnPhase(): void {
        phase = "aiming";
        messageEl.textContent = "";
        updateTurnIndicator();

        if (mode === "1p" && currentPlayer === 2) {
            phase = "bot-thinking";
            botTimer = setTimeout(botTakeTurn, BOT_THINK_MS);
        }
    }

    // A match in progress survives a reload (saved at every turn change).
    const SAVE_ID = "shuffle-soccer";
    interface Saved { mode: Mode; difficulty: Difficulty; pieces: Piece[]; ball: { x: number; y: number }; currentPlayer: Owner; score: { p1: number; p2: number } }
    function persist(): void {
        if (match) {
            match.settled(pitchNow(), currentPlayer - 1);
            return;
        }
        saveGame<Saved>(SAVE_ID, { mode, difficulty, pieces, ball: { x: ball.x, y: ball.y }, currentPlayer, score });
    }

    function finishGoal(side: "top" | "bottom"): void {
        const scorer: Owner = side === "top" ? 1 : 2;
        if (scorer === 1) score.p1++;
        else score.p2++;

        const label = match ? match.nameOf(scorer - 1) : mode === "1p" ? (scorer === 1 ? "You" : "Bot") : `Player ${scorer}`;
        messageEl.textContent = `⚽ Goal! ${label} scored!`;
        messageEl.style.color = "var(--success)";
        playPop();
        renderScore();

        pieces = makePieces();
        resetBall();
        render();

        if (score.p1 >= WIN_SCORE || score.p2 >= WIN_SCORE) {
            endGame(score.p1 > score.p2 ? 1 : 2);
            return;
        }

        switchTurn();
    }

    // --- Online with a friend ---

    const pitchNow = (): OnlinePitch => ({ p: pieces.map((p) => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100, p.owner]), b: [Math.round(ball.x * 100) / 100, Math.round(ball.y * 100) / 100], t: currentPlayer, s: [score.p1, score.p2] });

    function showOnlineEnd(): void {
        const winner = score.p1 > score.p2 ? 0 : 1;
        showPopup(`${match!.wins(winner)} ${score.p1}-${score.p2}`, "Rematch");
        quitBtn.classList.add("hidden");
        if (winner === match!.you) playSuccess();
        else playFail();
    }

    function startOnline(id: string): void {
        setMode("2p");
        const quiet = (): void => { hidePopup(); quitBtn.classList.add("hidden"); };
        match = new OnlineMatch<OnlineShot, OnlinePitch>(shadow, id, "shuffle-soccer", {
            start: (rand) => {
                luck = rand;
                newRound();
                quiet();
                modeHintEl.textContent = match!.you === 0 ? "You're blue: drag a piece back and release to shoot. First to 3 wins" : "You're purple: drag a piece back and release to shoot. First to 3 wins";
                tallyEl.textContent = "";
            },
            shot: ({ i, vx, vy }) => {
                const piece = pieces[i];
                if (piece) launchPiece(piece, vx, vy);
            },
            state: (pitch, over) => {
                if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
                pieces = pitch.p.map(([x, y, owner]) => ({ x, y, vx: 0, vy: 0, r: PIECE_R, owner: owner as Owner }));
                resetBall();
                [ball.x, ball.y] = pitch.b;
                score = { p1: pitch.s[0], p2: pitch.s[1] };
                currentPlayer = pitch.t;
                renderScore();
                phase = over ? "gameover" : "aiming";
                if (over) showOnlineEnd();
                else quiet();
                updateTurnIndicator();
                render();
            },
            changed: updateTurnIndicator,
            stopped: (text) => {
                phase = "gameover";
                if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
                turnEl.textContent = "";
                showPopup(text, "Rematch");
            },
            left: () => {
                match = null;
                luck = Math.random;
                setMode("2p");
            },
        }, [mode1pBtn.parentElement!, difficultyRowEl]);
    }

    function launchPiece(piece: Piece, vx: number, vy: number): void {
        piece.vx = vx;
        piece.vy = vy;
        phase = "simulating";
        if (rafId !== null) cancelAnimationFrame(rafId);
        simulationTick();
    }

    function finishTurn(): void {
        snapToRest();
        render();
        switchTurn();
    }

    function simulationTick(): void {
        const goal = stepPhysics();
        render();

        if (goal) {
            finishGoal(goal);
            return;
        }

        if (allSettled()) {
            finishTurn();
            return;
        }

        rafId = requestAnimationFrame(simulationTick);
    }

    function normalize(x: number, y: number): { x: number; y: number } {
        const len = Math.hypot(x, y) || 1;
        return { x: x / len, y: y / len };
    }

    function botTakeTurn(): void {
        if (phase !== "bot-thinking") return;

        const botPieces = pieces.filter((p) => p.owner === 2);
        const goalCenterX = CANVAS_W / 2;
        const goalCenterY = CANVAS_H;

        const desired = normalize(goalCenterX - ball.x, goalCenterY - ball.y);
        const ghostX = ball.x - desired.x * (PIECE_R + BALL_R);
        const ghostY = ball.y - desired.y * (PIECE_R + BALL_R);

        let best = botPieces[0];
        if (Math.random() < BOT_MISPICK_CHANCE[difficulty]) {
            best = botPieces[Math.floor(Math.random() * botPieces.length)];
        } else {
            let bestDist = Infinity;
            for (const p of botPieces) {
                const d = Math.hypot(p.x - ghostX, p.y - ghostY);
                if (d < bestDist) {
                    bestDist = d;
                    best = p;
                }
            }
        }

        const aim = normalize(ghostX - best.x, ghostY - best.y);
        const jitter = (Math.random() - 0.5) * BOT_JITTER[difficulty];
        const cos = Math.cos(jitter);
        const sin = Math.sin(jitter);
        const aimX = aim.x * cos - aim.y * sin;
        const aimY = aim.x * sin + aim.y * cos;

        const powerMin = BOT_POWER_MIN[difficulty];
        const power = MAX_LAUNCH_SPEED * (powerMin + Math.random() * (1 - powerMin));
        best.vx = aimX * power;
        best.vy = aimY * power;

        phase = "simulating";
        if (rafId !== null) cancelAnimationFrame(rafId);
        simulationTick();
    }

    // --- Drawing: a real grass pitch, plastic playing pieces, a leather ball ---

    const LINE = "rgba(255,255,255,0.88)";
    const TEAM = { 1: "#1d5fd6", 2: "#7c3aed" } as const;
    let ballSpin = 0; // rolling distance, in radians, for the ball's panels
    let ballDir = 0;
    let lastBall = { x: 0, y: 0 };

    function drawField(): void {
        const W = CANVAS_W, H = CANVAS_H;
        // Turf, then mowing stripes across the pitch.
        ctx.fillStyle = texture(ctx, "turf", { scale: 1.4 });
        ctx.fillRect(0, 0, W, H);
        const bands = 10;
        for (let i = 0; i < bands; i += 2) {
            ctx.fillStyle = "rgba(255,255,255,0.055)";
            ctx.fillRect(0, (H / bands) * i, W, H / bands);
        }
        // Stadium-light falloff toward the corners.
        const light = ctx.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, H * 0.7);
        light.addColorStop(0, "rgba(255,255,240,0.06)");
        light.addColorStop(1, "rgba(0,20,0,0.25)");
        ctx.fillStyle = light;
        ctx.fillRect(0, 0, W, H);

        // Markings: touchlines, halfway line, centre circle, boxes, spots, corner arcs.
        const m = 7; // line inset from the canvas edge
        ctx.strokeStyle = LINE;
        ctx.fillStyle = LINE;
        ctx.lineWidth = 2.2;
        ctx.strokeRect(m, m, W - m * 2, H - m * 2);
        ctx.beginPath(); ctx.moveTo(m, H / 2); ctx.lineTo(W - m, H / 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(W / 2, H / 2, 55, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(W / 2, H / 2, 3, 0, Math.PI * 2); ctx.fill();
        const boxW = 232, boxD = 92, sixW = 140, sixD = 34, spot = 66;
        for (const top of [true, false]) {
            const y0 = top ? m : H - m;
            const dir = top ? 1 : -1;
            ctx.strokeRect((W - boxW) / 2, top ? y0 : y0 - boxD, boxW, boxD);
            ctx.strokeRect((W - sixW) / 2, top ? y0 : y0 - sixD, sixW, sixD);
            ctx.beginPath(); ctx.arc(W / 2, y0 + dir * spot, 2.6, 0, Math.PI * 2); ctx.fill();
            // The "D" on the edge of the box: only the part outside it.
            ctx.save();
            ctx.beginPath();
            if (top) ctx.rect(0, y0 + boxD, W, H); else ctx.rect(0, 0, W, y0 - boxD);
            ctx.clip();
            ctx.beginPath(); ctx.arc(W / 2, y0 + dir * spot, 52, 0, Math.PI * 2); ctx.stroke();
            ctx.restore();
            // Corner arcs.
            for (const left of [true, false]) {
                const x = left ? m : W - m;
                const start = top ? (left ? 0 : Math.PI / 2) : (left ? -Math.PI / 2 : Math.PI);
                ctx.beginPath(); ctx.arc(x, y0, 9, start, start + Math.PI / 2); ctx.stroke();
            }
        }
        drawGoal(true);
        drawGoal(false);
    }

    // Goal seen from above: the net stretched back from the line, white posts and bar.
    function drawGoal(top: boolean): void {
        const y = top ? 0 : CANVAS_H - GOAL_BAR_DEPTH;
        ctx.save();
        ctx.fillStyle = "rgba(10,30,15,0.45)";
        ctx.fillRect(GOAL_LEFT, y, GOAL_WIDTH, GOAL_BAR_DEPTH);
        ctx.beginPath(); ctx.rect(GOAL_LEFT, y, GOAL_WIDTH, GOAL_BAR_DEPTH); ctx.clip();
        ctx.strokeStyle = "rgba(255,255,255,0.55)";
        ctx.lineWidth = 0.8;
        for (let x = GOAL_LEFT - GOAL_BAR_DEPTH; x < GOAL_RIGHT + GOAL_BAR_DEPTH; x += 5) {
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + GOAL_BAR_DEPTH, y + GOAL_BAR_DEPTH); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(x + GOAL_BAR_DEPTH, y); ctx.lineTo(x, y + GOAL_BAR_DEPTH); ctx.stroke();
        }
        ctx.restore();
        const lineY = top ? GOAL_BAR_DEPTH : CANVAS_H - GOAL_BAR_DEPTH;
        const edge = top ? 0 : CANVAS_H;
        softShadow(ctx, () => {
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 3.5;
            ctx.lineCap = "round";
            ctx.beginPath(); ctx.moveTo(GOAL_LEFT, edge); ctx.lineTo(GOAL_LEFT, lineY); ctx.lineTo(GOAL_RIGHT, lineY); ctx.lineTo(GOAL_RIGHT, edge); ctx.stroke();
        }, { blur: 4, dx: 2, dy: 3, color: "rgba(0,0,0,0.4)" });
    }

    // A plastic playing piece from above: a shaded rim, a groove, a domed top
    // in the team colour, a white badge and a glossy highlight.
    function drawPiece(p: Piece, renderX: number, renderY: number): void {
        const isActive = (phase === "aiming" || phase === "dragging") && p.owner === currentPlayer && (!match || match.yours(currentPlayer - 1));
        const base = TEAM[p.owner];
        const lifted = draggingPiece === p;
        const r = p.r;
        if (isActive) {
            ctx.strokeStyle = `rgba(250,204,21,${0.6 + Math.sin(performance.now() / 220) * 0.25})`;
            ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(renderX, renderY, r + 5, 0, Math.PI * 2); ctx.stroke();
        }
        softShadow(ctx, () => {
            ctx.fillStyle = shadeColor(base, -35);
            ctx.beginPath(); ctx.arc(renderX, renderY, r, 0, Math.PI * 2); ctx.fill();
        }, { blur: lifted ? 10 : 5, dx: lifted ? 6 : 3, dy: lifted ? 9 : 4, color: "rgba(0,0,0,0.5)" });
        const rim = ctx.createLinearGradient(renderX - r, renderY - r, renderX + r, renderY + r);
        rim.addColorStop(0, shadeColor(base, 45));
        rim.addColorStop(0.5, base);
        rim.addColorStop(1, shadeColor(base, -50));
        ctx.fillStyle = rim;
        ctx.beginPath(); ctx.arc(renderX, renderY, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = shadeColor(base, -40);
        ctx.beginPath(); ctx.arc(renderX, renderY, r * 0.74, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = sphereGradient(ctx, renderX, renderY, r * 0.68, base, { light: shadeColor(base, 70), dark: shadeColor(base, -30) });
        ctx.beginPath(); ctx.arc(renderX, renderY, r * 0.66, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        ctx.beginPath(); ctx.arc(renderX, renderY, r * 0.26, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.beginPath(); ctx.ellipse(renderX - r * 0.3, renderY - r * 0.38, r * 0.42, r * 0.2, -0.6, 0, Math.PI * 2); ctx.fill();
    }

    // Black-and-white football: pentagon panels that roll with the ball's
    // movement, shading so it reads as a sphere, a soft shadow on the grass.
    function drawBall(): void {
        const dx = ball.x - lastBall.x, dy = ball.y - lastBall.y;
        const moved = Math.hypot(dx, dy);
        if (moved > 0.01 && moved < 40) {
            ballSpin += moved / BALL_R;
            ballDir = Math.atan2(dy, dx);
        }
        lastBall = { x: ball.x, y: ball.y };
        const r = BALL_R;
        softShadow(ctx, () => {
            ctx.fillStyle = "#e8e8e8";
            ctx.beginPath(); ctx.arc(ball.x, ball.y, r, 0, Math.PI * 2); ctx.fill();
        }, { blur: 5, dx: 3, dy: 4, color: "rgba(0,0,0,0.5)" });
        ctx.save();
        ctx.beginPath(); ctx.arc(ball.x, ball.y, r, 0, Math.PI * 2); ctx.clip();
        ctx.fillStyle = "#f7f7f5";
        ctx.fillRect(ball.x - r, ball.y - r, r * 2, r * 2);
        ctx.translate(ball.x, ball.y);
        ctx.rotate(ballDir);
        // Panels slide along the roll direction and wrap round.
        const period = r * 2.4;
        const shift = ((ballSpin * r) % period) - period / 2;
        const pent = (cx: number, cy: number, s: number, rot: number): void => {
            ctx.beginPath();
            for (let k = 0; k < 5; k++) {
                const a = rot + (k / 5) * Math.PI * 2;
                const x = cx + Math.cos(a) * s, y = cy + Math.sin(a) * s;
                if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
            }
            ctx.closePath();
            ctx.fill();
        };
        ctx.fillStyle = "#1b1b1f";
        for (const off of [shift - period, shift, shift + period]) {
            pent(off, 0, r * 0.38, -Math.PI / 2);
            for (let k = 0; k < 5; k++) {
                const a = (k / 5) * Math.PI * 2 + Math.PI / 2;
                pent(off + Math.cos(a) * r * 1.05, Math.sin(a) * r * 1.05, r * 0.3, a);
            }
        }
        ctx.restore();
        ctx.fillStyle = sphereGradient(ctx, ball.x, ball.y, r, "rgba(0,0,0,0)", { light: "rgba(255,255,255,0.55)", dark: "rgba(0,0,0,0.42)" });
        ctx.beginPath(); ctx.arc(ball.x, ball.y, r, 0, Math.PI * 2); ctx.fill();
    }

    function drawDragAim(): void {
        if (!draggingPiece) return;
        const oppositeX = dragOriginX - (dragCurrentX - dragOriginX);
        const oppositeY = dragOriginY - (dragCurrentY - dragOriginY);

        ctx.save();
        ctx.setLineDash([6, 6]);
        ctx.strokeStyle = CANVAS_COLORS.warning;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(dragOriginX, dragOriginY);
        ctx.lineTo(oppositeX, oppositeY);
        ctx.stroke();
        ctx.restore();
    }

    function render(): void {
        drawField();
        for (const p of pieces) {
            if (draggingPiece === p) drawPiece(p, dragCurrentX, dragCurrentY);
            else drawPiece(p, p.x, p.y);
        }
        drawDragAim();
        drawBall();
    }

    function pointerToLogical(event: PointerEvent): { x: number; y: number } {
        const rect = canvas.getBoundingClientRect();
        const fx = (event.clientX - rect.left) / rect.width;
        const fy = (event.clientY - rect.top) / rect.height;
        // Inverse of the draw transform in resizeCanvas(): landscape swaps
        // which on-screen axis maps to which portrait-logical axis.
        if (isLandscape) {
            return { x: fy * CANVAS_W, y: (1 - fx) * CANVAS_H };
        }
        return { x: fx * CANVAS_W, y: fy * CANVAS_H };
    }

    function handlePointerDown(event: PointerEvent): void {
        if (phase !== "aiming") return;
        if (mode === "1p" && currentPlayer === 2) return;
        if (match && !match.yours(currentPlayer - 1)) return;

        const pos = pointerToLogical(event);
        const candidate = pieces.find(
            (p) => p.owner === currentPlayer && Math.hypot(p.x - pos.x, p.y - pos.y) <= p.r * 1.5
        );
        if (!candidate) return;

        draggingPiece = candidate;
        dragOriginX = candidate.x;
        dragOriginY = candidate.y;
        dragCurrentX = pos.x;
        dragCurrentY = pos.y;
        dragPointerId = event.pointerId;
        canvas.setPointerCapture(event.pointerId);
        phase = "dragging";
        render();
    }

    function handlePointerMove(event: PointerEvent): void {
        if (!draggingPiece || event.pointerId !== dragPointerId) return;

        const pos = pointerToLogical(event);
        const dx = pos.x - dragOriginX;
        const dy = pos.y - dragOriginY;
        const dist = Math.hypot(dx, dy);
        const scale = dist > MAX_PULL ? MAX_PULL / dist : 1;
        dragCurrentX = dragOriginX + dx * scale;
        dragCurrentY = dragOriginY + dy * scale;
        render();
    }

    function handlePointerUp(event: PointerEvent): void {
        if (!draggingPiece || event.pointerId !== dragPointerId) return;

        const piece = draggingPiece;
        draggingPiece = null;
        dragPointerId = null;

        const pullX = dragCurrentX - dragOriginX;
        const pullY = dragCurrentY - dragOriginY;
        const pullDist = Math.hypot(pullX, pullY);

        piece.x = dragOriginX;
        piece.y = dragOriginY;

        if (pullDist < MIN_PULL) {
            phase = "aiming";
            render();
            return;
        }

        const power = Math.min(pullDist, MAX_PULL) / MAX_PULL;
        const vx = (-pullX / pullDist) * power * MAX_LAUNCH_SPEED, vy = (-pullY / pullDist) * power * MAX_LAUNCH_SPEED;
        match?.shoot({ i: pieces.indexOf(piece), vx, vy });
        launchPiece(piece, vx, vy);
    }

    function newRound(): void {
        clearGame(SAVE_ID);
        if (botTimer) { clearTimeout(botTimer); botTimer = null; }
        if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }

        pieces = makePieces();
        resetBall();
        score = { p1: 0, p2: 0 };
        currentPlayer = 1;
        phase = "aiming";
        messageEl.textContent = "";
        updateTurnIndicator();
        renderScore();
        render();
    }

    function beginRun(): void {
        newRound();
        hidePopup();
        persist();
    }

    function quit(): void {
        clearGame(SAVE_ID);
        if (botTimer) { clearTimeout(botTimer); botTimer = null; }
        if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
        draggingPiece = null;
        dragPointerId = null;
        phase = "aiming";
        showPopup("Ready?", "Start");
    }

    function setMode(next: Mode): void {
        if (botTimer) { clearTimeout(botTimer); botTimer = null; }
        if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }

        mode = next;
        mode1pBtn.classList.toggle("active", mode === "1p");
        mode2pBtn.classList.toggle("active", mode === "2p");
        difficultyRowEl.classList.toggle("hidden", mode !== "1p");
        modeHintEl.textContent = mode === "1p"
            ? "Drag your (blue) pieces back and release to shoot — first to 3 wins"
            : "Drag a piece back and release to launch it at the ball — local 2-player";

        tally = loadTally();
        renderTally();
        newRound();
        showPopup("Ready?", "Start");
    }

    canvas.addEventListener("pointerdown", handlePointerDown);
    canvas.addEventListener("pointermove", handlePointerMove);
    canvas.addEventListener("pointerup", handlePointerUp);
    canvas.addEventListener("pointercancel", handlePointerUp);
    actionBtn.addEventListener("click", () => (match ? void match.rematch() : beginRun()));
    quitBtn.addEventListener("click", quit);
    mode1pBtn.addEventListener("click", () => setMode("1p"));
    mode2pBtn.addEventListener("click", () => setMode("2p"));

    mode2pBtn.classList.add("active");
    difficultyRowEl.classList.add("hidden");
    highlightDifficulty(difficulty);
    renderTally();
    updateTurnIndicator();
    render();
    const room = takeOnlineRoom("shuffle-soccer");
    const saved = room ? null : loadGame<Saved>(SAVE_ID);
    if (room) startOnline(room);
    else if (saved && saved.pieces?.length) {
        setMode(saved.mode);
        difficulty = saved.difficulty;
        highlightDifficulty(difficulty);
        tally = loadTally();
        renderTally();
        pieces = saved.pieces.map((pc) => ({ ...pc, vx: 0, vy: 0 }));
        resetBall();
        ball.x = saved.ball.x;
        ball.y = saved.ball.y;
        currentPlayer = saved.currentPlayer;
        score = saved.score;
        renderScore();
        hidePopup();
        startTurnPhase();
        render();
        persist();
    }

    return () => {
        match?.quit();
        if (botTimer) clearTimeout(botTimer);
        if (rafId !== null) cancelAnimationFrame(rafId);
        canvas.removeEventListener("pointerdown", handlePointerDown);
        canvas.removeEventListener("pointermove", handlePointerMove);
        canvas.removeEventListener("pointerup", handlePointerUp);
        canvas.removeEventListener("pointercancel", handlePointerUp);
        destroyCanvas();
    };
}
