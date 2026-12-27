import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { createPause } from "../../shared/pause";
import { texture } from "../../shared/realism";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { takeOnlineRoom } from "../../shared/online";
import { OnlineMatch, seeded } from "../../shared/online-match";

// First-person archery. You look downrange from behind the bow: move the
// crosshair to aim, hold to draw, release to loose. Arrows fly in 3D with
// gravity and wind, so at range you aim high and into the wind. The bow sways
// a little while drawn, and more if you hold full draw too long.
// 10 arrows a game; rings score 10 (bullseye) down to 2.

const CANVAS_W = 800;
const CANVAS_H = 450;

// World: x right, y up, z downrange (meters). Camera at (0, CAM_Y, 0) facing +z.
export const FOCAL = 900; // pixels per meter at 1m
export const HORIZON_Y = 190;
const CENTER_X = CANVAS_W / 2;
export const CAM_Y = 1.6;
export const GRAVITY = 9.8; // m/s²
export const WIND_ACCEL = 0.28; // m/s² per wind unit (sideways)
export const ARROW_SPEED = 70; // m/s at full draw
export const TARGET_RADIUS = 0.8; // m
const DT = 1 / 60;
const DRAW_FRAMES = 40; // frames to reach full draw
const MIN_DRAW = 0.15;
const FATIGUE_START = 90; // frames at full draw before the sway grows
const ARROWS_PER_GAME = 10;
const RING_SCORES = [10, 8, 6, 4, 2];
const STEP_MS = 1000 / 60;
const TOUCH_AIM_OFFSET = 70; // keep the crosshair visible above a finger
const HIGH_SCORE_KEY = "bullseye:best-score";
const TALLY_KEY = "ai-games:bullseye:tally:2p";

export interface Round {
    z: number; // distance to the target face
    x: number; // target center, sideways (before sliding)
    y: number; // target center height
    wind: number; // -10..10 (positive blows right)
    slide: number; // sideways slide amplitude in meters (0 = still)
}

export interface Arrow {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    stuck: "target" | "ground" | "off" | null;
    hx: number; // hit offset from the target center (for arrows in the target)
    hy: number;
}

export function makeRound(index: number, rand: () => number = Math.random): Round {
    const far = Math.min(1, index / 8);
    const z = 12 + rand() * (6 + far * 20);
    // Keep the target clear of the bow drawn at the lower right of the view.
    const maxSide = Math.min(0.8 + far * 1.6, z * 0.17);
    return {
        z,
        x: (rand() * 2 - 1) * maxSide,
        y: 1.1 + rand() * 0.6,
        wind: Math.round((rand() * 2 - 1) * (2 + far * 8)),
        slide: index >= 5 ? 1 + rand() * 1.5 : 0,
    };
}

export function targetX(round: Round, t: number): number {
    return round.x + (round.slide ? Math.sin(t * 0.025) * round.slide : 0);
}

/** Screen position and scale (pixels per meter) of a world point. */
export function project(x: number, y: number, z: number): { sx: number; sy: number; s: number } {
    const s = FOCAL / z;
    return { sx: CENTER_X + x * s, sy: HORIZON_Y - (y - CAM_Y) * s, s };
}

/** Arrow velocity for a crosshair at screen (sx, sy) and a draw of 0..1, or null if barely drawn. */
export function launch(sx: number, sy: number, draw: number): { vx: number; vy: number; vz: number } | null {
    if (draw < MIN_DRAW) return null;
    const dx = (sx - CENTER_X) / FOCAL, dy = -(sy - HORIZON_Y) / FOCAL;
    const len = Math.hypot(dx, dy, 1);
    const speed = ARROW_SPEED * (0.45 + 0.55 * Math.min(1, draw));
    return { vx: (dx / len) * speed, vy: (dy / len) * speed, vz: (1 / len) * speed };
}

export function newArrow(v: { vx: number; vy: number; vz: number }): Arrow {
    return { x: 0, y: CAM_Y, z: 0, ...v, stuck: null, hx: 0, hy: 0 };
}

export function ringScore(dist: number): number {
    const ring = Math.floor((dist / TARGET_RADIUS) * RING_SCORES.length);
    return RING_SCORES[ring] ?? 0;
}

/** One physics frame. Returns the points scored on the frame the arrow hits the target (else null). Exported for tests. */
export function stepArrow(a: Arrow, round: Round, t: number): number | null {
    if (a.stuck) return null;
    a.vx += round.wind * WIND_ACCEL * DT;
    a.vy -= GRAVITY * DT;
    const px = a.x, py = a.y, pz = a.z;
    a.x += a.vx * DT;
    a.y += a.vy * DT;
    a.z += a.vz * DT;
    if (pz < round.z && a.z >= round.z) {
        const f = (round.z - pz) / (a.z - pz);
        const hitX = px + (a.x - px) * f;
        const hitY = py + (a.y - py) * f;
        const dx = hitX - targetX(round, t), dy = hitY - round.y;
        const d = Math.hypot(dx, dy);
        if (d <= TARGET_RADIUS && hitY > 0) {
            a.x = hitX;
            a.y = hitY;
            a.z = round.z;
            a.hx = dx;
            a.hy = dy;
            a.stuck = "target";
            return ringScore(d);
        }
    }
    if (a.y <= 0) {
        a.y = 0;
        a.stuck = "ground";
    } else if (a.z > round.z + 80) {
        a.stuck = "off";
    }
    return null;
}

type Mode = "1p" | "2p";

// Online with a friend (played as the 2-player game): an arrow, and the range after it.
interface OnlineShot { v: { vx: number; vy: number; vz: number }; t: number }
interface OnlineRange { s: number[]; n: number; i: number; a: Arrow[] }
interface Tally { p1: number; p2: number }

const TEMPLATE = `
<div class="page-shell">
    <h1>Bullseye</h1>
    <p id="hint">Aim with the crosshair, hold to draw, release to shoot. Arrows drop with distance and drift with the wind.</p>
    <p id="scoreLine">Score: 0</p>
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
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render());
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => playing && !match });
    const scoreLineEl = $<HTMLParagraphElement>(shadow, "#scoreLine");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const mode1pBtn = $<HTMLButtonElement>(shadow, "#mode1pBtn");
    const mode2pBtn = $<HTMLButtonElement>(shadow, "#mode2pBtn");

    let match: OnlineMatch<OnlineShot, OnlineRange> | null = null;
    let targets = ""; // online, both players get the targets this picks
    const newTarget = (i: number): Round => (match ? makeRound(i, seeded(`${targets}:${i}`)) : makeRound(i));
    let mode: Mode = "1p";
    let scores = [0, 0];
    let shotsTaken = 0; // total arrows shot this game (both players)
    let roundIndex = 0;
    let round = makeRound(0);
    let arrows: Arrow[] = [];
    let flying: Arrow | null = null;
    let drawing = false;
    let drawFrames = 0;
    let aim = { x: CENTER_X, y: HORIZON_Y + 40 };
    let playing = false;
    let t = 0;
    let waitFrames = 0;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    let floatText: { text: string; x: number; y: number; t: number; color: string } | null = null;

    const totalShots = (): number => ARROWS_PER_GAME * (mode === "2p" ? 2 : 1);
    const currentPlayer = (): number => (mode === "2p" ? shotsTaken % 2 : 0);
    const drawAmount = (): number => (drawing ? Math.min(1, drawFrames / DRAW_FRAMES) : 0);

    /** The crosshair after bow sway: a gentle drift while drawn that grows if you hold full draw too long. */
    function swayedAim(): { x: number; y: number } {
        if (!drawing) return aim;
        const held = Math.max(0, drawFrames - DRAW_FRAMES - FATIGUE_START);
        const amp = 1.2 + Math.min(10, held * 0.05);
        return {
            x: aim.x + amp * (Math.sin(t * 0.05) + 0.5 * Math.sin(t * 0.13 + 1)),
            y: aim.y + amp * (Math.cos(t * 0.043) + 0.5 * Math.sin(t * 0.11 + 2)),
        };
    }

    function loadTally(): Tally {
        try {
            const raw = localStorage.getItem(TALLY_KEY);
            return raw ? (JSON.parse(raw) as Tally) : { p1: 0, p2: 0 };
        } catch {
            return { p1: 0, p2: 0 };
        }
    }

    function showBest(): void {
        if (mode === "1p") {
            const best = getHighScore(HIGH_SCORE_KEY);
            highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
        } else {
            const tl = loadTally();
            highScoreEl.textContent = `Player 1: ${tl.p1} | Player 2: ${tl.p2}`;
        }
        highScoreEl.classList.remove("is-new-record");
    }

    function updateScoreLine(): void {
        const left = totalShots() - shotsTaken;
        if (mode === "1p") scoreLineEl.textContent = `Score: ${scores[0]}  ·  Arrows left: ${left}`;
        else if (match) {
            match.status(currentPlayer());
            scoreLineEl.textContent = `You: ${scores[match.you]}  ·  ${match.other}: ${scores[1 - match.you]}  ·  ${playing ? (currentPlayer() === match.you ? "Your shot" : `${match.other} to shoot`) : ""}`;
        } else scoreLineEl.textContent = `P1: ${scores[0]}  ·  P2: ${scores[1]}  ·  ${playing ? `Player ${currentPlayer() + 1} to shoot` : ""}`;
    }

    // A game in progress survives a reload (saved between shots).
    const SAVE_ID = "bullseye";
    interface Saved { mode: Mode; scores: number[]; shotsTaken: number; roundIndex: number; round: Round; arrows: Arrow[] }
    function persist(): void {
        if (match) {
            match.settled(rangeNow(), currentPlayer());
            return;
        }
        saveGame<Saved>(SAVE_ID, { mode, scores, shotsTaken, roundIndex, round, arrows: arrows.filter((a) => a.stuck) });
    }

    function newGame(): void {
        scores = [0, 0];
        shotsTaken = 0;
        roundIndex = 0;
        round = newTarget(0);
        arrows = [];
        flying = null;
        drawing = false;
        floatText = null;
        t = 0;
        waitFrames = 0;
        playing = true;
        popupEl.classList.add("hidden");
        updateScoreLine();
        lastTime = 0;
        accumulator = 0;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(frame);
        persist();
    }

    function endGame(): void {
        playing = false;
        drawing = false;
        if (match) {
            if (match.settled(rangeNow(), currentPlayer(), true)) showOnlineEnd();
            return;
        }
        clearGame(SAVE_ID);
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
        if (mode === "1p") {
            const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, scores[0], "max");
            highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
            highScoreEl.classList.toggle("is-new-record", isNewRecord);
            popupMessageEl.textContent = `Final score: ${scores[0]} / ${ARROWS_PER_GAME * 10}`;
        } else {
            const tl = loadTally();
            let msg: string;
            if (scores[0] === scores[1]) msg = `Tie, ${scores[0]}-${scores[1]}!`;
            else {
                const w = scores[0] > scores[1] ? 1 : 2;
                if (w === 1) tl.p1++;
                else tl.p2++;
                try { localStorage.setItem(TALLY_KEY, JSON.stringify(tl)); } catch { /* ignore */ }
                msg = `Player ${w} wins, ${Math.max(...scores)} to ${Math.min(...scores)}!`;
            }
            popupMessageEl.textContent = msg;
            highScoreEl.textContent = `Player 1: ${tl.p1} | Player 2: ${tl.p2}`;
        }
        actionBtn.textContent = "Play Again";
        popupEl.classList.remove("hidden");
        playSuccess();
        render();
    }

    const canShoot = (): boolean => playing && !flying && waitFrames === 0 && (!match || match.yours(currentPlayer()));

    // --- Online with a friend ---

    const rangeNow = (): OnlineRange => ({ s: [...scores], n: shotsTaken, i: roundIndex, a: arrows.filter((a) => a.stuck) });

    function showOnlineEnd(): void {
        playing = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
        const [a, b] = scores;
        popupMessageEl.textContent = a === b ? `Tie, ${a}-${b}!` : `${match!.wins(a > b ? 0 : 1)} ${Math.max(a, b)} to ${Math.min(a, b)}`;
        highScoreEl.textContent = "";
        actionBtn.textContent = "Rematch";
        popupEl.classList.remove("hidden");
        if (a !== b && match!.you !== (a > b ? 0 : 1)) playFail();
        else playSuccess();
        updateScoreLine();
        render();
    }

    function startOnline(id: string): void {
        setMode("2p");
        match = new OnlineMatch<OnlineShot, OnlineRange>(shadow, id, "bullseye", {
            start: (rand) => {
                targets = String(rand());
                newGame();
            },
            shot: (shot) => {
                t = shot.t; // a sliding target is where they saw it
                waitFrames = 0;
                flying = newArrow(shot.v);
                arrows.push(flying);
                playPop();
            },
            state: (range, over) => {
                scores = [...range.s];
                shotsTaken = range.n;
                roundIndex = range.i;
                round = newTarget(roundIndex);
                arrows = range.a.map((a) => ({ ...a }));
                flying = null;
                drawing = false;
                waitFrames = 0;
                if (over) return showOnlineEnd();
                popupEl.classList.add("hidden");
                if (!playing) {
                    playing = true;
                    lastTime = 0;
                    rafId = requestAnimationFrame(frame);
                }
                updateScoreLine();
            },
            changed: updateScoreLine,
            stopped: (text) => {
                playing = false;
                drawing = false;
                popupMessageEl.textContent = text;
                highScoreEl.textContent = "";
                actionBtn.textContent = "Rematch";
                popupEl.classList.remove("hidden");
                render();
            },
            left: () => {
                match = null;
                setMode("1p");
            },
        }, [mode1pBtn.parentElement!]);
    }

    function shoot(): void {
        const a = swayedAim();
        const v = launch(a.x, a.y, drawAmount());
        drawing = false;
        drawFrames = 0;
        if (!v || !canShoot()) return;
        match?.shoot({ v, t });
        const arrow = newArrow(v);
        flying = arrow;
        arrows.push(arrow);
        playPop();
    }

    function afterShot(points: number): void {
        scores[currentPlayer()] += points;
        shotsTaken++;
        updateScoreLine();
        if (shotsTaken >= totalShots()) {
            waitFrames = 80;
            return;
        }
        // In 2-player both shoot at the same target, then it moves on.
        const roundDone = mode === "1p" || shotsTaken % 2 === 0;
        waitFrames = roundDone ? 80 : 50;
    }

    function step(): void {
        t++;
        if (drawing) drawFrames++;
        if (floatText) {
            floatText.t++;
            floatText.y -= 0.6;
            if (floatText.t > 60) floatText = null;
        }
        if (flying) {
            const pts = stepArrow(flying, round, t);
            if (pts !== null) {
                const p = project(flying.x, flying.y, flying.z);
                const label = pts === 10 ? "Bullseye! +10" : `+${pts}`;
                floatText = { text: label, x: p.sx, y: p.sy - 30, t: 0, color: pts === 10 ? CANVAS_COLORS.warning : CANVAS_COLORS.success };
                if (pts >= 8) playSuccess();
                else playPop();
                flying = null;
                afterShot(pts);
            } else if (flying.stuck) {
                const tp = project(targetX(round, t), round.y + TARGET_RADIUS, round.z);
                floatText = { text: "Miss", x: tp.sx, y: tp.sy - 20, t: 0, color: CANVAS_COLORS.danger };
                playFail();
                flying = null;
                afterShot(0);
            }
        }
        // Arrows in a sliding target ride along with it.
        for (const a of arrows) if (a.stuck === "target") a.x = targetX(round, t) + a.hx;

        if (waitFrames > 0 && --waitFrames === 0) {
            if (shotsTaken >= totalShots()) return endGame();
            const roundDone = mode === "1p" || shotsTaken % 2 === 0;
            if (roundDone) {
                roundIndex++;
                round = newTarget(roundIndex);
                arrows = [];
            }
            persist();
        }
    }

    function frame(time: number): void {
        if (!playing) return;
        if (pause.paused) { lastTime = 0; rafId = requestAnimationFrame(frame); return; }
        if (lastTime === 0) lastTime = time;
        accumulator += Math.min(time - lastTime, 100);
        lastTime = time;
        let n = 0;
        while (accumulator >= STEP_MS && n < 5 && playing) {
            step();
            accumulator -= STEP_MS;
            n++;
        }
        render();
        if (playing) rafId = requestAnimationFrame(frame);
    }

    // --- Rendering --------------------------------------------------------

    function render(): void {
        drawScenery();

        // Painter's order: arrows past the target, the target, then nearer arrows.
        for (const a of arrows) if (a.z > round.z + 0.01) drawArrow(a);
        drawTarget();
        for (const a of arrows) if (a.z <= round.z + 0.01) drawArrow(a);

        drawBow();
        if (canShoot()) drawCrosshair();
        drawHud();

        if (floatText) {
            ctx.globalAlpha = Math.max(0, 1 - floatText.t / 60);
            ctx.fillStyle = floatText.color;
            ctx.font = canvasFont(24, 700);
            ctx.textAlign = "center";
            ctx.fillText(floatText.text, floatText.x, floatText.y);
            ctx.textAlign = "left";
            ctx.globalAlpha = 1;
        }
    }

    function drawScenery(): void {
        const sky = ctx.createLinearGradient(0, 0, 0, HORIZON_Y);
        // A clear afternoon over an outdoor range
        sky.addColorStop(0, "#3f86c6");
        sky.addColorStop(0.75, "#a7d0ea");
        sky.addColorStop(1, "#e3eff4");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, CANVAS_W, HORIZON_Y);
        for (let i = 0; i < 4; i++) {
            const cx = 90 + i * 210, cy = 40 + ((i * 37) % 50);
            for (const [ox, oy, r] of [[0, 0, 22], [22, -6, 17], [-22, 3, 15], [40, 3, 12]]) {
                const g = ctx.createRadialGradient(cx + ox - r * 0.3, cy + oy - r * 0.4, 1, cx + ox, cy + oy, r);
                g.addColorStop(0, "rgba(255, 255, 255, 0.95)");
                g.addColorStop(1, "rgba(225, 236, 246, 0)");
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(cx + ox, cy + oy, r, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        // Far hills in blue haze
        ctx.fillStyle = "#93afc2";
        ctx.beginPath();
        ctx.moveTo(0, HORIZON_Y);
        for (let x = 0; x <= CANVAS_W; x += 20) ctx.lineTo(x, HORIZON_Y - 34 - Math.sin(x * 0.012) * 14 - Math.sin(x * 0.031 + 1) * 6);
        ctx.lineTo(CANVAS_W, HORIZON_Y);
        ctx.fill();
        // A treeline at the end of the range: rounded crowns, lit from the left
        for (let k = 0; k < 60; k++) {
            const x = k * 14 + ((k * 7) % 9) - 10, r = 9 + ((k * 13) % 8);
            const y = HORIZON_Y - 6 - ((k * 11) % 7);
            const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, 1, x, y, r);
            g.addColorStop(0, "#6f9a5a");
            g.addColorStop(1, "#2e5132");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.fillStyle = "#2b4a2e";
        ctx.fillRect(0, HORIZON_Y - 6, CANVAS_W, 6);
        // Mown grass: texture, then bands every 5 m that shrink into the distance, then haze
        ctx.fillStyle = "#4f8a3e";
        ctx.fillRect(0, HORIZON_Y, CANVAS_W, CANVAS_H - HORIZON_Y);
        ctx.fillStyle = texture(ctx, "grass", { scale: 0.5, tint: "#b9dd9b" });
        ctx.fillRect(0, HORIZON_Y, CANVAS_W, CANVAS_H - HORIZON_Y);
        for (let z = 2.5; z < 120; z += 5) {
            const y0 = project(0, 0, z).sy, y1 = project(0, 0, z + 2.5).sy;
            ctx.fillStyle = "rgba(255, 255, 255, 0.07)";
            ctx.fillRect(0, y1, CANVAS_W, y0 - y1);
        }
        const ground = ctx.createLinearGradient(0, HORIZON_Y, 0, HORIZON_Y + 70);
        ground.addColorStop(0, "rgba(200, 220, 225, 0.55)");
        ground.addColorStop(1, "rgba(200, 220, 225, 0)");
        ctx.fillStyle = ground;
        ctx.fillRect(0, HORIZON_Y, CANVAS_W, 70);
        // Range lane edges and distance lines
        ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (const lx of [-4, 4]) {
            const near = project(lx, 0, 2), far = project(lx, 0, 200);
            ctx.moveTo(near.sx, near.sy);
            ctx.lineTo(far.sx, far.sy);
        }
        for (let z = 10; z <= 50; z += 10) {
            const l = project(-4, 0, z), r = project(4, 0, z);
            ctx.moveTo(l.sx, l.sy);
            ctx.lineTo(r.sx, r.sy);
        }
        ctx.stroke();
        ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
        ctx.font = canvasFont(11, 700);
        ctx.textAlign = "right";
        for (let z = 10; z <= 40; z += 10) {
            const l = project(-4, 0, z);
            ctx.fillText(`${z}m`, l.sx - 6, l.sy + 4);
        }
        ctx.textAlign = "left";
    }

    function drawTarget(): void {
        const cx = targetX(round, t);
        const c = project(cx, round.y, round.z);
        const r = TARGET_RADIUS * c.s;
        // Stand legs (a wooden A-frame)
        ctx.strokeStyle = "#6b4a2e";
        ctx.lineWidth = Math.max(2, 0.08 * c.s);
        ctx.lineCap = "round";
        const footL = project(cx - 0.6, 0, round.z + 0.4), footR = project(cx + 0.6, 0, round.z + 0.4);
        ctx.beginPath();
        ctx.moveTo(c.sx - r * 0.5, c.sy);
        ctx.lineTo(footL.sx, footL.sy);
        ctx.moveTo(c.sx + r * 0.5, c.sy);
        ctx.lineTo(footR.sx, footR.sy);
        ctx.stroke();
        // Shadow
        const sh = project(cx, 0, round.z);
        ctx.fillStyle = "rgba(20, 40, 15, 0.3)";
        ctx.beginPath();
        ctx.ellipse(sh.sx, sh.sy, r * 0.9, Math.max(2, r * 0.12), 0, 0, Math.PI * 2);
        ctx.fill();
        // Straw boss behind the face: bound straw, shaded round its edge
        ctx.fillStyle = "#c9a35c";
        ctx.beginPath();
        ctx.arc(c.sx, c.sy, r * 1.12, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.clip();
        ctx.fillStyle = texture(ctx, "sand", { scale: 0.5, tint: "#e7c47c", dx: c.sx, dy: c.sy });
        ctx.fillRect(c.sx - r * 1.2, c.sy - r * 1.2, r * 2.4, r * 2.4);
        ctx.strokeStyle = "rgba(110, 75, 30, 0.35)";
        ctx.lineWidth = Math.max(1, r * 0.03);
        for (let k = -3; k <= 3; k++) { ctx.beginPath(); ctx.moveTo(c.sx - r * 1.2, c.sy + k * r * 0.33); ctx.lineTo(c.sx + r * 1.2, c.sy + k * r * 0.33); ctx.stroke(); }
        const rim = ctx.createRadialGradient(c.sx - r * 0.3, c.sy - r * 0.3, r * 0.6, c.sx, c.sy, r * 1.15);
        rim.addColorStop(0, "rgba(0, 0, 0, 0)");
        rim.addColorStop(1, "rgba(60, 35, 10, 0.5)");
        ctx.fillStyle = rim;
        ctx.fillRect(c.sx - r * 1.2, c.sy - r * 1.2, r * 2.4, r * 2.4);
        ctx.restore();
        // The paper face: white, black, blue, red, gold, with thin dividing rings
        const colors = ["#f4f1ea", "#1c1c22", "#2b8fd6", "#e0332f", "#f6c936"];
        for (let i = 0; i < 5; i++) {
            ctx.fillStyle = colors[i];
            ctx.beginPath();
            ctx.arc(c.sx, c.sy, r * (1 - i / 5), 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
        ctx.lineWidth = Math.max(0.6, r * 0.012);
        for (let i = 0; i < 10; i++) {
            ctx.strokeStyle = i === 2 || i === 3 ? "rgba(255, 255, 255, 0.5)" : "rgba(0, 0, 0, 0.35)";
            ctx.beginPath();
            ctx.arc(c.sx, c.sy, r * (1 - i / 10), 0, Math.PI * 2);
            ctx.stroke();
        }
        // The X in the middle
        ctx.strokeStyle = "rgba(0, 0, 0, 0.5)";
        ctx.beginPath();
        ctx.moveTo(c.sx - r * 0.03, c.sy); ctx.lineTo(c.sx + r * 0.03, c.sy);
        ctx.moveTo(c.sx, c.sy - r * 0.03); ctx.lineTo(c.sx, c.sy + r * 0.03);
        ctx.stroke();
        // Sunlight from the upper left
        const light = ctx.createLinearGradient(c.sx - r, c.sy - r, c.sx + r, c.sy + r);
        light.addColorStop(0, "rgba(255, 255, 240, 0.18)");
        light.addColorStop(1, "rgba(0, 0, 0, 0.12)");
        ctx.fillStyle = light;
        ctx.beginPath();
        ctx.arc(c.sx, c.sy, r, 0, Math.PI * 2);
        ctx.fill();
    }

    function drawArrow(a: Arrow): void {
        if (a.z < 0.6) return; // still right at the bow
        const sp = Math.hypot(a.vx, a.vy, a.vz) || 1;
        const len = 0.75;
        const tail = { x: a.x - (a.vx / sp) * len, y: a.y - (a.vy / sp) * len, z: Math.max(0.4, a.z - (a.vz / sp) * len) };
        const tip = project(a.x, a.y, a.z);
        const tl = project(tail.x, tail.y, tail.z);
        ctx.lineCap = "round";
        ctx.strokeStyle = "#26282e"; // carbon shaft
        ctx.lineWidth = Math.max(1.2, 0.012 * tl.s);
        ctx.beginPath();
        ctx.moveTo(tl.sx, tl.sy);
        ctx.lineTo(tip.sx, tip.sy);
        ctx.stroke();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
        ctx.lineWidth = Math.max(0.5, 0.004 * tl.s);
        ctx.stroke();
        // Fletching: a little pink cross at the nock end.
        const f = Math.max(2, 0.05 * tl.s);
        ctx.strokeStyle = CANVAS_COLORS.pink;
        ctx.lineWidth = Math.max(1.5, 0.02 * tl.s);
        ctx.beginPath();
        ctx.moveTo(tl.sx - f, tl.sy);
        ctx.lineTo(tl.sx + f, tl.sy);
        ctx.moveTo(tl.sx, tl.sy - f);
        ctx.lineTo(tl.sx, tl.sy + f);
        ctx.stroke();
    }

    // The bow seen from behind: riser and limbs at the lower right, string
    // pulled back toward you as you draw, arrow nocked and pointing at the aim.
    function drawBow(): void {
        const draw = drawAmount();
        const sway = swayedAim();
        const ox = (sway.x - CENTER_X) * 0.18, oy = (sway.y - HORIZON_Y) * 0.12;
        const gx = 610 + ox, gy = 330 + oy; // grip
        const top = { x: gx + 40, y: gy - 230 };
        const bottom = { x: gx + 40, y: gy + 230 };
        // Limbs
        ctx.lineCap = "round";
        // Laminated wooden limbs: dark edge, warm wood, a lighter strip catching the light
        ctx.strokeStyle = "#3e2414";
        ctx.lineWidth = 16;
        ctx.beginPath();
        ctx.moveTo(top.x, top.y);
        ctx.quadraticCurveTo(gx - 30, gy - 110, gx, gy);
        ctx.quadraticCurveTo(gx - 30, gy + 110, bottom.x, bottom.y);
        ctx.stroke();
        ctx.strokeStyle = texture(ctx, "wood", { scale: 0.6, tint: "#e0a46a" });
        ctx.lineWidth = 11;
        ctx.stroke();
        ctx.strokeStyle = "rgba(255, 228, 190, 0.45)";
        ctx.lineWidth = 3;
        ctx.save();
        ctx.translate(-3, 0);
        ctx.stroke();
        ctx.restore();
        // String, pulled toward the camera (down-right) by the draw.
        const nock = { x: gx + 60 + draw * 70, y: gy + 20 + draw * 45 };
        ctx.strokeStyle = "rgba(242, 240, 251, 0.85)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(top.x, top.y);
        ctx.lineTo(nock.x, nock.y);
        ctx.lineTo(bottom.x, bottom.y);
        ctx.stroke();
        // Nocked arrow from the string to just past the grip, angled at the aim.
        if (playing && !flying && waitFrames === 0) {
            const dx = sway.x - nock.x, dy = sway.y - nock.y;
            const d = Math.hypot(dx, dy) || 1;
            const reach = Math.min(d - 8, 120 + draw * 70);
            ctx.strokeStyle = "#e7d3b0";
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.moveTo(nock.x, nock.y);
            ctx.lineTo(nock.x + (dx / d) * reach, nock.y + (dy / d) * reach);
            ctx.stroke();
            ctx.strokeStyle = CANVAS_COLORS.pink;
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.moveTo(nock.x + (dx / d) * 6 - (dy / d) * 9, nock.y + (dy / d) * 6 + (dx / d) * 9);
            ctx.lineTo(nock.x + (dx / d) * 24, nock.y + (dy / d) * 24);
            ctx.lineTo(nock.x + (dx / d) * 6 + (dy / d) * 9, nock.y + (dy / d) * 6 - (dx / d) * 9);
            ctx.stroke();
        }
        // Gloved hand on the grip, tinted by player.
        ctx.fillStyle = currentPlayer() === 0 ? CANVAS_COLORS.blueLight : CANVAS_COLORS.purpleLight;
        ctx.strokeStyle = CANVAS_COLORS.outline;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(gx + 2, gy, 20, 30, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    }

    function drawCrosshair(): void {
        const a = swayedAim();
        const draw = drawAmount();
        const full = draw >= 1;
        ctx.strokeStyle = full ? CANVAS_COLORS.warning : "rgba(242, 240, 251, 0.9)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(a.x, a.y, 9, 0, Math.PI * 2);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            ctx.moveTo(a.x + dx * 4, a.y + dy * 4);
            ctx.lineTo(a.x + dx * 15, a.y + dy * 15);
        }
        ctx.stroke();
        ctx.fillStyle = ctx.strokeStyle;
        ctx.fillRect(a.x - 1, a.y - 1, 2, 2);
        // Draw-strength ring
        if (drawing) {
            ctx.strokeStyle = full ? CANVAS_COLORS.warning : CANVAS_COLORS.cyan;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(a.x, a.y, 20, -Math.PI / 2, -Math.PI / 2 + draw * Math.PI * 2);
            ctx.stroke();
        }
    }

    function drawHud(): void {
        ctx.fillStyle = "rgba(10, 8, 23, 0.55)";
        ctx.fillRect(CANVAS_W / 2 - 75, 10, 150, 36);
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(13, 700);
        ctx.textAlign = "center";
        ctx.fillText(round.wind === 0 ? "Wind: calm" : `Wind: ${Math.abs(round.wind)} ${round.wind > 0 ? "→" : "←"}`, CANVAS_W / 2, 25);
        if (round.wind !== 0) {
            const len = Math.abs(round.wind) * 6;
            ctx.fillStyle = CANVAS_COLORS.cyan;
            ctx.fillRect(round.wind > 0 ? CANVAS_W / 2 : CANVAS_W / 2 - len, 34, len, 5);
        }
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.textAlign = "right";
        ctx.fillText(`Round ${roundIndex + 1}  ·  ${Math.round(round.z)}m`, CANVAS_W - 14, 24);
        ctx.textAlign = "left";
    }

    // --- Input --------------------------------------------------------------

    function toLogical(event: PointerEvent): { x: number; y: number } {
        const rect = canvas.getBoundingClientRect();
        const x = ((event.clientX - rect.left) / rect.width) * CANVAS_W;
        let y = ((event.clientY - rect.top) / rect.height) * CANVAS_H;
        if (event.pointerType === "touch") y -= TOUCH_AIM_OFFSET;
        return { x: Math.max(0, Math.min(CANVAS_W, x)), y: Math.max(0, Math.min(CANVAS_H, y)) };
    }

    canvas.addEventListener("pointerdown", (e) => {
        if (!canShoot()) return;
        canvas.setPointerCapture(e.pointerId);
        aim = toLogical(e);
        drawing = true;
        drawFrames = 0;
    });
    canvas.addEventListener("pointermove", (e) => {
        // Mouse aims on hover; touch aims while the finger is down.
        if (e.pointerType === "touch" && !drawing) return;
        aim = toLogical(e);
        if (!playing) render();
    });
    canvas.addEventListener("pointerup", () => { if (drawing) shoot(); });
    canvas.addEventListener("pointercancel", () => { drawing = false; drawFrames = 0; });

    function setMode(next: Mode): void {
        clearGame(SAVE_ID);
        mode = next;
        mode1pBtn.classList.toggle("active", mode === "1p");
        mode2pBtn.classList.toggle("active", mode === "2p");
        playing = false;
        drawing = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
        scores = [0, 0];
        shotsTaken = 0;
        roundIndex = 0;
        round = makeRound(0);
        arrows = [];
        flying = null;
        updateScoreLine();
        showBest();
        popupMessageEl.textContent = mode === "1p" ? `${ARROWS_PER_GAME} arrows. How close can you get to ${ARROWS_PER_GAME * 10}?` : "Take turns — same target, alternating arrows.";
        actionBtn.textContent = "Start";
        popupEl.classList.remove("hidden");
        render();
    }

    actionBtn.addEventListener("click", () => (match ? void match.rematch() : newGame()));
    mode1pBtn.addEventListener("click", () => setMode("1p"));
    mode2pBtn.addEventListener("click", () => setMode("2p"));

    const room = takeOnlineRoom("bullseye");
    const saved = room ? null : loadGame<Saved>(SAVE_ID);
    if (room) startOnline(room);
    else if (saved && saved.round && saved.shotsTaken < ARROWS_PER_GAME * (saved.mode === "2p" ? 2 : 1)) {
        setMode(saved.mode);
        newGame();
        scores = saved.scores;
        shotsTaken = saved.shotsTaken;
        roundIndex = saved.roundIndex;
        round = saved.round;
        arrows = saved.arrows;
        updateScoreLine();
        persist();
    } else setMode("1p");

    return () => {
        match?.quit();
        pause.destroy();
        playing = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        destroyCanvas();
    };
}
