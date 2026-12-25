import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { playSuccess, playFail, playPop, playThud } from "../../shared/sound";
import { wireDifficultyButtons, type Difficulty } from "../../shared/difficulty";
import { createTouchPad, type TouchPad } from "../../shared/touch-pad";
import { createPause } from "../../shared/pause";
import { loadGame, saveGame, clearGame } from "../../shared/saved-game";

// Flop Hoops. Floppy one-button basketball, two a side. Each side has a single button
// that moves both of its players:
// press it to hop (in whichever way you're leaning) and swing your arms up.
// Touch the ball to grab it; you keep it as long as the button stays held.
// Let go in the air to shoot: early for a flat shot, late for a high one.
// Land at a bad angle and you fall flat. Every point brings a new random
// twist: moon gravity, ice, giants, a beach ball... First to 5 wins.

const W = 800;
const H = 450;
const GROUND = 410;
const WIN = 5;
const STEP_MS = 1000 / 60;
const SAVE_ID = "flop-hoops";
const TALLY = "ai-games:flop-hoops:tally";
const SHOT_CLOCK = 60 * 7;
const LEG = 48;

type Mode = "1p" | "2p";

interface Twist {
    name: string;
    grav?: number; ballGrav?: number; bounce?: number; ballR?: number; friction?: number;
    scale?: number; head?: number; arm?: number; jump?: number; trampoline?: boolean; wind?: number; power?: number; points?: number;
}
const TWISTS: Twist[] = [
    { name: "Normal court" },
    { name: "Moon gravity", grav: 0.55, ballGrav: 0.55, jump: 0.78 },
    { name: "Ice floor", friction: 0.985 },
    { name: "Giants", scale: 1.3, jump: 1.08 },
    { name: "Tiny players", scale: 0.72, jump: 0.92 },
    { name: "Bobbleheads", head: 1.9 },
    { name: "Noodle arms", arm: 1.45 },
    { name: "Beach ball", ballR: 22, ballGrav: 0.5, bounce: 0.85, power: 0.82 },
    { name: "Bowling ball", ballR: 13, ballGrav: 1.45, bounce: 0.3, power: 1.18 },
    { name: "Trampoline floor", trampoline: true },
    { name: "Windy", wind: 0.045 },
    { name: "Super bouncy ball", bounce: 0.95 },
    { name: "Double points ball", points: 2 },
];

interface Look { skin: string; hair: "none" | "afro" | "spiky" | "band" | "bun"; hairColor: string }
const SKINS = ["#f2c9a0", "#d9a273", "#a8714a", "#7a4a2a", "#f5d6b8", "#c68b59"];
const HAIRS: Look["hair"][] = ["none", "afro", "spiky", "band", "bun"];
const HAIR_COLORS = ["#1f1a17", "#5b3a1e", "#d4a017", "#b4441b", "#3b2a20"];

interface Player {
    x: number; y: number; vx: number; vy: number;
    th: number; om: number; // lean (rad, + = top leans right) and its spin
    phi: number; // arm swing: 0 = hanging down, ~3 = straight up
    facing: 1 | -1; // which hoop it attacks: +1 = right
    grounded: boolean;
    fallen: number; fallSide: number;
    cool: number; // can't grab for a moment after shooting or losing it
    press: boolean; prev: boolean;
    hand: { x: number; y: number }; handV: { x: number; y: number };
    jersey: string; trim: string; num: number; look: Look;
    home: number;
    team: 0 | 1;
}
interface Ball { x: number; y: number; vx: number; vy: number; spin: number; holder: Player | null; held: number }
interface Hoop { board: number; back: number; front: number; rimY: number; top: number; for: 0 | 1 }

const TEMPLATE = `
<div class="page-shell">
    <h1>Flop Hoops</h1>
    <p id="modeHint"></p>
    <p id="score">0 – 0</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready?</p>
                <p id="tally"></p>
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

interface Saved { mode: Mode; difficulty: Difficulty; score: [number, number]; twist: number; round: number }

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render());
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
    let score: [number, number] = [0, 0];
    let round = 1;
    let twistIndex = 0;
    let tw: Twist = TWISTS[0];
    let running = false;
    let rafId: number | null = null, lastTime = 0, accumulator = 0, frameNo = 0;
    let banner = 0; // frames left of the round banner
    let scorePause = 0;
    let scoreText = "";
    let lastShot: { by: 0 | 1; x: number } | null = null;
    let floaters: { text: string; x: number; y: number; t: number; color: string }[] = [];

    const look = (): Look => ({
        skin: SKINS[Math.floor(Math.random() * SKINS.length)],
        hair: HAIRS[Math.floor(Math.random() * HAIRS.length)],
        hairColor: HAIR_COLORS[Math.floor(Math.random() * HAIR_COLORS.length)],
    });
    const makePlayer = (home: number, team: 0 | 1, jersey: string, trim: string): Player => ({ team, ...base(home, team ? -1 : 1, jersey, trim) });
    const base = (home: number, facing: 1 | -1, jersey: string, trim: string): Omit<Player, "team"> => ({
        x: home, y: GROUND - 40, vx: 0, vy: 0, th: 0, om: 0, phi: 0.2, facing, grounded: true, fallen: 0, fallSide: 1, cool: 0,
        press: false, prev: false, hand: { x: home, y: GROUND - 40 }, handV: { x: 0, y: 0 }, jersey, trim, num: 1 + Math.floor(Math.random() * 99), look: look(), home,
    });
    const TEAM = [{ jersey: "#2563eb", trim: "#93c5fd" }, { jersey: "#ea580c", trim: "#fdba74" }];
    // Two a side; each side's single button moves both of its players.
    const players: Player[] = [
        makePlayer(160, 0, TEAM[0].jersey, TEAM[0].trim), makePlayer(290, 0, TEAM[0].jersey, TEAM[0].trim),
        makePlayer(510, 1, TEAM[1].jersey, TEAM[1].trim), makePlayer(640, 1, TEAM[1].jersey, TEAM[1].trim),
    ];
    const teamPress: [boolean, boolean] = [false, false];
    const opponents = (p: Player): Player[] => players.filter((o) => o.team !== p.team);
    /** The player a team's decisions are made for: whoever has the ball, else the one nearest it. */
    function lead(team: 0 | 1): Player {
        const mine = players.filter((p) => p.team === team);
        if (ball.holder && ball.holder.team === team) return ball.holder;
        const up = mine.filter((p) => !p.fallen);
        return (up.length ? up : mine).reduce((a, b) => (Math.abs(b.x - ball.x) < Math.abs(a.x - ball.x) ? b : a));
    }
    const ball: Ball = { x: W / 2, y: 150, vx: 0, vy: 0, spin: 0, holder: null, held: 0 };
    // P1 attacks the right hoop, P2 the left.
    const hoops: Hoop[] = [
        { board: 772, back: 766, front: 712, rimY: 228, top: 165, for: 0 },
        { board: 28, back: 34, front: 88, rimY: 228, top: 165, for: 1 },
    ];
    const hoopOf = (p: Player): Hoop => hoops.find((h) => h.for === p.team)!;
    const hoopMid = (h: Hoop): number => (h.back + h.front) / 2;

    const G = (): number => 0.5 * (tw.grav ?? 1);
    const BALL_R = (): number => tw.ballR ?? 15;
    const sc = (): number => tw.scale ?? 1;

    // --- Body geometry -----------------------------------------------------------

    function body(p: Player): { feet: [number, number]; shoulder: [number, number]; head: [number, number]; headR: number; alpha: number; arm: number; torso: number } {
        const s = sc();
        const ux = Math.sin(p.th), uy = -Math.cos(p.th);
        const leg = LEG * s, torso = 44 * s, headR = 17 * s * (tw.head ?? 1), arm = 54 * s * (tw.arm ?? 1);
        const alpha = Math.PI / 2 - p.facing * p.phi + p.th;
        return {
            feet: [p.x - ux * leg, p.y - uy * leg],
            shoulder: [p.x + ux * torso, p.y + uy * torso],
            head: [p.x + ux * (torso + headR + 2), p.y + uy * (torso + headR + 2)],
            headR, alpha, arm, torso,
        };
    }

    // --- Rounds and the match ---------------------------------------------------------

    function resetRound(): void {
        tw = TWISTS[twistIndex];
        for (const p of players) {
            p.x = p.home; p.vx = 0; p.vy = 0; p.th = 0; p.om = 0; p.phi = 0.2; p.fallen = 0; p.cool = 0; p.grounded = false;
            p.y = GROUND - LEG * sc();
            p.prev = p.press;
        }
        ball.x = W / 2; ball.y = 130; ball.vx = (Math.random() - 0.5) * 1.5; ball.vy = 0; ball.holder = null; ball.held = 0;
        lastShot = null;
        banner = 110;
        botWait = 30;
    }

    function newMatch(): void {
        score = [0, 0];
        round = 1;
        twistIndex = 0;
        for (const p of players) { p.look = look(); p.num = 1 + Math.floor(Math.random() * 99); }
        resetRound();
        renderScore();
    }

    function scored(by: 0 | 1, pts: number, how: string): void {
        const k = by;
        score[k] += pts;
        renderScore();
        scoreText = `${how} +${pts}`;
        scorePause = 90;
        floaters.push({ text: `+${pts}`, x: ball.x, y: ball.y - 20, t: 70, color: TEAM[by].jersey });
        if (mode === "1p" && by === 1) playThud(); else playSuccess();
        if (score[k] >= WIN) return;
        persist(true);
    }

    function persist(nextRound = false): void {
        if (!running) return;
        saveGame<Saved>(SAVE_ID, { mode, difficulty, score, twist: twistIndex, round: round + (nextRound ? 1 : 0) });
    }

    // --- Physics --------------------------------------------------------------------------

    function stepPlayer(p: Player): void {
        const pressed = p.press;
        const justPressed = pressed && !p.prev;
        const justReleased = !pressed && p.prev;
        p.prev = pressed;
        if (p.cool > 0) p.cool--;
        const s = sc();
        const holding = ball.holder === p;
        const target = holding ? hoopMid(hoopOf(p)) - p.facing * 120 : ball.x;
        const dir = Math.abs(target - p.x) < 12 ? 0 : Math.sign(target - p.x);

        if (p.fallen > 0) {
            p.fallen--;
            const goal = p.fallen > 25 ? p.fallSide * 1.45 : 0;
            p.th += (goal - p.th) * 0.12;
            p.om = 0;
            p.phi += (0.2 - p.phi) * 0.2;
        } else {
            // Arms swing up while the button is held, drop back down when it's let go.
            const before = p.phi;
            p.phi += ((pressed ? 3.05 : 0.2) - p.phi) * (pressed ? 0.28 : 0.12);
            const dphi = p.phi - before;
            if (p.grounded && justPressed) {
                const j = 9.6 * (tw.jump ?? 1) * Math.sqrt(s);
                p.vy = -j;
                p.vx = Math.sin(p.th) * 9 + dir * 2.4;
                p.om += (Math.random() - 0.5) * 0.015 + dir * 0.008;
                p.grounded = false;
                if (Math.random() < 0.5) playPop();
            }
            if (p.grounded) {
                // Wobble: a springy lean toward where it wants to go.
                p.om += (dir * 0.22 - p.th) * 0.03;
                p.om *= 0.82;
            } else {
                p.om += -p.th * 0.004; // stays fairly upright in the air
                p.om *= 0.96;
                p.om -= p.facing * dphi * 0.004; // swinging the arms tips the body back a little
            }
            p.th += p.om;
            if (holding && justReleased && !p.grounded) shoot(p);
        }

        p.vy += G();
        p.x += p.vx;
        p.y += p.vy;
        const b = body(p);
        if (b.feet[1] >= GROUND) {
            p.y -= b.feet[1] - GROUND;
            if (p.vy > 0) {
                if (!p.fallen && Math.abs(p.th) > 1.15 && p.vy > 2) { // landed badly: down you go
                    p.fallen = 70;
                    p.fallSide = Math.sign(p.th) || 1;
                    if (ball.holder === p) loseBall(p);
                    playThud();
                }
                if (tw.trampoline && p.vy > 3) { p.vy = -p.vy * 0.75; p.grounded = false; }
                else { p.vy = 0; p.grounded = true; }
            }
        } else if (b.feet[1] < GROUND - 1) p.grounded = false;
        if (p.grounded) p.vx *= tw.friction ?? 0.8;
        // Walls
        const reach = Math.max(Math.abs(b.head[0] - p.x), Math.abs(b.feet[0] - p.x)) + 10;
        if (p.x < reach) { p.x = reach; p.vx = Math.abs(p.vx) * 0.3; p.om += 0.03; }
        if (p.x > W - reach) { p.x = W - reach; p.vx = -Math.abs(p.vx) * 0.3; p.om -= 0.03; }
        // Hand position and speed
        const b2 = body(p);
        const hx = b2.shoulder[0] + Math.cos(b2.alpha) * b2.arm, hy = b2.shoulder[1] + Math.sin(b2.alpha) * b2.arm;
        p.handV = { x: hx - p.hand.x, y: hy - p.hand.y };
        p.hand = { x: hx, y: hy };
    }

    function shoot(p: Player): void {
        // Early release = flat, late release = a high arc.
        const e = (20 + Math.max(0, Math.min(1, (p.phi - 0.6) / 2.4)) * 55) * (Math.PI / 180);
        const pw = 11.6 * (tw.power ?? 1) * Math.sqrt(tw.ballGrav ?? 1);
        ball.holder = null;
        ball.vx = p.facing * Math.cos(e) * pw + p.vx * 0.5;
        ball.vy = -Math.sin(e) * pw + Math.min(0, p.vy) * 0.3;
        ball.spin = -p.facing * 0.25;
        p.cool = 24;
        lastShot = { by: p.team, x: p.x };
    }

    function loseBall(p: Player): void {
        if (ball.holder !== p) return;
        ball.holder = null;
        ball.vx = p.vx + (Math.random() - 0.5) * 4;
        ball.vy = -3;
        p.cool = 30;
    }

    function circleBounce(cx: number, cy: number, r: number, rest: number): void {
        const dx = ball.x - cx, dy = ball.y - cy, d = Math.hypot(dx, dy), min = r + BALL_R();
        if (d >= min || d === 0) return;
        const nx = dx / d, ny = dy / d;
        ball.x = cx + nx * min; ball.y = cy + ny * min;
        const vn = ball.vx * nx + ball.vy * ny;
        if (vn < 0) { ball.vx -= (1 + rest) * vn * nx; ball.vy -= (1 + rest) * vn * ny; }
    }

    function stepBall(): void {
        const R = BALL_R();
        const prevY = ball.y;
        if (ball.holder) {
            const p = ball.holder, b = body(p);
            ball.x = p.hand.x + Math.cos(b.alpha) * R * 0.5;
            ball.y = p.hand.y + Math.sin(b.alpha) * R * 0.5;
            ball.vx = p.handV.x; ball.vy = p.handV.y;
            ball.held++;
            if (ball.held > SHOT_CLOCK) { floaters.push({ text: "Shot clock!", x: ball.x, y: ball.y - 20, t: 60, color: "#b91c1c" }); loseBall(p); }
            // A swipe from the other player can knock it loose.
            for (const o of opponents(p)) {
                if (ball.holder !== p) break;
                if (!o.fallen && o.cool === 0 && o.phi > 1 && Math.hypot(o.hand.x - ball.x, o.hand.y - ball.y) < R + 12 * sc()) {
                    if (Math.random() < 0.08) { loseBall(p); o.cool = 0; playPop(); }
                }
            }
        } else {
            ball.held = 0;
            ball.vy += 0.4 * (tw.ballGrav ?? 1);
            ball.vx += tw.wind ? tw.wind * (round % 2 ? 1 : -1) : 0;
            ball.vx *= 0.998;
            ball.x += ball.vx; ball.y += ball.vy;
            ball.spin += ball.vx * 0.02;
            const bounce = tw.bounce ?? 0.72;
            if (ball.y + R > GROUND) { ball.y = GROUND - R; if (ball.vy > 0) { ball.vy = -ball.vy * bounce; if (Math.abs(ball.vy) < 1) ball.vy = 0; } ball.vx *= 0.97; }
            if (ball.x < R) { ball.x = R; ball.vx = Math.abs(ball.vx) * 0.8; }
            if (ball.x > W - R) { ball.x = W - R; ball.vx = -Math.abs(ball.vx) * 0.8; }
            // Bodies knock it about; a ball at their feet gets popped up to hand height.
            for (const p of players) {
                const b = body(p);
                circleBounce(b.head[0], b.head[1], b.headR, 0.6);
                circleBounce((p.x + b.shoulder[0]) / 2, (p.y + b.shoulder[1]) / 2, 17 * sc(), 0.5);
                const lx = b.feet[0] - p.x, ly = b.feet[1] - p.y, ll = lx * lx + ly * ly;
                const t = Math.max(0, Math.min(1, ((ball.x - p.x) * lx + (ball.y - p.y) * ly) / ll));
                const cx = p.x + lx * t, cy = p.y + ly * t;
                if (Math.hypot(ball.x - cx, ball.y - cy) < R + 6 * sc() && ball.vy > -4) {
                    ball.vy = -6.5 - Math.random() * 1.5;
                    ball.vx = p.vx * 0.6 + Math.sign(ball.x - cx || 1) * 1.5;
                    ball.y = Math.min(ball.y, cy - 2);
                }
            }
            // Grab it with a hand
            for (const p of players) {
                if (p.fallen || p.cool > 0) continue;
                if (Math.hypot(p.hand.x - ball.x, p.hand.y - ball.y) < R + 14 * sc()) { ball.holder = p; ball.held = 0; break; }
            }
        }
        // Hoops: rim ends, backboard, and the basket itself.
        for (const h of hoops) {
            if (!ball.holder) {
                circleBounce(h.front, h.rimY, 3, 0.55);
                circleBounce(h.back, h.rimY, 3, 0.55);
                const side = Math.sign(h.back - h.front); // +1: board is to the right
                const face = h.board - side * 3;
                if (ball.y > h.top && ball.y < h.rimY + 30 && Math.abs(ball.x - face) < R && Math.sign(ball.vx) === side) {
                    ball.x = face - side * R; ball.vx = -ball.vx * 0.65;
                }
            }
            const lo = Math.min(h.front, h.back) + 2, hi = Math.max(h.front, h.back) - 2;
            if (!scorePause && prevY < h.rimY && ball.y >= h.rimY && ball.x > lo && ball.x < hi) {
                const by = h.for;
                if (ball.holder) {
                    if (ball.holder.team === by) { const h2 = ball.holder; scored(by, tw.points ?? 1, "SLAM DUNK!"); loseBall(h2); ball.vy = 2; }
                } else if (ball.vy > 0) {
                    const long = lastShot && lastShot.by === by && Math.abs(lastShot.x - hoopMid(h)) > 300;
                    scored(by, tw.points ?? 1, long ? "From downtown!" : "Bucket!");
                }
            }
        }
    }

    function separate(): void {
        for (let i = 0; i < players.length; i++) for (let j = i + 1; j < players.length; j++) push(players[i], players[j]);
    }
    function push(p1: Player, p2: Player): void {
        const a = body(p1), b = body(p2);
        const t1: [number, number] = [(p1.x + a.shoulder[0]) / 2, (p1.y + a.shoulder[1]) / 2], t2: [number, number] = [(p2.x + b.shoulder[0]) / 2, (p2.y + b.shoulder[1]) / 2];
        const r = 18 * sc();
        const pairs: [number, number, number, number, number, number][] = [
            [t1[0], t1[1], r, t2[0], t2[1], r],
            [a.head[0], a.head[1], a.headR, b.head[0], b.head[1], b.headR],
            [a.head[0], a.head[1], a.headR, t2[0], t2[1], r],
            [t1[0], t1[1], r, b.head[0], b.head[1], b.headR],
        ];
        for (const [x1, y1, r1, x2, y2, r2] of pairs) {
            const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy) || 1, over = r1 + r2 - d;
            if (over <= 0) continue;
            const nx = dx / d, ny = dy / d;
            p1.x -= nx * over / 2; p2.x += nx * over / 2;
            p1.y -= ny * over / 4; p2.y += ny * over / 4;
            const rel = (p2.vx - p1.vx) * nx;
            if (rel < 0) { p1.vx += rel * nx * 0.6; p2.vx -= rel * nx * 0.6; }
            // A bump knocks them a little off balance
            p1.om -= nx * 0.012; p2.om += nx * 0.012;
            return;
        }
    }

    // --- The bot (player 2 in 1-player mode) ------------------------------------------------

    let botWait = 0, botHold = 0;
    const BOT = {
        easy: { react: 34, tol: 34, noise: 22, range: 260 },
        medium: { react: 18, tol: 18, noise: 10, range: 330 },
        hard: { react: 8, tol: 9, noise: 4, range: 400 },
    };

    /** Where a shot released right now would cross the rim height on the way down. */
    function predictShot(p: Player): number | null {
        const h = hoopOf(p);
        const e = (20 + Math.max(0, Math.min(1, (p.phi - 0.6) / 2.4)) * 55) * (Math.PI / 180);
        const pw = 11.6 * (tw.power ?? 1) * Math.sqrt(tw.ballGrav ?? 1);
        let x = ball.x, y = ball.y, vx = p.facing * Math.cos(e) * pw + p.vx * 0.5, vy = -Math.sin(e) * pw + Math.min(0, p.vy) * 0.3;
        for (let k = 0; k < 240; k++) {
            vy += 0.4 * (tw.ballGrav ?? 1);
            vx += tw.wind ? tw.wind * (round % 2 ? 1 : -1) : 0;
            vx *= 0.998;
            const py = y;
            x += vx; y += vy;
            if (py < h.rimY && y >= h.rimY && vy > 0) return x;
            if (y > GROUND) return null;
        }
        return null;
    }

    function botPress(p: Player): boolean {
        const cfg = BOT[difficulty];
        if (p.fallen) return false;
        const holding = ball.holder === p;
        if (p.grounded) {
            if (botWait > 0) { botWait--; return false; }
            if (holding) {
                botHold = 999;
                botWait = cfg.react;
                return true;
            }
            const dx = ball.x - p.x;
            const leanOk = Math.abs(p.th) < 0.12 || Math.sign(p.th) === Math.sign(dx);
            if (leanOk && (Math.abs(dx) > 18 || ball.y < p.y - 40)) {
                botHold = 12 + Math.floor(Math.random() * 10);
                botWait = cfg.react + Math.floor(Math.random() * cfg.react);
                return true;
            }
            return false;
        }
        // In the air
        if (holding) {
            const h = hoopOf(p);
            const dist = Math.abs(hoopMid(h) - p.x);
            if (dist < cfg.range && p.vy > -3) {
                const at = predictShot(p);
                const aim = hoopMid(h) + (Math.random() - 0.5) * cfg.noise;
                if (at !== null && Math.abs(at - aim) < cfg.tol / 2) return false; // let go: shoot
                if (p.vy > 4 && p.phi > 2.9) return false; // falling with arms up: just throw it
            }
            return true; // keep hold of it until landing
        }
        if (botHold > 0) { botHold--; return true; }
        return Math.hypot(ball.x - p.hand.x, ball.y - p.hand.y) < 60;
    }

    // --- Main step -------------------------------------------------------------------------------

    function step(): void {
        frameNo++;
        if (banner > 0) banner--;
        if (mode === "1p") teamPress[1] = botPress(lead(1));
        for (const p of players) p.press = teamPress[p.team];
        if (scorePause > 0) {
            scorePause--;
            for (const p of players) stepPlayer(p);
            separate();
            stepBall();
            if (scorePause === 0) {
                const k = score[0] >= WIN ? 1 : score[1] >= WIN ? 2 : 0;
                if (k) { endMatch(k as 1 | 2); return; }
                round++;
                let next = twistIndex;
                while (next === twistIndex) next = Math.floor(Math.random() * TWISTS.length);
                twistIndex = next;
                resetRound();
                persist();
            }
        } else {
            for (const p of players) stepPlayer(p);
            separate();
            stepBall();
        }
        floaters = floaters.filter((f) => --f.t > 0);
    }

    // --- Drawing ----------------------------------------------------------------------------------

    function drawCourt(): void {
        const wall = ctx.createLinearGradient(0, 0, 0, GROUND);
        wall.addColorStop(0, "#1e2a4a");
        wall.addColorStop(1, "#3b4f7d");
        ctx.fillStyle = wall;
        ctx.fillRect(0, 0, W, GROUND);
        // Crowd stand and lights
        ctx.fillStyle = "#26365c";
        ctx.fillRect(0, 250, W, 60);
        for (let i = 0; i < 46; i++) {
            const x = 10 + i * 17.3, y = 262 + (i % 3) * 14;
            ctx.fillStyle = ["#f87171", "#60a5fa", "#fbbf24", "#a78bfa", "#34d399"][i % 5];
            ctx.beginPath(); ctx.arc(x, y + Math.sin(frameNo * 0.08 + i) * (scorePause ? 3 : 0.6), 5, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = "#2f4370";
        ctx.fillRect(0, 300, W, GROUND - 300);
        for (const x of [120, 400, 680]) {
            const g = ctx.createRadialGradient(x, 20, 2, x, 20, 120);
            g.addColorStop(0, "rgba(255,250,220,0.5)"); g.addColorStop(1, "rgba(255,250,220,0)");
            ctx.fillStyle = g; ctx.fillRect(x - 120, 0, 240, 140);
        }
        // Wooden floor
        const floor = ctx.createLinearGradient(0, GROUND, 0, H);
        floor.addColorStop(0, "#e3a861"); floor.addColorStop(1, "#c98a45");
        ctx.fillStyle = floor;
        ctx.fillRect(0, GROUND, W, H - GROUND);
        ctx.strokeStyle = "rgba(120,70,20,0.25)"; ctx.lineWidth = 1;
        for (let x = 0; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, GROUND); ctx.lineTo(x - 30, H); ctx.stroke(); }
        ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(W / 2, GROUND); ctx.lineTo(W / 2, H); ctx.stroke();
        for (const h of hoops) {
            const x3 = hoopMid(h) - Math.sign(h.back - h.front) * 300;
            ctx.beginPath(); ctx.moveTo(x3, GROUND + 2); ctx.lineTo(x3 - Math.sign(h.back - h.front) * 18, H); ctx.stroke();
        }
        if (tw.trampoline) { ctx.fillStyle = "rgba(37,99,235,0.35)"; ctx.fillRect(0, GROUND, W, 6); }
        if (tw.friction) { ctx.fillStyle = "rgba(224,242,254,0.55)"; ctx.fillRect(0, GROUND, W, H - GROUND); }
    }

    function drawHoop(h: Hoop, front: boolean): void {
        const side = Math.sign(h.back - h.front);
        if (!front) {
            // Pole, backboard
            ctx.fillStyle = "#64748b";
            ctx.fillRect(h.board + side * 8 - 3, h.top + 40, 6, GROUND - h.top - 40);
            ctx.fillRect(Math.min(h.board, h.board + side * 8), h.top + 40, 8, 5);
            ctx.fillStyle = "rgba(255,255,255,0.85)";
            ctx.fillRect(h.board - 3, h.top, 6, 90);
            ctx.strokeStyle = "#ef4444"; ctx.lineWidth = 2;
            ctx.strokeRect(h.board - 3, h.top + 42, 6, 26);
            // Net (behind the ball's front)
            const lo = Math.min(h.front, h.back), hi = Math.max(h.front, h.back);
            ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.lineWidth = 1.3;
            const sway = scorePause > 60 ? Math.sin(frameNo * 0.6) * 3 : 0;
            for (let k = 0; k <= 4; k++) {
                const x = lo + ((hi - lo) * k) / 4;
                ctx.beginPath(); ctx.moveTo(x, h.rimY); ctx.lineTo(lo + 8 + ((hi - lo - 16) * k) / 4 + sway, h.rimY + 34); ctx.stroke();
            }
            for (let r = 1; r <= 3; r++) {
                const y = h.rimY + r * 11, inset = r * 2.6;
                ctx.beginPath(); ctx.moveTo(lo + inset + sway * r / 3, y); ctx.lineTo(hi - inset + sway * r / 3, y); ctx.stroke();
            }
        } else {
            ctx.strokeStyle = "#f97316"; ctx.lineWidth = 4; ctx.lineCap = "round";
            ctx.beginPath(); ctx.moveTo(h.front, h.rimY); ctx.lineTo(h.back, h.rimY); ctx.stroke();
            ctx.lineCap = "butt";
        }
    }

    function line(x1: number, y1: number, x2: number, y2: number, color: string, w: number): void {
        ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }

    function drawPlayer(p: Player): void {
        const b = body(p), s = sc();
        const [fx, fy] = b.feet, [sx, sy] = b.shoulder, [hx, hy] = b.head;
        // Shadow
        ctx.fillStyle = "rgba(0,0,0,0.2)";
        ctx.beginPath(); ctx.ellipse(p.x, GROUND + 3, 24 * s, 4, 0, 0, Math.PI * 2); ctx.fill();
        // Legs: two, splaying when in the air
        const spread = p.grounded ? 7 : 12 + Math.sin(frameNo * 0.3) * 3;
        const px = Math.cos(p.th), py = Math.sin(p.th);
        for (const k of [-1, 1]) {
            line(p.x + px * 5 * k * s, p.y + py * 5 * k * s, fx + px * spread * k * s, fy + py * spread * k * s, p.look.skin, 8.5 * s);
            ctx.fillStyle = "#f8fafc";
            ctx.beginPath(); ctx.ellipse(fx + px * spread * k * s + p.facing * 2, fy + 1, 8.5 * s, 4.5 * s, 0, 0, Math.PI * 2); ctx.fill();
        }
        // Shorts and jersey
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.th);
        ctx.fillStyle = p.trim;
        ctx.beginPath(); ctx.roundRect(-13 * s, -5 * s, 26 * s, 18 * s, 5 * s); ctx.fill();
        ctx.fillStyle = p.jersey;
        ctx.beginPath(); ctx.roundRect(-15 * s, -b.torso - 3 * s, 30 * s, b.torso + 5 * s, 9 * s); ctx.fill();
        ctx.strokeStyle = p.trim; ctx.lineWidth = 2 * s;
        ctx.beginPath(); ctx.arc(0, -b.torso, 8 * s, 0, Math.PI); ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.font = canvasFont(15 * s, 900); ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(String(p.num), 0, -b.torso / 2 + 2 * s);
        ctx.restore();
        // Head and hair
        ctx.fillStyle = p.look.skin;
        ctx.beginPath(); ctx.arc(hx, hy, b.headR, 0, Math.PI * 2); ctx.fill();
        const r = b.headR;
        ctx.fillStyle = p.look.hairColor;
        if (p.look.hair === "afro") { ctx.beginPath(); ctx.arc(hx - p.facing * r * 0.2, hy - r * 0.35, r * 1.05, Math.PI * 0.95, Math.PI * 2.05); ctx.fill(); }
        else if (p.look.hair === "spiky") { ctx.beginPath(); for (let k = 0; k < 5; k++) { const a = Math.PI * (1.1 + k * 0.2); ctx.moveTo(hx + Math.cos(a) * r * 0.8, hy + Math.sin(a) * r * 0.8); ctx.lineTo(hx + Math.cos(a + 0.1) * r * 1.5, hy + Math.sin(a + 0.1) * r * 1.5); ctx.lineTo(hx + Math.cos(a + 0.2) * r * 0.8, hy + Math.sin(a + 0.2) * r * 0.8); } ctx.fill(); }
        else if (p.look.hair === "band") { ctx.fillStyle = p.trim; ctx.fillRect(hx - r, hy - r * 0.55, r * 2, r * 0.35); }
        else if (p.look.hair === "bun") { ctx.beginPath(); ctx.arc(hx, hy - r * 0.2, r, Math.PI, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(hx - p.facing * r * 0.6, hy - r * 1.05, r * 0.45, 0, Math.PI * 2); ctx.fill(); }
        // Face: eye, and a grin or an "o" when it's fallen
        ctx.fillStyle = "#1f1a17";
        ctx.beginPath(); ctx.arc(hx + p.facing * r * 0.45, hy - r * 0.1, Math.max(1.3, r * 0.13), 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#1f1a17"; ctx.lineWidth = 2;
        ctx.beginPath();
        if (p.fallen) ctx.arc(hx + p.facing * r * 0.4, hy + r * 0.4, r * 0.15, 0, Math.PI * 2);
        else ctx.arc(hx + p.facing * r * 0.35, hy + r * 0.25, r * 0.3, 0.2, Math.PI - 0.2);
        ctx.stroke();
        // Arm (drawn last so it's over the body and holds the ball in front)
        line(sx, sy, p.hand.x, p.hand.y, p.look.skin, 8.5 * s);
        ctx.fillStyle = p.look.skin;
        ctx.beginPath(); ctx.arc(p.hand.x, p.hand.y, 6 * s, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = p.jersey; ctx.lineWidth = 10 * s;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(b.alpha) * 9 * s, sy + Math.sin(b.alpha) * 9 * s); ctx.stroke();
    }

    function drawBall(): void {
        const R = BALL_R();
        ctx.save();
        ctx.translate(ball.x, ball.y);
        ctx.rotate(ball.spin);
        const beach = tw.name === "Beach ball", bowling = tw.name === "Bowling ball";
        if (beach) {
            const cols = ["#ef4444", "#fff", "#3b82f6", "#fff", "#facc15", "#fff"];
            cols.forEach((c, i) => { ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, (i / 6) * Math.PI * 2, ((i + 1) / 6) * Math.PI * 2); ctx.fill(); });
        } else {
            const dbl = (tw.points ?? 1) > 1;
            if (dbl) { ctx.shadowColor = "#fde047"; ctx.shadowBlur = 14; }
            ctx.fillStyle = bowling ? "#312e81" : dbl ? "#facc15" : "#f97316";
            ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
            ctx.shadowBlur = 0;
            if (bowling) {
                ctx.fillStyle = "#0f0e2e";
                for (const [x, y] of [[-3, -3], [2, -4], [0, 1]]) { ctx.beginPath(); ctx.arc(x * R / 10, y * R / 10, R * 0.15, 0, Math.PI * 2); ctx.fill(); }
            } else {
                ctx.strokeStyle = "#7c2d12"; ctx.lineWidth = 1.4;
                ctx.beginPath(); ctx.moveTo(-R, 0); ctx.lineTo(R, 0); ctx.moveTo(0, -R); ctx.lineTo(0, R); ctx.stroke();
                ctx.beginPath(); ctx.arc(-R * 1.1, 0, R * 0.8, -0.9, 0.9); ctx.stroke();
                ctx.beginPath(); ctx.arc(R * 1.1, 0, R * 0.8, Math.PI - 0.9, Math.PI + 0.9); ctx.stroke();
            }
        }
        ctx.strokeStyle = "rgba(0,0,0,0.5)"; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }

    function render(): void {
        drawCourt();
        for (const h of hoops) drawHoop(h, false);
        for (const p of players) drawPlayer(p);
        drawBall();
        for (const h of hoops) drawHoop(h, true);
        // Scoreboard
        ctx.fillStyle = "rgba(15,23,42,0.8)";
        ctx.beginPath(); ctx.roundRect(W / 2 - 90, 8, 180, 34, 10); ctx.fill();
        ctx.font = canvasFont(22, 900); ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = TEAM[0].trim; ctx.fillText(String(score[0]), W / 2 - 50, 26);
        ctx.fillStyle = TEAM[1].trim; ctx.fillText(String(score[1]), W / 2 + 50, 26);
        ctx.fillStyle = "#fff"; ctx.font = canvasFont(11, 800); ctx.fillText(`ROUND ${round}`, W / 2, 26);
        ctx.font = canvasFont(12, 800); ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.fillText(tw.name, W / 2, 54);
        if (banner > 0 && !scorePause) {
            const a = Math.min(1, banner / 20);
            ctx.globalAlpha = a;
            ctx.font = canvasFont(40, 900);
            ctx.lineWidth = 6; ctx.strokeStyle = "#1e293b";
            ctx.strokeText(tw.name, W / 2, 140);
            ctx.fillStyle = "#fde047"; ctx.fillText(tw.name, W / 2, 140);
            ctx.globalAlpha = 1;
        }
        if (scorePause) {
            ctx.font = canvasFont(46, 900);
            ctx.lineWidth = 7; ctx.strokeStyle = "#1e293b";
            ctx.strokeText(scoreText, W / 2, 140);
            ctx.fillStyle = "#fff"; ctx.fillText(scoreText, W / 2, 140);
        }
        for (const f of floaters) {
            ctx.globalAlpha = Math.min(1, f.t / 20);
            ctx.font = canvasFont(24, 900);
            ctx.lineWidth = 5; ctx.strokeStyle = "#fff";
            const y = f.y - (70 - f.t) * 0.6;
            ctx.strokeText(f.text, f.x, y); ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, y);
            ctx.globalAlpha = 1;
        }
        ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    }

    // --- Loop, match flow ---------------------------------------------------------------------------

    function frame(time: number): void {
        if (!running) return;
        rafId = requestAnimationFrame(frame);
        if (pause.paused) { lastTime = 0; return; }
        if (!lastTime) lastTime = time;
        accumulator += Math.min(time - lastTime, 100);
        lastTime = time;
        let n = 0;
        while (accumulator >= STEP_MS && n < 5 && running) { step(); accumulator -= STEP_MS; n++; }
        render();
    }

    function tallyKey(): string { return mode === "1p" ? `${TALLY}:1p:${difficulty}` : `${TALLY}:2p`; }
    function loadTally(): [number, number] {
        try { const t = JSON.parse(localStorage.getItem(tallyKey()) ?? "null"); return Array.isArray(t) ? t as [number, number] : [0, 0]; } catch { return [0, 0]; }
    }
    function renderTally(): void {
        const t = loadTally();
        tallyEl.textContent = `${mode === "1p" ? "You" : "Player 1"}: ${t[0]} | ${mode === "1p" ? "Bot" : "Player 2"}: ${t[1]}`;
    }
    function renderScore(): void { scoreEl.textContent = `${score[0]} – ${score[1]}`; }

    function showPopup(message: string, label: string): void {
        popupMessageEl.textContent = message;
        actionBtn.textContent = label;
        popupEl.classList.remove("hidden");
        quitBtn.classList.add("hidden");
        renderTally();
    }

    function endMatch(winner: 1 | 2): void {
        stopMatch();
        clearGame(SAVE_ID);
        const t = loadTally();
        t[winner - 1]++;
        try { localStorage.setItem(tallyKey(), JSON.stringify(t)); } catch { /* not kept */ }
        const who = mode === "1p" ? (winner === 1 ? "You win" : "The bot wins") : `Player ${winner} wins`;
        render();
        showPopup(`${who}! ${score[0]}–${score[1]}`, "Play Again");
        if (mode === "1p" && winner === 2) playFail(); else playSuccess();
    }

    function stopMatch(): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
        teamPress[0] = teamPress[1] = false;
        for (const p of players) p.press = false;
    }

    let resume: Saved | null = null;
    function beginMatch(): void {
        stopMatch();
        if (resume) {
            score = resume.score; round = resume.round; twistIndex = resume.twist;
            resetRound(); renderScore();
            resume = null;
        } else newMatch();
        popupEl.classList.add("hidden");
        quitBtn.classList.remove("hidden");
        running = true;
        lastTime = 0; accumulator = 0;
        persist();
        rafId = requestAnimationFrame(frame);
    }

    function quit(): void {
        stopMatch();
        clearGame(SAVE_ID);
        newMatch();
        render();
        showPopup("Ready?", "Start");
    }

    // --- Input: one button each --------------------------------------------------------------------

    const P1_KEYS = ["KeyW", "Space"];
    const P2_KEYS = ["ArrowUp", "Enter", "NumpadEnter"];
    function keyFor(code: string): 0 | 1 | null {
        if (P1_KEYS.includes(code)) return 0;
        if (P2_KEYS.includes(code)) return mode === "2p" ? 1 : 0;
        return null;
    }
    const onKey = (e: KeyboardEvent, down: boolean): void => {
        if (!running) return;
        const t = keyFor(e.code);
        if (t === null) return;
        e.preventDefault();
        teamPress[t] = down;
    };
    const onKeyDown = (e: KeyboardEvent): void => onKey(e, true);
    const onKeyUp = (e: KeyboardEvent): void => onKey(e, false);
    const onBlur = (): void => { teamPress[0] = false; if (mode === "2p") teamPress[1] = false; };

    let pad: TouchPad | null = null;
    function buildPad(): void {
        pad?.destroy();
        const btn = (t: 0 | 1, label: string) => ({ buttons: [{ label, aria: "Jump and swing", size: "main" as const, onDown: () => { teamPress[t] = true; }, onUp: () => { teamPress[t] = false; } }] });
        pad = createTouchPad(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), mode === "2p" ? { left: btn(0, "🏀"), right: btn(1, "🏀") } : { right: btn(0, "🏀") });
    }

    function setMode(next: Mode): void {
        mode = next;
        mode1pBtn.classList.toggle("active", mode === "1p");
        mode2pBtn.classList.toggle("active", mode === "2p");
        difficultyRowEl.classList.toggle("hidden", mode !== "1p");
        modeHintEl.textContent = mode === "1p"
            ? `One button moves both your blue players: hold W, Space or ↑ to hop and reach · touch the ball to grab it · let go in the air to shoot · first to ${WIN}`
            : `Blue team: W or Space · Orange team: ↑ or Enter · one button moves both players on a side · hold to hop and grab, let go in the air to shoot · first to ${WIN}`;
        buildPad();
        stopMatch();
        resume = null;
        clearGame(SAVE_ID);
        newMatch();
        render();
        showPopup("Ready?", "Start");
    }

    const highlightDifficulty = wireDifficultyButtons(
        { easy: $<HTMLButtonElement>(shadow, "#diffEasyBtn"), medium: $<HTMLButtonElement>(shadow, "#diffMediumBtn"), hard: $<HTMLButtonElement>(shadow, "#diffHardBtn") },
        (next) => { difficulty = next; highlightDifficulty(difficulty); setMode(mode); },
    );

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    actionBtn.addEventListener("click", beginMatch);
    quitBtn.addEventListener("click", quit);
    mode1pBtn.addEventListener("click", () => setMode("1p"));
    mode2pBtn.addEventListener("click", () => setMode("2p"));

    highlightDifficulty(difficulty);
    const saved = loadGame<Saved>(SAVE_ID);
    if (saved && Array.isArray(saved.score)) {
        difficulty = saved.difficulty ?? "medium";
        highlightDifficulty(difficulty);
        setMode(saved.mode ?? "1p");
        resume = saved;
        saveGame<Saved>(SAVE_ID, saved); // setMode cleared it
        score = saved.score; round = saved.round; twistIndex = saved.twist; tw = TWISTS[twistIndex] ?? TWISTS[0];
        renderScore();
        render();
        showPopup(`Match in progress: ${saved.score[0]}–${saved.score[1]}`, "Continue");
    } else setMode("1p");

    Object.defineProperty(canvas, "probe", {
        value: () => ({ running, score: [...score], round, twist: tw.name, said: scorePause ? scoreText : "", shotX: lastShot ? Math.round(lastShot.x) : null, ball: { x: ball.x, y: ball.y, holder: ball.holder ? ball.holder.team + 1 : 0 },
            players: players.map((p) => ({ team: p.team, x: Math.round(p.x), th: +p.th.toFixed(2), fallen: p.fallen })) }),
    });
    // For tests: let a bot drive player 1 too.
    let selfBot = 0;
    Object.defineProperty(canvas, "autoplay", { value: (on: boolean) => {
        window.clearInterval(selfBot);
        if (on) selfBot = window.setInterval(() => { teamPress[0] = botPressFor(lead(0)); }, 16);
    } });
    let botWait1 = 0, botHold1 = 0;
    function botPressFor(p: Player): boolean {
        // Swap in player 1's own memory so the two bots don't share timers.
        const w = botWait, hd = botHold;
        botWait = botWait1; botHold = botHold1;
        const r = botPress(p);
        botWait1 = botWait; botHold1 = botHold;
        botWait = w; botHold = hd;
        return r;
    }

    return () => {
        window.clearInterval(selfBot);
        pause.destroy();
        pad?.destroy();
        stopMatch();
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
