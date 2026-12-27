import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { takeOnlineRoom } from "../../shared/online";
import { OnlineMatch, seeded } from "../../shared/online-match";

// Ten-pin bowling, seen from behind the ball. Pick your spot on the
// approach (←/→), set a hook (Q/E), then drag back from anywhere and let go
// to roll: drag further for more speed, sideways to angle it. The ball
// rolls straight through the oil, then the hook bites on the back end. Pins
// are real little bodies: they scatter, ricochet off the side walls and
// knock each other down. Full 10-frame scoring (strikes, spares, the 10th
// frame bonus), for one player or two taking turns.

const CANVAS_W = 800;
const CANVAS_H = 500;
const CX = CANVAS_W / 2;
const STEP_MS = 1000 / 60;
const SUB = 8;
const DT = 1 / 60 / SUB;

// World: metres. x across the lane (right +), z down the lane from the foul line.
const LANE_HW = 0.525;
const GUTTER_W = 0.235;
const WALL_X = LANE_HW + GUTTER_W;
const HEAD_PIN_Z = 18.29;
const ROW_DZ = 0.264;
const PIN_SPACING = 0.305;
const DECK_END = 19.3;
const OIL_END = 9.5; // the hook only bites after this
const BALL_R = 0.109;
const PIN_R = 0.06;
const BALL_MASS = 7;
const PIN_MASS = 1.5;
const HOOK_ACCEL = 0.35; // m/s² per hook level (at 8 m/s; slower balls hook more)
const MAX_HOOK = 2;
// Pin action tuning
const PIN_BOUNCE = 1.45; // 1 + restitution between pins
const LYING_R = 0.085; // a toppled pin sweeps a bit more than a standing one
const KNOCK_SPEED = 0.35; // relative speed that topples a standing pin
const MIN_SPEED = 5;
const MAX_SPEED = 9.5;
const MAX_POS = 0.42;
const MAX_AIM = 0.06; // radians either side

// Camera
const FOCAL = 900;
const HORIZON = 190;
const CAM_Y = 0.9;
const CAM_BACK = 2.6;

const HIGH_SCORE_KEY = "bowling:best-game";
const SAVE_ID = "bowling";
const MAX_PULL = 190;

type PinState = "up" | "falling" | "down";
interface Pin { n: number; x: number; z: number; vx: number; vz: number; state: PinState; tilt: number; tiltX: number; tiltZ: number }
interface Ball { x: number; z: number; vx: number; vz: number; gutter: boolean; spin: number }
type Phase = "aim" | "rolling" | "between" | "done";
// Online with a friend (played as the 2-player game): a throw, and both cards after it.
interface OnlineShot { x: number; p: number; a: number; h: number; r: string }
interface OnlineLanes { rolls: number[][]; cur: number; up: number[] }
interface Saved { mode: "1p" | "2p"; rolls: number[][]; cur: number; standing: number[] }

/** Standard rack: pin 1 in front, 7-8-9-10 across the back (7 on the left). */
export function rackPins(): Pin[] {
    const pins: Pin[] = [];
    for (let row = 0; row < 4; row++) {
        for (let i = 0; i <= row; i++) {
            pins.push({ n: (row * (row + 1)) / 2 + 1 + i, x: (i - row / 2) * PIN_SPACING, z: HEAD_PIN_Z + row * ROW_DZ, vx: 0, vz: 0, state: "up", tilt: 0, tiltX: 0, tiltZ: 1 });
        }
    }
    return pins;
}

/** Which frame/roll comes next for a player's rolls, and whether a full rack is set. */
export function nextRoll(rolls: number[]): { frame: number; roll: number; freshRack: boolean; done: boolean } {
    let i = 0;
    for (let frame = 0; frame < 9; frame++) {
        if (i >= rolls.length) return { frame, roll: 0, freshRack: true, done: false };
        if (rolls[i] === 10) { i++; continue; }
        if (i + 1 >= rolls.length) return { frame, roll: 1, freshRack: false, done: false };
        i += 2;
    }
    const t = rolls.slice(i);
    if (t.length === 0) return { frame: 9, roll: 0, freshRack: true, done: false };
    if (t.length === 1) return { frame: 9, roll: 1, freshRack: t[0] === 10, done: false };
    if (t.length === 2) {
        if (t[0] === 10) return { frame: 9, roll: 2, freshRack: t[1] === 10, done: false };
        if (t[0] + t[1] === 10) return { frame: 9, roll: 2, freshRack: true, done: false };
        return { frame: 9, roll: 2, freshRack: false, done: true };
    }
    return { frame: 9, roll: 3, freshRack: false, done: true };
}

/** Running total after each frame (null where it can't be scored yet). */
export function frameTotals(rolls: number[]): (number | null)[] {
    const out: (number | null)[] = [];
    let i = 0, total = 0;
    for (let frame = 0; frame < 10; frame++) {
        if (i >= rolls.length) { out.push(null); continue; }
        if (frame === 9) {
            const t = rolls.slice(i);
            const need = t[0] === 10 || t[0] + (t[1] ?? 0) === 10 ? 3 : 2;
            out.push(t.length >= need ? (total += t.slice(0, need).reduce((a, b) => a + b, 0)) : null);
            continue;
        }
        if (rolls[i] === 10) {
            out.push(rolls[i + 2] !== undefined ? (total += 10 + rolls[i + 1] + rolls[i + 2]) : null);
            i++;
        } else if (rolls[i + 1] === undefined) {
            out.push(null);
            i += 2;
        } else if (rolls[i] + rolls[i + 1] === 10) {
            out.push(rolls[i + 2] !== undefined ? (total += 10 + rolls[i + 2]) : null);
            i += 2;
        } else {
            out.push((total += rolls[i] + rolls[i + 1]));
            i += 2;
        }
    }
    return out;
}

/** Scorecard marks per frame: X, /, - and numbers. */
export function frameMarks(rolls: number[]): string[][] {
    const out: string[][] = [];
    let i = 0;
    const m = (v: number): string => (v === 0 ? "-" : String(v));
    for (let frame = 0; frame < 10; frame++) {
        if (frame === 9) {
            const t = rolls.slice(i);
            const marks: string[] = [];
            for (let k = 0; k < t.length; k++) {
                const prev = t[k - 1];
                const fresh = k === 0 || prev === 10 || (k === 2 && t[0] !== 10 && t[0] + t[1] === 10) || (k === 2 && t[0] === 10 && t[1] === 10);
                if (t[k] === 10 && fresh) marks.push("X");
                else if (!fresh && prev + t[k] === 10) marks.push("/");
                else marks.push(m(t[k]));
            }
            out.push(marks);
            continue;
        }
        if (i >= rolls.length) { out.push([]); continue; }
        if (rolls[i] === 10) { out.push(["", "X"]); i++; continue; }
        const a = rolls[i], b = rolls[i + 1];
        out.push(b === undefined ? [m(a)] : [m(a), a + b === 10 ? "/" : m(b)]);
        i += 2;
    }
    return out;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Bowling</h1>
    <p id="hint">←/→ (or ◀ ▶) pick your spot · Q/E set the hook · drag back anywhere and let go to roll (further = faster, sideways = angle) · or hold Space</p>
    <p id="status">Frame 1</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ten frames. Knock 'em down!</p>
                <p id="highScore" class="high-score">Best: --</p>
                <div class="popup-buttons mode-row">
                    <button id="mode1Btn" class="mode-btn">1 Player</button>
                    <button id="mode2Btn" class="mode-btn">2 Players</button>
                </div>
                <button id="actionBtn" class="btn-danger">Bowl</button>
            </div>
        </div>
    </div>
    <div class="bowl-controls">
        <button id="leftBtn" aria-label="Move left">◀</button>
        <button id="rightBtn" aria-label="Move right">▶</button>
        <button id="hookLeftBtn">⟲ Hook</button>
        <span id="hookLabel" class="hook-label">Straight</span>
        <button id="hookRightBtn">Hook ⟳</button>
    </div>
    <div class="scorecard-wrap"><table class="scorecard" id="scorecard"></table></div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render());
    const statusEl = $<HTMLParagraphElement>(shadow, "#status");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const hookLabelEl = $<HTMLSpanElement>(shadow, "#hookLabel");
    const scorecardEl = $<HTMLTableElement>(shadow, "#scorecard");
    const mode1Btn = $<HTMLButtonElement>(shadow, "#mode1Btn");
    const mode2Btn = $<HTMLButtonElement>(shadow, "#mode2Btn");

    let match: OnlineMatch<OnlineShot, OnlineLanes> | null = null;
    let luck: () => number = Math.random; // how the pins scatter, the same on both screens online
    let mode: "1p" | "2p" = "1p";
    let rolls: number[][] = [[]];
    let cur = 0;
    let pins = rackPins();
    let standingBefore = 10;
    let ball: Ball = { x: 0, z: 0.4, vx: 0, vz: 0, gutter: false, spin: 0 };
    let startX = 0;
    let aimOffset = 0; // keyboard aim
    let hook = 0;
    let phase: Phase = "done";
    let playing = false;
    let rollT = 0;
    let quietT = 0;
    let camZ = -CAM_BACK + 0.4;
    let ballRot = 0;
    let banner: { text: string; t: number; color: string } | null = null;
    let dragStart: { x: number; y: number } | null = null;
    let pull = { x: 0, y: 0 };
    let charging = false;
    let charge = 0;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    let betweenTimer: ReturnType<typeof setTimeout> | null = null;
    const keys = { left: false, right: false, aimL: false, aimR: false };

    const players = (): number => rolls.length;
    const pname = (i: number): string => match ? match.nameOf(i) : (players() > 1 ? `Player ${i + 1}` : "You");

    // --- Flow -----------------------------------------------------------------

    function setMode(m: "1p" | "2p"): void {
        mode = m;
        mode1Btn.classList.toggle("active", m === "1p");
        mode2Btn.classList.toggle("active", m === "2p");
    }

    function showBest(): void {
        const best = getHighScore(HIGH_SCORE_KEY);
        highScoreEl.textContent = best === null ? "Best game: --" : `Best game: ${best}`;
        highScoreEl.classList.remove("is-new-record");
    }

    function persist(): void {
        if (!playing) return;
        if (match) {
            match.settled(lanesNow(), cur);
            return;
        }
        saveGame<Saved>(SAVE_ID, { mode, rolls, cur, standing: pins.filter((p) => p.state === "up").map((p) => p.n) });
    }

    function updateHookLabel(): void {
        hookLabelEl.textContent = hook === 0 ? "Straight" : `Hook ${hook < 0 ? "left" : "right"} ${"●".repeat(Math.abs(hook))}`;
    }

    function updateStatus(): void {
        match?.status(cur);
        const nr = nextRoll(rolls[cur]);
        const tot = frameTotals(rolls[cur]).filter((v) => v !== null).pop() ?? 0;
        statusEl.textContent = `${players() > 1 ? `${pname(cur)} · ` : ""}Frame ${Math.min(10, nr.frame + 1)} · Ball ${nr.roll + 1} · Score ${tot}`;
        renderScorecard();
    }

    function renderScorecard(): void {
        const head = `<tr><th></th>${Array.from({ length: 10 }, (_, i) => `<th>${i + 1}</th>`).join("")}<th>Total</th></tr>`;
        const rows = rolls.map((r, pi) => {
            const marks = frameMarks(r);
            const totals = frameTotals(r);
            const nr = nextRoll(r);
            const cells = marks.map((mk, f) => {
                const curCell = playing && pi === cur && f === nr.frame && !nr.done ? " cur" : "";
                const boxes = f === 9 ? [0, 1, 2].map((k) => `<span class="box">${mk[k] ?? ""}</span>`).join("") : [0, 1].map((k) => `<span class="box">${mk[k] ?? ""}</span>`).join("");
                return `<td class="frame${curCell}"><div class="boxes">${boxes}</div><div class="ftotal">${totals[f] ?? ""}</div></td>`;
            }).join("");
            const final = totals.filter((v) => v !== null).pop() ?? 0;
            return `<tr><th>${match ? (match.you === pi ? "You" : "Them") : players() > 1 ? `P${pi + 1}` : "You"}</th>${cells}<th>${final}</th></tr>`;
        }).join("");
        scorecardEl.innerHTML = head + rows;
    }

    function newGame(): void {
        stopTimers();
        clearGame(SAVE_ID);
        rolls = mode === "2p" ? [[], []] : [[]];
        cur = 0;
        playing = true;
        popupEl.classList.add("hidden");
        setupRoll(true);
        run();
    }

    function setupRoll(fresh: boolean): void {
        if (fresh) pins = rackPins();
        else pins = pins.filter((p) => p.state === "up"); // sweep the fallen pins
        standingBefore = pins.length;
        ball = { x: startX, z: 0.4, vx: 0, vz: 0, gutter: false, spin: 0 };
        aimOffset = 0;
        phase = "aim";
        rollT = 0;
        quietT = 0;
        camZ = ball.z - CAM_BACK;
        updateStatus();
        persist();
    }

    /** You can bowl now (online, only on your turn). */
    const canRoll = (): boolean => phase === "aim" && playing && (!match || match.yours(cur));

    function roll(power: number, aim: number, theirs?: OnlineShot): void {
        if (theirs ? !playing : !canRoll()) return;
        if (match) {
            const r = theirs?.r ?? String(Math.random());
            if (!theirs) match.shoot({ x: ball.x, p: power, a: aim, h: hook, r });
            luck = seeded(r);
        } else luck = Math.random;
        const speed = MIN_SPEED + Math.max(0, Math.min(1, power)) * (MAX_SPEED - MIN_SPEED);
        const a = Math.max(-MAX_AIM, Math.min(MAX_AIM, aim));
        ball.vx = Math.sin(a) * speed;
        ball.vz = Math.cos(a) * speed;
        ball.spin = theirs ? theirs.h : hook;
        phase = "rolling";
        rollT = 0;
        playPop();
    }

    function endRoll(): void {
        const down = standingBefore - pins.filter((p) => p.state === "up").length;
        const r = rolls[cur];
        const nr = nextRoll(r);
        r.push(down);
        const strike = down === 10 && (nr.freshRack);
        const spare = !strike && !nr.freshRack && pins.every((p) => p.state !== "up");
        if (strike) { banner = { text: "STRIKE!", t: 0, color: "#facc15" }; playSuccess(); }
        else if (spare) { banner = { text: "Spare!", t: 0, color: "#4ade80" }; playSuccess(); }
        else if (ball.gutter && down === 0) { banner = { text: "Gutter ball", t: 0, color: "#f87171" }; playFail(); }
        else banner = { text: down === 0 ? "Missed them all" : `${down} pin${down === 1 ? "" : "s"}`, t: 0, color: "#f2f0fb" };
        phase = "between";
        updateStatus();
        betweenTimer = setTimeout(() => {
            betweenTimer = null;
            const after = nextRoll(r);
            // Next player when this player's frame is over (or their game is).
            const frameOver = after.done || after.frame !== nr.frame;
            if (frameOver && players() > 1) {
                const other = (cur + 1) % players();
                if (!nextRoll(rolls[other]).done) cur = other;
            }
            if (rolls.every((pr) => nextRoll(pr).done)) return endGame();
            const n2 = nextRoll(rolls[cur]);
            setupRoll(frameOver || n2.freshRack);
        }, 1700);
    }

    // --- Online with a friend ---

    const lanesNow = (): OnlineLanes => ({ rolls: rolls.map((r) => [...r]), cur, up: pins.filter((p) => p.state === "up").map((p) => p.n) });

    function showOnlineEnd(): void {
        const [a, b] = rolls.map((r) => frameTotals(r)[9] ?? 0);
        popupMessageEl.textContent = a === b ? `Tie game at ${a}!` : `${match!.wins(a > b ? 0 : 1)} ${Math.max(a, b)} to ${Math.min(a, b)}`;
        highScoreEl.textContent = "";
        actionBtn.textContent = "Rematch";
        popupEl.classList.remove("hidden");
        renderScorecard();
        if (a !== b && match!.you !== (a > b ? 0 : 1)) playFail();
        else playSuccess();
    }

    function startOnline(id: string): void {
        mode = "2p";
        match = new OnlineMatch<OnlineShot, OnlineLanes>(shadow, id, "bowling", {
            start: () => newGame(),
            shot: (shot) => {
                ball.x = shot.x;
                roll(shot.p, shot.a, shot);
            },
            state: (lanes, over) => {
                stopTimers();
                rolls = lanes.rolls.map((r) => [...r]);
                cur = lanes.cur;
                playing = !over;
                if (over) {
                    phase = "done";
                    return showOnlineEnd();
                }
                popupEl.classList.add("hidden");
                pins = rackPins().filter((p) => lanes.up.includes(p.n));
                setupRoll(false);
                run();
            },
            changed: updateStatus,
            stopped: (text) => {
                stopTimers();
                playing = false;
                phase = "done";
                popupMessageEl.textContent = text;
                highScoreEl.textContent = "";
                actionBtn.textContent = "Rematch";
                popupEl.classList.remove("hidden");
            },
            left: () => {
                match = null;
                stopTimers();
                playing = false;
                phase = "done";
                setMode("1p");
                rolls = [[]];
                cur = 0;
                showBest();
                popupMessageEl.textContent = "Ten frames. Knock them all down.";
                actionBtn.textContent = "Bowl";
                popupEl.classList.remove("hidden");
                updateStatus();
            },
        }, [mode1Btn.parentElement!]);
    }

    function endGame(): void {
        playing = false;
        phase = "done";
        if (match) {
            if (match.settled(lanesNow(), cur, true)) showOnlineEnd();
            return;
        }
        clearGame(SAVE_ID);
        const finals = rolls.map((r) => frameTotals(r)[9] ?? 0);
        if (players() > 1) {
            popupMessageEl.textContent = finals[0] === finals[1] ? `Tie game at ${finals[0]}!` : `Player ${finals[0] > finals[1] ? 1 : 2} wins, ${Math.max(...finals)} to ${Math.min(...finals)}!`;
            const best = Math.max(...finals);
            const { isNewRecord } = updateHighScore(HIGH_SCORE_KEY, best, "max");
            highScoreEl.textContent = isNewRecord ? `New best game: ${best}!` : `Best game: ${getHighScore(HIGH_SCORE_KEY)}`;
            highScoreEl.classList.toggle("is-new-record", isNewRecord);
        } else {
            const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, finals[0], "max");
            popupMessageEl.textContent = finals[0] === 300 ? "PERFECT GAME! 300!" : `Game over: ${finals[0]}`;
            highScoreEl.textContent = isNewRecord ? `New best game: ${best}!` : `Best game: ${best}`;
            highScoreEl.classList.toggle("is-new-record", isNewRecord);
        }
        actionBtn.textContent = "Bowl Again";
        popupEl.classList.remove("hidden");
        renderScorecard();
        playSuccess();
    }

    function stopTimers(): void {
        if (betweenTimer) clearTimeout(betweenTimer);
        betweenTimer = null;
    }

    function run(): void {
        lastTime = 0;
        accumulator = 0;
        if (rafId === null) rafId = requestAnimationFrame(frame);
    }

    // --- Physics ----------------------------------------------------------------

    function knock(p: Pin, dx: number, dz: number): void {
        if (p.state !== "up") return;
        p.state = "falling";
        const d = Math.hypot(dx, dz) || 1;
        p.tiltX = dx / d;
        p.tiltZ = dz / d;
    }

    function collideBallPin(p: Pin): void {
        const dx = p.x - ball.x, dz = p.z - ball.z;
        const d = Math.hypot(dx, dz);
        const minD = BALL_R + PIN_R;
        if (d >= minD || d === 0) return;
        const nx = dx / d, nz = dz / d;
        const rv = (ball.vx - p.vx) * nx + (ball.vz - p.vz) * nz;
        if (rv > 0) {
            const j = (1.7 * rv) / (1 / BALL_MASS + 1 / PIN_MASS);
            ball.vx -= (j / BALL_MASS) * nx;
            ball.vz -= (j / BALL_MASS) * nz;
            p.vx += (j / PIN_MASS) * nx + (luck() - 0.5) * 0.4;
            p.vz += (j / PIN_MASS) * nz;
            knock(p, p.vx, p.vz);
        }
        p.x = ball.x + nx * minD;
        p.z = ball.z + nz * minD;
    }

    function collidePins(a: Pin, b: Pin): void {
        // Toppled pins lie along the deck, so they sweep a wider area.
        const ra = a.state === "up" ? PIN_R : LYING_R, rb = b.state === "up" ? PIN_R : LYING_R;
        const dx = b.x - a.x, dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        const minD = ra + rb;
        if (d >= minD || d === 0) return;
        const nx = dx / d, nz = dz / d;
        const rv = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (rv > 0) {
            const j = (PIN_BOUNCE * rv) / 2;
            a.vx -= j * nx; a.vz -= j * nz;
            b.vx += j * nx; b.vz += j * nz;
            if (rv > KNOCK_SPEED) {
                knock(b, b.vx, b.vz);
                knock(a, a.vx, a.vz);
            }
        }
        const push = (minD - d) / 2;
        if (a.state !== "up") { a.x -= nx * push; a.z -= nz * push; }
        if (b.state !== "up") { b.x += nx * push; b.z += nz * push; }
    }

    function physicsStep(): void {
        // Ball
        if (phase === "rolling" && ball.z < DECK_END + 0.6) {
            const sp = Math.hypot(ball.vx, ball.vz);
            if (!ball.gutter && ball.z > OIL_END && ball.spin !== 0) {
                ball.vx += ball.spin * HOOK_ACCEL * (8 / Math.max(4, sp)) * DT;
            }
            ball.vx *= 1 - 0.02 * DT;
            ball.vz *= 1 - 0.02 * DT;
            ball.x += ball.vx * DT;
            ball.z += ball.vz * DT;
            ballRot += (sp * DT) / BALL_R;
            if (!ball.gutter && Math.abs(ball.x) > LANE_HW && ball.z < HEAD_PIN_Z - 0.3) {
                ball.gutter = true;
                ball.vx = 0;
                ball.x = Math.sign(ball.x) * (LANE_HW + GUTTER_W / 2);
            }
            if (Math.abs(ball.x) > WALL_X - BALL_R) {
                ball.x = Math.sign(ball.x) * (WALL_X - BALL_R);
                ball.vx = -ball.vx * 0.3;
            }
            if (!ball.gutter) for (const p of pins) collideBallPin(p);
        }
        // Pins
        for (const p of pins) {
            if (p.state === "up") continue;
            p.x += p.vx * DT;
            p.z += p.vz * DT;
            const f = 1 - 2.4 * DT;
            p.vx *= f;
            p.vz *= f;
            if (p.state === "falling") {
                p.tilt += DT * 7;
                if (p.tilt >= Math.PI / 2) { p.tilt = Math.PI / 2; p.state = "down"; }
            }
            // Side kickback walls send pins back across the deck.
            if (Math.abs(p.x) > WALL_X - 0.05) {
                p.x = Math.sign(p.x) * (WALL_X - 0.05);
                p.vx = -p.vx * 0.55;
            }
        }
        for (let i = 0; i < pins.length; i++) {
            for (let k = i + 1; k < pins.length; k++) {
                const a = pins[i], b = pins[k];
                if (a.state === "up" && b.state === "up") continue;
                if (Math.abs(a.x) > LANE_HW + 0.05 || Math.abs(b.x) > LANE_HW + 0.05) continue; // in the gutter
                if (a.z > DECK_END || b.z > DECK_END) continue; // in the pit
                collidePins(a, b);
            }
        }
    }

    function step(): void {
        if (banner && ++banner.t > 110) banner = null;
        // Pre-roll movement
        if (phase === "aim") {
            const mv = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
            if (mv) { startX = Math.max(-MAX_POS, Math.min(MAX_POS, startX + mv * 0.6 / 60)); ball.x = startX; }
            const am = (keys.aimR ? 1 : 0) - (keys.aimL ? 1 : 0);
            if (am) aimOffset = Math.max(-MAX_AIM, Math.min(MAX_AIM, aimOffset + am * 0.03 / 60));
            if (charging) charge = Math.min(1, charge + 1 / 50);
        }
        if (phase === "rolling") {
            for (let s = 0; s < SUB; s++) physicsStep();
            rollT += 1 / 60;
            const moving = pins.some((p) => p.state === "falling" || Math.hypot(p.vx, p.vz) > 0.08);
            const ballDone = ball.z > DECK_END + 0.4 || Math.hypot(ball.vx, ball.vz) < 0.3;
            quietT = ballDone && !moving ? quietT + 1 / 60 : 0;
            if (quietT > 0.7 || rollT > 9) endRoll();
        } else if (phase === "between") {
            for (let s = 0; s < SUB; s++) physicsStep();
        }
        // Camera follows the ball down the lane, stopping short of the pins.
        const want = phase === "aim" ? ball.z - CAM_BACK : Math.min(HEAD_PIN_Z - 5, Math.max(ball.z - CAM_BACK, -CAM_BACK + 0.4));
        camZ += (want - camZ) * (phase === "aim" ? 0.2 : 0.12);
    }

    function frame(time: number): void {
        rafId = requestAnimationFrame(frame);
        if (lastTime === 0) lastTime = time;
        accumulator += Math.min(time - lastTime, 100);
        lastTime = time;
        while (accumulator >= STEP_MS) {
            step();
            accumulator -= STEP_MS;
        }
        render();
    }

    // --- Rendering ------------------------------------------------------------

    function proj(x: number, y: number, z: number): { x: number; y: number; k: number } | null {
        const dz = z - camZ;
        if (dz < 0.25) return null;
        const k = FOCAL / dz;
        return { x: CX + x * k, y: HORIZON + (CAM_Y - y) * k, k };
    }

    /** Fills a quad lying on the floor (y = h) from z0 to z1 between x0 and x1. */
    function floorQuad(x0: number, x1: number, z0: number, z1: number, style: string | CanvasGradient, h = 0): void {
        const zn = Math.max(z0, camZ + 0.3);
        if (zn >= z1) return;
        const a = proj(x0, h, zn)!, b = proj(x1, h, zn)!, c = proj(x1, h, z1)!, d = proj(x0, h, z1)!;
        ctx.fillStyle = style;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(c.x, c.y);
        ctx.lineTo(d.x, d.y);
        ctx.closePath();
        ctx.fill();
    }

    function floorLine(x0: number, z0: number, x1: number, z1: number, color: string, width: number): void {
        const zn0 = Math.max(z0, camZ + 0.3), zn1 = Math.max(z1, camZ + 0.3);
        if (zn0 >= z1 && zn1 >= z1 && z0 === z1 && z0 < camZ + 0.3) return;
        const a = proj(x0, 0, zn0), b = proj(x1, 0, zn1);
        if (!a || !b) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
    }

    function drawAlley(): void {
        // Back wall and masking unit above the pins
        const wall = ctx.createLinearGradient(0, 0, 0, HORIZON + 40);
        wall.addColorStop(0, "#0b0820");
        wall.addColorStop(1, "#1d1645");
        ctx.fillStyle = wall;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        const top = proj(-1.6, 2.2, DECK_END + 0.6), bot = proj(1.6, 0.7, DECK_END + 0.6);
        if (top && bot) {
            const g = ctx.createLinearGradient(0, top.y, 0, bot.y);
            g.addColorStop(0, "#4c1d95");
            g.addColorStop(1, "#7c3aed");
            ctx.fillStyle = g;
            ctx.fillRect(top.x, top.y, bot.x - top.x, bot.y - top.y);
            ctx.fillStyle = "#fde68a";
            ctx.font = canvasFont(Math.max(9, 0.32 * top.k), 800);
            ctx.textAlign = "center";
            ctx.shadowColor = "#fbbf24";
            ctx.shadowBlur = 12;
            ctx.fillText("★ STRIKE LANES ★", (top.x + bot.x) / 2, (top.y + bot.y) / 2 + 0.1 * top.k);
            ctx.shadowBlur = 0;
            ctx.textAlign = "left";
        }
        // Neighbouring lanes (dimmer) for depth
        for (const off of [-2.2, 2.2]) {
            floorQuad(off - LANE_HW, off + LANE_HW, -3, DECK_END, "#3b2a1a");
            floorQuad(off - WALL_X, off - LANE_HW, -3, DECK_END, "#111827");
            floorQuad(off + LANE_HW, off + WALL_X, -3, DECK_END, "#111827");
        }
        floorQuad(-1.1 - WALL_X, -WALL_X, -3, DECK_END, "#1f2937");
        floorQuad(WALL_X, 1.1 + WALL_X, -3, DECK_END, "#1f2937");
        // Pit (dark) behind the deck
        floorQuad(-WALL_X, WALL_X, DECK_END, DECK_END + 0.6, "#05030d");
        // Gutters
        const gut = "#2b2f3a";
        floorQuad(-WALL_X, -LANE_HW, -3, DECK_END, gut, -0.04);
        floorQuad(LANE_HW, WALL_X, -3, DECK_END, gut, -0.04);
        // Approach and lane wood
        floorQuad(-LANE_HW - 0.1, LANE_HW + 0.1, -3, 0, "#d9b98a");
        const near = proj(0, 0, Math.max(0, camZ + 0.3));
        const far = proj(0, 0, DECK_END);
        const wood = ctx.createLinearGradient(0, near ? near.y : CANVAS_H, 0, far ? far.y : HORIZON);
        wood.addColorStop(0, "#e8c48f");
        wood.addColorStop(1, "#b98a55");
        floorQuad(-LANE_HW, LANE_HW, 0, DECK_END, wood);
        // Oil sheen on the front part
        floorQuad(-LANE_HW, LANE_HW, 0, OIL_END, "rgba(255, 255, 255, 0.08)");
        // Boards
        for (let b = 1; b < 13; b++) {
            const x = -LANE_HW + (b * 2 * LANE_HW) / 13;
            floorLine(x, -3, x, DECK_END, "rgba(120, 80, 40, 0.22)", 1);
        }
        // Foul line, dots and arrows
        floorLine(-LANE_HW, 0, LANE_HW, 0, "#dc2626", 2);
        for (let i = -3; i <= 3; i++) {
            const ax = i * 0.13, az = 4.57 + Math.abs(i) * 0.3;
            const tip = proj(ax, 0, az + 0.25), l = proj(ax - 0.035, 0, az), r = proj(ax + 0.035, 0, az);
            if (tip && l && r) {
                ctx.fillStyle = "#7c2d12";
                ctx.beginPath();
                ctx.moveTo(tip.x, tip.y);
                ctx.lineTo(l.x, l.y);
                ctx.lineTo(r.x, r.y);
                ctx.closePath();
                ctx.fill();
            }
            const dot = proj(i * 0.13, 0, 2.1);
            if (dot) {
                ctx.fillStyle = "#7c2d12";
                ctx.beginPath();
                ctx.arc(dot.x, dot.y, Math.max(1, 0.012 * dot.k), 0, Math.PI * 2);
                ctx.fill();
            }
        }
        // Pin deck spots
        for (const p of rackPins()) {
            const s = proj(p.x, 0, p.z);
            if (!s) continue;
            ctx.fillStyle = "rgba(90, 50, 20, 0.35)";
            ctx.beginPath();
            ctx.ellipse(s.x, s.y, 0.05 * s.k, 0.015 * s.k, 0, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    // Pin silhouette: radius at heights from the base to the top (metres).
    const PIN_PROFILE: [number, number][] = [[0, 0.026], [0.04, 0.045], [0.11, 0.06], [0.18, 0.047], [0.24, 0.024], [0.27, 0.023], [0.31, 0.032], [0.35, 0.028], [0.38, 0]];

    function drawPin(p: Pin): void {
        const base = proj(p.x, 0, p.z);
        if (!base) return;
        const k = base.k;
        // Shadow
        ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
        ctx.beginPath();
        ctx.ellipse(base.x, base.y, 0.07 * k, 0.02 * k, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.translate(base.x, base.y);
        // Falling over: rotate toward the side it's going (sideways part) and shorten (toward/away part).
        const side = p.tiltX, depth = p.tiltZ;
        ctx.rotate(side * p.tilt);
        const shorten = 1 - Math.abs(depth) * Math.sin(p.tilt) * 0.75;
        ctx.scale(1, Math.max(0.2, shorten));
        const pts: [number, number][] = [];
        for (const [h, r] of PIN_PROFILE) pts.push([r * k, -h * k]);
        const g = ctx.createLinearGradient(-0.06 * k, 0, 0.06 * k, 0);
        g.addColorStop(0, "#cbd5e1");
        g.addColorStop(0.35, "#ffffff");
        g.addColorStop(1, "#94a3b8");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-pts[0][0], 0);
        for (const [x, y] of pts) ctx.lineTo(x, y);
        for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(-pts[i][0], pts[i][1]);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "rgba(51, 65, 85, 0.5)";
        ctx.lineWidth = 0.6;
        ctx.stroke();
        // Red neck stripes
        ctx.fillStyle = "#dc2626";
        ctx.fillRect(-0.03 * k, -0.255 * k, 0.06 * k, Math.max(1, 0.012 * k));
        ctx.fillRect(-0.028 * k, -0.235 * k, 0.056 * k, Math.max(1, 0.01 * k));
        ctx.restore();
    }

    function drawBall(): void {
        if (ball.z > DECK_END + 0.1) return; // dropped into the pit
        const y = ball.gutter ? BALL_R - 0.04 : BALL_R;
        const s = proj(ball.x, y, ball.z);
        const sh = proj(ball.x, 0, ball.z);
        if (!s || !sh) return;
        const r = BALL_R * s.k;
        ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
        ctx.beginPath();
        ctx.ellipse(sh.x, sh.y, r * 1.05, r * 0.3, 0, 0, Math.PI * 2);
        ctx.fill();
        const g = ctx.createRadialGradient(s.x - r * 0.35, s.y - r * 0.4, r * 0.1, s.x, s.y, r);
        g.addColorStop(0, "#a5b4fc");
        g.addColorStop(0.35, "#4338ca");
        g.addColorStop(1, "#1e1b4b");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
        ctx.fill();
        // Swirl and finger holes, rolling
        ctx.save();
        ctx.beginPath();
        ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
        ctx.clip();
        ctx.strokeStyle = "rgba(196, 181, 253, 0.35)";
        ctx.lineWidth = Math.max(1, r * 0.12);
        ctx.beginPath();
        ctx.arc(s.x, s.y + Math.cos(ballRot) * r * 0.3, r * 0.75, 0.3, 2.4);
        ctx.stroke();
        const hy = Math.sin(ballRot);
        if (Math.cos(ballRot) > -0.2) {
            ctx.fillStyle = "#0b0a1f";
            for (const [hx, hdy] of [[-0.22, -0.18], [0.22, -0.18], [0, 0.22]]) {
                ctx.beginPath();
                ctx.ellipse(s.x + hx * r, s.y + (hdy + hy * 0.5) * r, r * 0.11, r * 0.11 * Math.max(0.3, Math.cos(ballRot)), 0, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.restore();
    }

    function drawAimGuide(): void {
        let aim = aimOffset, power = charge;
        if (dragStart) {
            const v = pullToShot();
            aim = v.aim;
            power = v.power;
        }
        // Dotted line down the lane where the ball is headed (before any hook).
        for (let i = 1; i <= 14; i++) {
            const z = ball.z + i * 0.7;
            const x = ball.x + Math.tan(aim) * (z - ball.z);
            const s = proj(x, 0.01, z);
            if (!s) continue;
            ctx.fillStyle = `rgba(255, 255, 255, ${0.75 - i * 0.045})`;
            ctx.beginPath();
            ctx.ellipse(s.x, s.y, Math.max(1.5, 0.025 * s.k), Math.max(1, 0.01 * s.k), 0, 0, Math.PI * 2);
            ctx.fill();
        }
        if (hook !== 0) {
            // Hook hint: arc where it bends after the oil
            ctx.strokeStyle = "rgba(250, 204, 21, 0.8)";
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let i = 0; i <= 12; i++) {
                const z = OIL_END + i * ((HEAD_PIN_Z - OIL_END) / 12);
                const xs = ball.x + Math.tan(aim) * (z - ball.z) + hook * 0.08 * Math.pow(i / 12, 2) * 4;
                const s = proj(xs, 0.01, z);
                if (!s) continue;
                if (i === 0) ctx.moveTo(s.x, s.y);
                else ctx.lineTo(s.x, s.y);
            }
            ctx.stroke();
        }
        if (dragStart || charging) {
            // Speed meter
            const x = CANVAS_W - 34, y = CANVAS_H - 200, h = 160;
            ctx.fillStyle = "rgba(10, 8, 23, 0.65)";
            ctx.beginPath();
            ctx.roundRect(x - 6, y - 6, 24, h + 12, 8);
            ctx.fill();
            const g = ctx.createLinearGradient(0, y + h, 0, y);
            g.addColorStop(0, "#4ade80");
            g.addColorStop(0.6, "#facc15");
            g.addColorStop(1, "#ef4444");
            ctx.fillStyle = g;
            ctx.fillRect(x, y + h * (1 - power), 12, h * power);
            ctx.fillStyle = "#f2f0fb";
            ctx.font = canvasFont(11, 700);
            ctx.textAlign = "center";
            ctx.fillText(`${(MIN_SPEED + power * (MAX_SPEED - MIN_SPEED)) * 3.6 | 0} km/h`, x + 6, y + h + 22);
            ctx.textAlign = "left";
        }
    }

    function drawRackDiagram(): void {
        // Which pins are standing (classic overhead display)
        const ox = CANVAS_W - 92, oy = 18;
        ctx.fillStyle = "rgba(10, 8, 23, 0.6)";
        ctx.beginPath();
        ctx.roundRect(ox - 12, oy - 8, 100, 74, 10);
        ctx.fill();
        const standing = new Set(pins.filter((p) => p.state === "up").map((p) => p.n));
        for (const p of rackPins()) {
            const row = Math.round((p.z - HEAD_PIN_Z) / ROW_DZ);
            const px = ox + 38 + (p.x / PIN_SPACING) * 20, py = oy + 54 - row * 15;
            ctx.fillStyle = standing.has(p.n) ? "#ffffff" : "rgba(148, 163, 184, 0.3)";
            ctx.beginPath();
            ctx.arc(px, py, 5, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    function render(): void {
        drawAlley();
        // Far to near: pins and ball by depth
        const items: { z: number; draw: () => void }[] = pins.map((p) => ({ z: p.z, draw: () => drawPin(p) }));
        items.push({ z: ball.z, draw: drawBall });
        items.sort((a, b) => b.z - a.z);
        for (const it of items) it.draw();
        if (canRoll()) drawAimGuide();
        drawRackDiagram();
        // HUD
        if (playing || phase === "between") {
            ctx.fillStyle = "rgba(10, 8, 23, 0.6)";
            ctx.beginPath();
            ctx.roundRect(12, 12, 190, 52, 10);
            ctx.fill();
            const nr = nextRoll(rolls[cur]);
            const tot = frameTotals(rolls[cur]).filter((v) => v !== null).pop() ?? 0;
            ctx.fillStyle = CANVAS_COLORS.textPrimary;
            ctx.font = canvasFont(14, 700);
            ctx.fillText(`${match ? `${match.nameOf(cur)} · ` : players() > 1 ? `P${cur + 1} · ` : ""}Frame ${Math.min(10, nr.frame + 1)} · Ball ${nr.roll + 1}`, 22, 33);
            ctx.font = canvasFont(12, 600);
            ctx.fillText(`Score ${tot}  ·  ${hook === 0 ? "straight" : `hook ${hook > 0 ? "right" : "left"} ×${Math.abs(hook)}`}`, 22, 53);
        }
        if (banner) {
            ctx.globalAlpha = Math.min(1, (110 - banner.t) / 20);
            ctx.font = canvasFont(44, 800);
            ctx.textAlign = "center";
            ctx.lineWidth = 6;
            ctx.strokeStyle = "rgba(10, 8, 23, 0.85)";
            ctx.strokeText(banner.text, CX, 110);
            ctx.fillStyle = banner.color;
            ctx.fillText(banner.text, CX, 110);
            ctx.textAlign = "left";
            ctx.globalAlpha = 1;
        }
    }

    // --- Input ------------------------------------------------------------------

    function toCanvas(e: PointerEvent): { x: number; y: number } {
        const rect = canvas.getBoundingClientRect();
        return { x: ((e.clientX - rect.left) / rect.width) * CANVAS_W, y: ((e.clientY - rect.top) / rect.height) * CANVAS_H };
    }

    /** Drag back (down) for speed, sideways to angle the other way, like a slingshot. */
    function pullToShot(): { power: number; aim: number } {
        const power = Math.max(0, Math.min(1, pull.y / MAX_PULL));
        const aim = Math.max(-MAX_AIM, Math.min(MAX_AIM, (-pull.x / 260) * MAX_AIM * 2));
        return { power, aim };
    }

    canvas.addEventListener("pointerdown", (e) => {
        if (!canRoll()) return;
        canvas.setPointerCapture(e.pointerId);
        dragStart = toCanvas(e);
        pull = { x: 0, y: 0 };
    });
    canvas.addEventListener("pointermove", (e) => {
        if (!dragStart) return;
        const q = toCanvas(e);
        pull = { x: q.x - dragStart.x, y: q.y - dragStart.y };
    });
    canvas.addEventListener("pointerup", () => {
        if (!dragStart) return;
        dragStart = null;
        if (pull.y < 15) return; // not a real pull
        const v = pullToShot();
        roll(v.power, v.aim);
    });
    canvas.addEventListener("pointercancel", () => { dragStart = null; });

    function setHook(h: number): void {
        if (phase !== "aim") return;
        hook = Math.max(-MAX_HOOK, Math.min(MAX_HOOK, h));
        updateHookLabel();
    }

    const onKeyDown = (e: KeyboardEvent): void => {
        if (!playing) return;
        if (e.code === "ArrowLeft") keys.left = true;
        else if (e.code === "ArrowRight") keys.right = true;
        else if (e.code === "KeyA") keys.aimL = true;
        else if (e.code === "KeyD") keys.aimR = true;
        else if (e.code === "KeyQ") setHook(hook - 1);
        else if (e.code === "KeyE") setHook(hook + 1);
        else if (e.code === "Space") {
            e.preventDefault();
            if (!e.repeat && canRoll()) { charging = true; charge = 0; }
        } else return;
        e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent): void => {
        if (e.code === "ArrowLeft") keys.left = false;
        else if (e.code === "ArrowRight") keys.right = false;
        else if (e.code === "KeyA") keys.aimL = false;
        else if (e.code === "KeyD") keys.aimR = false;
        else if (e.code === "Space" && charging) {
            charging = false;
            roll(charge, aimOffset);
            charge = 0;
        }
    };
    const onBlur = (): void => { keys.left = keys.right = keys.aimL = keys.aimR = false; charging = false; };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    // Hold-to-move buttons for touch screens
    function holdButton(btn: HTMLButtonElement, key: "left" | "right"): void {
        btn.addEventListener("pointerdown", (e) => { e.preventDefault(); keys[key] = true; });
        for (const ev of ["pointerup", "pointerleave", "pointercancel"]) btn.addEventListener(ev, () => { keys[key] = false; });
    }
    holdButton($<HTMLButtonElement>(shadow, "#leftBtn"), "left");
    holdButton($<HTMLButtonElement>(shadow, "#rightBtn"), "right");
    $<HTMLButtonElement>(shadow, "#hookLeftBtn").addEventListener("click", () => setHook(hook - 1));
    $<HTMLButtonElement>(shadow, "#hookRightBtn").addEventListener("click", () => setHook(hook + 1));
    mode1Btn.addEventListener("click", () => setMode("1p"));
    mode2Btn.addEventListener("click", () => setMode("2p"));
    actionBtn.addEventListener("click", () => (match ? void match.rematch() : newGame()));

    // ?demo: test hook that simulates a whole roll instantly (for tuning).
    if (new URLSearchParams(location.search).has("demo")) {
        (window as unknown as { __bowl: unknown }).__bowl = (x: number, power: number, aim: number, h: number): number => {
            pins = rackPins();
            standingBefore = 10;
            ball = { x, z: 0.4, vx: 0, vz: 0, gutter: false, spin: 0 };
            phase = "aim";
            hook = h;
            const was = playing;
            playing = true;
            roll(power, aim);
            playing = was;
            for (let t = 0; t < 60 * 9; t++) for (let s2 = 0; s2 < SUB; s2++) physicsStep();
            phase = "aim";
            return 10 - pins.filter((pp) => pp.state === "up").length;
        };
    }

    setMode("1p");
    showBest();
    updateHookLabel();
    const room = takeOnlineRoom("bowling");
    const saved = room ? null : loadGame<Saved>(SAVE_ID);
    if (room) startOnline(room);
    else if (saved && Array.isArray(saved.rolls) && saved.rolls.length && !saved.rolls.every((r) => nextRoll(r).done)) {
        setMode(saved.mode);
        rolls = saved.rolls;
        cur = saved.cur;
        playing = true;
        popupEl.classList.add("hidden");
        const nr = nextRoll(rolls[cur]);
        pins = rackPins();
        if (!nr.freshRack && Array.isArray(saved.standing)) pins = pins.filter((p) => saved.standing.includes(p.n));
        setupRoll(false);
    } else {
        renderScorecard();
    }
    run();

    return () => {
        match?.quit();
        stopTimers();
        if (rafId !== null) cancelAnimationFrame(rafId);
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
