import { $ } from "../../src/dom";
import {
    canvasFont,
    setupResponsiveCanvas,
    CANVAS_COLORS,
} from "../../shared/canvas-theme";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { wireDifficultyButtons, type Difficulty } from "../../shared/difficulty";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";
import { texture } from "../../shared/realism";

// Retro-style arcade football, 11 on 11, top-down, driving left to right.
// Call a play from the playbook, snap, then either throw (tap a spot),
// scramble, or run behind your blockers. Linemen engage and eventually shed
// blocks, linebackers can blitz, tacklers can be broken. After a touchdown
// choose a kick (timing meter) or a live 2-point play. Four downs to make
// ten yards; on 4th down go for it, punt, or kick. The opponent's drives
// are simulated between yours.

// The simulation works in "field" coordinates: x across the field (0..400 px,
// sideline to sideline) and yards upfield. It's drawn rotated so the offense
// drives left to right on a wide canvas: field x runs down the screen and
// upfield runs right. CANVAS_W/H below are the field-frame view size.
const CANVAS_W = 400;
const CANVAS_H = 640;
const VIEW_W = 640; // actual canvas size
const VIEW_H = 400;
export const YARD = 12; // px per yard (upfield)
export const FIELD_L = 20;
export const FIELD_R = 380;
const MID_X = 200;
const STEP_MS = 1000 / 60;
const POSSESSIONS = 6;
const TALLY_KEY_PREFIX = "ai-games:gridiron-drive:tally";

// Speeds (px per frame)
const WR_SPEED = 2.1;
const CARRIER_SPEED = 2.0;
const BALL_SPEED = 7;
const BLOCKER_SPEED = 2.0;
const ENGAGE_DIST = 13;
const TACKLE_DIST = 12;
const PUSH = 0.16; // how fast an engaged defender drives his blocker back
const FAKE_FRAMES = 28; // play-action fake
const HANDOFF_FRAMES = 16;
const THROW_SCALE = 3; // drag-back distance (screen px) -> throw distance
const MAX_PULL = 170;
const MIN_PULL = 12;

// Difficulty: defender speed vs. receivers, reaction delay (frames) when the
// ball is thrown, opponent drive strength, coverage cushion, how long blocks
// hold, blitz rate, broken-tackle chance, and kick-meter speed.
const DEF_SPEED: Record<Difficulty, number> = { easy: 0.82, medium: 0.88, hard: 0.92 };
const DEF_REACTION: Record<Difficulty, number> = { easy: 22, medium: 15, hard: 12 };
const OPP_TD_BASE: Record<Difficulty, number> = { easy: 0.18, medium: 0.26, hard: 0.34 };
// Where a cornerback shadows his receiver, in yards upfield of him:
// trailing (negative) leaves throwing windows; over the top takes them away.
const CB_CUSHION: Record<Difficulty, number> = { easy: -0.7, medium: -0.4, hard: -0.3 };
const SHED_PASS: Record<Difficulty, number> = { easy: 170, medium: 135, hard: 110 };
const SHED_RUN: Record<Difficulty, number> = { easy: 80, medium: 68, hard: 58 };
// Pursuit speed of the ball carrier's chasers, as a fraction of the carrier's speed.
const PURSUIT: Record<Difficulty, number> = { easy: 0.94, medium: 0.96, hard: 0.975 };
// Defensive backs are the fastest players on the field: in pursuit they're a
// touch quicker than the ball carrier, so a catch in front of one isn't a
// free touchdown; he can run you down from behind.
const DB_PURSUIT: Record<Difficulty, number> = { easy: 0.99, medium: 1.03, hard: 1.06 };
const BLITZ_CHANCE: Record<Difficulty, number> = { easy: 0.1, medium: 0.2, hard: 0.3 };
const BROKEN_TACKLE: Record<Difficulty, number> = { easy: 0.3, medium: 0.2, hard: 0.14 };
const KICK_SPEED: Record<Difficulty, number> = { easy: 0.03, medium: 0.038, hard: 0.048 };
const FUMBLE: Record<Difficulty, number> = { easy: 0.015, medium: 0.025, hard: 0.04 }; // per hard hit
const JUKE_FRAMES = 16;
const JUKE_COOLDOWN = 75;
export type Look = "Man" | "Cover 2" | "Cover 3" | "Blitz";
export const LOOKS: Look[] = ["Man", "Cover 2", "Cover 3", "Blitz"];
// Bot QB: how long he reads before throwing (frames), how open a man must be (px), throw error (px).
const BOT_READ: Record<Difficulty, number> = { easy: 36, medium: 40, hard: 42 };
const BOT_NOISE: Record<Difficulty, number> = { easy: 40, medium: 22, hard: 8 }; // how badly he misjudges who's best
const BOT_THINK: Record<Difficulty, number> = { easy: 16, medium: 9, hard: 5 }; // frames between a carrier's lane choices
const BOT_OPEN: Record<Difficulty, number> = { easy: 30, medium: 22, hard: 16 };
const BOT_ERR: Record<Difficulty, number> = { easy: 15, medium: 9, hard: 5 };
const BOT_JUKE: Record<Difficulty, number> = { easy: 0.15, medium: 0.3, hard: 0.45 };
const BOT_WILD: Record<Difficulty, number> = { easy: 0.3, medium: 0.22, hard: 0.15 }; // chance of a bad throw
// Your defensive teammates' extra closing speed when you're on defense.
const DEF_BOOST: Record<Difficulty, number> = { easy: 1.07, medium: 1.035, hard: 1.0 };
const DIVE_FRAMES = 12;
const DIVE_REACH = 21;

export type Phase = "presnap" | "handoff" | "dropback" | "ballAir" | "run" | "dead";
export type Role = "qb" | "rb" | "wr" | "te" | "ol" | "dl" | "lb" | "cb" | "s";
export type RouteName = "go" | "slant" | "out" | "post" | "corner" | "curl" | "drag" | "flatUp" | "flatDown" | "screen" | "block";
type Spot = "X" | "S" | "Z" | "TE" | "RB"; // X/Z split ends, S slot

export interface PlayCall {
    name: string;
    kind: "pass" | "run";
    routes?: Record<Spot, RouteName>;
    playAction?: boolean;
    gapX?: number; // run plays: where the back aims
}

export const PLAYBOOK: PlayCall[] = [
    { name: "Four Verticals", kind: "pass", routes: { X: "go", S: "go", Z: "go", TE: "curl", RB: "block" } },
    { name: "Slants", kind: "pass", routes: { X: "slant", S: "out", Z: "slant", TE: "flatDown", RB: "flatUp" } },
    { name: "Mesh", kind: "pass", routes: { X: "drag", S: "post", Z: "drag", TE: "curl", RB: "flatDown" } },
    { name: "Smash", kind: "pass", routes: { X: "curl", S: "corner", Z: "curl", TE: "out", RB: "block" } },
    { name: "Play Action", kind: "pass", playAction: true, routes: { X: "post", S: "drag", Z: "go", TE: "corner", RB: "block" } },
    { name: "Inside Run", kind: "run", gapX: 200 },
    { name: "Outside Sweep", kind: "run", gapX: 330 },
    { name: "Counter", kind: "run", gapX: 115 },
    { name: "RB Screen", kind: "pass", routes: { X: "go", S: "go", Z: "go", TE: "block", RB: "screen" } },
];

export interface Mover {
    x: number;
    yd: number; // yards from your own goal line (upfield is +)
    vx: number;
    vy: number; // px/frame, in field-x and upfield-px
    role: Role;
    routeName?: RouteName;
    route?: { x: number; yd: number }[];
    leg: number;
    cover: Mover | null; // man coverage
    zone: { x: number; yd: number } | null;
    deep: boolean;
    blitz: boolean;
    assign: Mover | null; // blocker -> defender he's blocking
    blockedBy: Mover | null;
    shed: number; // frames until an engaged defender breaks free
    free: number; // frames a defender who just shed can't be re-blocked
    stun: number; // after a missed tackle
    tried: boolean; // already missed one tackle this play
    slow: number; // carrier stumbling after a broken tackle
    spd: number; // per-player speed factor (a little variety every snap)
    cushion: number; // per-defender adjustment to his coverage cushion (yards)
    juke: number; // frames left in a juke cut (ball carrier)
}

export interface Play {
    los: number; // line of scrimmage (yards)
    call: PlayCall;
    phase: Phase;
    qb: Mover;
    rb: Mover;
    eligible: Mover[]; // X, S, Z, TE, RB
    offense: Mover[]; // all 11
    defs: Mover[]; // all 11
    ball: { x: number; yd: number; tx: number; tyd: number; t: number; dur: number; sx: number; syd: number } | null;
    target: Mover | null; // receiver the ball is thrown to
    carrier: Mover | null;
    frames: number;
    throwFrame: number;
    runFrame: number; // frame the current ball carrier got the ball
    userSteered: boolean;
    thrown: boolean;
    caught: boolean;
    broken: number;
    result: null | { kind: "incomplete" | "int" | "sack" | "td" | "tackle" | "oob" | "safety" | "fumble"; yd: number };
    look: Look; // the defense's call this snap
    jukeCd: number;
    jukes: number;
    fumbleKept: boolean; // ball came loose but the offense fell on it
    lateral: boolean; // the ball in the air is a backward pitch, not a pass
    laterals: number;
    qbGoal: { x: number; yd: number } | null; // where you're walking the QB in the pocket
    userDef: boolean; // you're on defense: the offense is the bot
    user: Mover | null; // the defender you control
    userGoal: { x: number; yd: number } | null; // where you're steering him (null: AI plays him)
    dive: number; // frames left in your dive
    flag: null | { on: "off" | "def"; name: string; yd: number; spot?: number };
    botSteer: number;
    botJuked: boolean;
    readJitter: number;
    tackler: Mover | null; // who made the tackle, sack or interception
}

function mk(role: Role, x: number, yd: number): Mover {
    return { x, yd, vx: 0, vy: 0, role, leg: 0, cover: null, zone: null, deep: false, blitz: false, assign: null, blockedBy: null, shed: 0, free: 0, stun: 0, tried: false, slow: 0, spd: 1, cushion: 0, juke: 0 };
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const clampX = (x: number): number => clamp(x, FIELD_L + 10, FIELD_R - 10);

function routePoints(name: RouteName, x: number, yd: number): { x: number; yd: number }[] | undefined {
    const inward = x < MID_X ? 1 : -1;
    const pts = (list: [number, number][]) => list.map(([dx, dy]) => ({ x: clampX(x + dx), yd: Math.min(108, yd + dy) }));
    switch (name) {
        case "go": return pts([[0, 30]]);
        case "slant": return pts([[0, 3], [inward * 110, 13], [inward * 170, 18]]);
        case "out": return pts([[0, 8], [-inward * 150, 8]]);
        case "post": return pts([[0, 10], [inward * 90, 28]]);
        case "corner": return pts([[0, 10], [-inward * 100, 24]]);
        case "curl": return pts([[0, 11], [inward * 10, 8.5]]);
        case "drag": return pts([[0, 2], [inward * 240, 4]]);
        case "flatUp": return pts([[-50, 1], [-170, 3]]);
        case "flatDown": return pts([[50, 1], [170, 3]]);
        case "screen": return pts([[70, 1.5], [110, 2.5]]);
        case "block": return undefined;
    }
}

export function setupPlay(los: number, call: PlayCall, diff: Difficulty = "medium", rand: () => number = Math.random, forceLook?: Look, userDef = false): Play {
    const X = mk("wr", 45, los), S = mk("wr", 110, los), Z = mk("wr", 355, los);
    const TE = mk("te", 262, los - 0.8), RB = mk("rb", 222, los - 5);
    const qb = mk("qb", MID_X, los - 5);
    const ol = [160, 180, 200, 220, 240].map((x) => mk("ol", x, los - 0.6));
    const spots: Record<Spot, Mover> = { X, S, Z, TE, RB };
    if (call.kind === "pass" && call.routes) {
        for (const k of Object.keys(spots) as Spot[]) {
            const m = spots[k];
            m.routeName = call.routes[k];
            m.route = routePoints(m.routeName, m.x, m.yd);
        }
    }

    const deepY = (d: number): number => Math.min(los + d, 108);
    const dl = [168, 190, 212, 234].map((x) => mk("dl", x, los + 1.2));
    const lbW = mk("lb", 150, deepY(5)), lbM = mk("lb", MID_X, deepY(5)), lbS = mk("lb", 255, deepY(5));
    const cb1 = mk("cb", 52, deepY(6)), cb2 = mk("cb", 348, deepY(6));
    const s1 = mk("s", 115, deepY(8)), s2 = mk("s", MID_X, deepY(15));
    cb1.cover = X;
    cb2.cover = Z;
    s1.cover = S;
    lbS.cover = TE;
    lbW.cover = RB;
    s2.deep = true;
    lbM.zone = { x: MID_X, yd: deepY(6) };
    // The defense's call: man-to-man, two deep safeties with zones underneath, or a blitz.
    const roll = rand();
    const look: Look = forceLook ?? (roll < BLITZ_CHANCE[diff] * 1.4 ? "Blitz" : roll < BLITZ_CHANCE[diff] * 1.4 + 0.27 ? "Cover 2" : roll < BLITZ_CHANCE[diff] * 1.4 + 0.45 ? "Cover 3" : "Man");
    if (look === "Blitz") {
        lbM.blitz = true;
        lbS.blitz = true;
        lbS.cover = null;
    } else if (look === "Cover 2") {
        s1.cover = null;
        s2.deep = false;
        s1.zone = { x: 120, yd: deepY(15) };
        s2.zone = { x: 280, yd: deepY(15) };
        cb1.cover = cb2.cover = null;
        cb1.zone = { x: 70, yd: deepY(5) };
        cb2.zone = { x: 330, yd: deepY(5) };
    } else if (look === "Cover 3") {
        // Three deep thirds (both corners and the free safety), four underneath.
        cb1.cover = cb2.cover = s1.cover = lbS.cover = lbW.cover = null;
        s2.deep = false;
        cb1.zone = { x: 70, yd: deepY(15) };
        cb2.zone = { x: 330, yd: deepY(15) };
        s2.zone = { x: MID_X, yd: deepY(17) };
        s1.zone = { x: 95, yd: deepY(6) };
        lbW.zone = { x: 155, yd: deepY(5) };
        lbS.zone = { x: 290, yd: deepY(6) };
    }
    // A linebacker whose man stays in to block drops into a short zone instead.
    for (const d of [lbW, lbS]) {
        if (d.cover && d.cover.routeName === "block") {
            d.zone = { x: d.x, yd: deepY(6) };
            d.cover = null;
        }
    }

    // Blocking assignments: the line takes the front four; on runs the
    // extra lineman, tight end and receivers block the second level too.
    ol.forEach((o, i) => { if (i < 4) o.assign = dl[i]; });
    if (call.kind === "run") {
        X.assign = cb1;
        Z.assign = cb2;
        if ((call.gapX ?? MID_X) < 160) {
            // Run to the left: the right guard pulls through the hole for the weak backer,
            // the tight end climbs to the middle backer, the slot takes the safety.
            ol[4].assign = lbW;
            TE.assign = lbM;
            S.assign = s1;
        } else {
            ol[4].assign = lbM;
            TE.assign = lbS;
            S.assign = lbW; // the slot crack-blocks the weak-side backer
        }
    }

    // Variety: nobody runs or lines up exactly the same way every snap.
    const defs = [...dl, lbW, lbM, lbS, cb1, cb2, s1, s2];
    for (const d of defs) {
        d.spd = 0.95 + rand() * 0.1;
        d.cushion = (rand() - 0.5) * 1.2;
        if (d.role !== "dl") {
            d.x = clampX(d.x + (rand() - 0.5) * 16);
            d.yd = Math.min(108, d.yd + (rand() - 0.5) * 1.5);
        }
    }
    for (const w of [X, S, Z, TE, RB]) w.spd = 0.96 + rand() * 0.08;

    return {
        los, call, phase: "presnap", qb, rb: RB,
        eligible: [X, S, Z, TE, RB],
        offense: [qb, RB, X, S, Z, TE, ...ol],
        defs,
        ball: null, target: null, carrier: null, frames: 0, throwFrame: 0, runFrame: 0,
        userSteered: false, thrown: false, caught: false, broken: 0, result: null,
        look, jukeCd: 0, jukes: 0, fumbleKept: false, lateral: false, laterals: 0, qbGoal: null,
        userDef, user: userDef ? lbM : null, userGoal: null, dive: 0, flag: null, botSteer: 0, botJuked: false, readJitter: Math.floor(rand() * 30) - 8, tackler: null,
    };
}

function dist(a: { x: number; yd: number }, b: { x: number; yd: number }): number {
    return Math.hypot(a.x - b.x, (a.yd - b.yd) * YARD);
}

function moveToward(m: Mover, tx: number, tyd: number, speed: number, accel = 0.35): void {
    const dx = tx - m.x, dy = (tyd - m.yd) * YARD;
    const d = Math.hypot(dx, dy);
    const wantVx = d > 0.5 ? (dx / d) * Math.min(speed, d) : 0;
    const wantVy = d > 0.5 ? (dy / d) * Math.min(speed, d) : 0;
    // Limited acceleration: defenders can't instantly mirror a sharp cut.
    m.vx += clamp(wantVx - m.vx, -accel, accel);
    m.vy += clamp(wantVy - m.vy, -accel, accel);
    m.x += m.vx;
    m.yd += m.vy / YARD;
}

function nearestTo(list: Mover[], x: number, yd: number): Mover | null {
    let best: Mover | null = null, bd = Infinity;
    for (const m of list) {
        const d = Math.hypot(m.x - x, (m.yd - yd) * YARD);
        if (d < bd) { bd = d; best = m; }
    }
    return best;
}

export function snap(play: Play): void {
    if (play.phase === "presnap") play.phase = play.call.kind === "run" ? "handoff" : "dropback";
}

/** The QB has tucked it but is still behind the line: he can still throw on the run. */
export function canThrowOnRun(play: Play): boolean {
    return play.phase === "run" && play.carrier === play.qb && play.qb.yd < play.los;
}

export function throwTo(play: Play, tx: number, tyd: number, throwAway = false): void {
    if (play.phase !== "dropback" && !canThrowOnRun(play)) return;
    const onRun = play.phase === "run";
    const d = Math.hypot(tx - play.qb.x, (tyd - play.qb.yd) * YARD);
    play.ball = { x: play.qb.x, yd: play.qb.yd, tx, tyd, t: 0, dur: Math.max(10, d / (onRun ? BALL_SPEED * 0.9 : BALL_SPEED)), sx: play.qb.x, syd: play.qb.yd };
    play.carrier = null;
    play.target = throwAway ? null : nearestTo(play.eligible.filter((w) => w.route), tx, tyd);
    play.phase = "ballAir";
    play.thrown = true;
    play.throwFrame = play.frames;
}

/** Ball carrier cuts hard away from the nearest defender; tackles are much easier to break mid-cut. */
export function juke(play: Play): boolean {
    const c = play.carrier;
    if (play.phase !== "run" || !c || play.jukeCd > 0) return false;
    const d = nearestTo(play.defs.filter((x) => !x.blockedBy), c.x, c.yd);
    let dir = d ? Math.sign(c.x - d.x) || 1 : 1;
    if (c.x + dir * 40 > FIELD_R - 10 || c.x + dir * 40 < FIELD_L + 10) dir = -dir;
    c.vx = dir * 3.4;
    c.juke = JUKE_FRAMES;
    play.jukeCd = JUKE_COOLDOWN;
    play.jukes++;
    return true;
}

/** Teammates the ball carrier may pitch to: level with him or behind (no forward laterals). */
export function lateralTargets(play: Play): Mover[] {
    const c = play.carrier;
    if (play.phase !== "run" || !c) return [];
    return play.offense.filter((m) => m !== c && m.role !== "ol" && m.yd <= c.yd + 0.3 && dist(m, c) < 130 && dist(m, c) > 14);
}

/** Pitch the ball backwards to a teammate (the nearest legal one if none is given). */
export function lateral(play: Play, to?: Mover): boolean {
    const c = play.carrier;
    const options = lateralTargets(play);
    const mate = to && options.includes(to) ? to : options.sort((a, b) => dist(a, c!) - dist(b, c!))[0];
    if (!c || !mate) return false;
    const tx = mate.x + mate.vx * 6, tyd = Math.min(c.yd, mate.yd + (mate.vy / YARD) * 6);
    const d = Math.hypot(tx - c.x, (tyd - c.yd) * YARD);
    play.ball = { x: c.x, yd: c.yd, tx, tyd, t: 0, dur: Math.max(8, d / 6), sx: c.x, syd: c.yd };
    play.target = mate;
    play.carrier = null;
    play.lateral = true;
    play.laterals++;
    play.phase = "ballAir";
    play.throwFrame = play.frames;
    return true;
}

/** Walk the QB to a spot in the pocket (field coordinates); null stops. */
export function moveQb(play: Play, goal: { x: number; yd: number } | null): void {
    play.qbGoal = goal ? { x: clamp(goal.x, 120, 280), yd: clamp(goal.yd, play.los - 13, play.los - 1.5) } : null;
}

/** You're on defense: launch your defender at the ball carrier (or the QB). */
export function dive(play: Play): boolean {
    const u = play.user, t = play.carrier ?? (play.phase === "dropback" ? play.qb : null);
    if (!u || !t || play.dive > 0 || u.stun > 0 || u.blockedBy || dist(u, t) > 60) return false;
    const dx = t.x + t.vx * 5 - u.x, dy = (t.yd - u.yd) * YARD + t.vy * 5;
    const len = Math.hypot(dx, dy) || 1;
    u.vx = (dx / len) * 4.2;
    u.vy = (dy / len) * 4.2;
    play.dive = DIVE_FRAMES;
    return true;
}

/** Hand control to another defender (the one nearest the ball if none is given). */
export function switchDefender(play: Play, to?: Mover): void {
    if (!play.userDef || play.dive > 0) return;
    const focus = play.ball ? { x: play.ball.tx, yd: play.ball.tyd } : play.carrier ?? play.qb;
    play.user = to ?? nearestTo(play.defs.filter((d) => d !== play.user && !d.blockedBy), focus.x, focus.yd) ?? play.user;
    play.userGoal = null;
}

/**
 * The bot offense's brain for one frame (when you're on defense): the QB
 * reads his receivers and throws to the most open one (or scrambles, or
 * throws it away under pressure); the ball carrier picks the lane with the
 * most room and jukes a tackler closing in. Returns the carrier's steering.
 */
export function botThink(play: Play, diff: Difficulty, toGo: number, rand: () => number = Math.random): number | null {
    const { qb } = play;
    if (play.phase === "dropback") {
        if (play.call.playAction && play.frames < FAKE_FRAMES) return null;
        const rushers = play.defs.filter((d) => !d.blockedBy && d.stun <= 0);
        const near = nearestTo(rushers, qb.x, qb.yd);
        const pressure = near ? dist(near, qb) : Infinity;
        // Slide away from the nearest rusher, otherwise settle.
        if (near && pressure < 55) {
            const dx = qb.x - near.x, dy = (qb.yd - near.yd) * YARD, l = Math.hypot(dx, dy) || 1;
            moveQb(play, { x: qb.x + (dx / l) * 30, yd: qb.yd + ((dy / l) * 30) / YARD + 0.8 });
        } else moveQb(play, null);
        if (play.frames < BOT_READ[diff] + play.readJitter && pressure > 24) return null;
        // Read: where would each man be when the ball gets there, and who's near that spot?
        let best: { x: number; yd: number; sep: number; val: number } | null = null;
        const cover = play.defs.filter((d) => d.role !== "dl" && !d.blockedBy);
        for (const w of play.eligible) {
            if (!w.route) continue;
            const T = dist(qb, w) / BALL_SPEED;
            const x = clampX(w.x + w.vx * T), yd = Math.min(108, w.yd + (w.vy / YARD) * T);
            let sep = Infinity;
            // How far each defender is from the catch point, less the ground he covers before the ball arrives.
            for (const d of cover) sep = Math.min(sep, dist(d, { x, yd }) - 2 * Math.max(0, T - 6));
            const gain = yd - play.los;
            const val = Math.min(sep, 60) + Math.min(gain, toGo + 10) * 1.6 + (gain >= toGo ? 14 : 0) + (rand() - 0.5) * BOT_NOISE[diff];
            if (!best || val > best.val) best = { x, yd, sep, val };
        }
        const late = play.frames > 150 || pressure < 17;
        const need = late ? BOT_OPEN[diff] * 0.35 : BOT_OPEN[diff];
        if (best && best.sep > need) {
            let e = BOT_ERR[diff] * (0.6 + dist(qb, best) / 300);
            if (rand() < BOT_WILD[diff] + (pressure < 30 ? 0.15 : 0)) e = 45 + rand() * 30; // sails it / throws behind
            const a = rand() * Math.PI * 2, r = e * (0.5 + rand() * 0.5);
            throwTo(play, best.x + Math.cos(a) * r, best.yd + (Math.sin(a) * r) / YARD);
        } else if (late) {
            // Room to run? Take it. Otherwise throw it out of bounds.
            const ahead = rushers.filter((d) => d.yd > qb.yd - 1 && Math.abs(d.x - qb.x) < 70);
            if (ahead.length <= 2 && pressure > 12 && rand() < 0.5) {
                scramble(play);
                play.userSteered = true;
            } else throwTo(play, qb.x < MID_X ? FIELD_L - 30 : FIELD_R + 30, qb.yd + 6, true);
        }
        return null;
    }
    if (play.phase !== "run" || !play.carrier) return null;
    const c = play.carrier;
    // Follow the play's blocking for a moment on a designed run.
    if (play.call.kind === "run" && c === play.rb && c.yd < play.los + 0.5 && !play.userSteered) return null;
    play.userSteered = true;
    const close = nearestTo(play.defs.filter((d) => !d.blockedBy && d.stun <= 0), c.x, c.yd);
    if (close && !play.botJuked && dist(close, c) < 24 && play.jukeCd <= 0) {
        play.botJuked = true; // one decision per tackler
        if (rand() < BOT_JUKE[diff]) juke(play);
    } else if (!close || dist(close, c) > 40) play.botJuked = false;
    if (play.frames % BOT_THINK[diff] !== 0) return play.botSteer;
    const threats = play.defs.filter((d) => !d.blockedBy && d.stun <= 0 && d.yd > c.yd - 4);
    let bestS = play.botSteer, bestScore = -Infinity;
    for (let s = -1; s <= 1.001; s += 0.25) {
        const vx = s * CARRIER_SPEED * 0.85, fwd = Math.sqrt(CARRIER_SPEED ** 2 - vx ** 2);
        let margin = 80, edge = 0;
        for (const T of [8, 18, 32]) {
            const px = c.x + vx * T, pyd = c.yd + (fwd * T) / YARD;
            if (px < FIELD_L + 14 || px > FIELD_R - 14) edge += 40;
            for (const d of threats) margin = Math.min(margin, Math.hypot(d.x - px, (d.yd - pyd) * YARD) - CARRIER_SPEED * T);
        }
        const score = margin + fwd * 9 - edge - Math.abs(s - play.botSteer) * 4;
        if (score > bestScore) { bestScore = score; bestS = s; }
    }
    play.botSteer = bestS;
    return bestS;
}

/** QB tucks the ball and runs. */
export function scramble(play: Play): void {
    if (play.phase !== "dropback") return;
    play.carrier = play.qb;
    play.phase = "run";
    play.runFrame = play.frames;
    play.userSteered = true;
}

function stepBlocker(b: Mover, protect: Mover, play: Play, shedFor: (d: Mover) => number): void {
    let t = b.assign;
    if (t && t.blockedBy === b) return; // engaged: the defender's step moves the pair
    if (t && (t.blockedBy || t.free > 0)) t = b.assign = null;
    if (!t) {
        // Pick up the nearest free defender threatening the ball.
        let bd = Infinity;
        for (const d of play.defs) {
            if (d.blockedBy || d.free > 0) continue;
            if (play.offense.some((o) => o !== b && o.assign === d)) continue;
            const dd = dist(b, d);
            if (dd < 70 && dist(d, protect) < 110 && dd < bd) { bd = dd; t = d; }
        }
        b.assign = t;
    }
    if (t) {
        moveToward(b, t.x + (protect.x - t.x) * 0.2, t.yd + (protect.yd - t.yd) * 0.2, BLOCKER_SPEED, 0.4);
        if (dist(b, t) < ENGAGE_DIST) {
            t.blockedBy = b;
            t.shed = shedFor(t);
        }
    } else {
        b.vx *= 0.85;
        b.vy *= 0.85;
        b.x += b.vx;
        b.yd += b.vy / YARD;
    }
}

/** Advances the play one frame. `steer` (-1..1, or null for no input) moves the QB in the pocket or the ball carrier sideways. Exported for tests. */
export function stepPlay(play: Play, diffIn: Difficulty, steer: number | null, rand: () => number = Math.random, back = 0): void {
    if (play.phase === "presnap" || play.phase === "dead") return;
    play.frames++;
    // The tables are tuned for you on offense; when you're defending, the AI
    // defenders around you always play at full strength and the bot offense's
    // own skill (read speed, accuracy, jukes) carries the difficulty.
    const diff: Difficulty = play.userDef ? "hard" : diffIn;
    if (play.dive > 0) play.dive--;
    if (play.jukeCd > 0) play.jukeCd--;
    const f = play.frames;
    if (steer) play.userSteered = true;
    const defSpeed = WR_SPEED * DEF_SPEED[diff];
    const { qb, rb } = play;
    const faking = !!play.call.playAction && f < FAKE_FRAMES;
    const runBlocking = play.call.kind === "run" || play.phase === "run";
    const shedFor = (d: Mover): number => {
        let t = runBlocking ? SHED_RUN[diff] + rand() * 30 : SHED_PASS[diff] + rand() * 70;
        if (d.role === "lb") t *= 0.7;
        else if (d.role === "cb" || d.role === "s") t *= 0.55;
        return t;
    };

    // Quarterback: drop back (or fake the handoff), slide in the pocket.
    if (play.phase === "dropback") {
        if (faking) moveToward(qb, rb.x - 6, rb.yd + 0.5, 1.0, 0.3);
        else {
            if (play.qbGoal) {
                moveToward(qb, play.qbGoal.x, play.qbGoal.yd, 1.5, 0.4);
            } else {
                qb.vx = qb.vy = 0;
                qb.x = clamp(qb.x + (steer ?? 0) * 1.3, 120, 280);
                // Hold ← to drop deeper; otherwise settle at seven yards.
                if (back) qb.yd = clamp(qb.yd - back * 0.1, play.los - 13, play.los - 1.5);
                else if (qb.yd > play.los - 7) qb.yd -= 0.06;
            }
        }
    } else if (play.phase === "handoff") {
        const gap = play.call.gapX ?? MID_X;
        moveToward(rb, rb.x + (gap - rb.x) * 0.3, play.los - 4.5, 1.8, 0.4);
        moveToward(qb, rb.x - 8, rb.yd, 1.2, 0.3);
        if (f >= HANDOFF_FRAMES) {
            play.carrier = rb;
            play.phase = "run";
            play.runFrame = 0; // the defense has been reading the run since the snap
        }
    }

    // A pitch: the teammate it's meant for moves to the ball.
    if (play.phase === "ballAir" && play.lateral && play.ball && play.target) moveToward(play.target, play.ball.tx, play.ball.tyd, CARRIER_SPEED, 0.5);
    // A QB scrambling behind the line can still throw: receivers keep working to get open.
    const qbScramble = canThrowOnRun(play);
    // Receivers run their routes (the target goes for the ball).
    if ((play.phase === "dropback" || play.phase === "ballAir" || qbScramble) && !play.lateral) {
        for (const w of play.eligible) {
            if (!w.route) continue;
            if (play.phase === "ballAir" && play.ball && w === play.target) {
                moveToward(w, play.ball.tx, play.ball.tyd, WR_SPEED * 1.05, 0.5);
                continue;
            }
            const speed = (w.role === "wr" ? WR_SPEED : WR_SPEED * 0.9) * w.spd;
            const route = w.route;
            const target = route[Math.min(w.leg, route.length - 1)];
            if (w.leg < route.length && dist(w, target) < 4) w.leg++;
            if (w.leg >= route.length && qbScramble) {
                // Scramble drill: drift away from the nearest defender, along with the QB.
                const nd = nearestTo(play.defs, w.x, w.yd);
                const ax = nd ? w.x - nd.x : 0, ay = nd ? (w.yd - nd.yd) * YARD : 1, al = Math.hypot(ax, ay) || 1;
                moveToward(w, clampX(w.x + (ax / al) * 30 + qb.vx * 8), Math.max(play.los + 2, w.yd + (ay / al) * 2), speed * 0.8, 0.3);
            } else if (w.leg >= route.length) {
                if (w.routeName === "go") moveToward(w, w.x, Math.min(108, w.yd + 10), speed, 0.3);
                else moveToward(w, target.x, target.yd + (w.routeName?.startsWith("flat") ? 3 : 0), speed * 0.5, 0.3);
            } else moveToward(w, target.x, target.yd, speed, 0.6);
        }
    }

    // Blocking
    const protect = play.carrier ?? (play.phase === "handoff" ? rb : qb);
    for (const b of play.offense) {
        if (b === play.carrier || b === qb || (play.lateral && b === play.target)) continue;
        if (b === rb && (play.phase === "handoff" || (faking && play.phase === "dropback"))) {
            if (faking) moveToward(rb, 205, play.los - 3, 1.4, 0.3);
            continue;
        }
        if (qbScramble && b.route) continue;
        const blocking = b.role === "ol" || b.routeName === "block" || play.call.kind === "run" || play.phase === "run";
        if (blocking) stepBlocker(b, protect, play, shedFor);
    }

    // Defense
    const reacting = play.phase === "ballAir" && f - play.throwFrame > DEF_REACTION[diff];
    const runner = play.carrier ?? (play.phase === "handoff" ? rb : null);
    const routeRunners = play.eligible.filter((w) => w.route);
    for (const d of play.defs) {
        if (d.free > 0) d.free--;
        if (d.stun > 0) d.stun--;
        const base = (d.role === "dl" ? 0.85 : d.role === "lb" ? 0.95 : 1) * d.spd;
        let gx = d.x, gyd = d.yd, speed = defSpeed * base, accel = 0.3;
        // Reading a run (or a scramble) takes a moment past the line.
        let read = Infinity;
        if (runner === rb && play.call.kind === "run") read = d.role === "dl" ? 0 : d.role === "lb" ? 6 : 12;
        else if (runner === qb) read = play.runFrame + (d.role === "dl" ? 0 : 10);
        else if (runner) read = 0;
        // Coverage holds until the QB is actually past the line: nobody leaves his man
        // (or his zone) to chase a scrambling QB who could still throw.
        const holdCoverage = runner === qb && qb.yd < play.los + 1 && !d.blitz && d.role !== "dl" && (!!d.cover || !!d.zone || d.deep);
        if (runner && f >= read && !holdCoverage) {
            const lead = Math.min(14, dist(d, runner) / 3);
            gx = runner.x + runner.vx * lead;
            gyd = runner.yd + (runner.vy / YARD) * lead;
            const chase = d.role === "cb" || d.role === "s" ? DB_PURSUIT[diff] : PURSUIT[diff] * (d.role === "dl" ? 0.88 : 1);
            speed = CARRIER_SPEED * chase * d.spd * (d.role === "lb" ? 0.95 : 1) * (play.userDef ? DEF_BOOST[diffIn] : 1);
            accel = 0.4;
        } else if (reacting && play.ball && d.role !== "dl") {
            gx = play.ball.tx;
            gyd = play.ball.tyd;
            accel = 0.45;
        } else if (d.role === "dl" || d.blitz) {
            gx = qb.x;
            gyd = qb.yd;
            // The ends keep contain: rush wide of the QB until they're level with him.
            const end = d === play.defs[0] ? -1 : d === play.defs[3] ? 1 : 0;
            if (end && d.yd > qb.yd + 1.5) gx = qb.x + end * 34;
            accel = 0.35;
        } else if (faking && d.role === "lb") {
            gyd = Math.max(play.los + 1, d.yd - 3); // biting on the fake
            speed = defSpeed * 0.6;
        } else if (d.cover) {
            const w = d.cover;
            const cushion = (d.role === "cb" ? CB_CUSHION[diff] : d.role === "s" ? CB_CUSHION[diff] - 0.3 : -1.2) + d.cushion;
            gx = w.x + w.vx * 6;
            gyd = w.yd + cushion + (w.vy / YARD) * 6;
        } else if (d.deep) {
            const deepest = (routeRunners.length ? routeRunners : play.eligible).reduce((a, b) => (b.yd > a.yd ? b : a));
            gx = (deepest.x + MID_X) / 2;
            gyd = Math.min(109, Math.max(play.los + 12, deepest.yd + 5));
            speed = defSpeed * 0.9;
            accel = 0.25;
        } else if (d.zone) {
            const z = d.zone;
            const deepZone = z.yd - play.los >= 12;
            const w = nearestTo(routeRunners.filter((r) => dist(r, z) < (deepZone ? 110 : 70)), z.x, z.yd);
            gx = w ? z.x + (w.x - z.x) * 0.6 : z.x;
            gyd = w ? z.yd + (w.yd - z.yd) * 0.6 : z.yd;
            // A deep zone defender never lets a receiver behind him.
            if (deepZone && w) gyd = Math.max(gyd, w.yd + 2.5);
        }

        const isUser = d === play.user;
        if (isUser && play.dive > 0) {
            d.x += d.vx;
            d.yd += d.vy / YARD;
            if (play.dive === 1) { d.stun = 32; d.vx *= 0.2; d.vy *= 0.2; } // missed: back up off the turf
            continue;
        }
        if (isUser && play.userGoal) {
            gx = play.userGoal.x;
            gyd = play.userGoal.yd;
            speed = CARRIER_SPEED * (d.role === "dl" ? 0.9 : d.role === "lb" ? 0.98 : 1.04);
            accel = 0.5;
        }
        if (d.blockedBy && play.call.kind === "run" && runner && runner.yd < play.los + 3) {
            // Run blocking: the blocker drives his man back and away from the hole.
            const b = d.blockedBy;
            d.shed -= isUser && play.userGoal ? 2 : 1;
            const hole = play.call.gapX ?? MID_X;
            const side = Math.sign(d.x - hole) || (d.x < runner.x ? -1 : 1);
            d.x = clampX(d.x + side * 0.45);
            d.yd += 0.025;
            d.vx = d.vy = 0;
            b.x = d.x - side * 6;
            b.yd = d.yd - 0.75;
            b.vx = b.vy = 0;
            if (d.shed <= 0) {
                d.blockedBy = null;
                b.assign = null;
                d.free = 40;
                if (!play.flag && dist(d, runner) < 60 && rand() < 0.05) play.flag = { on: "off", name: "Holding", yd: 10 };
            }
            continue;
        }
        if (d.blockedBy) {
            // Engaged: drive slowly toward the goal with the blocker in front.
            const b = d.blockedBy;
            d.shed -= isUser && play.userGoal ? 2 : 1; // fighting the block yourself sheds it faster
            const dx = gx - d.x, dy = (gyd - d.yd) * YARD;
            const len = Math.hypot(dx, dy) || 1;
            d.x += (dx / len) * PUSH;
            d.yd += ((dy / len) * PUSH) / YARD;
            d.vx = d.vy = 0;
            b.x = d.x + (dx / len) * 11;
            b.yd = d.yd + ((dy / len) * 11) / YARD;
            b.vx = b.vy = 0;
            if (d.shed <= 0) {
                d.blockedBy = null;
                b.assign = null;
                d.free = 50;
                // A beaten blocker sometimes grabs a fistful of jersey.
                if (!play.flag && runner && dist(d, runner) < 60 && rand() < 0.05) play.flag = { on: "off", name: "Holding", yd: 10 };
                const side = rand() < 0.5 ? 1 : -1; // swim move past him
                d.x += (-dy / len) * 8 * side;
                d.yd += ((dx / len) * 8 * side) / YARD;
            }
            continue;
        }
        moveToward(d, gx, gyd, speed * (d.stun > 0 ? 0.3 : 1), accel);
    }

    // Sacks
    if (play.phase === "dropback") {
        for (const d of play.defs) {
            if (d.blockedBy || d.stun > 0 || dist(d, qb) >= (d === play.user && play.dive > 0 ? DIVE_REACH : TACKLE_DIST)) continue;
            play.phase = "dead";
            play.tackler = d;
            play.result = { kind: qb.yd <= 0 ? "safety" : "sack", yd: qb.yd };
            return;
        }
    }

    if (play.phase === "ballAir" && play.ball) {
        const b = play.ball;
        b.t++;
        const k = Math.min(1, b.t / b.dur);
        b.x = b.sx + (b.tx - b.sx) * k;
        b.yd = b.syd + (b.tyd - b.syd) * k;
        if (k >= 1 && play.lateral) {
            const mate = play.target;
            const df = nearestTo(play.defs.filter((d) => !d.blockedBy), b.tx, b.tyd);
            const md = mate ? dist(mate, b) : Infinity, dd = df ? dist(df, b) : Infinity;
            play.lateral = false;
            if (mate && md < 20 && !(dd < 8 && dd < md * 0.6)) {
                play.carrier = mate;
                play.phase = "run";
                play.runFrame = f;
                play.userSteered = true;
                mate.x = b.x;
                mate.yd = b.yd;
                play.ball = null;
            } else if (dd < 12) {
                play.phase = "dead";
                play.result = { kind: "fumble", yd: b.yd };
            } else {
                play.phase = "dead";
                play.result = { kind: b.yd <= 0 ? "safety" : "tackle", yd: b.yd };
            }
            return;
        }
        if (k >= 1) {
            const wr = play.target;
            const df = nearestTo(play.defs.filter((d) => d.role !== "dl" && !d.blockedBy), b.tx, b.tyd);
            const wd = wr ? dist(wr, b) : Infinity, dd = df ? dist(df, b) : Infinity;
            // Interceptions need a defender right on the ball and clearly
            // closer than the receiver; a defender who's merely close breaks
            // the pass up instead.
            if (dd < 10 && dd < wd * 0.55) {
                play.tackler = df;
                play.phase = "dead";
                play.result = { kind: "int", yd: b.yd };
            } else if (wr && wd < 22 && !(dd < 9 && dd < wd * 0.8) && rand() > (dd < 16 ? 0.45 * (1 - dd / 16) : 0) + 0.03) {
                play.carrier = wr;
                play.caught = true;
                wr.slow = 8; // gathering the catch
                play.phase = "run";
                play.runFrame = f;
                wr.x = b.x;
                wr.yd = b.yd;
                play.ball = null;
                if (wr.yd >= 100) {
                    play.phase = "dead";
                    play.result = { kind: "td", yd: 100 };
                }
            } else {
                // Arriving early through the receiver is pass interference.
                if (wr && df && wd < 26 && dist(df, wr) < 10 && !play.flag && rand() < 0.3) play.flag = { on: "def", name: "Pass interference", yd: 0, spot: b.yd };
                play.phase = "dead";
                play.result = { kind: "incomplete", yd: play.los };
            }
        }
        return;
    }

    if (play.phase === "run" && play.carrier) {
        const c = play.carrier;
        let s = steer ?? 0;
        let auto = 0;
        // Until you take over, the back follows the play's blocking path.
        if (!play.userSteered && c === rb && play.call.kind === "run" && play.call.gapX !== undefined) {
            auto = clamp((play.call.gapX - c.x) / 30, -1, 1);
            s = auto;
        }
        // Cutting sideways costs forward speed: total speed stays CARRIER_SPEED.
        let fwd: number;
        if (c.juke > 0) {
            c.juke--;
            c.vx *= 0.93;
            fwd = 1.1;
        } else {
            c.vx += clamp(s * CARRIER_SPEED * 0.85 - c.vx, -0.4, 0.4);
            fwd = Math.sqrt(Math.max(0, CARRIER_SPEED ** 2 - c.vx ** 2)) * (1 - 0.5 * Math.abs(auto));
        }
        if (c.slow > 0) {
            c.slow--;
            fwd *= 0.55;
        }
        c.vy = fwd;
        c.x += c.vx;
        c.yd += c.vy / YARD;
        if (c.yd >= 100) {
            play.phase = "dead";
            play.result = { kind: "td", yd: 100 };
            return;
        }
        if (c.x < FIELD_L || c.x > FIELD_R) {
            play.phase = "dead";
            play.result = { kind: "oob", yd: c.yd };
            return;
        }
        for (const d of play.defs) {
            const diving = d === play.user && play.dive > 0;
            if (d.blockedBy || d.stun > 0 || dist(d, c) >= (diving ? DIVE_REACH : TACKLE_DIST)) continue;
            if (!d.tried && rand() < (diving ? 0.08 : BROKEN_TACKLE[diff] + (c.juke > 0 ? 0.45 : 0))) {
                d.tried = true;
                d.stun = 40;
                c.slow = 14;
                play.broken++;
                continue;
            }
            play.phase = "dead";
            play.tackler = d;
            // A hard hit can knock the ball loose; it's a coin flip who falls on it.
            if (c.yd > 0 && Math.hypot(d.vx, d.vy) > 1.4 && rand() < FUMBLE[diff]) {
                if (rand() < 0.5) {
                    play.result = { kind: "fumble", yd: c.yd };
                    return;
                }
                play.fumbleKept = true;
            }
            play.result = { kind: c.yd <= 0 ? "safety" : "tackle", yd: c.yd };
            return;
        }
    }
}

/** Half-width of the kick meter's "good" window (needle runs -1..1). */
export function kickWindow(yards: number): number {
    return Math.max(0.08, 0.32 - (yards - 20) * 0.0065);
}

/** Simulated opponent drive from their own `start` yard line: points scored. */
export function simulateOpponentDrive(diff: Difficulty, start: number, rand: () => number = Math.random): { points: number; text: string } {
    const td = Math.min(0.75, OPP_TD_BASE[diff] + (start - 25) * 0.006);
    const r = rand();
    if (r < td) return { points: 7, text: "Opponent touchdown" };
    if (r < td + 0.22) return { points: 3, text: "Opponent field goal" };
    return { points: 0, text: rand() < 0.5 ? "Opponent punts" : "Defense forces a turnover!" };
}

interface Tally { p1: number; p2: number }
interface Stats {
    cmp: number; att: number; passYds: number; passTd: number; ints: number; rush: number; rushYds: number; rushTd: number; sacks: number; broken: number; fumbles: number; jukes: number; laterals: number;
    tackles: number; sacksMade: number; picks: number; allowed: number; penalties: number;
}
const newStats = (): Stats => ({ cmp: 0, att: 0, passYds: 0, passTd: 0, ints: 0, rush: 0, rushYds: 0, rushTd: 0, sacks: 0, broken: 0, fumbles: 0, jukes: 0, laterals: 0, tackles: 0, sacksMade: 0, picks: 0, allowed: 0, penalties: 0 });

const LOOK_INFO: Record<Look, string> = {
    "Man": "lock on every receiver",
    "Cover 2": "two deep, zones under",
    "Cover 3": "three deep, four under",
    "Blitz": "send extra rushers",
};

/**
 * The bot offense's play call: down and distance first, then it leans toward
 * plays that beat the coverages you've been calling most.
 */
export function botPlayCall(down: number, toGo: number, los: number, seen: Record<Look, number>, mustScore: boolean, last: PlayCall | null, rand: () => number = Math.random): PlayCall {
    let passP = toGo >= 8 ? 0.72 : toGo <= 2 ? 0.3 : 0.55;
    if (down === 3 && toGo > 3) passP = 0.85;
    if (los >= 95) passP -= 0.15;
    if (mustScore) passP += 0.2;
    const beats: Record<Look, string[]> = {
        "Man": ["Mesh", "Slants", "Play Action", "Outside Sweep"],
        "Cover 2": ["Four Verticals", "Smash", "Inside Run"],
        "Cover 3": ["Smash", "Slants", "Mesh", "Counter"],
        "Blitz": ["RB Screen", "Slants", "Counter", "Mesh"],
    };
    const total = LOOKS.reduce((a, l) => a + seen[l], 0) || 1;
    const pass = rand() < passP;
    const pool = PLAYBOOK.filter((p) => (p.kind === "pass") === pass);
    const weights = pool.map((p) => {
        let w = 1;
        for (const l of LOOKS) if (beats[l].includes(p.name)) w += (seen[l] / total) * 2.5;
        if (p === last) w *= 0.4;
        if (p.name === "Four Verticals" && los > 85) w *= 0.3; // no room for go routes
        return w;
    });
    let r = rand() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) if ((r -= weights[i]) <= 0) return pool[i];
    return pool[pool.length - 1];
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Retro Football</h1>
    <p id="hint">Offense: call a play, tap to snap, drag back &amp; release to throw (even on the run behind the line) · tap QB to scramble · Space juke · L pitch. Defense: call a coverage, drag or use arrows to move your ringed defender, tap a defender (or E) to switch, Space to dive.</p>
    <p id="scoreboard">HOME 0 – 0 AWAY</p>
    <p id="downLine"></p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${VIEW_W}" height="${VIEW_H}"></canvas>
        <div class="decision hidden" id="playcall">
            <p id="playcallText">Call a play</p>
            <div class="playbook">
                ${PLAYBOOK.map((c, i) => `<button class="play-btn ${c.kind}" data-play="${i}"><span class="play-key">${i + 1}</span>${c.name}<span class="play-kind">${c.playAction ? "pass · fake" : c.kind}</span></button>`).join("")}
            </div>
        </div>
        <div class="decision hidden" id="defcall">
            <p id="defcallText">AWAY ball: call a coverage</p>
            <div class="playbook">
                ${LOOKS.map((l, i) => `<button class="play-btn def" data-look="${i}"><span class="play-key">${i + 1}</span>${l}<span class="play-kind">${LOOK_INFO[l]}</span></button>`).join("")}
                <button class="play-btn sim" id="simBtn"><span class="play-key">5</span>Sim drive<span class="play-kind">skip to the result</span></button>
            </div>
        </div>
        <div class="decision hidden" id="decision">
            <p id="decisionText">4th down</p>
            <div class="decision-row">
                <button id="goBtn">Go for it</button>
                <button id="puntBtn">Punt</button>
                <button id="fgBtn">Field goal</button>
            </div>
        </div>
        <div class="decision hidden" id="convert">
            <p>Touchdown! Go for…</p>
            <div class="decision-row">
                <button id="xpBtn">1 point (kick)</button>
                <button id="twoBtn">2 points (play from the 3)</button>
            </div>
        </div>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready?</p>
                <p id="statsLine" class="stats-line"></p>
                <p id="tally" class="high-score"></p>
                <button id="actionBtn" class="btn-danger">Kick Off</button>
            </div>
        </div>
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
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, VIEW_W, VIEW_H, () => render());
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => running });
    const scoreboardEl = $<HTMLParagraphElement>(shadow, "#scoreboard");
    const downLineEl = $<HTMLParagraphElement>(shadow, "#downLine");
    const playcallEl = $<HTMLDivElement>(shadow, "#playcall");
    const playcallTextEl = $<HTMLParagraphElement>(shadow, "#playcallText");
    const decisionEl = $<HTMLDivElement>(shadow, "#decision");
    const decisionTextEl = $<HTMLParagraphElement>(shadow, "#decisionText");
    const convertEl = $<HTMLDivElement>(shadow, "#convert");
    const fgBtn = $<HTMLButtonElement>(shadow, "#fgBtn");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const statsLineEl = $<HTMLParagraphElement>(shadow, "#statsLine");
    const tallyEl = $<HTMLParagraphElement>(shadow, "#tally");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const defcallEl = $<HTMLDivElement>(shadow, "#defcall");
    const defcallTextEl = $<HTMLParagraphElement>(shadow, "#defcallText");
    const panels = [playcallEl, decisionEl, convertEl, defcallEl];

    let difficulty: Difficulty = "medium";
    let home = 0, away = 0;
    let drive = 0; // your possessions used
    let down = 1, toGo = 10, los = 25;
    let call = PLAYBOOK[0];
    let play: Play = setupPlay(25, call, difficulty);
    let running = false;
    let conversion = false; // running a 2-point try
    let banner: { text: string; t: number; color: string } | null = null;
    let afterBanner: (() => void) | null = null;
    let dragX: number | null = null;
    // Slingshot throw: where the drag started (screen px) and how far it's pulled.
    let aimStart: { x: number; y: number; onQb: boolean } | null = null;
    let aimPull = { x: 0, y: 0 };
    const keys = { up: false, down: false, back: false, fwd: false };
    // Defense
    let defending = false;
    let look: Look = "Man";
    let userIdx = 5; // which defender you control (index into play.defs; 5 = middle linebacker)
    let presnapT = 0;
    let defDrag = false;
    const seenLooks: Record<Look, number> = { "Man": 0, "Cover 2": 0, "Cover 3": 0, "Blitz": 0 };
    let lastBotCall: PlayCall | null = null;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    let cameraYd = 25;
    let overtime = false;
    let stats = newStats();
    let kick: null | {
        yards: number; spotYd: number; needle: number; dir: number; window: number;
        stopped: boolean; offset: number; flight: number; onDone: (good: boolean) => void;
    } = null;

    const panelsOpen = (): boolean => panels.some((p) => !p.classList.contains("hidden"));
    const hidePanels = (): void => panels.forEach((p) => p.classList.add("hidden"));

    const highlightDifficulty = wireDifficultyButtons(
        {
            easy: $<HTMLButtonElement>(shadow, "#diffEasyBtn"),
            medium: $<HTMLButtonElement>(shadow, "#diffMediumBtn"),
            hard: $<HTMLButtonElement>(shadow, "#diffHardBtn"),
        },
        (next) => {
            difficulty = next;
            highlightDifficulty(difficulty);
            stop();
            clearGame(SAVE_ID);
            showIntro();
        }
    );

    function tallyKey(): string {
        return `${TALLY_KEY_PREFIX}:${difficulty}`;
    }

    function loadTally(): Tally {
        try {
            const raw = localStorage.getItem(tallyKey());
            return raw ? (JSON.parse(raw) as Tally) : { p1: 0, p2: 0 };
        } catch {
            return { p1: 0, p2: 0 };
        }
    }

    // Yard lines are kept from the offense's goal; field position is said from your side.
    function fieldPos(yd: number): string {
        const y = Math.round(yd);
        if (y === 50) return "midfield";
        if (defending) return y < 50 ? `opp ${y}` : `own ${100 - y}`;
        return y < 50 ? `own ${y}` : `opp ${100 - y}`;
    }

    function downText(): string {
        const ord = ["", "1st", "2nd", "3rd", "4th"][down];
        return `${ord} & ${los + toGo >= 100 ? "Goal" : toGo}`;
    }

    function updateHud(): void {
        scoreboardEl.textContent = `HOME ${home} – ${away} AWAY  ·  ${overtime ? "OT" : `Drive ${Math.min(drive + 1, POSSESSIONS)}/${POSSESSIONS}`}`;
        if (kick) downLineEl.textContent = `${kick.yards}-yard kick`;
        else if (conversion) downLineEl.textContent = "2-point try from the 3";
        else downLineEl.textContent = `${defending ? "AWAY ball · " : ""}${downText()} at ${fieldPos(los)}`;
    }

    // A game in progress survives a reload: saved at every break between
    // plays (and while choosing a post-touchdown try, so the TD isn't lost).
    const SAVE_ID = "retro-football";
    interface Saved {
        difficulty: Difficulty; home: number; away: number; drive: number; down: number; toGo: number; los: number;
        overtime: boolean; conversion: boolean; stats: Stats; atTry: boolean; defending?: boolean; userIdx?: number;
    }
    function persist(atTry = false): void {
        saveGame<Saved>(SAVE_ID, { difficulty, home, away, drive, down, toGo, los, overtime, conversion, stats, atTry, defending, userIdx });
    }

    function showIntro(): void {
        const t = loadTally();
        tallyEl.textContent = `Record (${difficulty}): ${t.p1}–${t.p2}`;
        statsLineEl.textContent = "";
        popupMessageEl.textContent = `${POSSESSIONS} drives each. Outscore the AWAY team!`;
        actionBtn.textContent = "Kick Off";
        popupEl.classList.remove("hidden");
        hidePanels();
        kick = null;
        banner = null;
        render();
    }

    function newGame(): void {
        home = away = 0;
        drive = 0;
        overtime = false;
        stats = newStats();
        kick = null;
        banner = null;
        afterBanner = null;
        popupEl.classList.add("hidden");
        startDrive(25);
        running = true;
        lastTime = 0;
        accumulator = 0;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(frame);
    }

    function stop(): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
    }

    function startDrive(start: number): void {
        defending = false;
        conversion = false;
        down = 1;
        toGo = 10;
        los = start;
        nextPlay();
    }

    function startDefense(start: number): void {
        defending = true;
        conversion = false;
        down = 1;
        toGo = 10;
        los = start;
        nextPlay();
    }

    function nextPlay(): void {
        play = setupPlay(los, defending ? PLAYBOOK[0] : call, difficulty, Math.random, defending ? look : undefined, defending);
        cameraYd = los;
        dragX = null;
        aimStart = null;
        defDrag = false;
        updateHud();
        if (running) persist();
        if (defending) {
            if (down === 4) botFourthDown();
            else showDefcall();
        } else if (down === 4 && !conversion) offerFourthDown();
        else showPlaycall();
    }

    function showDefcall(): void {
        defcallTextEl.textContent = `AWAY ball, ${downText()} at ${fieldPos(los)}: call a coverage`;
        defcallEl.classList.remove("hidden");
    }

    /** Your last drive of the game (or overtime): the bot plays to win. */
    const finalDrive = (): boolean => overtime || drive >= POSSESSIONS - 1;

    function chooseLook(i: number): void {
        if (defcallEl.classList.contains("hidden")) return;
        if (i === LOOKS.length) return simDrive();
        if (!LOOKS[i]) return;
        look = LOOKS[i];
        seenLooks[look]++;
        const botCall = botPlayCall(down, toGo, los, seenLooks, finalDrive() && away <= home, lastBotCall);
        lastBotCall = botCall;
        play = setupPlay(los, botCall, difficulty, Math.random, look, true);
        play.user = play.defs[userIdx] ?? play.defs[5];
        presnapT = 0;
        defcallEl.classList.add("hidden");
        render();
    }

    function simDrive(): void {
        defcallEl.classList.add("hidden");
        const opp = simulateOpponentDrive(difficulty, los);
        away += opp.points;
        updateHud();
        showBanner(`${opp.text}${opp.points ? ` (+${opp.points})` : ""}`, opp.points ? CANVAS_COLORS.danger : CANVAS_COLORS.success, () => endDefense(20 + Math.floor(Math.random() * 15)));
    }

    // The bot's 4th-down call: go for it when it's short or it must, kick in range, otherwise punt.
    function botFourthDown(): void {
        const kickYds = 100 - los + 17;
        const must = finalDrive() && away + 3 <= home;
        const short = toGo <= 1 && los >= 40 && los < 80;
        if (must || short || (toGo <= 2 && los >= 60 && kickYds > 45)) {
            showBanner(`AWAY goes for it on 4th & ${toGo}!`, CANVAS_COLORS.warning, showDefcall);
            return;
        }
        if (kickYds <= 52) {
            const p = clamp(1.02 - (kickYds - 20) * 0.017 + (difficulty === "hard" ? 0.04 : difficulty === "easy" ? -0.08 : 0), 0.3, 0.97);
            if (Math.random() < p) {
                away += 3;
                updateHud();
                playFail();
                showBanner(`AWAY ${kickYds}-yard field goal is good (+3)`, CANVAS_COLORS.danger, () => endDefense(25));
            } else {
                playSuccess();
                showBanner(`AWAY misses from ${kickYds}! Your ball`, CANVAS_COLORS.success, () => endDefense(Math.max(20, 100 - los)));
            }
            return;
        }
        const landing = Math.min(95, los + 38 + Math.round(Math.random() * 10));
        showBanner(`AWAY punts ${landing - los} yards`, CANVAS_COLORS.textPrimary, () => endDefense(Math.max(5, 100 - landing)));
    }

    function showPlaycall(): void {
        playcallTextEl.textContent = conversion ? "2-point try: call a play" : `${downText()}: call a play`;
        playcallEl.classList.remove("hidden");
    }

    function choosePlay(i: number): void {
        if (playcallEl.classList.contains("hidden") || !PLAYBOOK[i]) return;
        call = PLAYBOOK[i];
        play = setupPlay(los, call, difficulty);
        playcallEl.classList.add("hidden");
        render();
    }

    function offerFourthDown(): void {
        const kickYds = 100 - los + 17;
        fgBtn.disabled = kickYds > 55;
        fgBtn.textContent = kickYds > 55 ? "Field goal (out of range)" : `Field goal (${kickYds} yd)`;
        decisionTextEl.textContent = `4th & ${los + toGo >= 100 ? "Goal" : toGo} at ${fieldPos(los)}`;
        decisionEl.classList.remove("hidden");
    }

    function showBanner(text: string, color: string, then: () => void): void {
        banner = { text, t: 0, color };
        afterBanner = then;
    }

    function startKick(yards: number, spotLos: number, onDone: (good: boolean) => void): void {
        kick = { yards, spotYd: spotLos - 7, needle: -1, dir: 1, window: kickWindow(yards), stopped: false, offset: 0, flight: 0, onDone };
        cameraYd = spotLos;
        updateHud();
    }

    function stopKick(): void {
        if (!kick || kick.stopped) return;
        kick.stopped = true;
        kick.offset = kick.needle / kick.window; // |offset| <= 1 splits the uprights
        playPop();
    }

    function stepKick(): void {
        if (!kick) return;
        if (!kick.stopped) {
            kick.needle += kick.dir * KICK_SPEED[difficulty];
            if (Math.abs(kick.needle) >= 1) {
                kick.needle = Math.sign(kick.needle);
                kick.dir = -kick.dir;
            }
            return;
        }
        kick.flight++;
        const p = Math.min(1, kick.flight / 60);
        cameraYd += (kick.spotYd + (110 - kick.spotYd) * p - 8 - cameraYd) * 0.1;
        if (kick.flight >= 75) {
            const done = kick.onDone;
            const good = Math.abs(kick.offset) <= 1;
            kick = null;
            updateHud();
            done(good);
        }
    }

    // Your drive is over: the AWAY offense takes the field (you play defense).
    function endDrive(opponentStart: number): void {
        conversion = false;
        startDefense(opponentStart);
    }

    // Their drive is over; it's your ball again (or game over).
    function endDefense(yourStart: number): void {
        drive++;
        defending = false;
        conversion = false;
        updateHud();
        if (drive >= POSSESSIONS || overtime) {
            if (home === away && !overtime) {
                overtime = true;
                drive = POSSESSIONS - 1;
                showBanner("Tied! Overtime: one more drive each", CANVAS_COLORS.warning, () => startDrive(25));
                return;
            }
            return finishGame();
        }
        startDrive(yourStart);
    }

    function finishGame(): void {
        stop();
        clearGame(SAVE_ID);
        const t = loadTally();
        let msg: string;
        if (home > away) { t.p1++; msg = `HOME wins ${home}–${away}!`; playSuccess(); }
        else if (away > home) { t.p2++; msg = `AWAY wins ${away}–${home}.`; playFail(); }
        else msg = `Tie game, ${home}–${away}.`;
        try { localStorage.setItem(tallyKey(), JSON.stringify(t)); } catch { /* ignore */ }
        tallyEl.textContent = `Record (${difficulty}): ${t.p1}–${t.p2}`;
        popupMessageEl.textContent = msg;
        const s = stats;
        statsLineEl.textContent = `Passing ${s.cmp}/${s.att}, ${s.passYds} yds, ${s.passTd} TD, ${s.ints} INT · Rushing ${s.rush} for ${s.rushYds} yds, ${s.rushTd} TD · Sacked ${s.sacks}× · ${s.broken} broken tackles · ${s.jukes ?? 0} jukes · ${s.laterals ?? 0} laterals · ${s.fumbles ?? 0} fumbles lost · Defense: ${s.tackles ?? 0} tackles, ${s.sacksMade ?? 0} sacks, ${s.picks ?? 0} INT by you, ${s.allowed ?? 0} yds allowed · ${s.penalties ?? 0} flags`;
        actionBtn.textContent = "New Game";
        popupEl.classList.remove("hidden");
        render();
    }

    function recordStats(kind: NonNullable<Play["result"]>["kind"], spot: number): void {
        const gained = Math.round((kind === "td" ? 100 : spot) - los);
        stats.broken += play.broken;
        stats.jukes += play.jukes;
        stats.laterals = (stats.laterals ?? 0) + play.laterals;
        if (kind === "sack") stats.sacks++;
        else if (play.thrown) {
            stats.att++;
            if (kind === "int") stats.ints++;
            if (play.caught) {
                stats.cmp++;
                stats.passYds += gained;
                if (kind === "td") stats.passTd++;
            }
        } else {
            stats.rush++;
            stats.rushYds += gained;
            if (kind === "td") stats.rushTd++;
        }
    }

    /** Enforce a flag thrown on the play, unless the other side would rather keep the result. */
    function applyFlag(r: NonNullable<Play["result"]>): boolean {
        const f = play.flag;
        if (!f || conversion) return false;
        const offName = defending ? "AWAY" : "HOME", defName = defending ? "HOME" : "AWAY";
        const good = (): string => (defending ? CANVAS_COLORS.success : CANVAS_COLORS.danger);
        if (f.on === "off") {
            // Declined when the play already went badly for the offense.
            const gained = r.kind === "td" || ((r.kind === "tackle" || r.kind === "oob") && r.yd > los);
            if (!gained) return false;
            const yds = Math.min(f.yd, Math.floor(los / 2));
            los -= yds;
            toGo += yds;
            stats.penalties = (stats.penalties ?? 0) + 1;
            playFail();
            showBanner(`Flag: ${f.name} on ${offName}, ${yds} yards. Replay ${["", "1st", "2nd", "3rd", "4th"][down]} down`, good(), nextPlay);
            return true;
        }
        const spot = f.spot ?? los;
        if (r.kind === "td" || ((r.kind === "tackle" || r.kind === "oob") && r.yd >= spot)) return false;
        los = Math.max(los + 1, Math.min(99, Math.round(spot)));
        down = 1;
        toGo = Math.min(10, 100 - los);
        stats.penalties = (stats.penalties ?? 0) + 1;
        playPop();
        showBanner(`Flag: ${f.name} on ${defName}. Automatic first down`, defending ? CANVAS_COLORS.danger : CANVAS_COLORS.success, nextPlay);
        return true;
    }

    /** A play while you're on defense (yards are kept from AWAY's goal). */
    function resolveDefense(r: NonNullable<Play["result"]>): void {
        const mine = play.tackler === play.user && !!play.user;
        if (mine && (r.kind === "tackle" || r.kind === "safety" || r.kind === "fumble")) stats.tackles = (stats.tackles ?? 0) + 1;
        const gainedYds = Math.round((r.kind === "td" ? 100 : r.kind === "incomplete" || r.kind === "int" ? los : r.yd) - los);
        stats.allowed = (stats.allowed ?? 0) + gainedYds;
        switch (r.kind) {
            case "td":
                away += 6;
                playFail();
                updateHud();
                return showBanner("AWAY touchdown (+6)", CANVAS_COLORS.danger, () => {
                    const good = Math.random() < (difficulty === "easy" ? 0.88 : 0.95);
                    if (good) away += 1;
                    updateHud();
                    showBanner(good ? "AWAY extra point is good" : "AWAY misses the extra point!", good ? CANVAS_COLORS.danger : CANVAS_COLORS.success, () => endDefense(25));
                });
            case "int":
                if (mine) stats.picks = (stats.picks ?? 0) + 1;
                playSuccess();
                return showBanner(mine ? "YOU PICKED IT OFF!" : "Intercepted! Your ball", CANVAS_COLORS.success, () => endDefense(Math.max(5, 100 - Math.round(r.yd))));
            case "fumble":
                playSuccess();
                return showBanner("FUMBLE! You recover", CANVAS_COLORS.success, () => endDefense(Math.max(5, 100 - Math.round(r.yd))));
            case "safety":
                home += 2;
                playSuccess();
                updateHud();
                return showBanner("Safety! +2 HOME", CANVAS_COLORS.success, () => endDefense(40));
            case "incomplete":
                playPop();
                return advance(los, "Incomplete");
            case "sack":
                if (mine) stats.sacksMade = (stats.sacksMade ?? 0) + 1;
                playSuccess();
                return advance(r.yd, `${mine ? "YOU sacked him" : "Sacked"}! −${Math.max(0, Math.round(los - r.yd))}`);
            case "tackle":
            case "oob": {
                playPop();
                const g = Math.round(r.yd - los);
                return advance(r.yd, `${mine ? "Your tackle! " : ""}${play.thrown ? "Catch" : "Run"}${r.kind === "oob" ? ", out of bounds" : ""}: ${g >= 0 ? "+" : ""}${g} yd`);
            }
        }
    }

    function resolvePlay(): void {
        const r = play.result!;
        if (applyFlag(r)) return;
        if (defending) return resolveDefense(r);
        recordStats(r.kind, r.yd);
        if (conversion) {
            if (r.kind === "td") {
                home += 2;
                updateHud();
                playSuccess();
                return showBanner("Two-point conversion is GOOD! +2", CANVAS_COLORS.warning, () => endDrive(25));
            }
            playFail();
            return showBanner("Two-point try fails", CANVAS_COLORS.danger, () => endDrive(25));
        }
        switch (r.kind) {
            case "td":
                home += 6;
                playSuccess();
                updateHud();
                persist(true);
                return showBanner("TOUCHDOWN! +6", CANVAS_COLORS.warning, () => convertEl.classList.remove("hidden"));
            case "int":
                playFail();
                return showBanner("Intercepted!", CANVAS_COLORS.danger, () => endDrive(Math.max(5, 100 - Math.round(r.yd))));
            case "fumble":
                playFail();
                stats.fumbles++;
                return showBanner("FUMBLE! Defense recovers", CANVAS_COLORS.danger, () => endDrive(Math.max(5, 100 - Math.round(r.yd))));
            case "safety":
                away += 2;
                playFail();
                updateHud();
                return showBanner("Safety! +2 AWAY", CANVAS_COLORS.danger, () => endDrive(35));
            case "incomplete":
                playPop();
                return advance(los, "Incomplete");
            case "sack":
                playFail();
                return advance(r.yd, `Sacked! −${Math.max(0, Math.round(los - r.yd))}`);
            case "tackle":
            case "oob": {
                playPop();
                const g = Math.round(r.yd - los);
                const who = play.thrown ? "Catch" : play.carrier === play.qb ? "Scramble" : "Run";
                return advance(r.yd, `${play.fumbleKept ? "Fumble… recovered! " : ""}${who}${r.kind === "oob" ? ", out of bounds" : ""}: ${g >= 0 ? "+" : ""}${g} yd`);
            }
        }
    }

    function advance(newSpot: number, text: string): void {
        // The ball is always spotted on a whole yard line.
        const spot = Math.max(1, Math.min(99, Math.round(newSpot)));
        const gained = spot - los;
        los = spot;
        if (gained >= toGo) {
            down = 1;
            toGo = Math.min(10, 100 - Math.round(los));
            showBanner(`${text}. ${defending ? "AWAY first down" : "First down!"}`, defending ? CANVAS_COLORS.danger : CANVAS_COLORS.success, nextPlay);
            return;
        }
        toGo = Math.max(1, Math.round(toGo - gained));
        down++;
        if (down > 4) {
            if (defending) showBanner(`${text}. Stopped on downs! Your ball`, CANVAS_COLORS.success, () => endDefense(Math.max(5, 100 - Math.round(los))));
            else showBanner(`${text}. Turnover on downs`, CANVAS_COLORS.danger, () => endDrive(Math.max(5, 100 - Math.round(los))));
            return;
        }
        showBanner(text, CANVAS_COLORS.textPrimary, nextPlay);
    }

    function step(): void {
        if (banner) {
            banner.t++;
            if (banner.t > 80) {
                banner = null;
                const then = afterBanner;
                afterBanner = null;
                then?.();
            }
            return;
        }
        if (kick) return stepKick();
        if (panelsOpen()) return;
        let s: number | null = null;
        if (defending) {
            // The offense breaks the huddle and snaps on its own; pick your man meanwhile.
            if (play.phase === "presnap" && ++presnapT > 110) snap(play);
            const kx = (keys.down ? 1 : 0) - (keys.up ? 1 : 0), ky = (keys.fwd ? 1 : 0) - (keys.back ? 1 : 0);
            if (play.user && (kx || ky)) play.userGoal = { x: play.user.x + kx * 40, yd: play.user.yd + ky * 3.5 };
            else if (!defDrag) play.userGoal = null;
            if (play.user) userIdx = Math.max(0, play.defs.indexOf(play.user));
            s = botThink(play, difficulty, toGo);
            stepPlay(play, difficulty, s);
        } else {
            if (keys.up || keys.down) s = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
            else if (dragX !== null && play.carrier) s = clamp((dragX - play.carrier.x) / 40, -1, 1);
            stepPlay(play, difficulty, s, Math.random, keys.back ? 1 : 0);
        }
        const focus = play.carrier ? play.carrier.yd : play.ball ? play.ball.yd : play.phase === "presnap" ? los : play.qb.yd + 5;
        cameraYd += (focus - cameraYd) * 0.08;
        if (play.phase === "dead" && play.result) {
            resolvePlay();
            // Freeze this play (no further steps) until the banner hands off to the next one.
            play.result = null;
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
        let n = 0;
        while (accumulator >= STEP_MS && n < 5 && running) {
            step();
            accumulator -= STEP_MS;
            n++;
        }
        render();
        if (running) rafId = requestAnimationFrame(frame);
    }

    // --- Rendering --------------------------------------------------------

    function screenY(yd: number): number {
        return CANVAS_H * 0.62 - (yd - cameraYd) * YARD;
    }

    function render(): void {
        ctx.save();
        // Field frame -> screen: field x goes down, upfield goes right.
        ctx.transform(0, 1, -1, 0, VIEW_W, 0);
        drawWorld();
        ctx.restore();

        if (kick) drawKickMeter();
        else if (defending && !banner && running && !panelsOpen()) {
            if (play.phase === "presnap") promptPill(`${look}: tap a defender to control him · Space to snap`, CANVAS_COLORS.warning);
            else if (play.phase !== "dead") promptPill("Drag or arrows to move · tap a defender (E) to switch · Space to dive at the ball", "#f2f0fb");
        } else if (play.phase === "presnap" && !banner && running && !panelsOpen()) {
            promptPill(`${call.name} vs ${play.look}: tap to snap`, CANVAS_COLORS.warning);
        } else if (play.phase === "dropback" && !banner) {
            if (aimStart) drawAimPreview();
            promptPill("Drag back & release to throw · drag the QB (or ←) to move · tap QB or → to run", "#f2f0fb");
        } else if (canThrowOnRun(play) && !banner && running) {
            if (aimStart) drawAimPreview();
            promptPill("Throw on the run: drag back away from the QB & release · steer near him", "#f2f0fb");
        } else if (play.phase === "run" && !banner && running) {
            promptPill(lateralTargets(play).length ? "Tap a ringed teammate (or L) to pitch · tap / Space to juke" : "Tap / Space to juke · steer with ↑/↓ or drag", "#f2f0fb");
        }
        if (banner) textBanner(banner.text, "rgba(10, 8, 23, 0.7)", banner.color, VIEW_H / 2);
    }

    /** Text drawn upright on screen at a field-frame point (call inside the rotated transform). */
    function uprightText(text: string, x: number, y: number): void {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(-Math.PI / 2);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(text, 0, 0);
        ctx.restore();
    }

    function drawWorld(): void {
        // Turf: real grass texture pinned to the field as it scrolls, mown in 5-yard stripes.
        const ay = screenY(0);
        ctx.fillStyle = "#1c5a30";
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        ctx.fillStyle = texture(ctx, "grass", { scale: 0.55, tint: "#86c98a", dy: ay });
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        // Out of bounds: the darker sideline apron
        ctx.fillStyle = "rgba(8, 30, 14, 0.32)";
        ctx.fillRect(0, 0, FIELD_L - 3, CANVAS_H);
        ctx.fillRect(FIELD_R + 3, 0, CANVAS_W - FIELD_R - 3, CANVAS_H);
        for (let yd = -10; yd < 110; yd += 5) {
            const y = screenY(yd + 5);
            if (y > CANVAS_H || y + 5 * YARD < 0) continue;
            ctx.fillStyle = (Math.floor(yd / 5) % 2 === 0) ? "rgba(255, 255, 255, 0.06)" : "rgba(0, 20, 0, 0.07)";
            ctx.fillRect(FIELD_L, y, FIELD_R - FIELD_L, 5 * YARD);
        }
        // End zones: team colour painted over the grass, with diagonal stripes and the name.
        const zones: [number, string, string][] = defending ? [[-10, "AWAY", "#b91c1c"], [100, "HOME", "#1d4ed8"]] : [[-10, "HOME", "#1d4ed8"], [100, "AWAY", "#b91c1c"]];
        for (const [y0, label, col] of zones) {
            const top = screenY(y0 + 10), h = 10 * YARD;
            if (top < CANVAS_H && top + h > 0) {
                ctx.save();
                ctx.beginPath();
                ctx.rect(FIELD_L, top, FIELD_R - FIELD_L, h);
                ctx.clip();
                ctx.globalAlpha = 0.78;
                ctx.fillStyle = col;
                ctx.fillRect(FIELD_L, top, FIELD_R - FIELD_L, h);
                ctx.globalAlpha = 0.12;
                ctx.strokeStyle = "#ffffff";
                ctx.lineWidth = 8;
                ctx.beginPath();
                for (let d = -h; d < FIELD_R - FIELD_L + h; d += 26) { ctx.moveTo(FIELD_L + d, top + h); ctx.lineTo(FIELD_L + d + h, top); }
                ctx.stroke();
                ctx.restore();
                ctx.save();
                ctx.fillStyle = "rgba(255, 255, 255, 0.82)";
                ctx.strokeStyle = "rgba(15, 23, 42, 0.5)";
                ctx.lineWidth = 2;
                ctx.font = canvasFont(40, 700);
                ctx.textAlign = "center";
                ctx.strokeText(label, CANVAS_W / 2, top + h / 2 + 14);
                ctx.fillText(label, CANVAS_W / 2, top + h / 2 + 14);
                ctx.restore();
            }
        }
        // Midfield logo
        {
            const y = screenY(50);
            if (y > -60 && y < CANVAS_H + 60) {
                ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
                ctx.beginPath();
                ctx.arc(MID_X, y, 34, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
                ctx.lineWidth = 3;
                ctx.stroke();
                ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
                ctx.font = canvasFont(20, 700);
                uprightText("V", MID_X, y);
            }
        }
        // Yard lines + numbers
        ctx.strokeStyle = "rgba(242, 240, 251, 0.55)";
        ctx.lineWidth = 2;
        for (let yd = 0; yd <= 100; yd += 5) {
            const y = screenY(yd);
            if (y < -10 || y > CANVAS_H + 10) continue;
            ctx.beginPath();
            ctx.moveTo(FIELD_L, y);
            ctx.lineTo(FIELD_R, y);
            ctx.stroke();
            if (yd % 10 === 0 && yd > 0 && yd < 100) {
                ctx.fillStyle = "rgba(242, 240, 251, 0.6)";
                ctx.font = canvasFont(14, 700);
                const n = String(yd <= 50 ? yd : 100 - yd);
                uprightText(n, FIELD_L + 14, y);
                uprightText(n, FIELD_R - 14, y);
            }
        }
        // Hash marks every yard, along both sides and down the middle
        ctx.strokeStyle = "rgba(242, 240, 251, 0.6)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let yd = 1; yd < 100; yd++) {
            if (yd % 5 === 0) continue;
            const y = screenY(yd);
            if (y < -4 || y > CANVAS_H + 4) continue;
            for (const [x0, x1] of [[FIELD_L, FIELD_L + 6], [FIELD_R - 6, FIELD_R], [MID_X - 26, MID_X - 20], [MID_X + 20, MID_X + 26]]) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
        }
        ctx.stroke();
        // Sidelines: a wide white border
        ctx.fillStyle = "#f2f0fb";
        ctx.fillRect(FIELD_L - 4, 0, 4, CANVAS_H);
        ctx.fillRect(FIELD_R, 0, 4, CANVAS_H);
        // Goalposts at the back of each end zone
        for (const gy of [110, -10]) {
            const y = screenY(gy);
            if (y < -20 || y > CANVAS_H + 20) continue;
            ctx.lineCap = "round";
            ctx.strokeStyle = "rgba(0, 0, 0, 0.25)"; // the posts' shadow on the grass
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.moveTo(MID_X - 18, y + 9);
            ctx.lineTo(MID_X + 24, y + 9);
            ctx.stroke();
            ctx.strokeStyle = "#eab308";
            ctx.beginPath();
            ctx.moveTo(MID_X - 21, y);
            ctx.lineTo(MID_X + 21, y);
            ctx.stroke();
            ctx.strokeStyle = "#fde68a";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(MID_X - 20, y - 1);
            ctx.lineTo(MID_X + 20, y - 1);
            ctx.stroke();
            ctx.fillStyle = "#facc15";
            for (const px of [MID_X - 21, MID_X + 21]) {
                ctx.beginPath();
                ctx.arc(px, y, 4, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        if (kick) return drawKick();

        // Line of scrimmage (blue) and first-down line (yellow)
        ctx.fillStyle = "rgba(59, 130, 246, 0.8)";
        ctx.fillRect(FIELD_L, screenY(play.los) - 1.5, FIELD_R - FIELD_L, 3);
        if (!conversion && los + toGo < 100) {
            ctx.fillStyle = "rgba(250, 204, 21, 0.85)";
            ctx.fillRect(FIELD_L, screenY(los + toGo) - 1.5, FIELD_R - FIELD_L, 3);
        }

        // Pre-snap: show the play (yours only: the bot's call is a secret).
        if (play.phase === "presnap" && !banner && !panelsOpen() && !defending) {
            ctx.setLineDash([6, 6]);
            ctx.lineWidth = 2;
            ctx.strokeStyle = "rgba(253, 230, 138, 0.85)";
            for (const w of play.eligible) {
                if (!w.route) continue;
                ctx.beginPath();
                ctx.moveTo(w.x, screenY(w.yd));
                for (const p of w.route) ctx.lineTo(p.x, screenY(p.yd));
                ctx.stroke();
            }
            if (play.call.gapX !== undefined) {
                const rb = play.rb, gx = play.call.gapX;
                ctx.strokeStyle = "rgba(103, 232, 249, 0.9)";
                ctx.beginPath();
                ctx.moveTo(rb.x, screenY(rb.yd));
                ctx.lineTo(gx, screenY(los));
                ctx.lineTo(gx, screenY(los + 7));
                ctx.stroke();
            }
            if (play.call.playAction) {
                ctx.strokeStyle = "rgba(103, 232, 249, 0.6)";
                ctx.beginPath();
                ctx.moveTo(play.rb.x, screenY(play.rb.yd));
                ctx.lineTo(205, screenY(los - 3));
                ctx.stroke();
            }
            ctx.setLineDash([]);
        }

        const offKit: 0 | 1 = defending ? 1 : 0, defKit: 0 | 1 = defending ? 0 : 1;
        if (play.user) {
            // Your defender: a pulsing ring (and a dive streak).
            const u = play.user, uy = screenY(u.yd);
            ctx.strokeStyle = play.dive > 0 ? "#fde047" : "rgba(103, 232, 249, 0.95)";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(u.x, uy, 15 + Math.sin(performance.now() / 160) * 1.5, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = "rgba(103, 232, 249, 0.95)";
            ctx.beginPath();
            ctx.moveTo(u.x - 24, uy);
            ctx.lineTo(u.x - 31, uy - 6);
            ctx.lineTo(u.x - 31, uy + 6);
            ctx.fill();
        }
        for (const d of play.defs) drawPlayer(d, defKit, d === play.user ? "YOU" : "");
        for (const m of play.offense) {
            if (m === play.qb && play.carrier !== play.qb) continue;
            drawPlayer(m, offKit, "");
        }
        if (play.carrier !== play.qb) drawPlayer(play.qb, offKit, "QB");
        if (play.phase === "run") {
            ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
            ctx.lineWidth = 2;
            ctx.setLineDash([4, 4]);
            for (const m of lateralTargets(play)) {
                ctx.beginPath();
                ctx.arc(m.x, screenY(m.yd), 15, 0, Math.PI * 2);
                ctx.stroke();
            }
            ctx.setLineDash([]);
        }

        // Ball (with an arc height while in the air)
        if (play.ball) {
            const b = play.ball;
            const k = Math.min(1, b.t / b.dur);
            const h = Math.sin(k * Math.PI) * Math.min(40, b.dur * 1.2);
            ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
            ctx.beginPath();
            ctx.ellipse(b.x, screenY(b.yd), 5, 3, 0, 0, Math.PI * 2);
            ctx.fill();
            const bg = ctx.createRadialGradient(b.x - h - 2, screenY(b.yd) - 1.5, 0.5, b.x - h, screenY(b.yd), 6);
            bg.addColorStop(0, "#c2703a");
            bg.addColorStop(1, "#6b2d0c");
            ctx.fillStyle = bg;
            ctx.beginPath();
            ctx.ellipse(b.x - h, screenY(b.yd), 6, 4, -0.6, 0, Math.PI * 2); // height reads as "up" on screen
            ctx.fill();
            ctx.strokeStyle = "#fff7ed";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(b.x - h - 2, screenY(b.yd) - 1.2);
            ctx.lineTo(b.x - h + 2, screenY(b.yd) + 1.2);
            ctx.stroke();
            ctx.strokeStyle = "rgba(253, 230, 138, 0.8)";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(b.tx, screenY(b.tyd), 10, 0, Math.PI * 2);
            ctx.stroke();
        } else {
            const holder = play.carrier ?? play.qb;
            ctx.fillStyle = "#92400e";
            ctx.beginPath();
            ctx.ellipse(holder.x + 7, screenY(holder.yd) - 2, 4, 3, -0.6, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    function drawKick(): void {
        if (!kick) return;
        const kicker = mk("wr", MID_X + 10, kick.spotYd - 2), holder = mk("qb", MID_X - 12, kick.spotYd);
        drawPlayer(kicker, 0, "K");
        drawPlayer(holder, 0, "");
        if (!kick.stopped) {
            ctx.fillStyle = "#92400e";
            ctx.beginPath();
            ctx.ellipse(MID_X, screenY(kick.spotYd), 6, 4, 0, 0, Math.PI * 2);
            ctx.fill();
            return;
        }
        const p = Math.min(1, kick.flight / 60);
        const x = MID_X + kick.offset * 21 * p;
        const yd = kick.spotYd + (110 - kick.spotYd) * p;
        const h = Math.sin(p * Math.PI * 0.9) * 45;
        ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
        ctx.beginPath();
        ctx.ellipse(x, screenY(yd), 5, 3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#92400e";
        ctx.beginPath();
        ctx.ellipse(x - h, screenY(yd), 7 - p * 2, 5 - p * 1.5, p * 6, 0, Math.PI * 2);
        ctx.fill();
    }

    function drawKickMeter(): void {
        if (!kick) return;
        const cx = VIEW_W / 2, w = 300, y = VIEW_H - 46;
        ctx.fillStyle = "rgba(10, 8, 23, 0.75)";
        ctx.fillRect(cx - w / 2 - 12, y - 28, w + 24, 56);
        ctx.fillStyle = "#3f3a5e";
        ctx.fillRect(cx - w / 2, y, w, 14);
        ctx.fillStyle = CANVAS_COLORS.success;
        ctx.fillRect(cx - kick.window * (w / 2), y, kick.window * w, 14);
        ctx.fillStyle = CANVAS_COLORS.warning;
        ctx.fillRect(cx - 1, y, 2, 14);
        const nx = cx + kick.needle * (w / 2);
        ctx.fillStyle = "#f2f0fb";
        ctx.fillRect(nx - 2, y - 5, 4, 24);
        ctx.font = canvasFont(13, 700);
        ctx.textAlign = "center";
        ctx.fillText(kick.stopped ? (Math.abs(kick.offset) <= 1 ? "Looks good…" : "Wide…") : "Tap (or Space) in the green to kick!", cx, y - 10);
        ctx.textAlign = "left";
    }

    /** Field point -> screen point (inverse of toField). */
    function toScreen(x: number, yd: number): { x: number; y: number } {
        return { x: VIEW_W - screenY(yd), y: x };
    }

    /** Where the current drag-back would throw, in field coords. */
    function aimTarget(): { x: number; yd: number } | null {
        const len = Math.hypot(aimPull.x, aimPull.y);
        if (len < MIN_PULL) return null;
        const k = (Math.min(len, MAX_PULL) / len) * THROW_SCALE;
        const qb = toScreen(play.qb.x, play.qb.yd);
        const sx = qb.x - aimPull.x * k, sy = qb.y - aimPull.y * k;
        return { x: clampX(sy), yd: cameraYd + (CANVAS_H * 0.62 - (VIEW_W - sx)) / YARD };
    }

    function drawAimPreview(): void {
        const t = aimTarget();
        if (!t) return;
        const a = toScreen(play.qb.x, play.qb.yd), b = toScreen(t.x, t.yd);
        ctx.strokeStyle = "rgba(253, 230, 138, 0.9)";
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 6]);
        ctx.beginPath();
        // A little arc so it reads as a lob.
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - Math.min(50, Math.hypot(b.x - a.x, b.y - a.y) * 0.18);
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(mx, my, b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(b.x, b.y, 11, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(b.x - 5, b.y);
        ctx.lineTo(b.x + 5, b.y);
        ctx.moveTo(b.x, b.y - 5);
        ctx.lineTo(b.x, b.y + 5);
        ctx.stroke();
    }

    /** Small prompt along the bottom edge, so it doesn't cover the players. */
    function promptPill(text: string, color: string): void {
        ctx.font = canvasFont(14, 700);
        const w = ctx.measureText(text).width + 24;
        ctx.fillStyle = "rgba(10, 8, 23, 0.7)";
        ctx.beginPath();
        ctx.roundRect(VIEW_W / 2 - w / 2, VIEW_H - 26, w, 22, 11);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(text, VIEW_W / 2, VIEW_H - 15);
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
    }

    function textBanner(text: string, bg: string, color: string, y: number): void {
        ctx.fillStyle = bg;
        ctx.fillRect(0, y - 26, VIEW_W, 44);
        ctx.fillStyle = color;
        ctx.font = canvasFont(text.length > 26 ? 17 : 22, 700);
        ctx.textAlign = "center";
        ctx.fillText(text, VIEW_W / 2, y + 4);
        ctx.textAlign = "left";
    }

    // Blocky retro sprite: helmet + body, viewed from above.
    const NUMBERS: Record<Role, number[]> = { qb: [12], rb: [28], wr: [11, 84, 81], te: [87], ol: [72, 64, 55, 66, 77], dl: [91, 97, 93, 99], lb: [54, 52, 50], cb: [24, 21], s: [32, 41] };
    const KITS = [
        { helmet: "#1e3a8a", stripe: "#f8fafc", jersey: "#2563eb", trim: "#f8fafc", pants: "#e2e8f0", mask: "#cbd5e1" },
        { helmet: "#991b1b", stripe: "#fde68a", jersey: "#dc2626", trim: "#fde68a", pants: "#fef3c7", mask: "#94a3b8" },
    ];

    /**
     * Top-down player (called inside the rotated field frame): helmet with a
     * stripe and facemask, shoulder pads in the jersey colour, swinging arms
     * and striding legs, facing the way he's moving. Linemen are bulkier, the
     * ball carrier gets a glow, a tackled carrier lies flat.
     */
    function drawPlayer(m: Mover, team: 0 | 1, label: string): void {
        const y = screenY(m.yd);
        if (y < -24 || y > CANVAS_H + 24) return;
        const k = KITS[team];
        const speed = Math.hypot(m.vx, m.vy);
        // Field-frame direction: x across, upfield is screen-up (−y).
        const onOffense = play.offense.includes(m) || m.role === "qb" || (kick !== null && m.role === "wr");
        let ang = speed > 0.25 ? Math.atan2(-m.vy, m.vx) : onOffense ? -Math.PI / 2 : Math.PI / 2;
        if (m.blockedBy || (m.assign && m.assign.blockedBy === m)) ang = onOffense ? -Math.PI / 2 : Math.PI / 2;
        const big = m.role === "ol" || m.role === "dl" ? 1.18 : 1;
        const carrier = m === play.carrier || (!play.carrier && m === play.qb && play.phase === "dropback");
        const down = play.phase === "dead" && m === play.carrier && (play.result?.kind === "tackle" || play.result?.kind === "fumble" || play.result?.kind === "safety");
        const stride = speed > 0.25 ? Math.sin(play.frames * 0.32 + m.x * 0.1) * 3.2 : 0;
        ctx.save();
        ctx.translate(m.x, y);
        if (carrier) {
            ctx.fillStyle = "rgba(253, 224, 71, 0.35)";
            ctx.beginPath();
            ctx.arc(0, 0, 14 * big, 0, Math.PI * 2);
            ctx.fill();
        }
        const shadow = ctx.createRadialGradient(3, 3, 0, 3, 3, 11 * big);
        shadow.addColorStop(0, "rgba(0, 20, 0, 0.4)");
        shadow.addColorStop(1, "rgba(0, 20, 0, 0)");
        ctx.fillStyle = shadow;
        ctx.beginPath();
        ctx.arc(3, 3, 11 * big, 0, Math.PI * 2);
        ctx.fill();
        ctx.rotate(ang + (down ? Math.PI / 2 : 0));
        ctx.scale(big * (down ? 1.25 : 1), big * (down ? 0.8 : 1));
        if (m.stun > 0) ctx.globalAlpha = 0.75;
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = "#0f172a";
        // Legs (pants), striding forward and back.
        for (const [lx, ly] of [[stride, -3.6], [-stride, 3.6]]) {
            ctx.fillStyle = k.pants;
            ctx.beginPath();
            ctx.ellipse(lx - 2, ly, 3.6, 2.4, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        }
        // Arms swing opposite to the legs.
        for (const [ax, ay] of [[-stride * 0.7, -8.4], [stride * 0.7, 8.4]]) {
            ctx.fillStyle = k.jersey;
            ctx.beginPath();
            ctx.arc(ax + 1, ay, 2.6, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        }
        // Shoulder pads / jersey
        ctx.fillStyle = k.jersey;
        ctx.beginPath();
        ctx.ellipse(0, 0, 5.4, 8.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = k.trim;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-3.6, -6.2); ctx.lineTo(3.6, -6.2);
        ctx.moveTo(-3.6, 6.2); ctx.lineTo(3.6, 6.2);
        ctx.stroke();
        // Helmet, stripe, facemask
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = "#0f172a";
        ctx.fillStyle = k.helmet;
        ctx.beginPath();
        ctx.arc(1.2, 0, 4.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = k.stripe;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(-3, 0); ctx.lineTo(4.6, 0);
        ctx.stroke();
        ctx.strokeStyle = k.mask;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(1.2, 0, 5.9, -0.9, 0.9);
        ctx.stroke();
        ctx.restore();
        // Glossy helmet highlight, lit from the top left of the screen whichever way he faces.
        ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
        ctx.beginPath();
        ctx.arc(m.x - 1.6 * big + Math.cos(ang) * 1.2 * big, y - 1.6 * big - Math.sin(ang) * 1.2 * big, 1.6 * big, 0, Math.PI * 2);
        ctx.fill();
        // Shirt number (or QB label) drawn upright next to the player.
        const list = NUMBERS[m.role];
        const idx = Math.max(0, (play.offense.includes(m) ? play.offense : play.defs).filter((o) => o.role === m.role).indexOf(m)) % list.length;
        ctx.fillStyle = label === "YOU" ? "#67e8f9" : label ? "#f2f0fb" : team === 0 ? "rgba(219, 234, 254, 0.85)" : "rgba(254, 226, 226, 0.85)";
        ctx.font = canvasFont(label ? 9 : 7, 700);
        uprightText(label || String(list[idx]), m.x + 13 * big, y);
    }

    // --- Input ------------------------------------------------------------

    function toField(event: PointerEvent): { x: number; yd: number } {
        const rect = canvas.getBoundingClientRect();
        const sx = ((event.clientX - rect.left) / rect.width) * VIEW_W;
        const sy = ((event.clientY - rect.top) / rect.height) * VIEW_H;
        // Undo the rotation: screen down is field x, screen right is upfield.
        const x = sy, y = VIEW_W - sx;
        return { x, yd: cameraYd + (CANVAS_H * 0.62 - y) / YARD };
    }

    function toLogical(event: PointerEvent): { x: number; y: number } {
        const rect = canvas.getBoundingClientRect();
        return { x: ((event.clientX - rect.left) / rect.width) * VIEW_W, y: ((event.clientY - rect.top) / rect.height) * VIEW_H };
    }

    canvas.addEventListener("pointerdown", (e) => {
        if (!running || banner || panelsOpen()) return;
        if (kick) return stopKick();
        canvas.setPointerCapture(e.pointerId);
        const p = toField(e);
        if (defending) {
            if (play.phase === "dead") return;
            // Tap a defender to take him over; tap the ball carrier to dive; drag to run.
            const mate = nearestTo(play.defs, p.x, p.yd);
            const target = play.carrier ?? (play.phase === "dropback" ? play.qb : null);
            if (target && dist(p, target) < 24 && dive(play)) return;
            if (mate && mate !== play.user && dist(p, mate) < 20) {
                if (play.phase === "presnap") { play.user = mate; play.userGoal = null; }
                else switchDefender(play, mate);
                return;
            }
            if (play.phase === "presnap") return snap(play);
            defDrag = true;
            play.userGoal = p;
            return;
        }
        if (play.phase === "presnap") snap(play);
        else if (play.phase === "dropback") {
            // Grab the QB to walk him around the pocket (a plain tap on him scrambles);
            // anywhere else starts a slingshot throw.
            if (dist(p, play.qb) < 26) qbDrag = { t: performance.now(), x: e.clientX, y: e.clientY, moved: false };
            else {
                aimStart = { ...toLogical(e), onQb: false };
                aimPull = { x: 0, y: 0 };
            }
        } else if (canThrowOnRun(play) && dist(p, play.qb) > 45) {
            aimStart = { ...toLogical(e), onQb: false };
            aimPull = { x: 0, y: 0 };
        } else if (play.phase === "run") {
            dragX = p.x;
            tap = { t: performance.now(), x: e.clientX, y: e.clientY, f: p };
        }
    });
    canvas.addEventListener("pointermove", (e) => {
        if (defDrag) {
            play.userGoal = toField(e);
            return;
        }
        if (qbDrag && play.phase === "dropback") {
            if (Math.hypot(e.clientX - qbDrag.x, e.clientY - qbDrag.y) > 8) qbDrag.moved = true;
            if (qbDrag.moved) moveQb(play, toField(e));
            return;
        }
        if (aimStart) {
            const p = toLogical(e);
            aimPull = { x: p.x - aimStart.x, y: p.y - aimStart.y };
            if (!running) render();
        } else if (play.phase === "run" && dragX !== null) dragX = toField(e).x;
    });
    let tap: { t: number; x: number; y: number; f: { x: number; yd: number } } | null = null;
    let qbDrag: { t: number; x: number; y: number; moved: boolean } | null = null;
    canvas.addEventListener("pointerup", (e) => {
        if (defDrag) {
            defDrag = false;
            play.userGoal = null;
            return;
        }
        if (qbDrag) {
            if (!qbDrag.moved && play.phase === "dropback") scramble(play);
            moveQb(play, null);
            qbDrag = null;
            return;
        }
        // A quick tap while running: on a ringed teammate it's a pitch, anywhere else a juke.
        if (tap && play.phase === "run" && performance.now() - tap.t < 220 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 10) {
            const f = tap.f;
            const mate = lateralTargets(play).find((m) => dist(m, f) < 24);
            if (mate) lateral(play, mate);
            else juke(play);
        }
        tap = null;
        if (aimStart && (play.phase === "dropback" || canThrowOnRun(play))) {
            const t = aimTarget();
            if (t) throwTo(play, t.x, t.yd);
            else if (aimStart.onQb) scramble(play);
        }
        aimStart = null;
        dragX = null;
    });
    canvas.addEventListener("pointercancel", () => { aimStart = null; dragX = null; qbDrag = null; defDrag = false; play.userGoal = null; if (!defending) moveQb(play, null); });

    function onKey(event: KeyboardEvent, isDown: boolean): void {
        const idle = running && !banner && !panelsOpen();
        if (event.code === "ArrowUp" || event.code === "KeyW") keys.up = isDown;
        else if (event.code === "ArrowDown" || event.code === "KeyS") keys.down = isDown;
        else if (event.code === "ArrowLeft" || event.code === "KeyA") keys.back = isDown;
        else if (event.code === "KeyL") {
            if (isDown && idle && !defending) lateral(play);
        } else if (event.code === "KeyE") {
            if (isDown && idle && defending) switchDefender(play);
        } else if (event.code === "ArrowRight" || event.code === "KeyD") {
            keys.fwd = isDown;
            if (isDown && idle && play.phase === "dropback" && !defending) scramble(play);
        } else if (event.code === "Space") {
            if (isDown && idle) {
                if (kick) stopKick();
                else if (play.phase === "presnap") snap(play);
                else if (defending) { if (!dive(play)) switchDefender(play); }
                else if (play.phase === "run") juke(play);
            }
        } else if (/^Digit[1-9]$/.test(event.code)) {
            if (isDown && running && !playcallEl.classList.contains("hidden")) choosePlay(Number(event.code.slice(5)) - 1);
            else if (isDown && running && !defcallEl.classList.contains("hidden")) chooseLook(Number(event.code.slice(5)) - 1);
            else return;
        } else return;
        if (running) event.preventDefault();
    }
    const onKeyDown = (e: KeyboardEvent): void => onKey(e, true);
    const onKeyUp = (e: KeyboardEvent): void => onKey(e, false);
    const onBlur = (): void => { keys.up = keys.down = keys.back = keys.fwd = false; dragX = null; aimStart = null; defDrag = false; };

    shadow.querySelectorAll<HTMLButtonElement>(".play-btn[data-play]").forEach((btn) => {
        btn.addEventListener("click", () => choosePlay(Number(btn.dataset.play)));
    });
    shadow.querySelectorAll<HTMLButtonElement>(".play-btn[data-look]").forEach((btn) => {
        btn.addEventListener("click", () => chooseLook(Number(btn.dataset.look)));
    });
    $<HTMLButtonElement>(shadow, "#simBtn").addEventListener("click", simDrive);
    $<HTMLButtonElement>(shadow, "#goBtn").addEventListener("click", () => {
        decisionEl.classList.add("hidden");
        showPlaycall();
    });
    $<HTMLButtonElement>(shadow, "#puntBtn").addEventListener("click", () => {
        decisionEl.classList.add("hidden");
        const landing = Math.min(95, los + 38 + Math.round(Math.random() * 10));
        showBanner(`Punt: ${landing - los} yards`, CANVAS_COLORS.textPrimary, () => endDrive(Math.max(5, 100 - landing)));
    });
    fgBtn.addEventListener("click", () => {
        decisionEl.classList.add("hidden");
        const yards = 100 - los + 17;
        startKick(yards, los, (good) => {
            if (good) {
                home += 3;
                updateHud();
                playSuccess();
                showBanner(`${yards}-yard field goal is GOOD! +3`, CANVAS_COLORS.warning, () => endDrive(25));
            } else {
                playFail();
                showBanner(`${yards}-yard field goal… no good`, CANVAS_COLORS.danger, () => endDrive(Math.max(20, 100 - los)));
            }
        });
    });
    $<HTMLButtonElement>(shadow, "#xpBtn").addEventListener("click", () => {
        convertEl.classList.add("hidden");
        startKick(33, 85, (good) => {
            if (good) {
                home += 1;
                updateHud();
                playSuccess();
            } else playFail();
            showBanner(good ? "Extra point is good! +1" : "Extra point… no good", good ? CANVAS_COLORS.success : CANVAS_COLORS.danger, () => endDrive(25));
        });
    });
    $<HTMLButtonElement>(shadow, "#twoBtn").addEventListener("click", () => {
        convertEl.classList.add("hidden");
        conversion = true;
        down = 1;
        toGo = 3;
        los = 97;
        nextPlay();
    });

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    actionBtn.addEventListener("click", newGame);

    highlightDifficulty(difficulty);
    updateHud();
    const saved = loadGame<Saved>(SAVE_ID);
    if (saved && typeof saved.home === "number") {
        difficulty = saved.difficulty;
        highlightDifficulty(difficulty);
        showIntro();
        newGame();
        ({ home, away, drive, down, toGo, los, overtime, conversion } = saved);
        stats = { ...newStats(), ...saved.stats };
        defending = !!saved.defending;
        userIdx = saved.userIdx ?? 5;
        hidePanels();
        if (saved.atTry) {
            play = setupPlay(los, call, difficulty);
            updateHud();
            convertEl.classList.remove("hidden");
        } else nextPlay();
    } else showIntro();

    return () => {
        pause.destroy();
        stop();
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
