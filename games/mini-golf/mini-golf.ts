import { $ } from "../../src/dom";
import {
    bubblyRect,
    canvasFont,
    setupResponsiveCanvas,
    CANVAS_COLORS,
} from "../../shared/canvas-theme";
import { softShadow, sphereGradient, texture } from "../../shared/realism";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { takeOnlineRoom } from "../../shared/online";
import { OnlineMatch } from "../../shared/online-match";

// Top-down mini golf: 36 hand-built holes, 9 drawn at random per round. Pull back from the ball to aim
// (like a slingshot) — the farther you pull, the harder the putt.

const CANVAS_W = 400;
const CANVAS_H = 600;
const BORDER = 20;

const BALL_R = 7;
const CUP_R = 11;
const MAX_PULL = 130;
const MIN_PULL = 8;
const MAX_SHOT_SPEED = 14;
const GRASS_FRICTION = 0.983;
const SAND_FRICTION = 0.93;
const STOP_SPEED = 0.07;
const WALL_BOUNCE = 0.72;
const BUMPER_BOUNCE = 1.05;
const SINK_MAX_SPEED = 6.5; // faster than this and the ball lips out
const MAX_STROKES = 8;
const SUBSTEPS = 4;

// Rounds are random draws with different total pars, so the record is
// strokes relative to par (lower is better), not raw strokes.
const HIGH_SCORE_KEY = "mini-golf:best-vs-par";
const TALLY_KEY = "ai-games:mini-golf:tally:2p";

export interface Rect { x: number; y: number; w: number; h: number }
export interface Circle { x: number; y: number; r: number }
export interface Segment { x1: number; y1: number; x2: number; y2: number }
export type Zone = Rect | Circle;

export interface Hole {
    par: number;
    tee: { x: number; y: number };
    cup: { x: number; y: number };
    walls: Rect[];
    bumpers: Circle[];
    sand: Zone[];
    water: Zone[];
    // Optional non-rectangular course boundary (ball stays inside). Holes
    // without one use the rectangular frame around the canvas.
    outline?: [number, number][];
    // Optional angled walls inside the course.
    segments?: Segment[];
}

const SEGMENT_HALF_THICKNESS = 5;

// Playable area is x 20–380, y 20–580 (the outer frame is added automatically).
export const HOLES: Hole[] = [
    { // Island green — one narrow bridge over the water, guarded by a bumper
        par: 4, tee: { x: 110, y: 530 }, cup: { x: 200, y: 95 },
        outline: [[110, 25], [290, 25], [375, 110], [375, 575], [25, 575], [25, 110]],
        walls: [], bumpers: [{ x: 200, y: 340, r: 18 }], sand: [],
        water: [{ x: 25, y: 150, w: 140, h: 120 }, { x: 235, y: 150, w: 140, h: 120 }],
    },
    { // Pinball maze — two angled rails, bumpers and a bunker by the cup
        par: 4, tee: { x: 80, y: 540 }, cup: { x: 300, y: 85 },
        walls: [],
        segments: [{ x1: 20, y1: 430, x2: 280, y2: 370 }, { x1: 380, y1: 260, x2: 120, y2: 200 }],
        bumpers: [{ x: 310, y: 480, r: 18 }, { x: 90, y: 300, r: 16 }, { x: 220, y: 300, r: 12 }],
        sand: [{ x: 210, y: 110, r: 30 }], water: [],
    },
    { // 3 — zig-zag
        par: 3, tee: { x: 320, y: 530 }, cup: { x: 80, y: 90 },
        walls: [{ x: 20, y: 390, w: 250, h: 18 }, { x: 130, y: 220, w: 250, h: 18 }],
        bumpers: [], sand: [], water: [],
    },
    { // 4 — pinball bumpers
        par: 2, tee: { x: 200, y: 530 }, cup: { x: 200, y: 100 },
        walls: [],
        bumpers: [{ x: 200, y: 310, r: 28 }, { x: 115, y: 210, r: 20 }, { x: 285, y: 210, r: 20 }, { x: 200, y: 175, r: 14 }],
        sand: [], water: [],
    },
    { // 5 — bunker in the middle
        par: 3, tee: { x: 200, y: 530 }, cup: { x: 200, y: 95 },
        walls: [{ x: 20, y: 200, w: 90, h: 16 }, { x: 290, y: 200, w: 90, h: 16 }],
        bumpers: [], sand: [{ x: 110, y: 240, w: 180, h: 140 }], water: [],
    },
    { // 6 — bridge over the pond
        par: 3, tee: { x: 200, y: 530 }, cup: { x: 300, y: 90 },
        walls: [], bumpers: [{ x: 150, y: 150, r: 18 }],
        sand: [], water: [{ x: 20, y: 280, w: 150, h: 70 }, { x: 250, y: 280, w: 130, h: 70 }],
    },
    { // 7 — the long U-turn
        par: 4, tee: { x: 295, y: 90 }, cup: { x: 100, y: 95 },
        walls: [{ x: 190, y: 20, w: 18, h: 420 }],
        bumpers: [{ x: 100, y: 330, r: 16 }], sand: [{ x: 230, y: 470, w: 120, h: 60 }], water: [],
    },
    { // 8 — through the gate
        par: 3, tee: { x: 200, y: 530 }, cup: { x: 200, y: 90 },
        walls: [{ x: 20, y: 300, w: 150, h: 18 }, { x: 230, y: 300, w: 150, h: 18 }],
        bumpers: [{ x: 200, y: 190, r: 16 }], sand: [], water: [{ x: 60, y: 400, w: 90, h: 60 }],
    },
    { // 9 — the finale
        par: 4, tee: { x: 80, y: 540 }, cup: { x: 320, y: 90 },
        walls: [{ x: 130, y: 430, w: 18, h: 150 }, { x: 200, y: 230, w: 180, h: 16 }],
        bumpers: [{ x: 300, y: 470, r: 18 }],
        sand: [{ x: 20, y: 140, w: 140, h: 100 }], water: [{ x: 240, y: 290, w: 140, h: 80 }],
    },
    // ---- Back nine: shaped courses ----
    { // 10 — diamond
        par: 3, tee: { x: 200, y: 520 }, cup: { x: 200, y: 95 },
        outline: [[200, 25], [375, 300], [200, 575], [25, 300]],
        walls: [], bumpers: [{ x: 200, y: 300, r: 26 }], sand: [], water: [],
    },
    { // 11 — the L
        par: 3, tee: { x: 95, y: 525 }, cup: { x: 315, y: 115 },
        outline: [[25, 25], [375, 25], [375, 215], [165, 215], [165, 575], [25, 575]],
        walls: [], bumpers: [{ x: 95, y: 120, r: 16 }], sand: [{ x: 250, y: 40, w: 110, h: 45 }], water: [],
    },
    { // 12 — octagon switchbacks
        par: 3, tee: { x: 200, y: 530 }, cup: { x: 200, y: 80 },
        outline: [[120, 25], [280, 25], [375, 120], [375, 480], [280, 575], [120, 575], [25, 480], [25, 120]],
        segments: [{ x1: 25, y1: 390, x2: 240, y2: 330 }, { x1: 375, y1: 250, x2: 160, y2: 190 }],
        walls: [], bumpers: [], sand: [], water: [],
    },
    { // 13 — hourglass
        par: 2, tee: { x: 200, y: 530 }, cup: { x: 200, y: 80 },
        outline: [[40, 25], [360, 25], [360, 120], [240, 300], [360, 480], [360, 575], [40, 575], [40, 480], [160, 300], [40, 120]],
        walls: [], bumpers: [], sand: [{ x: 200, y: 430, r: 34 }], water: [{ x: 105, y: 190, r: 28 }, { x: 295, y: 190, r: 28 }],
    },
    { // 14 — round the pond
        par: 3, tee: { x: 200, y: 535 }, cup: { x: 200, y: 65 },
        outline: Array.from({ length: 20 }, (_, i): [number, number] => {
            const a = (i / 20) * Math.PI * 2;
            return [Math.round(200 + Math.cos(a) * 175), Math.round(300 + Math.sin(a) * 275)];
        }),
        walls: [], bumpers: [], sand: [{ x: 200, y: 150, r: 32 }], water: [{ x: 200, y: 310, r: 70 }],
    },
    { // 15 — dogleg right
        par: 3, tee: { x: 90, y: 530 }, cup: { x: 325, y: 115 },
        outline: [[25, 575], [25, 190], [110, 50], [375, 50], [375, 185], [175, 185], [155, 215], [155, 575]],
        walls: [], bumpers: [{ x: 90, y: 330, r: 14 }], sand: [], water: [{ x: 205, y: 60, w: 60, h: 40 }],
    },
    { // 16 — the arrowhead
        par: 3, tee: { x: 200, y: 540 }, cup: { x: 200, y: 125 },
        outline: [[200, 25], [380, 575], [20, 575]],
        segments: [{ x1: 130, y1: 420, x2: 200, y2: 350 }, { x1: 200, y1: 350, x2: 270, y2: 420 }],
        walls: [], bumpers: [], sand: [], water: [],
    },
    { // 17 — hex pinball
        par: 3, tee: { x: 200, y: 540 }, cup: { x: 200, y: 90 },
        outline: [[200, 25], [375, 140], [375, 460], [200, 575], [25, 460], [25, 140]],
        segments: [{ x1: 80, y1: 250, x2: 160, y2: 290 }, { x1: 320, y1: 250, x2: 240, y2: 290 }],
        walls: [], bumpers: [{ x: 120, y: 420, r: 16 }, { x: 280, y: 420, r: 16 }, { x: 200, y: 200, r: 14 }], sand: [], water: [],
    },
    { // 18 — the C
        par: 4, tee: { x: 320, y: 500 }, cup: { x: 320, y: 100 },
        outline: [[25, 25], [375, 25], [375, 175], [175, 175], [175, 425], [375, 425], [375, 575], [25, 575]],
        walls: [], bumpers: [{ x: 120, y: 500, r: 16 }], sand: [{ x: 200, y: 40, w: 70, h: 40 }], water: [{ x: 25, y: 265, w: 70, h: 70 }],
    },
    // ---- Expansion: holes 19–36 ----
    { // 19 — slalom
        par: 4, tee: { x: 90, y: 530 }, cup: { x: 200, y: 85 },
        walls: [{ x: 20, y: 440, w: 260, h: 16 }, { x: 120, y: 310, w: 260, h: 16 }, { x: 20, y: 180, w: 260, h: 16 }],
        bumpers: [], sand: [], water: [],
    },
    { // 20 — bank shot behind the wall
        par: 3, tee: { x: 200, y: 530 }, cup: { x: 200, y: 110 },
        walls: [{ x: 110, y: 170, w: 180, h: 16 }],
        bumpers: [{ x: 90, y: 340, r: 14 }, { x: 310, y: 340, r: 14 }], sand: [{ x: 160, y: 40, w: 80, h: 40 }], water: [],
    },
    { // 21 — narrow crossing
        par: 4, tee: { x: 300, y: 530 }, cup: { x: 300, y: 100 },
        walls: [], bumpers: [{ x: 210, y: 170, r: 16 }], sand: [],
        water: [{ x: 20, y: 250, w: 45, h: 100 }, { x: 115, y: 250, w: 265, h: 100 }],
    },
    { // 22 — the plus
        par: 3, tee: { x: 200, y: 530 }, cup: { x: 70, y: 300 },
        outline: [[140, 25], [260, 25], [260, 220], [375, 220], [375, 380], [260, 380], [260, 575], [140, 575], [140, 380], [25, 380], [25, 220], [140, 220]],
        walls: [], bumpers: [{ x: 200, y: 300, r: 20 }], sand: [{ x: 320, y: 300, r: 30 }], water: [],
    },
    { // 23 — the spiral
        par: 5, tee: { x: 60, y: 530 }, cup: { x: 200, y: 300 },
        walls: [
            { x: 20, y: 470, w: 290, h: 16 }, { x: 294, y: 110, w: 16, h: 360 },
            { x: 90, y: 110, w: 204, h: 16 }, { x: 90, y: 126, w: 16, h: 250 },
        ],
        bumpers: [], sand: [{ x: 200, y: 200, r: 28 }], water: [],
    },
    { // 24 — bumper field
        par: 3, tee: { x: 200, y: 540 }, cup: { x: 200, y: 90 },
        walls: [],
        bumpers: [
            { x: 100, y: 390, r: 12 }, { x: 200, y: 390, r: 12 }, { x: 300, y: 390, r: 12 },
            { x: 150, y: 300, r: 12 }, { x: 250, y: 300, r: 12 },
            { x: 100, y: 210, r: 12 }, { x: 200, y: 210, r: 12 }, { x: 300, y: 210, r: 12 },
        ],
        sand: [], water: [],
    },
    { // 25 — sand-ringed green
        par: 3, tee: { x: 200, y: 530 }, cup: { x: 200, y: 150 },
        walls: [], bumpers: [],
        sand: [{ x: 200, y: 150, r: 60 }],
        water: [{ x: 60, y: 260, r: 40 }, { x: 340, y: 260, r: 40 }, { x: 200, y: 400, r: 30 }],
    },
    { // 26 — lightning bolt
        par: 3, tee: { x: 100, y: 530 }, cup: { x: 290, y: 75 },
        outline: [[200, 25], [375, 25], [230, 280], [330, 280], [120, 575], [25, 575], [170, 330], [60, 330]],
        walls: [], bumpers: [], sand: [], water: [],
    },
    { // 27 — the moat
        par: 3, tee: { x: 200, y: 530 }, cup: { x: 200, y: 245 },
        walls: [], bumpers: [{ x: 200, y: 450, r: 14 }], sand: [],
        water: [
            { x: 110, y: 150, w: 180, h: 30 }, { x: 110, y: 180, w: 30, h: 150 }, { x: 260, y: 180, w: 30, h: 150 },
            { x: 110, y: 330, w: 65, h: 30 }, { x: 225, y: 330, w: 65, h: 30 },
        ],
    },
    { // 28 — bumper gauntlet
        par: 2, tee: { x: 200, y: 540 }, cup: { x: 200, y: 70 },
        outline: [[130, 25], [270, 25], [270, 575], [130, 575]],
        walls: [], bumpers: [{ x: 165, y: 400, r: 14 }, { x: 235, y: 300, r: 14 }, { x: 165, y: 200, r: 14 }], sand: [], water: [],
    },
    { // 29 — ring road
        par: 3, tee: { x: 200, y: 540 }, cup: { x: 200, y: 62 },
        outline: Array.from({ length: 20 }, (_, i): [number, number] => {
            const a = (i / 20) * Math.PI * 2;
            return [Math.round(200 + Math.cos(a) * 175), Math.round(300 + Math.sin(a) * 275)];
        }),
        segments: Array.from({ length: 6 }, (_, i): Segment => {
            const a1 = (i / 6) * Math.PI * 2 + Math.PI / 6, a2 = ((i + 1) / 6) * Math.PI * 2 + Math.PI / 6;
            return {
                x1: Math.round(200 + Math.cos(a1) * 80), y1: Math.round(300 + Math.sin(a1) * 110),
                x2: Math.round(200 + Math.cos(a2) * 80), y2: Math.round(300 + Math.sin(a2) * 110),
            };
        }),
        walls: [], bumpers: [], sand: [{ x: 90, y: 300, r: 26 }], water: [],
    },
    { // 30 — split fairway: sand left, water right
        par: 3, tee: { x: 200, y: 540 }, cup: { x: 200, y: 90 },
        walls: [{ x: 192, y: 160, w: 16, h: 330 }],
        bumpers: [], sand: [{ x: 40, y: 250, w: 130, h: 120 }], water: [{ x: 250, y: 280, w: 110, h: 90 }],
    },
    { // 31 — corner pocket
        par: 3, tee: { x: 320, y: 530 }, cup: { x: 60, y: 60 },
        walls: [],
        segments: [{ x1: 20, y1: 230, x2: 150, y2: 100 }],
        bumpers: [{ x: 280, y: 300, r: 22 }], sand: [], water: [],
    },
    { // 32 — the S-bend
        par: 4, tee: { x: 320, y: 88 }, cup: { x: 80, y: 512 },
        outline: [[25, 25], [375, 25], [375, 150], [140, 150], [140, 250], [375, 250], [375, 575], [25, 575], [25, 450], [260, 450], [260, 350], [25, 350]],
        walls: [], bumpers: [], sand: [], water: [],
    },
    { // 33 — the dunes
        par: 3, tee: { x: 200, y: 540 }, cup: { x: 200, y: 80 },
        walls: [], bumpers: [{ x: 200, y: 170, r: 14 }],
        sand: [{ x: 120, y: 430, r: 36 }, { x: 280, y: 390, r: 36 }, { x: 200, y: 290, r: 40 }, { x: 95, y: 200, r: 34 }, { x: 305, y: 190, r: 34 }],
        water: [],
    },
    { // 34 — keyhole
        par: 3, tee: { x: 200, y: 530 }, cup: { x: 200, y: 105 },
        outline: [[130, 30], [270, 30], [360, 120], [360, 240], [270, 330], [225, 330], [225, 420], [350, 420], [350, 575], [50, 575], [50, 420], [175, 420], [175, 330], [130, 330], [40, 240], [40, 120]],
        walls: [], bumpers: [{ x: 200, y: 210, r: 16 }], sand: [], water: [],
    },
    { // 35 — dogleg left over the pond
        par: 3, tee: { x: 305, y: 525 }, cup: { x: 85, y: 110 },
        outline: [[25, 25], [375, 25], [375, 575], [235, 575], [235, 215], [25, 215]],
        walls: [], bumpers: [], sand: [{ x: 300, y: 40, w: 60, h: 50 }], water: [{ x: 170, y: 140, w: 65, h: 75 }],
    },
    { // 36 — grand finale
        par: 4, tee: { x: 60, y: 540 }, cup: { x: 340, y: 70 },
        // Lower wall stops short and the pond sits back in the corner, so there's
        // a wide dry lane up past it (it used to leave only a ball-width gap).
        walls: [{ x: 20, y: 420, w: 190, h: 16 }, { x: 160, y: 260, w: 220, h: 16 }],
        bumpers: [{ x: 300, y: 350, r: 16 }, { x: 100, y: 330, r: 14 }, { x: 240, y: 140, r: 16 }],
        sand: [{ x: 20, y: 150, w: 110, h: 90 }], water: [{ x: 300, y: 470, w: 80, h: 50 }],
    },
];

export const ROUND_HOLES = 9;

/** A round: ROUND_HOLES holes drawn at random from the full set, in random order. */
export function drawRound(rand: () => number = Math.random): Hole[] {
    const pool = [...HOLES];
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, ROUND_HOLES);
}

const FRAME: Rect[] = [
    { x: 0, y: 0, w: CANVAS_W, h: BORDER },
    { x: 0, y: CANVAS_H - BORDER, w: CANVAS_W, h: BORDER },
    { x: 0, y: 0, w: BORDER, h: CANVAS_H },
    { x: CANVAS_W - BORDER, y: 0, w: BORDER, h: CANVAS_H },
];

export interface BallState { x: number; y: number; vx: number; vy: number }
export type StepResult = "rolling" | "stopped" | "sunk" | "water";

function clamp(v: number, min: number, max: number): number {
    return Math.min(Math.max(v, min), max);
}

function inRect(x: number, y: number, r: Rect): boolean {
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function inZone(x: number, y: number, z: Zone): boolean {
    return "r" in z ? Math.hypot(x - z.x, y - z.y) <= z.r : inRect(x, y, z);
}

/** Every straight wall line the ball can hit: outline edges plus inner angled walls. */
export function holeSegments(hole: Hole): { seg: Segment; half: number }[] {
    const out: { seg: Segment; half: number }[] = [];
    if (hole.outline) {
        const o = hole.outline;
        for (let i = 0; i < o.length; i++) {
            const [x1, y1] = o[i];
            const [x2, y2] = o[(i + 1) % o.length];
            out.push({ seg: { x1, y1, x2, y2 }, half: 0 });
        }
    }
    for (const seg of hole.segments ?? []) out.push({ seg, half: SEGMENT_HALF_THICKNESS });
    return out;
}

function collideSegment(ball: BallState, seg: Segment, half: number): void {
    const abx = seg.x2 - seg.x1, aby = seg.y2 - seg.y1;
    const len2 = abx * abx + aby * aby;
    const t = len2 === 0 ? 0 : clamp(((ball.x - seg.x1) * abx + (ball.y - seg.y1) * aby) / len2, 0, 1);
    const px = seg.x1 + abx * t, py = seg.y1 + aby * t;
    const dx = ball.x - px, dy = ball.y - py;
    const dist = Math.hypot(dx, dy);
    const min = BALL_R + half;
    if (dist >= min) return;
    let nx: number, ny: number;
    if (dist === 0) {
        const len = Math.sqrt(len2) || 1;
        nx = -aby / len;
        ny = abx / len;
    } else {
        nx = dx / dist;
        ny = dy / dist;
    }
    ball.x = px + nx * min;
    ball.y = py + ny * min;
    const along = ball.vx * nx + ball.vy * ny;
    if (along < 0) {
        ball.vx -= (1 + WALL_BOUNCE) * along * nx;
        ball.vy -= (1 + WALL_BOUNCE) * along * ny;
    }
}

/** Advances the ball one frame on `hole`. Exported so the hole layouts can be checked by simulation. */
export function stepBall(ball: BallState, hole: Hole): StepResult {
    for (let i = 0; i < SUBSTEPS; i++) {
        ball.x += ball.vx / SUBSTEPS;
        ball.y += ball.vy / SUBSTEPS;

        for (const { seg, half } of holeSegments(hole)) collideSegment(ball, seg, half);
        for (const wall of [...(hole.outline ? [] : FRAME), ...hole.walls]) {
            const px = clamp(ball.x, wall.x, wall.x + wall.w);
            const py = clamp(ball.y, wall.y, wall.y + wall.h);
            const dx = ball.x - px;
            const dy = ball.y - py;
            const dist = Math.hypot(dx, dy);
            if (dist >= BALL_R) continue;
            let nx: number, ny: number;
            if (dist === 0) {
                // Center inside the wall (shouldn't happen with substeps) — push out vertically.
                nx = 0;
                ny = ball.y < wall.y + wall.h / 2 ? -1 : 1;
            } else {
                nx = dx / dist;
                ny = dy / dist;
            }
            ball.x += nx * (BALL_R - dist);
            ball.y += ny * (BALL_R - dist);
            const along = ball.vx * nx + ball.vy * ny;
            if (along < 0) {
                ball.vx -= (1 + WALL_BOUNCE) * along * nx;
                ball.vy -= (1 + WALL_BOUNCE) * along * ny;
            }
        }

        for (const b of hole.bumpers) {
            const dx = ball.x - b.x;
            const dy = ball.y - b.y;
            const dist = Math.hypot(dx, dy);
            if (dist === 0 || dist >= b.r + BALL_R) continue;
            const nx = dx / dist;
            const ny = dy / dist;
            ball.x = b.x + nx * (b.r + BALL_R);
            ball.y = b.y + ny * (b.r + BALL_R);
            const along = ball.vx * nx + ball.vy * ny;
            if (along < 0) {
                ball.vx -= (1 + BUMPER_BOUNCE) * along * nx;
                ball.vy -= (1 + BUMPER_BOUNCE) * along * ny;
            }
        }
    }

    const speed = Math.hypot(ball.vx, ball.vy);
    const cdx = hole.cup.x - ball.x;
    const cdy = hole.cup.y - ball.y;
    const cupDist = Math.hypot(cdx, cdy);
    if (cupDist < CUP_R) {
        if (speed < SINK_MAX_SPEED) return "sunk";
        // Too hot: it rattles over the cup and gets knocked off line.
        ball.vx = ball.vx * 0.75 - cdy * 0.04;
        ball.vy = ball.vy * 0.75 + cdx * 0.04;
    } else if (cupDist < CUP_R + 8 && speed < 2.5) {
        // Gentle break toward the cup right at the lip.
        ball.vx += (cdx / cupDist) * 0.12;
        ball.vy += (cdy / cupDist) * 0.12;
    }

    if (hole.water.some((w) => inZone(ball.x, ball.y, w))) return "water";

    const friction = hole.sand.some((s) => inZone(ball.x, ball.y, s)) ? SAND_FRICTION : GRASS_FRICTION;
    ball.vx *= friction;
    ball.vy *= friction;
    if (Math.hypot(ball.vx, ball.vy) < STOP_SPEED) {
        ball.vx = 0;
        ball.vy = 0;
        return "stopped";
    }
    return "rolling";
}

export function shotVelocity(pullX: number, pullY: number): { vx: number; vy: number } | null {
    const dist = Math.hypot(pullX, pullY);
    if (dist < MIN_PULL) return null;
    const power = Math.min(dist, MAX_PULL) / MAX_PULL;
    // The ball goes the opposite way to the pull.
    return { vx: (-pullX / dist) * power * MAX_SHOT_SPEED, vy: (-pullY / dist) * power * MAX_SHOT_SPEED };
}

type Mode = "1p" | "2p";

// Online with a friend (played as the 2-player game): a putt, and the round after it.
interface OnlineShot { x: number; y: number; vx: number; vy: number }
interface OnlineRound { s: number[][]; c: number; h: number; x: number; y: number }

type Phase = "idle" | "aiming" | "rolling" | "between";

interface Golfer {
    name: string;
    color: string;
    strokes: number[]; // per hole
}

interface Tally { p1: number; p2: number }

const TEMPLATE = `
<div class="page-shell">
    <h1>Mini Golf</h1>
    <p id="modeHint">Pull back from the ball to aim — farther pull, harder putt</p>
    <p id="status">Hole 1 · Par 2</p>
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
    <p id="card"></p>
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
    const statusEl = $<HTMLParagraphElement>(shadow, "#status");
    const cardEl = $<HTMLParagraphElement>(shadow, "#card");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const quitBtn = $<HTMLButtonElement>(shadow, "#quitBtn");
    const mode1pBtn = $<HTMLButtonElement>(shadow, "#mode1pBtn");
    const mode2pBtn = $<HTMLButtonElement>(shadow, "#mode2pBtn");
    let course: Hole[] = drawRound();

    function formatVsPar(n: number): string {
        return n === 0 ? "E (par)" : n > 0 ? `+${n}` : String(n);
    }

    let match: OnlineMatch<OnlineShot, OnlineRound> | null = null;
    let mode: Mode = "1p";
    let golfers: Golfer[] = [];
    let current = 0;
    let holeIndex = 0;
    let phase: Phase = "idle";
    let playing = false;
    const ball: BallState = { x: 0, y: 0, vx: 0, vy: 0 };
    let lastRest = { x: 0, y: 0 };
    let pull = { x: 0, y: 0 };
    let banner = "";
    let rafId: number | null = null;
    let betweenTimer: ReturnType<typeof setTimeout> | null = null;
    let splash: { x: number; y: number; t: number } | null = null;

    function hole(): Hole {
        return course[holeIndex];
    }

    function golfer(): Golfer {
        return golfers[current];
    }

    function total(g: Golfer): number {
        return g.strokes.reduce((a, b) => a + b, 0);
    }

    function parSoFar(holes: number): number {
        return course.slice(0, holes).reduce((a, h) => a + h.par, 0);
    }

    function relToPar(g: Golfer): string {
        const diff = total(g) - parSoFar(g.strokes.length);
        return diff === 0 ? "E" : diff > 0 ? `+${diff}` : String(diff);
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
            highScoreEl.textContent = best === null ? "Best: --" : `Best: ${formatVsPar(best)}`;
        } else {
            const t = loadTally();
            highScoreEl.textContent = `Player 1: ${t.p1} | Player 2: ${t.p2}`;
        }
        highScoreEl.classList.remove("is-new-record");
    }

    function updateStatus(): void {
        const h = hole();
        const strokesNow = golfer().strokes[holeIndex] ?? 0;
        const who = mode === "2p" ? `${golfer().name} · ` : "";
        statusEl.textContent = `${who}Hole ${holeIndex + 1}/${course.length} · Par ${h.par} · Stroke ${strokesNow + (phase === "between" ? 0 : 1)}`;
        statusEl.style.color = golfer().color;
        match?.status(current);
        cardEl.textContent = golfers
            .map((g) => `${g.name}: ${total(g)} (${relToPar(g)})`)
            .join("   |   ");
    }

    // A round in progress survives a reload: which holes, everyone's strokes,
    // whose turn, and where the ball lies. Saved whenever the ball is at rest.
    const SAVE_ID = "mini-golf";
    interface Saved { mode: Mode; holes: number[]; golfers: Golfer[]; current: number; holeIndex: number; ball: { x: number; y: number } }
    function persist(): void {
        if (!playing || phase !== "idle") return;
        if (match) {
            match.settled(roundNow(), current);
            return;
        }
        saveGame<Saved>(SAVE_ID, { mode, holes: course.map((h) => HOLES.indexOf(h)), golfers, current, holeIndex, ball: { x: ball.x, y: ball.y } });
    }

    function resume(saved: Saved): boolean {
        const holes = saved.holes.map((i) => HOLES[i]);
        if (holes.some((h) => !h) || !saved.golfers?.length) return false;
        mode = saved.mode;
        mode1pBtn.classList.toggle("active", mode === "1p");
        mode2pBtn.classList.toggle("active", mode === "2p");
        course = holes;
        golfers = saved.golfers;
        current = saved.current;
        holeIndex = saved.holeIndex;
        playing = true;
        phase = "idle";
        banner = "";
        ball.x = saved.ball.x;
        ball.y = saved.ball.y;
        ball.vx = ball.vy = 0;
        lastRest = { x: ball.x, y: ball.y };
        popupEl.classList.add("hidden");
        quitBtn.classList.remove("hidden");
        showBest();
        updateStatus();
        render();
        return true;
    }

    function placeBallAtTee(): void {
        ball.x = hole().tee.x;
        ball.y = hole().tee.y;
        ball.vx = 0;
        ball.vy = 0;
        lastRest = { x: ball.x, y: ball.y };
    }

    function startHoleForCurrent(): void {
        golfer().strokes[holeIndex] = 0;
        placeBallAtTee();
        phase = "idle";
        banner = "";
        updateStatus();
        render();
        persist();
    }

    function finishHole(message: string): void {
        phase = "between";
        banner = message;
        updateStatus();
        render();
        betweenTimer = setTimeout(() => {
            betweenTimer = null;
            // 2-player: the other golfer plays this hole next, then move on.
            if (mode === "2p" && current === 0) {
                current = 1;
                startHoleForCurrent();
                return;
            }
            current = 0;
            holeIndex++;
            if (holeIndex >= course.length) {
                endRound();
                return;
            }
            startHoleForCurrent();
        }, 1400);
    }

    function holeMessage(strokes: number, par: number): string {
        if (strokes === 1) return "Hole in one!";
        const diff = strokes - par;
        if (diff <= -2) return "Eagle!";
        if (diff === -1) return "Birdie!";
        if (diff === 0) return "Par";
        if (diff === 1) return "Bogey";
        return `+${diff}`;
    }

    function shoot(): void {
        const v = shotVelocity(pull.x, pull.y);
        if (!v) {
            phase = "idle";
            render();
            return;
        }
        match?.shoot({ x: ball.x, y: ball.y, ...v });
        putt(v);
    }

    function putt(v: { vx: number; vy: number }): void {
        lastRest = { x: ball.x, y: ball.y };
        ball.vx = v.vx;
        ball.vy = v.vy;
        golfer().strokes[holeIndex]++;
        phase = "rolling";
        playPop();
        updateStatus();
        loop();
    }

    function loop(): void {
        if (rafId !== null) cancelAnimationFrame(rafId);
        const tick = (): void => {
            rafId = null;
            if (!playing || phase !== "rolling") return;
            const result = stepBall(ball, hole());
            if (splash) splash.t++;
            if (result === "sunk") {
                ball.x = hole().cup.x;
                ball.y = hole().cup.y;
                const s = golfer().strokes[holeIndex];
                playSuccess();
                finishHole(holeMessage(s, hole().par));
                return;
            }
            if (result === "water") {
                splash = { x: ball.x, y: ball.y, t: 0 };
                golfer().strokes[holeIndex]++; // penalty stroke
                ball.x = lastRest.x;
                ball.y = lastRest.y;
                ball.vx = 0;
                ball.vy = 0;
                playFail();
                if (!checkStrokeCap()) {
                    phase = "idle";
                    banner = "Splash! +1 stroke";
                    setTimeout(() => { if (banner === "Splash! +1 stroke") { banner = ""; render(); } }, 1100);
                    updateStatus();
                    persist();
                }
                render();
                return;
            }
            if (result === "stopped") {
                if (!checkStrokeCap()) {
                    phase = "idle";
                    updateStatus();
                    persist();
                }
                render();
                return;
            }
            render();
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
    }

    // After MAX_STROKES without holing out, the hole is scored at the cap.
    function checkStrokeCap(): boolean {
        if (golfer().strokes[holeIndex] < MAX_STROKES) return false;
        golfer().strokes[holeIndex] = MAX_STROKES;
        finishHole(`Max ${MAX_STROKES} strokes`);
        return true;
    }

    // --- Online with a friend ---

    const roundNow = (): OnlineRound => ({ s: golfers.map((g) => [...g.strokes]), c: current, h: Math.min(holeIndex, course.length - 1), x: Math.round(ball.x * 100) / 100, y: Math.round(ball.y * 100) / 100 });

    function showOnlineEnd(): void {
        stopAll();
        phase = "idle";
        updateStatus();
        statusEl.textContent = "Round complete";
        statusEl.style.color = "";
        const [a, b] = golfers.map(total);
        const winner = a < b ? 0 : 1;
        popupMessageEl.textContent = a === b ? `Tie at ${a} strokes!` : `${match!.wins(winner)} ${Math.min(a, b)} strokes to ${Math.max(a, b)}`;
        highScoreEl.textContent = "";
        actionBtn.textContent = "Rematch";
        popupEl.classList.remove("hidden");
        if (a !== b && match!.you !== winner) playFail();
        else playSuccess();
        render();
    }

    function startOnline(id: string): void {
        setMode("2p");
        match = new OnlineMatch<OnlineShot, OnlineRound>(shadow, id, "mini-golf", {
            start: (rand) => {
                beginRound(rand);
                quitBtn.classList.add("hidden");
            },
            shot: (shot) => {
                ball.x = shot.x;
                ball.y = shot.y;
                banner = "";
                putt(shot);
            },
            state: (r, over) => {
                stopAll();
                r.s.forEach((strokes, i) => { golfers[i].strokes = [...strokes]; });
                current = r.c;
                holeIndex = r.h;
                ball.x = r.x;
                ball.y = r.y;
                ball.vx = ball.vy = 0;
                lastRest = { x: r.x, y: r.y };
                banner = "";
                if (over) return showOnlineEnd();
                popupEl.classList.add("hidden");
                playing = true;
                phase = "idle";
                updateStatus();
                render();
            },
            changed: () => { if (playing) updateStatus(); },
            stopped: (text) => {
                stopAll();
                phase = "idle";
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

    function endRound(): void {
        if (match) {
            holeIndex = course.length - 1;
            if (match.settled(roundNow(), current, true)) showOnlineEnd();
            return;
        }
        playing = false;
        clearGame(SAVE_ID);
        phase = "idle";
        // Stay on the last hole for the board behind the popup.
        holeIndex = course.length - 1;
        current = 0;
        quitBtn.classList.add("hidden");
        updateStatus();
        statusEl.textContent = "Round complete";
        statusEl.style.color = "";
        if (mode === "1p") {
            const t = total(golfers[0]);
            const vsPar = t - parSoFar(course.length);
            const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, vsPar, "min");
            highScoreEl.textContent = isNewRecord ? `New Best: ${formatVsPar(best)}!` : `Best: ${formatVsPar(best)}`;
            highScoreEl.classList.toggle("is-new-record", isNewRecord);
            popupMessageEl.textContent = `Round over: ${t} strokes (${relToPar(golfers[0])})`;
        } else {
            const [a, b] = golfers.map(total);
            const t = loadTally();
            let msg: string;
            if (a === b) msg = `Tie at ${a} strokes!`;
            else {
                const winner = a < b ? 1 : 2;
                if (winner === 1) t.p1++;
                else t.p2++;
                saveTally(t);
                msg = `Player ${winner} wins, ${Math.min(a, b)} to ${Math.max(a, b)}!`;
            }
            popupMessageEl.textContent = msg;
            highScoreEl.textContent = `Player 1: ${t.p1} | Player 2: ${t.p2}`;
        }
        actionBtn.textContent = "Play Again";
        popupEl.classList.remove("hidden");
        playSuccess();
    }

    function beginRound(rand?: () => number): void {
        stopAll();
        golfers = mode === "1p"
            ? [{ name: "You", color: "var(--accent-blue-light)", strokes: [] }]
            : [
                { name: match?.nameOf(0) ?? "Player 1", color: "var(--accent-blue-light)", strokes: [] },
                { name: match?.nameOf(1) ?? "Player 2", color: "var(--accent-purple-light)", strokes: [] },
            ];
        current = 0;
        holeIndex = 0;
        course = drawRound(rand);
        playing = true;
        popupEl.classList.add("hidden");
        quitBtn.classList.remove("hidden");
        startHoleForCurrent();
    }

    function stopAll(): void {
        playing = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
        if (betweenTimer) clearTimeout(betweenTimer);
        betweenTimer = null;
    }

    function quit(): void {
        stopAll();
        clearGame(SAVE_ID);
        holeIndex = 0;
        golfers = [{ name: mode === "1p" ? "You" : "Player 1", color: "var(--accent-blue-light)", strokes: [] }];
        current = 0;
        phase = "idle";
        banner = "";
        placeBallAtTee();
        statusEl.textContent = `Hole 1/${course.length} · Par ${course[0].par}`;
        cardEl.textContent = "";
        quitBtn.classList.add("hidden");
        showBest();
        popupMessageEl.textContent = "Ready?";
        actionBtn.textContent = "Start";
        popupEl.classList.remove("hidden");
        render();
    }

    // --- Rendering ----------------------------------------------------------

    function traceOutline(o: [number, number][]): void {
        ctx.beginPath();
        ctx.moveTo(o[0][0], o[0][1]);
        for (let i = 1; i < o.length; i++) ctx.lineTo(o[i][0], o[i][1]);
        ctx.closePath();
    }

    function zonePath(z: Zone): void {
        ctx.beginPath();
        if ("r" in z) ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2);
        else ctx.roundRect(z.x, z.y, z.w, z.h, Math.min(16, z.w / 2, z.h / 2));
    }

    // A dip filled with something: the fill, then an inner shadow along the
    // top-left lip so it looks sunk below the turf.
    function sunken(z: Zone, fill: string | CanvasPattern, rim: string, depth: number): void {
        zonePath(z);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.save();
        zonePath(z);
        ctx.clip();
        ctx.shadowColor = "rgba(0,0,0,0.5)";
        ctx.shadowBlur = depth;
        ctx.shadowOffsetX = depth * 0.35;
        ctx.shadowOffsetY = depth * 0.5;
        ctx.strokeStyle = "rgba(0,0,0,0.6)";
        ctx.lineWidth = depth;
        zonePath(z);
        ctx.stroke();
        ctx.restore();
        zonePath(z);
        ctx.strokeStyle = rim;
        ctx.lineWidth = 1.5;
        ctx.stroke();
    }

    // Pressure-treated timber: a beam with grain running along its length,
    // a lit top edge and a shadow on the turf.
    function timberRect(wall: Rect): void {
        const along = wall.w >= wall.h;
        softShadow(ctx, () => {
            ctx.fillStyle = "#6b4a2c";
            ctx.fillRect(wall.x, wall.y, wall.w, wall.h);
        }, { blur: 6, dx: 3, dy: 5, color: "rgba(0,0,0,0.45)" });
        ctx.fillStyle = texture(ctx, "wood", { scale: 0.5, rotate: along ? 0 : Math.PI / 2, tint: "#e8c9a0" });
        ctx.fillRect(wall.x, wall.y, wall.w, wall.h);
        const g = along ? ctx.createLinearGradient(0, wall.y, 0, wall.y + wall.h) : ctx.createLinearGradient(wall.x, 0, wall.x + wall.w, 0);
        g.addColorStop(0, "rgba(255,240,210,0.35)");
        g.addColorStop(0.5, "rgba(0,0,0,0)");
        g.addColorStop(1, "rgba(0,0,0,0.35)");
        ctx.fillStyle = g;
        ctx.fillRect(wall.x, wall.y, wall.w, wall.h);
        ctx.strokeStyle = "rgba(40,25,10,0.6)";
        ctx.lineWidth = 1;
        ctx.strokeRect(wall.x + 0.5, wall.y + 0.5, wall.w - 1, wall.h - 1);
    }

    function timberLine(x1: number, y1: number, x2: number, y2: number, width: number): void {
        const angle = Math.atan2(y2 - y1, x2 - x1);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        softShadow(ctx, () => {
            ctx.strokeStyle = "#6b4a2c"; ctx.lineWidth = width;
            ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        }, { blur: 6, dx: 3, dy: 5, color: "rgba(0,0,0,0.45)" });
        ctx.strokeStyle = texture(ctx, "wood", { scale: 0.5, rotate: angle, tint: "#e8c9a0" });
        ctx.lineWidth = width;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.strokeStyle = "rgba(255,240,210,0.25)";
        ctx.lineWidth = width * 0.3;
        const nx = Math.sin(angle) * width * 0.22, ny = -Math.cos(angle) * width * 0.22;
        ctx.beginPath(); ctx.moveTo(x1 + nx, y1 + ny); ctx.lineTo(x2 + nx, y2 + ny); ctx.stroke();
    }

    function render(): void {
        const h = hole();
        // Animation clock for water and the flag (in 60fps frames). The game only
        // redraws while something moves, so these animate during play.
        const frame = performance.now() / (1000 / 60);
        const turf = (): void => {
            ctx.fillStyle = texture(ctx, "turf", { scale: 0.9, tint: "#cfe8b0" });
            ctx.fill();
            // Mowing stripes across the green.
            ctx.save();
            ctx.clip();
            ctx.fillStyle = "rgba(255,255,255,0.06)";
            for (let y = 0; y < CANVAS_H; y += 64) ctx.fillRect(0, y, CANVAS_W, 32);
            // Sun from the top-left, softer toward the bottom.
            const sun = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
            sun.addColorStop(0, "rgba(255,250,220,0.08)");
            sun.addColorStop(1, "rgba(0,30,10,0.18)");
            ctx.fillStyle = sun;
            ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
            ctx.restore();
        };
        if (h.outline) {
            // Off the course: bark mulch with a few shrubs; then the shaped green.
            ctx.fillStyle = texture(ctx, "dirt", { scale: 0.7, tint: "#b08a6a" });
            ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
            ctx.save();
            // Clip to the mulch only: the whole canvas minus the course shape.
            ctx.beginPath();
            ctx.rect(0, 0, CANVAS_W, CANVAS_H);
            h.outline.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
            ctx.closePath();
            ctx.clip("evenodd");
            for (let i = 0; i < 14; i++) {
                const sx = (i * 137.5 + 40) % CANVAS_W, sy = (i * 89 + 30) % CANVAS_H, sr = 10 + (i * 7) % 9;
                softShadow(ctx, () => {
                    ctx.fillStyle = sphereGradient(ctx, sx, sy, sr, "#3f7a35", { light: "#8cc46a", dark: "#1f3f1a" });
                    ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
                }, { blur: 6, dx: 4, dy: 5, color: "rgba(0,0,0,0.45)" });
            }
            ctx.restore();
            traceOutline(h.outline);
            turf();
        } else {
            ctx.beginPath();
            ctx.rect(0, 0, CANVAS_W, CANVAS_H);
            turf();
        }

        // Bunkers and ponds sit below the turf.
        for (const z of h.sand) sunken(z, texture(ctx, "sand", { scale: 0.7 }), "rgba(120,95,50,0.6)", 8);
        for (const z of h.water) {
            sunken(z, texture(ctx, "water", { scale: 1.2, dx: frame * 0.05, dy: frame * 0.02 }), "rgba(120,110,100,0.9)", 10);
            ctx.save();
            zonePath(z);
            ctx.clip();
            ctx.globalAlpha = 0.25;
            ctx.fillStyle = texture(ctx, "caustics", { scale: 0.8, dx: frame * 0.15, dy: frame * 0.05 });
            ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
            ctx.restore();
            // Stone edging round the pond.
            zonePath(z);
            ctx.strokeStyle = texture(ctx, "rock", { scale: 0.4, tint: "#e6ded0" });
            ctx.lineWidth = 4;
            ctx.stroke();
        }

        // Tee: a rubber mat set into the turf.
        softShadow(ctx, () => {
            ctx.fillStyle = "#2d3a2a";
            ctx.beginPath(); ctx.roundRect(h.tee.x - 16, h.tee.y - 7, 32, 14, 3); ctx.fill();
        }, { blur: 2, dx: 1, dy: 1, color: "rgba(0,0,0,0.4)" });
        ctx.fillStyle = "rgba(255,255,255,0.18)";
        for (let x = -12; x <= 12; x += 4) { ctx.beginPath(); ctx.arc(h.tee.x + x, h.tee.y, 1, 0, Math.PI * 2); ctx.fill(); }

        // Cup: a hole with depth and a white liner, the flag's shadow on the
        // turf, then the flagstick and a cloth flag rippling in the wind.
        const cup = ctx.createRadialGradient(h.cup.x + 2, h.cup.y + 3, 1, h.cup.x, h.cup.y, CUP_R);
        cup.addColorStop(0, "#050505");
        cup.addColorStop(0.75, "#141414");
        cup.addColorStop(1, "#3a3a3a");
        ctx.fillStyle = cup;
        ctx.beginPath(); ctx.arc(h.cup.x, h.cup.y, CUP_R, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "rgba(245,245,245,0.85)";
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(h.cup.x, h.cup.y, CUP_R - 1, Math.PI * 0.9, Math.PI * 2.1); ctx.stroke();
        // The flag stands upright, so it's drawn after the rails (see below).
        const drawFlag = (): void => {
            if (phase === "between" && ball.x === h.cup.x && ball.y === h.cup.y) return;
            const wave = Math.sin(frame * 0.12);
            // Shadow of the pole and flag, thrown down-right.
            ctx.strokeStyle = "rgba(0,0,0,0.22)";
            ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.moveTo(h.cup.x, h.cup.y); ctx.lineTo(h.cup.x + 26, h.cup.y + 18); ctx.stroke();
            ctx.fillStyle = "rgba(0,0,0,0.18)";
            ctx.beginPath(); ctx.moveTo(h.cup.x + 26, h.cup.y + 18); ctx.lineTo(h.cup.x + 46, h.cup.y + 24 + wave * 2); ctx.lineTo(h.cup.x + 34, h.cup.y + 32); ctx.closePath(); ctx.fill();
            // Pole.
            const pole = ctx.createLinearGradient(h.cup.x - 1.5, 0, h.cup.x + 1.5, 0);
            pole.addColorStop(0, "#ffffff"); pole.addColorStop(1, "#9ca3af");
            ctx.strokeStyle = pole;
            ctx.lineWidth = 2.6;
            ctx.lineCap = "round";
            ctx.beginPath(); ctx.moveTo(h.cup.x, h.cup.y); ctx.lineTo(h.cup.x, h.cup.y - 46); ctx.stroke();
            // Flag cloth.
            const top = h.cup.y - 46;
            const flag = ctx.createLinearGradient(h.cup.x, 0, h.cup.x + 26, 0);
            flag.addColorStop(0, "#e11d48"); flag.addColorStop(0.5, "#fb7185"); flag.addColorStop(1, "#be123c");
            ctx.fillStyle = flag;
            ctx.beginPath();
            ctx.moveTo(h.cup.x, top);
            ctx.quadraticCurveTo(h.cup.x + 12, top - 3 + wave * 3, h.cup.x + 25, top + 7 + wave * 2);
            ctx.quadraticCurveTo(h.cup.x + 12, top + 13 - wave * 3, h.cup.x, top + 16);
            ctx.closePath();
            ctx.fill();
        };

        // Rails and walls are timber.
        if (h.outline) {
            const o = h.outline;
            for (let i = 0; i < o.length; i++) {
                const [x1, y1] = o[i], [x2, y2] = o[(i + 1) % o.length];
                timberLine(x1, y1, x2, y2, 11);
            }
        }
        for (const seg of h.segments ?? []) timberLine(seg.x1, seg.y1, seg.x2, seg.y2, SEGMENT_HALF_THICKNESS * 2 + 2);
        for (const wall of [...(h.outline ? [] : FRAME), ...h.walls]) timberRect(wall);
        // Bumpers: red rubber posts with a steel cap.
        for (const b of h.bumpers) {
            softShadow(ctx, () => {
                ctx.fillStyle = sphereGradient(ctx, b.x, b.y, b.r, "#d62839", { light: "#ff8a8a", dark: "#6b0f17" });
                ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
            }, { blur: 7, dx: 4, dy: 6, color: "rgba(0,0,0,0.45)" });
            ctx.fillStyle = sphereGradient(ctx, b.x, b.y, b.r * 0.45, "#cbd5e1", { light: "#ffffff", dark: "#64748b" });
            ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.45, 0, Math.PI * 2); ctx.fill();
        }
        drawFlag();

        if (splash && splash.t < 30) {
            const k = splash.t / 30;
            ctx.strokeStyle = `rgba(230, 245, 255, ${1 - k})`;
            ctx.lineWidth = 2;
            for (const d of [0, 7]) {
                ctx.beginPath();
                ctx.arc(splash.x, splash.y, 4 + splash.t * 0.9 + d, 0, Math.PI * 2);
                ctx.stroke();
            }
        }

        // Aim guide: dotted line the way the ball will go, length = power.
        if (phase === "aiming") {
            const v = shotVelocity(pull.x, pull.y);
            if (v) {
                const power = Math.hypot(v.vx, v.vy) / MAX_SHOT_SPEED;
                const len = 40 + power * 150;
                const dirX = v.vx / Math.hypot(v.vx, v.vy);
                const dirY = v.vy / Math.hypot(v.vx, v.vy);
                ctx.fillStyle = "rgba(242, 240, 251, 0.85)";
                for (let d = 14; d < len; d += 12) {
                    ctx.beginPath();
                    ctx.arc(ball.x + dirX * d, ball.y + dirY * d, 2.5, 0, Math.PI * 2);
                    ctx.fill();
                }
                // Power bar
                const barW = 120;
                bubblyRect(ctx, CANVAS_W / 2 - barW / 2, CANVAS_H - 16, barW, 8, { fill: "rgba(10, 8, 23, 0.6)", radius: 4, lineWidth: 1.5 });
                const color = power < 0.5 ? CANVAS_COLORS.success : power < 0.8 ? CANVAS_COLORS.warning : CANVAS_COLORS.danger;
                if (power > 0.02) bubblyRect(ctx, CANVAS_W / 2 - barW / 2, CANVAS_H - 16, barW * power, 8, { fill: color, radius: 4, lineWidth: 1.5 });
            }
        }

        if (!(phase === "between" && ball.x === h.cup.x && ball.y === h.cup.y)) {
            // Golf ball: soft shadow, white sphere, a sprinkle of dimples.
            softShadow(ctx, () => {
                ctx.fillStyle = "#f4f4f4";
                ctx.beginPath(); ctx.arc(ball.x, ball.y, BALL_R, 0, Math.PI * 2); ctx.fill();
            }, { blur: 4, dx: 2.5, dy: 3.5, color: "rgba(0,0,0,0.45)" });
            ctx.fillStyle = sphereGradient(ctx, ball.x, ball.y, BALL_R, "#f2f2f2", { light: "#ffffff", dark: "#a8acb3" });
            ctx.beginPath(); ctx.arc(ball.x, ball.y, BALL_R, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "rgba(0,0,0,0.09)";
            for (let i = 0; i < 9; i++) {
                const a = i * 2.4, d = BALL_R * (0.25 + (i % 3) * 0.22);
                ctx.beginPath(); ctx.arc(ball.x + Math.cos(a) * d, ball.y + Math.sin(a) * d, 0.9, 0, Math.PI * 2); ctx.fill();
            }
        }

        if (banner) {
            ctx.fillStyle = "rgba(10, 8, 23, 0.6)";
            ctx.fillRect(0, CANVAS_H / 2 - 36, CANVAS_W, 60);
            ctx.fillStyle = CANVAS_COLORS.warning;
            ctx.font = canvasFont(32, 700);
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(banner, CANVAS_W / 2, CANVAS_H / 2 - 6);
            ctx.textAlign = "left";
            ctx.textBaseline = "alphabetic";
        }
    }

    // --- Input --------------------------------------------------------------

    function toLogical(event: PointerEvent): { x: number; y: number } {
        const rect = canvas.getBoundingClientRect();
        return {
            x: ((event.clientX - rect.left) / rect.width) * CANVAS_W,
            y: ((event.clientY - rect.top) / rect.height) * CANVAS_H,
        };
    }

    // Pull can start anywhere on the course — only the drag vector matters,
    // so a fingertip doesn't cover the ball on small screens.
    let dragStart: { x: number; y: number } | null = null;

    function onPointerDown(event: PointerEvent): void {
        if (!playing || phase !== "idle" || (match && !match.yours(current))) return;
        canvas.setPointerCapture(event.pointerId);
        dragStart = toLogical(event);
        pull = { x: 0, y: 0 };
        phase = "aiming";
        render();
    }

    function onPointerMove(event: PointerEvent): void {
        if (phase !== "aiming" || !dragStart) return;
        const p = toLogical(event);
        pull = { x: p.x - dragStart.x, y: p.y - dragStart.y };
        render();
    }

    function onPointerUp(): void {
        if (phase !== "aiming") return;
        dragStart = null;
        shoot();
    }

    function onPointerCancel(): void {
        if (phase !== "aiming") return;
        dragStart = null;
        phase = "idle";
        render();
    }

    function setMode(next: Mode): void {
        mode = next;
        mode1pBtn.classList.toggle("active", mode === "1p");
        mode2pBtn.classList.toggle("active", mode === "2p");
        quit();
    }

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerCancel);
    actionBtn.addEventListener("click", () => (match ? void match.rematch() : beginRound()));
    quitBtn.addEventListener("click", quit);
    mode1pBtn.addEventListener("click", () => setMode("1p"));
    mode2pBtn.addEventListener("click", () => setMode("2p"));
    const room = takeOnlineRoom("mini-golf");
    const saved = room ? null : loadGame<Saved>(SAVE_ID);
    if (room) startOnline(room);
    else if (!(saved && resume(saved))) setMode("1p");

    return () => {
        match?.quit();
        stopAll();
        destroyCanvas();
    };
}
