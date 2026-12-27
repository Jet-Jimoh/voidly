import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { wireDifficultyButtons, type Difficulty } from "../../shared/difficulty";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { takeOnlineRoom } from "../../shared/online";
import { OnlineMatch, seeded } from "../../shared/online-match";

// Top-down 8-ball pool. Drag back from anywhere and release to shoot (the
// further you pull, the harder the hit). Solids vs stripes: the first legal
// pocket after the break picks your group; clear it, then sink the 8.
// Fouls (scratch, no hit, hitting the wrong group first) give the other
// player ball in hand. Play a bot or a friend on the same device.

const CANVAS_W = 800;
const CANVAS_H = 450;
export const L = 60, T = 60, R = 740, B = 390; // playing surface (cushion faces)
const MID_X = (L + R) / 2;
const MID_Y = (T + B) / 2;
export const BALL_R = 10;
const POCKET_R = 19;
export const POCKETS = [
    { x: L - 2, y: T - 2 }, { x: MID_X, y: T - 7 }, { x: R + 2, y: T - 2 },
    { x: L - 2, y: B + 2 }, { x: MID_X, y: B + 7 }, { x: R + 2, y: B + 2 },
];
const MOUTH = 24; // corner pocket opening along each rail
const SIDE_MOUTH = 16;
// Cloth drag: mostly a steady slowdown (rolling resistance) plus a little
// speed-proportional loss, so hard shots carry like they do on real felt.
const FRICTION = 0.996;
export const DECEL = 0.05;
const STOP_SPEED = 0.04;
const SUBSTEPS = 4;
const CUSHION_BOUNCE = 0.78;
const BALL_BOUNCE = 0.95;
export const MAX_POWER = 17;
const MAX_PULL = 160;
const MIN_PULL = 8;
const STEP_MS = 1000 / 60;
const TALLY_KEY_PREFIX = "ai-games:pool:tally";
const BOT_AIM_ERROR: Record<Difficulty, number> = { easy: 0.045, medium: 0.02, hard: 0.007 };

export interface Ball { id: number; x: number; y: number; vx: number; vy: number; sunk: boolean }
export type Group = "solids" | "stripes";
export const groupOf = (id: number): Group | null => (id >= 1 && id <= 7 ? "solids" : id >= 9 ? "stripes" : null);

const BALL_COLORS = ["#f8fafc", "#facc15", "#2563eb", "#dc2626", "#7c3aed", "#f97316", "#16a34a", "#7f1d1d", "#111111"];
const ballColor = (id: number): string => BALL_COLORS[id <= 8 ? id : id - 8];

/** Fresh rack: cue ball in the kitchen, 15 balls in a triangle with the 8 in the middle. */
export function rack(rand: () => number = Math.random): Ball[] {
    const balls: Ball[] = [{ id: 0, x: L + (R - L) * 0.25, y: MID_Y, vx: 0, vy: 0, sunk: false }];
    const rest = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15];
    for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    // Back corners: one of each group.
    const solid = rest.findIndex((n) => n < 8), stripe = rest.findIndex((n) => n > 8);
    const cornerA = rest[solid], cornerB = rest[stripe];
    const others = rest.filter((n) => n !== cornerA && n !== cornerB);
    const apexX = L + (R - L) * 0.72;
    const dx = BALL_R * Math.sqrt(3) + 0.4, dy = BALL_R + 0.2;
    let k = 0;
    for (let row = 0; row < 5; row++) {
        for (let i = 0; i <= row; i++) {
            let id: number;
            if (row === 2 && i === 1) id = 8;
            else if (row === 4 && i === 0) id = cornerA;
            else if (row === 4 && i === 4) id = cornerB;
            else id = others[k++];
            balls.push({ id, x: apexX + row * dx, y: MID_Y + (i * 2 - row) * dy, vx: 0, vy: 0, sunk: false });
        }
    }
    return balls;
}

export interface ShotEvents {
    firstHit: number | null;
    pocketed: number[];
    cushionAfterHit: boolean;
    /** Set for the opening break: the first contact scatters the rack. */
    breakSpread?: boolean;
}

/**
 * A rigid-ball solver passes a break straight through the pack (Newton's
 * cradle) and only the corner balls move. Real racks compress and burst, so
 * on the break we hand the energy out across the rack instead.
 */
function scatterRack(balls: Ball[], cue: Ball, hitVx: number, hitVy: number, rand: () => number): void {
    const pack = balls.filter((b) => !b.sunk && b.id !== 0);
    for (const b of pack) b.vx = b.vy = 0; // replace the solver's hand-off with a burst
    const cx = pack.reduce((s, b) => s + b.x, 0) / pack.length;
    const cy = pack.reduce((s, b) => s + b.y, 0) / pack.length;
    const speed = Math.hypot(hitVx, hitVy);
    const hx = hitVx / (speed || 1), hy = hitVy / (speed || 1);
    for (const b of pack) {
        let ox = b.x - cx + hx * 14, oy = b.y - cy + hy * 14; // biased away from the cue
        const ol = Math.hypot(ox, oy) || 1;
        const a = Math.atan2(oy / ol, ox / ol) + (rand() - 0.5) * 0.8;
        const v = speed * (0.22 + rand() * 0.3);
        b.vx += Math.cos(a) * v;
        b.vy += Math.sin(a) * v;
    }
    cue.vx = -hx * speed * 0.08 + (rand() - 0.5) * speed * 0.1;
    cue.vy = -hy * speed * 0.08 + (rand() - 0.5) * speed * 0.1;
}

/** One frame of table physics. Returns true while anything is still rolling. */
export function stepTable(balls: Ball[], ev: ShotEvents, rand: () => number = Math.random): boolean {
    const live = balls.filter((b) => !b.sunk);
    for (let s = 0; s < SUBSTEPS; s++) {
        for (const b of live) {
            if (b.sunk) continue;
            b.x += b.vx / SUBSTEPS;
            b.y += b.vy / SUBSTEPS;
            const cornerX = b.x < L + MOUTH || b.x > R - MOUTH;
            const cornerY = b.y < T + MOUTH || b.y > B - MOUTH;
            const side = Math.abs(b.x - MID_X) < SIDE_MOUTH;
            let hitCushion = false;
            if (!cornerX && !side) {
                if (b.y < T + BALL_R) { b.y = T + BALL_R; b.vy = Math.abs(b.vy) * CUSHION_BOUNCE; hitCushion = true; }
                else if (b.y > B - BALL_R) { b.y = B - BALL_R; b.vy = -Math.abs(b.vy) * CUSHION_BOUNCE; hitCushion = true; }
            }
            if (!cornerY) {
                if (b.x < L + BALL_R) { b.x = L + BALL_R; b.vx = Math.abs(b.vx) * CUSHION_BOUNCE; hitCushion = true; }
                else if (b.x > R - BALL_R) { b.x = R - BALL_R; b.vx = -Math.abs(b.vx) * CUSHION_BOUNCE; hitCushion = true; }
            }
            if (hitCushion && ev.firstHit !== null) ev.cushionAfterHit = true;
            for (const p of POCKETS) {
                if (Math.hypot(b.x - p.x, b.y - p.y) < POCKET_R) {
                    b.sunk = true;
                    b.vx = b.vy = 0;
                    ev.pocketed.push(b.id);
                    break;
                }
            }
            if (b.sunk) continue;
            // Pocket jaws: a ball that slipped into a mouth but missed the hole bounces back out.
            const lim = 4;
            if (b.x < L - lim) { b.x = L - lim; b.vx = Math.abs(b.vx) * 0.5; }
            if (b.x > R + lim) { b.x = R + lim; b.vx = -Math.abs(b.vx) * 0.5; }
            if (b.y < T - lim) { b.y = T - lim; b.vy = Math.abs(b.vy) * 0.5; }
            if (b.y > B + lim) { b.y = B + lim; b.vy = -Math.abs(b.vy) * 0.5; }
        }
        for (let i = 0; i < live.length; i++) {
            const a = live[i];
            if (a.sunk) continue;
            for (let j = i + 1; j < live.length; j++) {
                const c = live[j];
                if (c.sunk) continue;
                const dx = a.x - c.x, dy = a.y - c.y;
                const d2 = dx * dx + dy * dy;
                if (d2 >= 4 * BALL_R * BALL_R || d2 === 0) continue;
                // Rewind both balls to the exact moment of contact so the
                // contact normal (and so the object ball's direction) is true.
                const rvx = (a.vx - c.vx) / SUBSTEPS, rvy = (a.vy - c.vy) / SUBSTEPS;
                const rv2 = rvx * rvx + rvy * rvy;
                let back = 0;
                const dv = dx * rvx + dy * rvy;
                if (rv2 > 1e-9 && dv < 0) { // only for balls closing on each other
                    const disc = dv * dv - rv2 * (d2 - 4 * BALL_R * BALL_R);
                    back = Math.max(0, Math.min(1, (dv + Math.sqrt(Math.max(0, disc))) / rv2));
                }
                a.x -= (a.vx / SUBSTEPS) * back; a.y -= (a.vy / SUBSTEPS) * back;
                c.x -= (c.vx / SUBSTEPS) * back; c.y -= (c.vy / SUBSTEPS) * back;
                const ex = a.x - c.x, ey = a.y - c.y;
                const d = Math.hypot(ex, ey) || 1;
                const nx = ex / d, ny = ey / d;
                const overlap = Math.max(0, 2 * BALL_R - d);
                a.x += nx * overlap / 2; a.y += ny * overlap / 2;
                c.x -= nx * overlap / 2; c.y -= ny * overlap / 2;
                const vn = (a.vx - c.vx) * nx + (a.vy - c.vy) * ny;
                const cueBefore = a.id === 0 ? { vx: a.vx, vy: a.vy } : { vx: c.vx, vy: c.vy };
                if (vn < 0) {
                    const imp = (-(1 + BALL_BOUNCE) * vn) / 2;
                    a.vx += imp * nx; a.vy += imp * ny;
                    c.vx -= imp * nx; c.vy -= imp * ny;
                }
                // Replay the rewound slice of the substep with the new velocities.
                a.x += (a.vx / SUBSTEPS) * back; a.y += (a.vy / SUBSTEPS) * back;
                c.x += (c.vx / SUBSTEPS) * back; c.y += (c.vy / SUBSTEPS) * back;
                if (vn >= 0) continue;
                if (ev.firstHit === null) {
                    if (a.id === 0) ev.firstHit = c.id;
                    else if (c.id === 0) ev.firstHit = a.id;
                    if (ev.firstHit !== null && ev.breakSpread) {
                        ev.breakSpread = false;
                        scatterRack(balls, balls[0], cueBefore.vx, cueBefore.vy, rand);
                    }
                }
            }
        }
    }
    let moving = false;
    for (const b of live) {
        const sp = Math.hypot(b.vx, b.vy);
        if (sp < STOP_SPEED + DECEL) {
            b.vx = b.vy = 0;
            continue;
        }
        const k = (sp * FRICTION - DECEL) / sp;
        b.vx *= k;
        b.vy *= k;
        moving = true;
    }
    return moving;
}

/** Shortest distance from point p to segment a-b. */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
    return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function pathClear(balls: Ball[], ax: number, ay: number, bx: number, by: number, ignore: number[]): boolean {
    for (const b of balls) {
        if (b.sunk || ignore.includes(b.id)) continue;
        if (segDist(b.x, b.y, ax, ay, bx, by) < BALL_R * 2 - 0.5) return false;
    }
    return true;
}

export interface PlannedShot { angle: number; power: number; cost: number }

/** Best straightforward pot for the shooter: ghost-ball aiming, clear paths, gentle cuts preferred. */
export function planShot(balls: Ball[], legal: (id: number) => boolean): PlannedShot | null {
    const cue = balls[0];
    let best: PlannedShot | null = null;
    for (const t of balls) {
        if (t.sunk || t.id === 0 || !legal(t.id)) continue;
        for (const p of POCKETS) {
            // Aim at a point just inside the pocket so balls don't catch the jaw.
            const px = p.x + (MID_X - p.x) * 0.02, py = p.y + (MID_Y - p.y) * 0.06;
            const ux = px - t.x, uy = py - t.y;
            const toPocket = Math.hypot(ux, uy);
            const gx = t.x - (ux / toPocket) * BALL_R * 2, gy = t.y - (uy / toPocket) * BALL_R * 2;
            if (gx < L + BALL_R || gx > R - BALL_R || gy < T + BALL_R || gy > B - BALL_R) continue;
            const ax = gx - cue.x, ay = gy - cue.y;
            const toGhost = Math.hypot(ax, ay);
            if (toGhost < 1) continue;
            const cos = (ax * ux + ay * uy) / (toGhost * toPocket);
            if (cos < 0.25) continue; // cut too thin
            if (!pathClear(balls, cue.x, cue.y, gx, gy, [0, t.id])) continue;
            if (!pathClear(balls, t.x, t.y, px, py, [0, t.id])) continue;
            const cost = toGhost * 0.4 + toPocket * 0.6 + (1 - cos) * 500;
            if (!best || cost < best.cost) {
                // Enough pace for the object ball to reach the pocket with some to spare,
                // plus what the cue ball loses on the way to the contact point.
                const objSpeed = Math.sqrt(2 * DECEL * toPocket) * 1.35 + 1.2;
                const atContact = objSpeed / (cos * 0.97);
                const power = Math.min(MAX_POWER, Math.sqrt(atContact * atContact + 2 * DECEL * toGhost) * 1.05);
                best = { angle: Math.atan2(ay, ax), power, cost };
            }
        }
    }
    return best;
}

/** Fallback when nothing pots: hit the nearest legal ball firmly so the shot is at least legal. */
export function safetyShot(balls: Ball[], legal: (id: number) => boolean): PlannedShot {
    const cue = balls[0];
    let target: Ball | null = null, bd = Infinity;
    for (const t of balls) {
        if (t.sunk || t.id === 0 || !legal(t.id)) continue;
        const d = Math.hypot(t.x - cue.x, t.y - cue.y);
        const clear = pathClear(balls, cue.x, cue.y, t.x, t.y, [0, t.id]);
        const score = d + (clear ? 0 : 1000);
        if (score < bd) { bd = score; target = t; }
    }
    if (!target) return { angle: Math.random() * Math.PI * 2, power: 8, cost: Infinity };
    return { angle: Math.atan2(target.y - cue.y, target.x - cue.x), power: Math.min(MAX_POWER, Math.sqrt(2 * DECEL * bd) * 1.6 + 3), cost: Infinity };
}

export function placeable(balls: Ball[], x: number, y: number): boolean {
    if (x < L + BALL_R || x > R - BALL_R || y < T + BALL_R || y > B - BALL_R) return false;
    return balls.every((b) => b.sunk || b.id === 0 || Math.hypot(b.x - x, b.y - y) > BALL_R * 2 + 0.5);
}

/** Nearest free spot to (x, y), searching outward in rings. */
export function freeSpot(balls: Ball[], x: number, y: number): { x: number; y: number } {
    for (let r = 0; r < 400; r += 4) {
        const steps = Math.max(1, Math.round(r / 3));
        for (let i = 0; i < steps; i++) {
            const a = (i / steps) * Math.PI * 2;
            const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
            if (placeable(balls, px, py)) return { x: px, y: py };
        }
    }
    return { x, y };
}

type Mode = "bot" | "2p";

// Online with a friend (played as the 2-player game): a shot, and the table after it.
interface OnlineShot { a: number; p: number; x: number; y: number; r: string }
interface OnlineTable { b: [number, number, number, number][]; t: number; g: [Group | null, Group | null]; k: boolean; h: boolean; w?: number; why?: string }

const TEMPLATE = `
<div class="page-shell">
    <h1>Pool</h1>
    <p id="hint">Drag back from anywhere and release to shoot. With ball in hand, drag the cue ball to place it.</p>
    <p id="status">Player 1 to break</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">8-ball</p>
                <p id="tally" class="high-score"></p>
                <button id="actionBtn" class="btn-danger">Break</button>
            </div>
        </div>
    </div>
    <div class="controls-row">
        <button id="modeBotBtn" class="mode-btn">vs Bot</button>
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
    const statusEl = $<HTMLParagraphElement>(shadow, "#status");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const tallyEl = $<HTMLParagraphElement>(shadow, "#tally");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const modeBotBtn = $<HTMLButtonElement>(shadow, "#modeBotBtn");
    const mode2pBtn = $<HTMLButtonElement>(shadow, "#mode2pBtn");
    const difficultyRow = $<HTMLDivElement>(shadow, "#difficultyRow");

    let mode: Mode = "bot";
    let difficulty: Difficulty = "medium";
    let balls = rack();
    let turn = 0; // 0 = player 1, 1 = player 2 / bot
    let groups: [Group | null, Group | null] = [null, null];
    let isBreak = true;
    let ballInHand = false;
    let rolling = false;
    let playing = false;
    let ev: ShotEvents = { firstHit: null, pocketed: [], cushionAfterHit: false };
    let aimStart: { x: number; y: number } | null = null;
    let pull = { x: 0, y: 0 };
    let placing = false;
    let botTimer = 0;
    let botShot: PlannedShot | null = null;
    let message = "";
    let messageT = 0;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    let match: OnlineMatch<OnlineShot, OnlineTable> | null = null;
    let shotRand: () => number = Math.random; // the break's luck, the same on both screens online

    const highlightDifficulty = wireDifficultyButtons(
        {
            easy: $<HTMLButtonElement>(shadow, "#diffEasyBtn"),
            medium: $<HTMLButtonElement>(shadow, "#diffMediumBtn"),
            hard: $<HTMLButtonElement>(shadow, "#diffHardBtn"),
        },
        (next) => {
            difficulty = next;
            highlightDifficulty(difficulty);
            showIntro();
        }
    );

    const name = (p: number): string => match ? match.nameOf(p) : (mode === "bot" ? (p === 0 ? "You" : "Bot") : `Player ${p + 1}`);
    const isBotTurn = (): boolean => mode === "bot" && turn === 1;
    const canPlay = (): boolean => playing && !rolling && (match ? match.yours(turn) : !isBotTurn());
    const winText = (p: number): string => match ? match.wins(p) : `${name(p)} ${mode === "bot" && p === 0 ? "win" : "wins"}!`;
    const tallyKey = (): string => `${TALLY_KEY_PREFIX}:${mode === "bot" ? difficulty : "2p"}`;

    function loadTally(): { p1: number; p2: number } {
        try {
            const raw = localStorage.getItem(tallyKey());
            return raw ? JSON.parse(raw) : { p1: 0, p2: 0 };
        } catch {
            return { p1: 0, p2: 0 };
        }
    }

    function remaining(g: Group): number {
        return balls.filter((b) => !b.sunk && groupOf(b.id) === g).length;
    }

    /** Which ball ids the player may legally hit first. */
    function legalFor(p: number): (id: number) => boolean {
        const g = groups[p];
        if (!g) return (id) => id !== 8;
        if (remaining(g) === 0) return (id) => id === 8;
        return (id) => groupOf(id) === g;
    }

    function updateStatus(): void {
        if (!playing) return;
        match?.status(turn);
        const g = groups[turn];
        const label = g ? ` (${g}${remaining(g) === 0 ? " cleared: sink the 8" : ""})` : isBreak ? " to break" : " (table open)";
        statusEl.textContent = `${name(turn)}${label}${ballInHand ? " · ball in hand" : ""}`;
    }

    function flash(text: string): void {
        message = text;
        messageT = 110;
    }

    // A rack in progress survives a reload (saved whenever the balls stop).
    const SAVE_ID = "pool";
    interface Saved { mode: Mode; difficulty: Difficulty; balls: Ball[]; turn: number; groups: [Group | null, Group | null]; isBreak: boolean; ballInHand: boolean }
    function persist(): void {
        if (match) {
            match.settled(tableNow(), turn);
            return;
        }
        if (playing) saveGame<Saved>(SAVE_ID, { mode, difficulty, balls, turn, groups, isBreak, ballInHand });
    }

    function showIntro(): void {
        clearGame(SAVE_ID);
        playing = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
        balls = rack();
        modeBotBtn.classList.toggle("active", mode === "bot");
        mode2pBtn.classList.toggle("active", mode === "2p");
        difficultyRow.classList.toggle("hidden", mode !== "bot");
        const t = loadTally();
        tallyEl.textContent = mode === "bot" ? `You ${t.p1} – ${t.p2} Bot (${difficulty})` : `Player 1: ${t.p1} | Player 2: ${t.p2}`;
        popupMessageEl.textContent = "8-ball: solids vs stripes, then the 8.";
        actionBtn.textContent = "Break";
        popupEl.classList.remove("hidden");
        statusEl.textContent = mode === "bot" ? "You break" : "Player 1 breaks";
        render();
    }

    function newGame(rand: () => number = Math.random): void {
        balls = rack(rand);
        turn = 0;
        groups = [null, null];
        isBreak = true;
        ballInHand = false;
        rolling = false;
        aimStart = null;
        placing = false;
        botTimer = 0;
        botShot = null;
        message = "";
        playing = true;
        popupEl.classList.add("hidden");
        updateStatus();
        lastTime = 0;
        accumulator = 0;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(frame);
        persist();
    }

    function shoot(angle: number, power: number, theirs?: OnlineShot): void {
        const cue = balls[0];
        if (match) {
            const r = theirs?.r ?? String(Math.random());
            if (!theirs) match.shoot({ a: angle, p: power, x: cue.x, y: cue.y, r });
            shotRand = seeded(r);
        } else shotRand = Math.random;
        cue.vx = Math.cos(angle) * power;
        cue.vy = Math.sin(angle) * power;
        ev = { firstHit: null, pocketed: [], cushionAfterHit: false, breakSpread: isBreak };
        rolling = true;
        ballInHand = false;
        playPop();
    }

    function endGame(winner: number, why: string): void {
        playing = false;
        if (match) {
            const table = { ...tableNow(), w: winner, why };
            if (match.settled(table, turn, true)) showOnlineEnd(winner, why);
            return;
        }
        clearGame(SAVE_ID);
        const t = loadTally();
        if (winner === 0) t.p1++;
        else t.p2++;
        try { localStorage.setItem(tallyKey(), JSON.stringify(t)); } catch { /* ignore */ }
        if (mode === "bot" && winner === 1) playFail();
        else playSuccess();
        popupMessageEl.textContent = `${why} ${winText(winner)}`;
        tallyEl.textContent = mode === "bot" ? `You ${t.p1} – ${t.p2} Bot (${difficulty})` : `Player 1: ${t.p1} | Player 2: ${t.p2}`;
        actionBtn.textContent = "Play Again";
        popupEl.classList.remove("hidden");
        statusEl.textContent = `${name(winner)} ${mode === "bot" && winner === 0 ? "win" : "wins"}`;
        render();
    }

    // --- Online with a friend ---

    const tableNow = (): OnlineTable => ({ b: balls.map((b) => [b.id, Math.round(b.x * 100) / 100, Math.round(b.y * 100) / 100, b.sunk ? 1 : 0]), t: turn, g: [...groups], k: isBreak, h: ballInHand });

    function showOnlineEnd(winner: number, why: string): void {
        playing = false;
        if (match?.you === winner) playSuccess();
        else playFail();
        popupMessageEl.textContent = `${why} ${winText(winner)}`;
        tallyEl.textContent = "";
        actionBtn.textContent = "Rematch";
        popupEl.classList.remove("hidden");
        statusEl.textContent = winText(winner);
        render();
    }

    function startOnline(id: string): void {
        mode = "2p";
        match = new OnlineMatch<OnlineShot, OnlineTable>(shadow, id, "pool", {
            start: (rand) => newGame(rand),
            shot: (shot) => {
                balls[0].x = shot.x;
                balls[0].y = shot.y;
                shoot(shot.a, shot.p, shot);
            },
            state: (table, over) => {
                balls = table.b.map(([bid, x, y, sunk]) => ({ id: bid, x, y, vx: 0, vy: 0, sunk: sunk === 1 }));
                ({ t: turn, g: groups, k: isBreak, h: ballInHand } = table);
                rolling = false;
                aimStart = null;
                placing = false;
                if (over) return showOnlineEnd(table.w ?? 0, table.why ?? "");
                popupEl.classList.add("hidden");
                if (!playing) {
                    playing = true;
                    lastTime = 0;
                    rafId = requestAnimationFrame(frame);
                }
                updateStatus();
            },
            changed: updateStatus,
            stopped: (text) => {
                playing = false;
                popupMessageEl.textContent = text;
                tallyEl.textContent = "";
                actionBtn.textContent = "Rematch";
                popupEl.classList.remove("hidden");
                statusEl.textContent = "";
                render();
            },
            left: () => {
                match = null;
                mode = "bot";
                showIntro();
            },
        }, [modeBotBtn.parentElement!, difficultyRow]);
    }

    /** All balls stopped: apply the 8-ball rules to the shot that just finished. */
    function resolveShot(): void {
        const shooter = turn;
        const other = 1 - shooter;
        const pocketed = ev.pocketed;
        const scratch = pocketed.includes(0);
        const eightIn = pocketed.includes(8);
        const legal = legalFor(shooter);
        const ownGroup = groups[shooter];
        const clearedBefore = ownGroup !== null && balls.filter((b) => groupOf(b.id) === ownGroup && !b.sunk).length === 0 && !pocketed.some((id) => groupOf(id) === ownGroup);

        let foul = scratch || ev.firstHit === null || !legal(ev.firstHit);
        // On the break, any contact is fine.
        if (isBreak) foul = scratch;
        // A legal shot needs a pocket or a cushion after contact.
        if (!foul && !isBreak && pocketed.length === 0 && !ev.cushionAfterHit) foul = true;

        if (eightIn) {
            if (isBreak) {
                // Re-spot the 8 at the foot spot.
                const eight = balls.find((b) => b.id === 8)!;
                eight.sunk = false;
                const spot = freeSpot(balls, L + (R - L) * 0.72, MID_Y);
                eight.x = spot.x;
                eight.y = spot.y;
            } else if (clearedBefore && !foul) {
                return endGame(shooter, "8-ball sunk!");
            } else {
                return endGame(other, scratch ? "Scratched on the 8." : "8-ball sunk early.");
            }
        }

        if (scratch) {
            const cue = balls[0];
            cue.sunk = false;
            cue.vx = cue.vy = 0;
            const spot = freeSpot(balls, L + (R - L) * 0.25, MID_Y);
            cue.x = spot.x;
            cue.y = spot.y;
        }

        // Open table: the first legal pocket (not on the break) decides groups.
        if (!foul && !isBreak && groups[shooter] === null) {
            const first = pocketed.map(groupOf).find((g) => g !== null);
            if (first) {
                groups[shooter] = first;
                groups[other] = first === "solids" ? "stripes" : "solids";
                flash(`${name(shooter)}: ${first}`);
            }
        }

        const madeOwn = groups[shooter]
            ? pocketed.some((id) => groupOf(id) === groups[shooter])
            : pocketed.some((id) => id !== 0 && id !== 8);
        isBreak = false;
        if (foul) {
            turn = other;
            ballInHand = true;
            flash(scratch ? "Scratch! Ball in hand" : ev.firstHit === null ? "Foul: no ball hit" : "Foul! Ball in hand");
            playFail();
        } else if (!madeOwn) {
            turn = other;
        } else if (pocketed.length) {
            playSuccess();
        }
        botTimer = 0;
        botShot = null;
        updateStatus();
        persist();
    }

    function botThink(): void {
        const legal = legalFor(1);
        if (ballInHand) {
            // Try a grid of spots and keep the one with the easiest pot.
            let bestSpot = { x: balls[0].x, y: balls[0].y }, bestCost = Infinity;
            for (let x = L + 30; x <= R - 30; x += 40) {
                for (let y = T + 25; y <= B - 25; y += 35) {
                    if (!placeable(balls, x, y)) continue;
                    const saved = { x: balls[0].x, y: balls[0].y };
                    balls[0].x = x;
                    balls[0].y = y;
                    const s = planShot(balls, legal);
                    if (s && s.cost < bestCost) { bestCost = s.cost; bestSpot = { x, y }; }
                    balls[0].x = saved.x;
                    balls[0].y = saved.y;
                }
            }
            balls[0].x = bestSpot.x;
            balls[0].y = bestSpot.y;
        }
        let shot = isBreak ? { angle: (Math.random() - 0.5) * 0.04, power: MAX_POWER, cost: 0 } : planShot(balls, legal) ?? safetyShot(balls, legal);
        shot = { ...shot, angle: shot.angle + (Math.random() * 2 - 1) * BOT_AIM_ERROR[difficulty] };
        // Turn the break toward the rack from wherever the cue ball sits.
        if (isBreak) shot.angle += Math.atan2(MID_Y - balls[0].y, L + (R - L) * 0.72 - balls[0].x);
        botShot = shot;
    }

    function step(): void {
        if (messageT > 0) messageT--;
        if (rolling) {
            if (!stepTable(balls, ev, shotRand)) {
                rolling = false;
                resolveShot();
            }
            return;
        }
        if (playing && isBotTurn()) {
            botTimer++;
            if (botTimer === 40) botThink();
            if (botTimer >= 85 && botShot) {
                shoot(botShot.angle, botShot.power);
                botShot = null;
            }
        }
    }

    function frame(time: number): void {
        if (!playing) return;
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
        ctx.fillStyle = "#0d0a1f";
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        // Wooden rails
        const wood = ctx.createLinearGradient(0, T - 34, 0, B + 34);
        wood.addColorStop(0, "#7a4a24");
        wood.addColorStop(0.5, "#5a3418");
        wood.addColorStop(1, "#7a4a24");
        ctx.fillStyle = wood;
        ctx.beginPath();
        ctx.roundRect(L - 34, T - 34, R - L + 68, B - T + 68, 18);
        ctx.fill();
        // Cushions + felt
        ctx.fillStyle = "#0b6b45";
        ctx.fillRect(L - 10, T - 10, R - L + 20, B - T + 20);
        const felt = ctx.createRadialGradient(MID_X, MID_Y, 40, MID_X, MID_Y, 420);
        felt.addColorStop(0, "#14a066");
        felt.addColorStop(1, "#0c7a4d");
        ctx.fillStyle = felt;
        ctx.fillRect(L, T, R - L, B - T);
        // Diamonds
        ctx.fillStyle = "#f5e6c8";
        for (let i = 1; i < 8; i++) {
            if (i === 4) continue;
            const x = L + ((R - L) * i) / 8;
            for (const y of [T - 22, B + 22]) {
                ctx.beginPath();
                ctx.arc(x, y, 2.5, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        for (let i = 1; i < 4; i++) {
            const y = T + ((B - T) * i) / 4;
            for (const x of [L - 22, R + 22]) {
                ctx.beginPath();
                ctx.arc(x, y, 2.5, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        // Head string + foot spot
        ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(L + (R - L) * 0.25, T);
        ctx.lineTo(L + (R - L) * 0.25, B);
        ctx.stroke();
        // Pockets
        for (const p of POCKETS) {
            ctx.fillStyle = "#050308";
            ctx.beginPath();
            ctx.arc(p.x, p.y, POCKET_R, 0, Math.PI * 2);
            ctx.fill();
        }

        // Aim guide (behind the balls)
        const human = canPlay();
        if (human && aimStart && !placing) drawAimGuide();

        for (const b of balls) if (!b.sunk) drawBall(b);

        if (human && aimStart && !placing) drawCue(Math.atan2(-pull.y, -pull.x), Math.min(Math.hypot(pull.x, pull.y), MAX_PULL) / MAX_PULL);
        else if (playing && !rolling && isBotTurn() && botShot) drawCue(botShot.angle, Math.min(1, (botTimer - 40) / 45) * (botShot.power / MAX_POWER));
        if (human && ballInHand && !aimStart) {
            const c = balls[0];
            ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
            ctx.setLineDash([4, 4]);
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(c.x, c.y, BALL_R + 6, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
        }

        drawGroupTray();

        if (messageT > 0 && message) {
            ctx.globalAlpha = Math.min(1, messageT / 20);
            ctx.fillStyle = "rgba(10, 8, 23, 0.75)";
            ctx.font = canvasFont(18, 700);
            const w = ctx.measureText(message).width + 30;
            ctx.beginPath();
            ctx.roundRect(MID_X - w / 2, MID_Y - 20, w, 36, 18);
            ctx.fill();
            ctx.fillStyle = CANVAS_COLORS.warning;
            ctx.textAlign = "center";
            ctx.fillText(message, MID_X, MID_Y + 5);
            ctx.textAlign = "left";
            ctx.globalAlpha = 1;
        }
    }

    function drawBall(b: Ball): void {
        const col = ballColor(b.id);
        ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
        ctx.beginPath();
        ctx.arc(b.x + 2, b.y + 3, BALL_R, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.beginPath();
        ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
        ctx.clip();
        if (b.id >= 9) {
            ctx.fillStyle = "#f8fafc";
            ctx.fillRect(b.x - BALL_R, b.y - BALL_R, BALL_R * 2, BALL_R * 2);
            ctx.fillStyle = col;
            ctx.fillRect(b.x - BALL_R, b.y - BALL_R * 0.55, BALL_R * 2, BALL_R * 1.1);
        } else {
            ctx.fillStyle = col;
            ctx.fillRect(b.x - BALL_R, b.y - BALL_R, BALL_R * 2, BALL_R * 2);
        }
        const shine = ctx.createRadialGradient(b.x - 3, b.y - 4, 1, b.x, b.y, BALL_R);
        shine.addColorStop(0, "rgba(255, 255, 255, 0.55)");
        shine.addColorStop(0.4, "rgba(255, 255, 255, 0)");
        shine.addColorStop(1, "rgba(0, 0, 0, 0.25)");
        ctx.fillStyle = shine;
        ctx.fillRect(b.x - BALL_R, b.y - BALL_R, BALL_R * 2, BALL_R * 2);
        ctx.restore();
        if (b.id > 0) {
            ctx.fillStyle = "#f8fafc";
            ctx.beginPath();
            ctx.arc(b.x, b.y, 4.6, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#111";
            ctx.font = canvasFont(b.id >= 10 ? 6 : 7, 700);
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(String(b.id), b.x, b.y + 0.5);
            ctx.textAlign = "left";
            ctx.textBaseline = "alphabetic";
        }
    }

    function drawCue(angle: number, draw: number): void {
        const c = balls[0];
        const back = BALL_R + 6 + draw * 50;
        const ux = Math.cos(angle), uy = Math.sin(angle);
        const x1 = c.x - ux * back, y1 = c.y - uy * back;
        const x2 = c.x - ux * (back + 260), y2 = c.y - uy * (back + 260);
        ctx.lineCap = "round";
        ctx.strokeStyle = "#e7d3b0";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.strokeStyle = "#3b2414";
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(c.x - ux * (back + 170), c.y - uy * (back + 170));
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.strokeStyle = "#60a5fa";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 - ux * 4, y1 - uy * 4);
        ctx.stroke();
    }

    /** Dotted line to the first ball the cue would hit, a ghost ball there, and where the object ball heads. */
    function drawAimGuide(): void {
        const len = Math.hypot(pull.x, pull.y);
        if (len < MIN_PULL) return;
        const c = balls[0];
        const ux = -pull.x / len, uy = -pull.y / len;
        let hitT = Infinity, hitBall: Ball | null = null;
        for (const b of balls) {
            if (b.sunk || b.id === 0) continue;
            const fx = b.x - c.x, fy = b.y - c.y;
            const proj = fx * ux + fy * uy;
            if (proj <= 0) continue;
            const perp2 = fx * fx + fy * fy - proj * proj;
            const r2 = 4 * BALL_R * BALL_R;
            if (perp2 > r2) continue;
            const t = proj - Math.sqrt(r2 - perp2);
            if (t < hitT) { hitT = t; hitBall = b; }
        }
        // Cushion distance along the ray
        const tx = ux > 0 ? (R - BALL_R - c.x) / ux : ux < 0 ? (L + BALL_R - c.x) / ux : Infinity;
        const ty = uy > 0 ? (B - BALL_R - c.y) / uy : uy < 0 ? (T + BALL_R - c.y) / uy : Infinity;
        const wallT = Math.min(tx, ty);
        const t = Math.min(hitT, wallT);
        const gx = c.x + ux * t, gy = c.y + uy * t;
        ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
        ctx.setLineDash([3, 6]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(gx, gy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(gx, gy, BALL_R, 0, Math.PI * 2);
        ctx.stroke();
        if (hitBall && hitT <= wallT) {
            const nx = hitBall.x - gx, ny = hitBall.y - gy;
            const nl = Math.hypot(nx, ny) || 1;
            ctx.strokeStyle = "rgba(253, 230, 138, 0.8)";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(hitBall.x, hitBall.y);
            ctx.lineTo(hitBall.x + (nx / nl) * 60, hitBall.y + (ny / nl) * 60);
            ctx.stroke();
        }
        // Power bar
        const power = Math.min(len, MAX_PULL) / MAX_PULL;
        ctx.fillStyle = "rgba(10, 8, 23, 0.6)";
        ctx.fillRect(MID_X - 80, B + 16, 160, 10);
        ctx.fillStyle = power > 0.8 ? CANVAS_COLORS.danger : power > 0.5 ? CANVAS_COLORS.warning : CANVAS_COLORS.success;
        ctx.fillRect(MID_X - 80, B + 16, 160 * power, 10);
    }

    /** Each side's remaining group shown along the top rail. */
    function drawGroupTray(): void {
        ctx.font = canvasFont(12, 700);
        for (let p = 0; p < 2; p++) {
            const g = groups[p];
            const x0 = p === 0 ? L : MID_X + 40;
            ctx.fillStyle = turn === p && playing ? CANVAS_COLORS.warning : "rgba(242, 240, 251, 0.75)";
            ctx.fillText(`${name(p)}${g ? `: ${g}` : ""}`, x0, 18);
            if (!g) continue;
            const ids = balls.filter((b) => !b.sunk && groupOf(b.id) === g).map((b) => b.id);
            ids.forEach((id, i) => {
                ctx.fillStyle = ballColor(id);
                ctx.beginPath();
                ctx.arc(x0 + 6 + i * 15, 30, 5.5, 0, Math.PI * 2);
                ctx.fill();
                if (id >= 9) {
                    ctx.fillStyle = "#f8fafc";
                    ctx.fillRect(x0 + 2 + i * 15, 27, 8, 2);
                }
            });
            if (!ids.length) {
                ctx.fillStyle = "#111";
                ctx.beginPath();
                ctx.arc(x0 + 6, 30, 5.5, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }

    // --- Input --------------------------------------------------------------

    function toLogical(event: PointerEvent): { x: number; y: number } {
        const rect = canvas.getBoundingClientRect();
        return { x: ((event.clientX - rect.left) / rect.width) * CANVAS_W, y: ((event.clientY - rect.top) / rect.height) * CANVAS_H };
    }

    canvas.addEventListener("pointerdown", (e) => {
        if (!canPlay()) return;
        canvas.setPointerCapture(e.pointerId);
        const p = toLogical(e);
        const c = balls[0];
        if (ballInHand && Math.hypot(p.x - c.x, p.y - c.y) < BALL_R + 14) {
            placing = true;
            aimStart = p;
            return;
        }
        aimStart = p;
        pull = { x: 0, y: 0 };
    });
    canvas.addEventListener("pointermove", (e) => {
        if (!aimStart) return;
        const p = toLogical(e);
        if (placing) {
            if (placeable(balls, p.x, p.y)) {
                balls[0].x = p.x;
                balls[0].y = p.y;
            }
            render();
            return;
        }
        pull = { x: p.x - aimStart.x, y: p.y - aimStart.y };
    });
    canvas.addEventListener("pointerup", () => {
        if (aimStart && !placing && canPlay()) {
            const len = Math.hypot(pull.x, pull.y);
            if (len >= MIN_PULL) shoot(Math.atan2(-pull.y, -pull.x), (Math.min(len, MAX_PULL) / MAX_PULL) * MAX_POWER);
        }
        aimStart = null;
        placing = false;
        pull = { x: 0, y: 0 };
    });
    canvas.addEventListener("pointercancel", () => { aimStart = null; placing = false; });

    actionBtn.addEventListener("click", () => (match ? void match.rematch() : newGame()));
    modeBotBtn.addEventListener("click", () => { mode = "bot"; showIntro(); });
    mode2pBtn.addEventListener("click", () => { mode = "2p"; showIntro(); });

    const room = takeOnlineRoom("pool");
    const saved = room ? null : loadGame<Saved>(SAVE_ID);
    highlightDifficulty(difficulty);
    if (room) startOnline(room);
    else if (saved && saved.balls?.length === 16) {
        mode = saved.mode;
        difficulty = saved.difficulty;
        highlightDifficulty(difficulty);
        showIntro();
        newGame();
        balls = saved.balls;
        turn = saved.turn;
        groups = saved.groups;
        isBreak = saved.isBreak;
        ballInHand = saved.ballInHand;
        updateStatus();
        persist();
    } else showIntro();

    return () => {
        match?.quit();
        playing = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        destroyCanvas();
    };
}
