import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { sphereGradient, texture } from "../../shared/realism";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { takeOnlineRoom } from "../../shared/online";
import { OnlineMatch } from "../../shared/online-match";

// Top-down 18-hole golf. Each hole runs left to right: tee, fairway (with
// doglegs), rough, bunkers, ponds, trees, and a sloped green. Pick a club,
// aim (click the course or use ←/→), then swing with a 3-click meter:
// start, set power, then stop on the line for accuracy (miss it and the
// ball slices or hooks). Wind pushes the ball in flight; each surface
// bounces and rolls differently. The round saves after every stroke.
// Distances are in yards, time in seconds.

const CANVAS_W = 800;
const CANVAS_H = 500;
const DT = 1 / 60;
const STEP_MS = 1000 / 60;
const G = 10.7; // yd/s²
const WIND_ACCEL = 0.15; // yd/s² per mph
const SPIN_ACCEL = 4; // yd/s² sideways at a full slice/hook
const TREE_HEIGHT = 11;
const CUP_R = 0.6;
const MAX_STROKES = 10;
const ROUND_HOLES = 18;
const PARS = [4, 4, 3, 5, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5, 4];
const HIGH_SCORE_KEY = "fairway:best-vs-par";
const SAVE_ID = "fairway";

export type Surface = "tee" | "fairway" | "rough" | "green" | "fringe" | "sand" | "water" | "oob";

export interface Club { name: string; short: string; carry: number; loft: number; wood?: boolean }
export const CLUBS: Club[] = [
    { name: "Driver", short: "Dr", carry: 250, loft: 12, wood: true },
    { name: "3 Wood", short: "3W", carry: 220, loft: 14, wood: true },
    { name: "5 Iron", short: "5i", carry: 185, loft: 18 },
    { name: "7 Iron", short: "7i", carry: 160, loft: 24 },
    { name: "9 Iron", short: "9i", carry: 135, loft: 30 },
    { name: "Pitching Wedge", short: "PW", carry: 110, loft: 36 },
    { name: "Sand Wedge", short: "SW", carry: 80, loft: 45 },
    { name: "Putter", short: "Pt", carry: 35, loft: 0 },
];
const PUTTER = CLUBS.length - 1;

// How each surface treats the ball: bounce (vertical kept), skid
// (horizontal kept on landing), roll friction (yd/s²), and how much it
// shortens your next shot from there.
const BOUNCE: Record<Surface, number> = { tee: 0.3, fairway: 0.32, rough: 0.15, green: 0.22, fringe: 0.25, sand: 0.04, water: 0, oob: 0 };
const SKID: Record<Surface, number> = { tee: 0.62, fairway: 0.62, rough: 0.38, green: 0.5, fringe: 0.5, sand: 0.12, water: 0, oob: 0 };
const ROLL_FRICTION: Record<Surface, number> = { tee: 2.4, fairway: 2.4, rough: 6, green: 1.6, fringe: 2.2, sand: 11, water: 0, oob: 0 };
const LIE_DISTANCE: Record<Surface, number> = { tee: 1, fairway: 1, rough: 0.85, green: 1, fringe: 0.95, sand: 0.55, water: 1, oob: 1 };

/** Full-swing carry from a lie. Woods snag in the rough; irons cut through it. */
export function carryFrom(club: Club, lie: Surface): number {
    if (lie === "rough") return club.carry * (club.wood ? 0.72 : 0.93);
    if (lie === "sand" && club.short === "SW") return club.carry * 0.85;
    return club.carry * LIE_DISTANCE[lie];
}

/** How much a mishit is magnified by the lie (irons stay steadier in the rough). */
function missFrom(club: Club, lie: Surface): number {
    if (lie === "rough") return club.wood ? 1.9 : 1.15;
    if (lie === "sand") return 1.8;
    return 1;
}

// The cup catches balls that pass close enough and slowly enough; balls
// trickling near the edge get pulled in a little.
const CUP_CATCH = CUP_R + 0.2;
const CUP_MAX_SPEED = 5.5;
const CUP_PULL_R = 1.1;
const CUP_PULL = 2; // yd/s² toward the cup

interface Ellipse { x: number; y: number; rx: number; ry: number; rot: number }
interface Tree { x: number; y: number; r: number }

export interface Hole {
    par: number;
    width: number; // world size in yards
    height: number;
    tee: { x: number; y: number };
    pin: { x: number; y: number };
    path: { x: number; y: number }[]; // fairway centerline, every ~4 yd
    fairwayHalf: number;
    fairwayFrom: number; // index along path where the fairway starts
    green: Ellipse;
    slope: { x: number; y: number }; // green slope (yd/s² pull on a rolling ball)
    bunkers: Ellipse[];
    water: Ellipse[];
    trees: Tree[];
    yards: number;
}

function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function inEllipse(e: Ellipse, x: number, y: number, pad = 0): boolean {
    const c = Math.cos(-e.rot), s = Math.sin(-e.rot);
    const dx = x - e.x, dy = y - e.y;
    const lx = dx * c - dy * s, ly = dx * s + dy * c;
    const rx = e.rx + pad, ry = e.ry + pad;
    return (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) <= 1;
}

function distToPath(path: { x: number; y: number }[], x: number, y: number, from = 0): { d: number; i: number } {
    let best = Infinity, bi = 0;
    for (let i = Math.max(1, from); i < path.length; i++) {
        const a = path[i - 1], b = path[i];
        const dx = b.x - a.x, dy = b.y - a.y;
        const len2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2));
        const d = Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t));
        if (d < best) { best = d; bi = i; }
    }
    return { d: best, i: bi };
}

/** Builds hole `n` (0-based) of the course; the same every time. */
export function makeHole(n: number): Hole {
    const rand = seeded(9173 + n * 7919);
    const par = PARS[n % PARS.length];
    const yards = Math.round(par === 3 ? 140 + rand() * 50 : par === 4 ? 340 + rand() * 100 : 480 + rand() * 70);
    const height = 200;
    const width = yards + 90;
    const tee = { x: 35, y: 100 + (rand() - 0.5) * 40 };
    const pin = { x: 35 + yards, y: 100 + (rand() - 0.5) * 70 };
    // Centerline: tee -> one or two dogleg points -> pin, smoothed.
    const ctrl: [number, number][] = [[tee.x, tee.y]];
    const bends = par === 3 ? 0 : par === 4 ? 1 : 2;
    for (let i = 1; i <= bends; i++) {
        const f = i / (bends + 1);
        ctrl.push([tee.x + (pin.x - tee.x) * f, 40 + rand() * 120]);
    }
    ctrl.push([pin.x, pin.y]);
    const path: { x: number; y: number }[] = [];
    for (let s = 0; s < ctrl.length - 1; s++) {
        const p0 = ctrl[Math.max(0, s - 1)], p1 = ctrl[s], p2 = ctrl[s + 1], p3 = ctrl[Math.min(ctrl.length - 1, s + 2)];
        const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
        const steps = Math.max(2, Math.ceil(segLen / 4));
        for (let k = 0; k < steps; k++) {
            const t = k / steps, t2 = t * t, t3 = t2 * t;
            path.push({
                x: 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
                y: 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
            });
        }
    }
    path.push({ x: pin.x, y: pin.y });
    const fairwayHalf = par === 3 ? 12 : 16 + rand() * 6;
    // Par 3s are all carry: fairway only in front of the green.
    let fairwayFrom = 6;
    if (par === 3) fairwayFrom = path.findIndex((p) => p.x > pin.x - 35);
    const green: Ellipse = { x: pin.x + (rand() - 0.5) * 6, y: pin.y + (rand() - 0.5) * 6, rx: 13 + rand() * 4, ry: 10 + rand() * 3, rot: (rand() - 0.5) * 1.2 };
    const slopeAng = rand() * Math.PI * 2, slopeMag = 0.15 + rand() * 0.45;
    const slope = { x: Math.cos(slopeAng) * slopeMag, y: Math.sin(slopeAng) * slopeMag };

    const pointAt = (dist: number): { x: number; y: number; nx: number; ny: number } => {
        let acc = 0;
        for (let i = 1; i < path.length; i++) {
            const seg = Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
            if (acc + seg >= dist) {
                const dx = (path[i].x - path[i - 1].x) / (seg || 1), dy = (path[i].y - path[i - 1].y) / (seg || 1);
                return { x: path[i].x, y: path[i].y, nx: -dy, ny: dx };
            }
            acc += seg;
        }
        const l = path[path.length - 1];
        return { x: l.x, y: l.y, nx: 0, ny: 1 };
    };

    // Bunkers: guarding the green, plus fairway bunkers at driving distance.
    const bunkers: Ellipse[] = [];
    const greenBunkers = 1 + Math.floor(rand() * 2.5);
    for (let i = 0; i < greenBunkers; i++) {
        const a = (rand() < 0.5 ? -1 : 1) * (Math.PI / 2 + (rand() - 0.5) * 1.6) + Math.PI;
        const d = Math.max(green.rx, green.ry) + 6 + rand() * 4;
        bunkers.push({ x: green.x + Math.cos(a) * d, y: green.y + Math.sin(a) * d, rx: 5 + rand() * 4, ry: 3.5 + rand() * 2.5, rot: rand() * Math.PI });
    }
    if (par >= 4) {
        const count = 1 + Math.floor(rand() * 2);
        for (let i = 0; i < count; i++) {
            const p = pointAt(225 + rand() * 45);
            const side = rand() < 0.5 ? -1 : 1;
            const off = fairwayHalf - 2 + rand() * 6;
            bunkers.push({ x: p.x + p.nx * off * side, y: p.y + p.ny * off * side, rx: 7 + rand() * 6, ry: 4 + rand() * 3, rot: Math.atan2(p.ny, p.nx) + Math.PI / 2 });
        }
    }

    // Water on about half the holes: a pond to carry, or one along the side.
    const water: Ellipse[] = [];
    if (rand() < 0.55) {
        const crossing = par === 3 || rand() < 0.4;
        const dist = par === 3 ? yards * (0.35 + rand() * 0.25) : yards * (0.3 + rand() * 0.35);
        const p = pointAt(dist);
        if (crossing) {
            water.push({ x: p.x, y: p.y, rx: 10 + rand() * 8, ry: 26 + rand() * 14, rot: Math.atan2(p.ny, p.nx) + Math.PI / 2 });
        } else {
            const side = rand() < 0.5 ? -1 : 1;
            const off = fairwayHalf + 12 + rand() * 6;
            water.push({ x: p.x + p.nx * off * side, y: p.y + p.ny * off * side, rx: 30 + rand() * 25, ry: 10 + rand() * 6, rot: Math.atan2(p.ny, p.nx) + Math.PI / 2 });
        }
    }

    // Trees line the rough, never on the fairway, green, tee or water.
    const trees: Tree[] = [];
    const treeCount = Math.round(yards / 7);
    for (let i = 0; i < treeCount * 3 && trees.length < treeCount; i++) {
        const x = 15 + rand() * (width - 30), y = 6 + rand() * (height - 12);
        const r = 3 + rand() * 3.5;
        if (distToPath(path, x, y).d < fairwayHalf + r + 8) continue;
        if (Math.hypot(x - tee.x, y - tee.y) < 18 || inEllipse(green, x, y, r + 8)) continue;
        if (water.some((w) => inEllipse(w, x, y, r + 2)) || bunkers.some((b) => inEllipse(b, x, y, r + 2))) continue;
        trees.push({ x, y, r });
    }
    return { par, width, height, tee, pin, path, fairwayHalf, fairwayFrom: Math.max(0, fairwayFrom), green, slope, bunkers, water, trees, yards };
}

export function surfaceAt(h: Hole, x: number, y: number): Surface {
    if (x < 0 || y < 0 || x > h.width || y > h.height) return "oob";
    if (inEllipse(h.green, x, y)) return "green";
    if (h.water.some((w) => inEllipse(w, x, y))) return "water";
    if (h.bunkers.some((b) => inEllipse(b, x, y))) return "sand";
    if (inEllipse(h.green, x, y, 2.5)) return "fringe";
    if (Math.abs(x - h.tee.x) < 6 && Math.abs(y - h.tee.y) < 4) return "tee";
    if (distToPath(h.path, x, y, h.fairwayFrom).d < h.fairwayHalf) return "fairway";
    return "rough";
}

export interface Ball { x: number; y: number; z: number; vx: number; vy: number; vz: number; spin: number; rolling: boolean }

export type BallEvent = "holed" | "water" | "oob" | "stopped" | null;

/** One physics step. `wind` is in mph as a vector. */
export function stepBall(b: Ball, h: Hole, wind: { x: number; y: number }): BallEvent {
    if (!b.rolling) {
        b.vx += wind.x * WIND_ACCEL * DT;
        b.vy += wind.y * WIND_ACCEL * DT;
        // Sidespin curves the ball perpendicular to its travel.
        const sp = Math.hypot(b.vx, b.vy) || 1;
        b.vx += (-b.vy / sp) * b.spin * SPIN_ACCEL * DT;
        b.vy += (b.vx / sp) * b.spin * SPIN_ACCEL * DT;
        b.vz -= G * DT;
        b.x += b.vx * DT;
        b.y += b.vy * DT;
        b.z += b.vz * DT;
        // Trees stop low balls.
        if (b.z < TREE_HEIGHT) {
            for (const t of h.trees) {
                const dx = b.x - t.x, dy = b.y - t.y;
                const d = Math.hypot(dx, dy);
                if (d < t.r) {
                    const nx = dx / (d || 1), ny = dy / (d || 1);
                    const dot = b.vx * nx + b.vy * ny;
                    b.vx = (b.vx - 2 * dot * nx) * 0.25;
                    b.vy = (b.vy - 2 * dot * ny) * 0.25;
                    b.vz = Math.min(b.vz, 0);
                    b.x = t.x + nx * (t.r + 0.1);
                    b.y = t.y + ny * (t.r + 0.1);
                    b.spin = 0;
                }
            }
        }
        if (b.z <= 0) {
            b.z = 0;
            const s = surfaceAt(h, b.x, b.y);
            if (s === "water" || s === "oob") return s;
            if (Math.hypot(b.x - h.pin.x, b.y - h.pin.y) < CUP_CATCH && Math.hypot(b.vx, b.vy) < 12) return "holed";
            b.vz = -b.vz * BOUNCE[s];
            b.vx *= SKID[s];
            b.vy *= SKID[s];
            b.spin *= 0.3;
            if (b.vz < 1.5) {
                b.vz = 0;
                b.rolling = true;
            }
        }
        return null;
    }
    // Rolling
    const s = surfaceAt(h, b.x, b.y);
    if (s === "water" || s === "oob") return s;
    if (s === "green") {
        b.vx += h.slope.x * DT;
        b.vy += h.slope.y * DT;
    }
    {
        const dx = h.pin.x - b.x, dy = h.pin.y - b.y, d = Math.hypot(dx, dy);
        if (d < CUP_PULL_R && d > 0.01 && Math.hypot(b.vx, b.vy) < CUP_MAX_SPEED) {
            b.vx += (dx / d) * CUP_PULL * DT;
            b.vy += (dy / d) * CUP_PULL * DT;
        }
    }
    const sp = Math.hypot(b.vx, b.vy);
    const dec = ROLL_FRICTION[s] * DT;
    if (sp <= dec || sp < 0.15) {
        b.vx = b.vy = 0;
        return Math.hypot(b.x - h.pin.x, b.y - h.pin.y) < CUP_CATCH ? "holed" : "stopped";
    }
    b.vx *= (sp - dec) / sp;
    b.vy *= (sp - dec) / sp;
    const px = b.x, py = b.y;
    b.x += b.vx * DT;
    b.y += b.vy * DT;
    // Drop in if it passes over the cup slowly enough.
    const t = Math.max(0, Math.min(1, ((h.pin.x - px) * (b.x - px) + (h.pin.y - py) * (b.y - py)) / (((b.x - px) ** 2 + (b.y - py) ** 2) || 1)));
    const cx = px + (b.x - px) * t, cy = py + (b.y - py) * t;
    if (Math.hypot(cx - h.pin.x, cy - h.pin.y) < CUP_CATCH && sp < CUP_MAX_SPEED) return "holed";
    for (const tr of h.trees) {
        const dx = b.x - tr.x, dy = b.y - tr.y;
        const d = Math.hypot(dx, dy);
        if (d < tr.r) {
            b.vx = (dx / d) * sp * 0.2;
            b.vy = (dy / d) * sp * 0.2;
        }
    }
    return null;
}

/**
 * Launch a shot: club, aim (radians), power 0..1.1, accuracy -1..1, from a
 * lie. `frac` (0..1) is the chosen distance as a share of the club's full
 * shot: a 100% swing then sends it that far.
 */
export function launch(club: Club, aim: number, power: number, accuracy: number, lie: Surface, frac = 1): Pick<Ball, "vx" | "vy" | "vz" | "spin" | "rolling"> {
    if (club.loft === 0) {
        // Putter: rolls along the ground; distance ~ v² / (2·friction).
        const v = Math.sqrt(2 * ROLL_FRICTION.green * club.carry * power * frac);
        const a = aim + accuracy * 0.03;
        return { vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 0, spin: 0, rolling: true };
    }
    const carry = carryFrom(club, lie) * power * frac;
    const th = (club.loft * Math.PI) / 180;
    const v = Math.sqrt((G * carry) / Math.sin(2 * th));
    const missMul = missFrom(club, lie);
    const a = aim + accuracy * 0.05 * missMul;
    return { vx: Math.cos(a) * v * Math.cos(th), vy: Math.sin(a) * v * Math.cos(th), vz: v * Math.sin(th), spin: accuracy * missMul, rolling: false };
}

interface Pt2 { x: number; y: number }
interface Saved {
    hole: number;
    strokes: number[];
    ball: Pt2;
    last: Pt2;
    wind: Pt2;
    // 2-player games (older saves are 1-player and lack these)
    cards?: number[][];
    balls?: Pt2[];
    lasts?: Pt2[];
    done?: boolean[];
    cur?: number;
}

// Online with a friend (played as the 2-player game): a swing, and the round after it.
interface OnlineShot { x: number; y: number; c: number; a: number; d: number; p: number; k: number }
interface OnlineRound { h: number; c: number[][]; b: Pt2[]; l: Pt2[]; d: boolean[]; t: number; w: Pt2 }

const PLAYER_COLORS = ["#ffffff", "#fde047"];

const TEMPLATE = `
<div class="page-shell">
    <h1>Fairway</h1>
    <p id="hint">Click the course to aim (where you click sets the distance too) · ←/→ aim · Q/E shorter/longer · ↑/↓ club · Space / Swing: start, set power, stop on the line</p>
    <p id="status">Hole 1</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">18 holes, par 72.</p>
                <p id="highScore" class="high-score">Best: --</p>
                <div class="popup-buttons mode-row">
                    <button id="mode1Btn" class="mode-btn">1 Player</button>
                    <button id="mode2Btn" class="mode-btn">2 Players</button>
                </div>
                <button id="actionBtn" class="btn-danger">Tee Off</button>
            </div>
        </div>
    </div>
    <div class="golf-controls">
        <button id="clubPrev" aria-label="Previous club">◀</button>
        <span id="clubName" class="club-name">Driver</span>
        <button id="clubNext" aria-label="Next club">▶</button>
        <button id="swingBtn" class="btn-danger swing-btn">Swing</button>
    </div>
    <div class="scorecard-wrap"><table class="scorecard" id="scorecard"></table></div>
</div>
`;

type Phase = "aim" | "power" | "accuracy" | "flight" | "between" | "done";

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render());
    const statusEl = $<HTMLParagraphElement>(shadow, "#status");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const clubNameEl = $<HTMLSpanElement>(shadow, "#clubName");
    const swingBtn = $<HTMLButtonElement>(shadow, "#swingBtn");
    const scorecardEl = $<HTMLTableElement>(shadow, "#scorecard");

    let holeIndex = 0;
    let hole = makeHole(0);
    // One scorecard per player; `strokes` is the current player's card.
    let cards: number[][] = [[]];
    let strokes: number[] = cards[0];
    let cur = 0;
    let balls: Pt2[] = []; // each player's ball (where it lies) this hole
    let lasts: Pt2[] = []; // where each player last played from
    let done: boolean[] = []; // holed out (or picked up) this hole
    let mode: "1p" | "2p" = "1p";
    const twoPlayer = (): boolean => cards.length > 1;
    let match: OnlineMatch<OnlineShot, OnlineRound> | null = null;
    let luck: () => number = Math.random;
    const pname = (i: number): string => (match ? match.nameOf(i) : `Player ${i + 1}`);
    /** You can line up and swing now (online, only on your turn). */
    const yourGo = (): boolean => !match || match.yours(cur);
    let ball: Ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, rolling: false };
    let last = { x: 0, y: 0 }; // where the current shot was played from
    let wind = { x: 0, y: 0 };
    let aim = 0;
    let aimDist = 0; // yards the shot is aimed to go with a 100% swing (≤ the club's max)
    let club = 0;
    let phase: Phase = "done";
    let meter = 0;
    let meterDir = 1;
    let power = 0;
    let playing = false;
    let banner: { text: string; t: number } | null = null;
    let cam = { x: 0, y: 0, zoom: 2.4 };
    let flightZoom = 2.2;
    let trail: { x: number; y: number; z: number }[] = [];
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    let betweenTimer: ReturnType<typeof setTimeout> | null = null;

    const lie = (): Surface => surfaceAt(hole, ball.x, ball.y);
    const distToPin = (): number => Math.hypot(hole.pin.x - ball.x, hole.pin.y - ball.y);
    const parTotal = (n: number): number => PARS.slice(0, n).reduce((a, b) => a + b, 0);
    const vsPar = (): number => strokes.reduce((a, b) => a + b, 0) - parTotal(strokes.length);
    // Score vs par over the holes already finished.
    const vsParDone = (): number => strokes.slice(0, holeIndex).reduce((a, b) => a + b, 0) - parTotal(holeIndex);
    const fmtVs = (n: number): string => (n === 0 ? "E" : n > 0 ? `+${n}` : String(n));

    function showBest(): void {
        const best = getHighScore(HIGH_SCORE_KEY);
        highScoreEl.textContent = best === null ? "Best round: --" : `Best round: ${fmtVs(best)}`;
        highScoreEl.classList.remove("is-new-record");
    }

    function newWind(): void {
        const mph = Math.round(luck() * 15);
        const a = luck() * Math.PI * 2;
        wind = { x: Math.cos(a) * mph, y: Math.sin(a) * mph };
    }

    /** Smallest club that reaches the target from this lie (putter on the green). */
    function suggestClub(): number {
        const s = lie();
        const d = distToPin();
        if (s === "green" || (s === "fringe" && d < 25)) return PUTTER;
        for (let i = PUTTER - 1; i >= 0; i--) {
            if (carryFrom(CLUBS[i], s) >= d * 0.92) return i;
        }
        return s === "tee" ? 0 : 1; // driver only off the tee
    }

    /** The club's full-swing distance from this lie. */
    function maxReach(): number {
        return club === PUTTER ? CLUBS[PUTTER].carry : carryFrom(CLUBS[club], lie());
    }

    /** Default shot length: the pin if it's in range (putts get a little past), else the full club. */
    function defaultDist(): number {
        const reach = maxReach();
        const d = distToPin();
        if (club === PUTTER) return Math.min(reach, d * 1.08 + 0.4);
        return d <= reach * 1.05 ? Math.min(reach, d) : reach;
    }

    function setAimDist(d: number): void {
        aimDist = Math.max(Math.min(3, maxReach()), Math.min(maxReach(), d));
    }

    /** Aim along the fairway: the centerline point about one club's carry ahead (or the pin if closer). */
    function autoAim(): void {
        const reach = club === PUTTER ? Infinity : maxReach();
        setAimDist(defaultDist());
        if (distToPin() <= reach * 1.05) {
            aim = Math.atan2(hole.pin.y - ball.y, hole.pin.x - ball.x);
            return;
        }
        const { i } = distToPath(hole.path, ball.x, ball.y);
        let target = hole.path[hole.path.length - 1];
        for (let k = i; k < hole.path.length; k++) {
            if (Math.hypot(hole.path[k].x - ball.x, hole.path[k].y - ball.y) >= reach) {
                target = hole.path[k];
                break;
            }
        }
        aim = Math.atan2(target.y - ball.y, target.x - ball.x);
    }

    function setClub(i: number): void {
        club = Math.max(0, Math.min(PUTTER, i));
        if (club === 0 && lie() !== "tee") club = 1; // no driver off the deck
        setAimDist(defaultDist());
        updateClubLabel();
    }

    function updateClubLabel(): void {
        clubNameEl.textContent = `${CLUBS[club].name} · ${Math.round(aimDist)} of ${Math.round(maxReach())} yd`;
    }

    function prepareShot(): void {
        phase = "aim";
        meter = 0;
        power = 0;
        setClub(suggestClub());
        autoAim();
        updateStatus();
    }

    function updateStatus(): void {
        const s = strokes[holeIndex] ?? 0;
        match?.status(cur);
        statusEl.textContent = `${twoPlayer() ? `${pname(cur)} · ` : ""}Hole ${holeIndex + 1} · Par ${hole.par} · ${hole.yards} yd · Stroke ${s + 1} · ${Math.round(distToPin())} yd to pin · Round ${fmtVs(vsParDone())}`;
        renderScorecard();
    }

    function renderScorecard(): void {
        const cells = (fn: (i: number) => string): string => PARS.map((_, i) => `<td class="${i === holeIndex && playing ? "cur" : ""}">${fn(i)}</td>`).join("");
        const rows = cards.map((card, pi) => {
            const tot = card.reduce((a, b) => a + b, 0);
            const label = twoPlayer() ? `<span style="color:${PLAYER_COLORS[pi] === "#ffffff" ? "inherit" : PLAYER_COLORS[pi]}">${match ? (match.you === pi ? "You" : "Them") : `P${pi + 1}`}</span>` : "You";
            return `<tr><th>${label}</th>${cells((i) => {
                const v = card[i];
                if (v === undefined) return "";
                const d = v - PARS[i];
                return `<span class="${d < 0 ? "under" : d > 0 ? "over" : ""}">${v}</span>`;
            })}<th>${tot || ""}</th></tr>`;
        }).join("");
        scorecardEl.innerHTML = `
            <tr><th>Hole</th>${cells((i) => String(i + 1))}<th>Tot</th></tr>
            <tr><th>Par</th>${cells((i) => String(PARS[i]))}<th>72</th></tr>
            ${rows}`;
    }

    function persist(): void {
        if (!playing) return;
        balls[cur] = { x: ball.x, y: ball.y };
        lasts[cur] = { ...last };
        if (match) {
            // Only once the next player is lined up, so it's clear whose turn it is.
            if (phase === "aim") match.settled(roundNow(), cur);
            return;
        }
        saveGame<Saved>(SAVE_ID, { hole: holeIndex, strokes: cards[0], ball: { x: ball.x, y: ball.y }, last, wind, cards, balls, lasts, done, cur });
    }

    function startHole(i: number, fromSave?: Saved): void {
        holeIndex = i;
        hole = makeHole(i);
        const tee = { x: hole.tee.x, y: hole.tee.y };
        if (fromSave) {
            balls = fromSave.balls ?? [fromSave.ball];
            lasts = fromSave.lasts ?? [fromSave.last];
            done = fromSave.done ?? balls.map(() => false);
            cur = fromSave.cur ?? 0;
            wind = fromSave.wind;
        } else {
            balls = cards.map(() => ({ ...tee }));
            lasts = cards.map(() => ({ ...tee }));
            done = cards.map(() => false);
            cur = 0;
            for (const c of cards) c[i] = 0;
            newWind();
        }
        loadPlayer(cur);
        trail = [];
        cam = { x: ball.x + 60, y: ball.y, zoom: 2.4 };
        banner = { text: `Hole ${i + 1} · Par ${hole.par} · ${hole.yards} yd${twoPlayer() ? ` · ${pname(cur)}` : ""}`, t: 0 };
        prepareShot();
        persist();
    }

    /** Makes player `p` the one at the ball. */
    function loadPlayer(p: number): void {
        cur = p;
        strokes = cards[p];
        ball = { x: balls[p].x, y: balls[p].y, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, rolling: false };
        last = { ...lasts[p] };
    }

    /** Golf order: whoever is furthest from the pin plays next (ties: fewer strokes, then Player 1). */
    function nextTurn(): void {
        balls[cur] = { x: ball.x, y: ball.y };
        lasts[cur] = { ...last };
        let next = -1, bestD = -1;
        for (let pi = 0; pi < cards.length; pi++) {
            if (done[pi]) continue;
            const d = Math.hypot(balls[pi].x - hole.pin.x, balls[pi].y - hole.pin.y);
            if (next < 0 || d > bestD + 0.01 || (Math.abs(d - bestD) <= 0.01 && cards[pi][holeIndex] < cards[next][holeIndex])) {
                next = pi;
                bestD = d;
            }
        }
        if (next < 0) return;
        if (next === cur) {
            prepareShot();
            persist();
            return;
        }
        phase = "between";
        persist();
        betweenTimer = setTimeout(() => {
            betweenTimer = null;
            loadPlayer(next);
            trail = [];
            banner = { text: `${pname(next)} to play`, t: 0 };
            prepareShot();
            persist();
        }, 1100);
    }

    /** The current player is finished with this hole. */
    function playerDone(text: string): void {
        if (!twoPlayer()) return finishHole(text);
        done[cur] = true;
        balls[cur] = { x: hole.pin.x, y: hole.pin.y };
        if (done.every(Boolean)) return finishHole(`${pname(cur)}: ${text}`);
        banner = { text: `${pname(cur)}: ${text}`, t: 0 };
        updateStatus();
        nextTurn();
    }

    function newRound(): void {
        stop();
        clearGame(SAVE_ID);
        cards = mode === "2p" ? [[], []] : [[]];
        strokes = cards[0];
        playing = true;
        popupEl.classList.add("hidden");
        startHole(0);
        run();
    }

    function run(): void {
        lastTime = 0;
        accumulator = 0;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(frame);
    }

    function stop(): void {
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
        if (betweenTimer) clearTimeout(betweenTimer);
        betweenTimer = null;
    }

    // --- Online with a friend ---

    const flat = (p: Pt2): Pt2 => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 });
    const roundNow = (): OnlineRound => ({ h: holeIndex, c: cards.map((c) => [...c]), b: balls.map(flat), l: lasts.map(flat), d: [...done], t: cur, w: wind });

    function showOnlineEnd(): void {
        playing = false;
        phase = "done";
        const [a, b] = cards.map((c) => c.reduce((x, y) => x + y, 0));
        const winner = a < b ? 0 : 1;
        popupMessageEl.textContent = a === b ? `All square at ${a} strokes!` : `${match!.wins(winner)} ${Math.min(a, b)} strokes to ${Math.max(a, b)}`;
        highScoreEl.textContent = "";
        actionBtn.textContent = "Rematch";
        popupEl.classList.remove("hidden");
        renderScorecard();
        if (a !== b && match!.you !== winner) playFail();
        else playSuccess();
    }

    function startOnline(id: string): void {
        match = new OnlineMatch<OnlineShot, OnlineRound>(shadow, id, "fairway", {
            start: (rand) => {
                luck = rand;
                mode = "2p";
                newRound();
            },
            shot: (shot) => {
                ball = { ...ball, x: shot.x, y: shot.y };
                club = shot.c;
                aim = shot.a;
                aimDist = shot.d;
                hit(shot.p, shot.k, true);
            },
            state: (r, over) => {
                if (betweenTimer) clearTimeout(betweenTimer);
                betweenTimer = null;
                const moved = r.h !== holeIndex, turned = r.t !== cur;
                holeIndex = r.h;
                hole = makeHole(r.h);
                cards = r.c.map((c) => [...c]);
                balls = r.b;
                lasts = r.l;
                done = r.d;
                wind = r.w;
                loadPlayer(r.t);
                if (over) return showOnlineEnd();
                popupEl.classList.add("hidden");
                playing = true;
                trail = [];
                if (moved) cam = { x: ball.x + 60, y: ball.y, zoom: 2.4 };
                if (moved || turned) banner = { text: `${moved ? `Hole ${r.h + 1} · Par ${hole.par} · ` : ""}${cur === match!.you ? "Your shot" : `${pname(cur)} to play`}`, t: 0 };
                prepareShot();
                run();
            },
            changed: () => { if (playing) updateStatus(); },
            stopped: (text) => {
                if (betweenTimer) clearTimeout(betweenTimer);
                betweenTimer = null;
                playing = false;
                phase = "done";
                popupMessageEl.textContent = text;
                highScoreEl.textContent = "";
                actionBtn.textContent = "Rematch";
                popupEl.classList.remove("hidden");
            },
            left: () => {
                match = null;
                luck = Math.random;
                stop();
                playing = false;
                phase = "done";
                cards = [[]];
                strokes = cards[0];
                cur = 0;
                holeIndex = 0;
                hole = makeHole(0);
                ball = { x: hole.tee.x, y: hole.tee.y, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, rolling: false };
                trail = [];
                setMode("1p");
                showBest();
                statusEl.textContent = "Hole 1";
                actionBtn.textContent = "Tee Off";
                popupEl.classList.remove("hidden");
                renderScorecard();
                run();
            },
        }, [mode1Btn.parentElement!]);
    }

    function endRound(): void {
        if (match) {
            if (match.settled(roundNow(), cur, true)) showOnlineEnd();
            return;
        }
        playing = false;
        phase = "done";
        clearGame(SAVE_ID);
        if (twoPlayer()) {
            const t = cards.map((c) => c.reduce((a, b) => a + b, 0));
            popupMessageEl.textContent = t[0] === t[1] ? `All square at ${t[0]} strokes!` : `${pname(t[0] < t[1] ? 0 : 1)} wins, ${Math.min(...t)} to ${Math.max(...t)}!`;
            actionBtn.textContent = "Play Again";
            popupEl.classList.remove("hidden");
            renderScorecard();
            playSuccess();
            return;
        }
        const v = vsPar();
        const total = strokes.reduce((a, b) => a + b, 0);
        const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, v, "min");
        highScoreEl.textContent = isNewRecord ? `New best round: ${fmtVs(best)}!` : `Best round: ${fmtVs(best)}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);
        popupMessageEl.textContent = `Round complete: ${total} strokes (${fmtVs(v)})`;
        actionBtn.textContent = "Play Again";
        popupEl.classList.remove("hidden");
        renderScorecard();
        playSuccess();
    }

    function holeName(n: number, par: number): string {
        if (n === 1) return "Hole in one!";
        const d = n - par;
        return d <= -3 ? "Albatross!" : d === -2 ? "Eagle!" : d === -1 ? "Birdie!" : d === 0 ? "Par" : d === 1 ? "Bogey" : d === 2 ? "Double bogey" : `+${d}`;
    }

    function finishHole(text: string): void {
        phase = "between";
        banner = { text, t: 0 };
        updateStatus();
        betweenTimer = setTimeout(() => {
            betweenTimer = null;
            if (holeIndex + 1 >= ROUND_HOLES) endRound();
            else startHole(holeIndex + 1);
        }, 1800);
    }

    // --- Swinging ---------------------------------------------------------

    function swingPress(): void {
        if (!playing || !yourGo()) return;
        if (phase === "aim") {
            phase = "power";
            meter = 0;
            meterDir = 1;
        } else if (phase === "power") {
            power = meter;
            if (club === PUTTER) return hit(power, (Math.random() - 0.5) * 0.4);
            phase = "accuracy";
            meterDir = -1;
        } else if (phase === "accuracy") {
            // The line is at 0; each 0.1 of meter away is a stronger slice/hook.
            hit(power, Math.max(-1, Math.min(1, meter / 0.1)));
        }
    }

    function hit(pw: number, accuracy: number, theirs = false): void {
        if (!theirs) match?.shoot({ x: ball.x, y: ball.y, c: club, a: aim, d: aimDist, p: pw, k: accuracy });
        const s = lie();
        const v = launch(CLUBS[club], aim, pw, accuracy, s, aimDist / Math.max(1, maxReach()));
        last = { x: ball.x, y: ball.y };
        ball = { ...ball, z: 0, ...v };
        strokes[holeIndex]++;
        trail = [];
        phase = "flight";
        playPop();
        updateStatus();
    }

    function stepMeter(): void {
        const speed = club === PUTTER ? 0.65 : 0.85;
        if (phase === "power") {
            meter += meterDir * speed * DT;
            // Over 100% is extra distance with a wilder strike; past 110% it comes back down.
            if (meter >= 1.1) { meter = 1.1; meterDir = -1; }
            if (meter <= 0 && meterDir < 0) { phase = "aim"; meter = 0; }
        } else if (phase === "accuracy") {
            meter -= speed * 1.2 * DT;
            if (meter <= -0.15) hit(power, -1); // never stopped it: a big hook
        }
    }

    function afterBall(ev: BallEvent): void {
        if (ev === "holed") {
            playSuccess();
            return playerDone(holeName(strokes[holeIndex], hole.par));
        }
        if (ev === "water" || ev === "oob") {
            playFail();
            strokes[holeIndex]++; // penalty stroke, replay from the last spot
            ball = { x: last.x, y: last.y, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, rolling: false };
            banner = { text: ev === "water" ? "In the water! +1" : "Out of bounds! +1", t: 0 };
        } else {
            const s = lie();
            banner = s === "sand" ? { text: "In the bunker", t: 0 } : s === "rough" && CLUBS[club].loft > 0 ? { text: "In the rough", t: 0 } : null;
        }
        if (strokes[holeIndex] >= MAX_STROKES) {
            strokes[holeIndex] = MAX_STROKES;
            return playerDone(`Picked up at ${MAX_STROKES}`);
        }
        if (twoPlayer()) return nextTurn();
        prepareShot();
        persist();
    }

    function step(): void {
        if (banner && ++banner.t > 130) banner = null;
        if (phase === "power" || phase === "accuracy") stepMeter();
        if (phase === "flight") {
            const ev = stepBall(ball, hole, wind);
            if (trail.length === 0 || Math.hypot(ball.x - trail[trail.length - 1].x, ball.y - trail[trail.length - 1].y) > 2) trail.push({ x: ball.x, y: ball.y, z: ball.z });
            if (ev) afterBall(ev);
        }
        // Camera: while lining up, frame the ball and the target (zooming out
        // for long clubs); in flight, follow the ball at that zoom; zoom in
        // near the green.
        const near = distToPin() < 45 && aimDist < 45;
        const span = aimDist + 24;
        const fit = Math.min((CANVAS_W * 0.8) / (Math.abs(Math.cos(aim)) * span + 1), (CANVAS_H * 0.75) / (Math.abs(Math.sin(aim)) * span + 1));
        const shotZoom = Math.max(1.1, Math.min(2.6, fit));
        if (phase !== "flight") flightZoom = shotZoom;
        const wantZoom = near ? 6 : phase === "flight" ? Math.min(2.2, flightZoom) : shotZoom;
        const look = phase === "flight" || near ? 0 : aimDist / 2;
        const tx = ball.x + Math.cos(aim) * look, ty = ball.y + Math.sin(aim) * look;
        cam.x += (tx - cam.x) * 0.08;
        cam.y += (ty - cam.y) * 0.08;
        cam.zoom += (wantZoom - cam.zoom) * 0.05;
    }

    function frame(time: number): void {
        if (lastTime === 0) lastTime = time;
        accumulator += Math.min(time - lastTime, 100);
        lastTime = time;
        let n = 0;
        while (accumulator >= STEP_MS && n < 5) {
            step();
            accumulator -= STEP_MS;
            n++;
        }
        render();
        rafId = requestAnimationFrame(frame);
    }

    // --- Rendering ----------------------------------------------------------

    const sx = (x: number): number => CANVAS_W / 2 + (x - cam.x) * cam.zoom;
    const sy = (y: number): number => CANVAS_H / 2 + (y - cam.y) * cam.zoom;

    function ellipsePath(e: Ellipse, pad = 0): void {
        ctx.beginPath();
        ctx.ellipse(sx(e.x), sy(e.y), (e.rx + pad) * cam.zoom, (e.ry + pad) * cam.zoom, e.rot, 0, Math.PI * 2);
    }

    function render(): void {
        const z = cam.zoom;
        // Rough with a subtle mottled texture.
        const ax = sx(0), ay = sy(0), ts = Math.max(0.5, Math.min(2.2, z * 0.25));
        ctx.fillStyle = texture(ctx, "grass", { tint: "#8ab070", scale: ts * 1.3, dx: ax, dy: ay });
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        ctx.fillStyle = "rgba(20, 60, 18, 0.25)";
        for (let i = 0; i < 120; i++) {
            const wx = ((i * 37.7) % hole.width), wy = ((i * 53.3) % hole.height);
            ctx.beginPath();
            ctx.arc(sx(wx), sy(wy), 4 * z, 0, Math.PI * 2);
            ctx.fill();
        }
        // Out of bounds beyond the edges.
        ctx.fillStyle = "#1c3b1a";
        if (sx(0) > 0) ctx.fillRect(0, 0, sx(0), CANVAS_H);
        if (sx(hole.width) < CANVAS_W) ctx.fillRect(sx(hole.width), 0, CANVAS_W, CANVAS_H);
        if (sy(0) > 0) ctx.fillRect(0, 0, CANVAS_W, sy(0));
        if (sy(hole.height) < CANVAS_H) ctx.fillRect(0, sy(hole.height), CANVAS_W, CANVAS_H);

        // Fairway: a fat round-capped stroke along the centerline, with mowing stripes.
        const fw = hole.path.slice(hole.fairwayFrom);
        if (fw.length > 1) {
            ctx.save();
            ctx.beginPath();
            fw.forEach((p, i) => (i === 0 ? ctx.moveTo(sx(p.x), sy(p.y)) : ctx.lineTo(sx(p.x), sy(p.y))));
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.strokeStyle = "rgba(20, 50, 15, 0.35)";
            ctx.lineWidth = hole.fairwayHalf * 2 * z + 10;
            ctx.stroke();
            ctx.strokeStyle = "#4f9a3e";
            ctx.lineWidth = hole.fairwayHalf * 2 * z + 4;
            ctx.stroke();
            ctx.strokeStyle = texture(ctx, "turf", { tint: "#d8ffb8", scale: ts, dx: ax, dy: ay });
            ctx.lineWidth = hole.fairwayHalf * 2 * z;
            ctx.stroke();
            // Mowing stripes: a dashed stroke along the fairway gives bands across it.
            ctx.setLineDash([8 * z, 8 * z]);
            ctx.lineCap = "butt";
            ctx.strokeStyle = "rgba(255, 255, 230, 0.12)";
            ctx.lineWidth = hole.fairwayHalf * 2 * z - 2;
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
        }
        // Tee box
        ctx.fillStyle = "rgba(20, 50, 15, 0.3)";
        ctx.fillRect(sx(hole.tee.x - 6) + 2, sy(hole.tee.y - 4) + 2, 12 * z, 8 * z);
        ctx.fillStyle = texture(ctx, "turf", { tint: "#e0ffc8", scale: ts * 0.7, dx: ax, dy: ay });
        ctx.fillRect(sx(hole.tee.x - 6), sy(hole.tee.y - 4), 12 * z, 8 * z);
        for (const m of [-3, 3]) { ctx.fillStyle = sphereGradient(ctx, sx(hole.tee.x + m), sy(hole.tee.y), Math.max(1.5, 0.6 * z), "#e11d48"); ctx.beginPath(); ctx.arc(sx(hole.tee.x + m), sy(hole.tee.y), Math.max(1.5, 0.6 * z), 0, Math.PI * 2); ctx.fill(); }
        // Water
        for (const w of hole.water) {
            ellipsePath(w, 1.2);
            ctx.fillStyle = "#c9b98a";
            ctx.fill();
            ellipsePath(w);
            ctx.save();
            ctx.clip();
            ctx.fillStyle = texture(ctx, "water", { tint: "#b8e8ff", scale: ts * 1.2, dx: ax + Date.now() / 400, dy: ay });
            ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
            const g = ctx.createRadialGradient(sx(w.x), sy(w.y), 2, sx(w.x), sy(w.y), Math.max(w.rx, w.ry) * z);
            g.addColorStop(0, "rgba(10, 40, 80, 0.45)");
            g.addColorStop(1, "rgba(60, 170, 200, 0.15)");
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
            ctx.restore();
            ellipsePath(w);
            ctx.strokeStyle = "rgba(10, 40, 20, 0.4)"; ctx.lineWidth = 2.5; ctx.stroke();
            ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
            ctx.lineWidth = 1;
            for (let k = 0; k < 3; k++) {
                const ph = Date.now() / 900 + k * 2;
                ctx.beginPath();
                ctx.ellipse(sx(w.x + Math.sin(ph) * w.rx * 0.3), sy(w.y + Math.cos(ph * 0.7) * w.ry * 0.3), 4 * z, 1.2 * z, w.rot, 0, Math.PI * 2);
                ctx.stroke();
            }
        }
        // Green + fringe
        ellipsePath(hole.green, 2.5);
        ctx.fillStyle = texture(ctx, "turf", { tint: "#c8f0a8", scale: ts * 0.8, dx: ax, dy: ay });
        ctx.fill();
        ellipsePath(hole.green);
        ctx.fillStyle = texture(ctx, "turf", { tint: "#e8ffd8", scale: ts * 0.5, dx: ax, dy: ay });
        ctx.fill();
        const gg = ctx.createRadialGradient(sx(hole.green.x) - hole.green.rx * z * 0.3, sy(hole.green.y) - hole.green.ry * z * 0.3, 2, sx(hole.green.x), sy(hole.green.y), hole.green.rx * z);
        gg.addColorStop(0, "rgba(220, 255, 190, 0.3)");
        gg.addColorStop(1, "rgba(30, 80, 20, 0.2)");
        ctx.fillStyle = gg;
        ctx.fill();
        // Bunkers
        for (const b of hole.bunkers) {
            ellipsePath(b, 0.6);
            ctx.fillStyle = "#8a7448";
            ctx.fill();
            ellipsePath(b);
            ctx.fillStyle = texture(ctx, "sand", { scale: ts * 0.7, dx: ax, dy: ay });
            ctx.fill();
            // Sunken: shadow under the upper-left lip, light on the far slope
            ctx.save();
            ctx.clip();
            ctx.lineWidth = 6;
            ctx.strokeStyle = "rgba(90, 60, 20, 0.35)";
            ctx.translate(3, 3);
            ellipsePath(b);
            ctx.stroke();
            ctx.restore();
        }
        // Green slope arrows when zoomed in.
        if (z > 4) {
            const sm = Math.hypot(hole.slope.x, hole.slope.y);
            const ux = hole.slope.x / sm, uy = hole.slope.y / sm;
            ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
            ctx.lineWidth = 1.5;
            for (let ox = -1; ox <= 1; ox++) {
                for (let oy = -1; oy <= 1; oy++) {
                    const cx = hole.green.x + ox * 7, cy = hole.green.y + oy * 5;
                    if (!inEllipse(hole.green, cx, cy)) continue;
                    const len = 2 + sm * 6;
                    ctx.beginPath();
                    ctx.moveTo(sx(cx - ux * len), sy(cy - uy * len));
                    ctx.lineTo(sx(cx + ux * len), sy(cy + uy * len));
                    ctx.lineTo(sx(cx + ux * len - (ux + uy) * 1.2), sy(cy + uy * len - (uy - ux) * 1.2));
                    ctx.stroke();
                }
            }
        }
        // Cup + flag
        ctx.fillStyle = "#0b1a0a";
        ctx.beginPath();
        ctx.arc(sx(hole.pin.x), sy(hole.pin.y), Math.max(2, CUP_R * z), 0, Math.PI * 2);
        ctx.fill();
        // Aim line + target ring
        if (playing && yourGo() && (phase === "aim" || phase === "power" || phase === "accuracy")) drawAim();
        // Ball trail
        if (trail.length > 1) {
            ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            trail.forEach((p, i) => (i === 0 ? ctx.moveTo(sx(p.x), sy(p.y) - p.z * z * 0.5) : ctx.lineTo(sx(p.x), sy(p.y) - p.z * z * 0.5)));
            ctx.stroke();
        }
        // Trees (shadow, canopy, highlight) above the ground layers.
        for (const t of hole.trees) {
            const x = sx(t.x), y = sy(t.y), r = t.r * z;
            if (x < -r * 2 || x > CANVAS_W + r * 2 || y < -r * 2 || y > CANVAS_H + r * 2) continue;
            ctx.fillStyle = "rgba(0, 20, 0, 0.3)";
            ctx.beginPath();
            ctx.ellipse(x + r * 0.45, y + r * 0.45, r * 1.05, r * 0.9, 0, 0, Math.PI * 2);
            ctx.fill();
            for (const [dx, dy, k] of [[0, 0.1, 0.8], [-0.4, -0.15, 0.6], [0.4, -0.1, 0.6], [0, -0.45, 0.55], [-0.3, 0.35, 0.5], [0.35, 0.35, 0.5]] as const) {
                const cx = x + dx * r, cy = y + dy * r, cr = k * r;
                const tg = ctx.createRadialGradient(cx - cr * 0.35, cy - cr * 0.4, cr * 0.1, cx, cy, cr);
                tg.addColorStop(0, "#7cc860");
                tg.addColorStop(0.55, "#3a8a34");
                tg.addColorStop(1, "#1a4a1c");
                ctx.fillStyle = tg;
                ctx.beginPath();
                ctx.arc(cx, cy, cr, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        // Flagstick (drawn tall above the cup)
        const fx = sx(hole.pin.x), fy = sy(hole.pin.y);
        const poleH = Math.min(60, 7 * z + 10);
        ctx.strokeStyle = "rgba(0, 30, 0, 0.3)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(fx + poleH * 0.5, fy + poleH * 0.25);
        ctx.stroke();
        ctx.strokeStyle = "#f8fafc";
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(fx, fy - poleH);
        ctx.stroke();
        const flap = Math.sin(Date.now() / 200) * 2;
        ctx.fillStyle = CANVAS_COLORS.danger;
        ctx.beginPath();
        ctx.moveTo(fx, fy - poleH);
        ctx.lineTo(fx + 14 + flap, fy - poleH + 5);
        ctx.lineTo(fx, fy - poleH + 10);
        ctx.closePath();
        ctx.fill();
        // The other player's ball, where it lies.
        if (twoPlayer()) {
            for (let pi = 0; pi < cards.length; pi++) {
                if (pi === cur || done[pi] || !balls[pi]) continue;
                const ox = sx(balls[pi].x), oy = sy(balls[pi].y);
                const r = Math.max(2.5, 0.35 * z);
                ctx.fillStyle = PLAYER_COLORS[pi];
                ctx.strokeStyle = "#1f2937";
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.arc(ox, oy, r, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.font = canvasFont(11, 700);
                ctx.fillStyle = PLAYER_COLORS[pi];
                ctx.textAlign = "center";
                ctx.fillText(`P${pi + 1}`, ox, oy - r - 4);
                ctx.textAlign = "left";
            }
        }
        // Ball: shadow on the ground, ball raised by its height.
        const bx = sx(ball.x), by = sy(ball.y);
        const br = Math.max(2.5, 0.35 * z) * (1 + ball.z * 0.02);
        ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
        ctx.beginPath();
        ctx.ellipse(bx + ball.z * 0.15 * z, by + ball.z * 0.1 * z, br, br * 0.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = sphereGradient(ctx, bx, by - ball.z * z * 0.5, br, PLAYER_COLORS[twoPlayer() ? cur : 0]);
        ctx.strokeStyle = "rgba(71, 85, 105, 0.6)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(bx, by - ball.z * z * 0.5, br, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        drawHud();
        drawMinimap();
        if (playing && yourGo() && (phase === "power" || phase === "accuracy" || phase === "aim")) drawMeter();
        if (banner) {
            ctx.globalAlpha = Math.min(1, (130 - banner.t) / 25);
            ctx.font = canvasFont(26, 700);
            ctx.textAlign = "center";
            const w = ctx.measureText(banner.text).width + 40;
            ctx.fillStyle = "rgba(10, 8, 23, 0.7)";
            ctx.beginPath();
            ctx.roundRect(CANVAS_W / 2 - w / 2, 70, w, 44, 22);
            ctx.fill();
            ctx.fillStyle = CANVAS_COLORS.warning;
            ctx.fillText(banner.text, CANVAS_W / 2, 101);
            ctx.textAlign = "left";
            ctx.globalAlpha = 1;
        }
    }

    function drawAim(): void {
        const c = CLUBS[club];
        const reach = aimDist;
        const tx = ball.x + Math.cos(aim) * reach, ty = ball.y + Math.sin(aim) * reach;
        ctx.setLineDash([6, 6]);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(sx(ball.x), sy(ball.y));
        ctx.lineTo(sx(tx), sy(ty));
        ctx.stroke();
        ctx.setLineDash([]);
        if (c.loft > 0) {
            ctx.strokeStyle = "rgba(253, 230, 138, 0.9)";
            ctx.beginPath();
            ctx.arc(sx(tx), sy(ty), Math.max(6, 6 * cam.zoom), 0, Math.PI * 2);
            ctx.stroke();
        }
    }

    function drawHud(): void {
        ctx.fillStyle = "rgba(10, 8, 23, 0.65)";
        ctx.beginPath();
        ctx.roundRect(10, 10, 210, 74, 10);
        ctx.fill();
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(14, 700);
        ctx.fillText(`${twoPlayer() ? `P${cur + 1}  ·  ` : ""}Hole ${holeIndex + 1}  ·  Par ${hole.par}`, 20, 30);
        ctx.font = canvasFont(12, 600);
        ctx.fillText(`${Math.round(distToPin())} yd to pin  ·  ${lie()}`, 20, 50);
        ctx.fillText(`${CLUBS[club].name}  ·  aim ${Math.round(aimDist)} yd`, 20, 70);
        // Wind
        const mph = Math.round(Math.hypot(wind.x, wind.y));
        const cx = 190, cy = 46;
        ctx.strokeStyle = CANVAS_COLORS.cyan;
        ctx.fillStyle = CANVAS_COLORS.cyan;
        ctx.lineWidth = 2.5;
        if (mph > 0) {
            const a = Math.atan2(wind.y, wind.x);
            ctx.beginPath();
            ctx.moveTo(cx - Math.cos(a) * 12, cy - Math.sin(a) * 12);
            ctx.lineTo(cx + Math.cos(a) * 12, cy + Math.sin(a) * 12);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a) * 15, cy + Math.sin(a) * 15);
            ctx.lineTo(cx + Math.cos(a + 2.5) * 8, cy + Math.sin(a + 2.5) * 8);
            ctx.lineTo(cx + Math.cos(a - 2.5) * 8, cy + Math.sin(a - 2.5) * 8);
            ctx.fill();
        }
        ctx.font = canvasFont(11, 700);
        ctx.textAlign = "center";
        ctx.fillText(mph ? `${mph} mph` : "calm", cx, cy + 26);
        ctx.textAlign = "left";
    }

    function drawMinimap(): void {
        const w = 170, h = (w * hole.height) / hole.width;
        const x0 = CANVAS_W - w - 10, y0 = 10;
        const k = w / hole.width;
        ctx.fillStyle = "rgba(10, 8, 23, 0.6)";
        ctx.fillRect(x0 - 4, y0 - 4, w + 8, h + 8);
        ctx.fillStyle = "#2f6b2a";
        ctx.fillRect(x0, y0, w, h);
        ctx.strokeStyle = "#5cae48";
        ctx.lineWidth = Math.max(2, hole.fairwayHalf * 2 * k);
        ctx.lineCap = "round";
        ctx.beginPath();
        hole.path.slice(hole.fairwayFrom).forEach((p, i) => (i === 0 ? ctx.moveTo(x0 + p.x * k, y0 + p.y * k) : ctx.lineTo(x0 + p.x * k, y0 + p.y * k)));
        ctx.stroke();
        for (const wt of hole.water) {
            ctx.fillStyle = "#2a7bc0";
            ctx.beginPath();
            ctx.ellipse(x0 + wt.x * k, y0 + wt.y * k, wt.rx * k, wt.ry * k, wt.rot, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.fillStyle = "#86dc6c";
        ctx.beginPath();
        ctx.ellipse(x0 + hole.green.x * k, y0 + hole.green.y * k, hole.green.rx * k + 1, hole.green.ry * k + 1, hole.green.rot, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(x0 + ball.x * k, y0 + ball.y * k, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = CANVAS_COLORS.danger;
        ctx.fillRect(x0 + hole.pin.x * k - 1, y0 + hole.pin.y * k - 6, 2, 6);
    }

    /** Swing meter: fills for power, then sweeps back to the line for accuracy. */
    function drawMeter(): void {
        const x0 = CANVAS_W / 2 - 160, y0 = CANVAS_H - 44, w = 320, h = 18;
        const toX = (m: number): number => x0 + 30 + (m / 1.1) * (w - 30);
        ctx.fillStyle = "rgba(10, 8, 23, 0.7)";
        ctx.beginPath();
        ctx.roundRect(x0 - 10, y0 - 22, w + 20, h + 34, 10);
        ctx.fill();
        ctx.fillStyle = "#3f3a5e";
        ctx.fillRect(x0, y0, w, h);
        // Overswing zone and accuracy line
        ctx.fillStyle = "rgba(244, 67, 110, 0.5)";
        ctx.fillRect(toX(1), y0, toX(1.1) - toX(1), h);
        ctx.fillStyle = CANVAS_COLORS.success;
        ctx.fillRect(toX(0) - 2, y0 - 3, 4, h + 6);
        // Power fill
        const pm = phase === "accuracy" ? power : phase === "power" ? meter : 0;
        ctx.fillStyle = CANVAS_COLORS.warning;
        ctx.fillRect(toX(0), y0 + 4, Math.max(0, toX(pm) - toX(0)), h - 8);
        // Needle
        if (phase !== "aim") {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(toX(meter) - 2, y0 - 5, 4, h + 10);
        }
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(12, 700);
        ctx.textAlign = "center";
        const label = phase === "aim" ? "Space / Swing to start" : phase === "power" ? (club === PUTTER ? "Set putt strength" : "Set power") : "Stop on the green line!";
        ctx.fillText(label, CANVAS_W / 2, y0 - 7);
        ctx.textAlign = "left";
    }

    // --- Input ----------------------------------------------------------------

    function toWorld(event: PointerEvent): { x: number; y: number } {
        const rect = canvas.getBoundingClientRect();
        const px = ((event.clientX - rect.left) / rect.width) * CANVAS_W;
        const py = ((event.clientY - rect.top) / rect.height) * CANVAS_H;
        return { x: cam.x + (px - CANVAS_W / 2) / cam.zoom, y: cam.y + (py - CANVAS_H / 2) / cam.zoom };
    }

    let aimDrag = false;
    canvas.addEventListener("pointerdown", (e) => {
        if (!playing || phase !== "aim" || !yourGo()) return;
        aimDrag = true;
        canvas.setPointerCapture(e.pointerId);
        aimAt(toWorld(e));
    });
    canvas.addEventListener("pointermove", (e) => {
        if (!aimDrag || phase !== "aim") return;
        aimAt(toWorld(e));
    });
    /** Aim at a point: direction and distance (capped at the club's max). */
    function aimAt(p: { x: number; y: number }): void {
        aim = Math.atan2(p.y - ball.y, p.x - ball.x);
        setAimDist(Math.hypot(p.x - ball.x, p.y - ball.y));
        updateClubLabel();
    }
    canvas.addEventListener("pointerup", () => { aimDrag = false; });

    const onKey = (e: KeyboardEvent): void => {
        if (!playing || !yourGo()) return;
        if (e.code === "Space" || e.code === "Enter") {
            e.preventDefault();
            if (!e.repeat) swingPress();
        } else if (phase === "aim" && (e.code === "ArrowLeft" || e.code === "KeyA")) {
            aim -= e.shiftKey ? 0.002 : 0.012;
            e.preventDefault();
        } else if (phase === "aim" && (e.code === "ArrowRight" || e.code === "KeyD")) {
            aim += e.shiftKey ? 0.002 : 0.012;
            e.preventDefault();
        } else if (phase === "aim" && (e.code === "KeyQ" || e.code === "Minus")) {
            setAimDist(aimDist - (club === PUTTER ? 0.5 : 5));
            updateClubLabel();
            e.preventDefault();
        } else if (phase === "aim" && (e.code === "KeyE" || e.code === "Equal")) {
            setAimDist(aimDist + (club === PUTTER ? 0.5 : 5));
            updateClubLabel();
            e.preventDefault();
        } else if (phase === "aim" && (e.code === "ArrowUp" || e.code === "KeyW")) {
            setClub(club - 1);
            e.preventDefault();
        } else if (phase === "aim" && (e.code === "ArrowDown" || e.code === "KeyS")) {
            setClub(club + 1);
            e.preventDefault();
        }
    };
    document.addEventListener("keydown", onKey);

    swingBtn.addEventListener("click", swingPress);
    $<HTMLButtonElement>(shadow, "#clubPrev").addEventListener("click", () => { if (phase === "aim" && yourGo()) setClub(club - 1); });
    $<HTMLButtonElement>(shadow, "#clubNext").addEventListener("click", () => { if (phase === "aim" && yourGo()) setClub(club + 1); });
    actionBtn.addEventListener("click", () => (match ? void match.rematch() : newRound()));
    const mode1Btn = $<HTMLButtonElement>(shadow, "#mode1Btn");
    const mode2Btn = $<HTMLButtonElement>(shadow, "#mode2Btn");
    function setMode(m: "1p" | "2p"): void {
        mode = m;
        mode1Btn.classList.toggle("active", m === "1p");
        mode2Btn.classList.toggle("active", m === "2p");
        popupMessageEl.textContent = m === "2p" ? "18 holes, two players: whoever is furthest from the pin plays next." : "18 holes, par 72.";
    }
    mode1Btn.addEventListener("click", () => setMode("1p"));
    mode2Btn.addEventListener("click", () => setMode("2p"));
    setMode("1p");

    showBest();
    const room = takeOnlineRoom("fairway");
    const saved = room ? null : loadGame<Saved>(SAVE_ID);
    if (room) startOnline(room);
    else if (saved && typeof saved.hole === "number" && saved.hole < ROUND_HOLES) {
        cards = saved.cards && saved.cards.length ? saved.cards : [saved.strokes];
        mode = cards.length > 1 ? "2p" : "1p";
        strokes = cards[0];
        playing = true;
        popupEl.classList.add("hidden");
        startHole(saved.hole, saved);
        run();
    } else {
        hole = makeHole(0);
        ball = { x: hole.tee.x, y: hole.tee.y, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, rolling: false };
        cam = { x: ball.x + 120, y: hole.height / 2, zoom: 2.4 };
        renderScorecard();
        render();
        run();
    }

    return () => {
        match?.quit();
        stop();
        document.removeEventListener("keydown", onKey);
        destroyCanvas();
    };
}
