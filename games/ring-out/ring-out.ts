import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { createPause } from "../../shared/pause";
import { createTouchPad } from "../../shared/touch-pad";

// Platform fighter. Two fighters on a floating stage: hits raise the
// target's damage %, and the higher it is the further they fly. Knock your
// opponent past the edge of the screen to take one of their 3 stocks.
// Side / up / down-air attacks, a character special, and an up+special
// recovery leap to get back to the stage. Play a bot or a friend.

const CANVAS_W = 800;
const CANVAS_H = 450;
const STEP_MS = 1000 / 60;
const GRAVITY = 0.55;
const MAX_FALL = 11;
const FAST_FALL = 14;
const JUMP_V = -11.2;
const AIR_JUMP_V = -9.8;
const RECOVERY_V = -13;
const FIGHTER_W = 28;
const FIGHTER_H = 54;
const STOCKS = 3;
const RESPAWN_INVULN = 120;
const BLAST = { left: -130, right: CANVAS_W + 130, top: -220, bottom: CANVAS_H + 120 };
const TALLY_KEY = "ai-games:ring-out:tally";

interface Platform { x: number; w: number; y: number; pass: boolean }
const STAGE: Platform = { x: 160, w: 480, y: 330, pass: false };
const PLATFORMS: Platform[] = [STAGE, { x: 215, w: 115, y: 245, pass: true }, { x: 470, w: 115, y: 245, pass: true }, { x: 342, w: 116, y: 165, pass: true }];

type CharId = "brawler" | "ninja" | "mage";
interface CharDef {
    id: CharId;
    name: string;
    color: string;
    light: string;
    weight: number;
    speed: number;
    jumps: number;
    jab: number;
    special: string;
}
const CHARS: Record<CharId, CharDef> = {
    brawler: { id: "brawler", name: "Brawler", color: "#dc2626", light: "#fca5a5", weight: 1.15, speed: 3.8, jumps: 2, jab: 7, special: "Haymaker: wind up a huge punch" },
    ninja: { id: "ninja", name: "Ninja", color: "#16a34a", light: "#86efac", weight: 0.85, speed: 5, jumps: 3, jab: 5, special: "Shuriken: fast throwing stars" },
    mage: { id: "mage", name: "Mage", color: "#7c3aed", light: "#c4b5fd", weight: 0.95, speed: 4.2, jumps: 2, jab: 6, special: "Fireball: slow, heavy blast" },
};

type AttackKind = "side" | "up" | "down" | "haymaker";
interface AttackDef { start: number; end: number; total: number; dmg: (c: CharDef) => number; base: number; scale: number; angle: number; box: (f: Fighter) => { x0: number; y0: number; x1: number; y1: number } }
const ATTACKS: Record<AttackKind, AttackDef> = {
    side: { start: 5, end: 10, total: 18, dmg: (c) => c.jab, base: 3.5, scale: 0.09, angle: 40, box: (f) => fwdBox(f, 12, 46, -42, -14) },
    up: { start: 6, end: 12, total: 22, dmg: (c) => c.jab + 1, base: 4, scale: 0.085, angle: 86, box: (f) => ({ x0: f.x - 24, x1: f.x + 24, y0: f.y - 86, y1: f.y - 40 }) },
    down: { start: 7, end: 14, total: 24, dmg: (c) => c.jab + 2, base: 3, scale: 0.08, angle: -72, box: (f) => ({ x0: f.x - 20, x1: f.x + 20, y0: f.y - 16, y1: f.y + 16 }) },
    haymaker: { start: 22, end: 29, total: 46, dmg: () => 16, base: 6, scale: 0.13, angle: 35, box: (f) => fwdBox(f, 12, 60, -46, -12) },
};
function fwdBox(f: Fighter, a: number, b: number, y0: number, y1: number): { x0: number; y0: number; x1: number; y1: number } {
    return f.facing > 0 ? { x0: f.x + a, x1: f.x + b, y0: f.y + y0, y1: f.y + y1 } : { x0: f.x - b, x1: f.x - a, y0: f.y + y0, y1: f.y + y1 };
}

interface Input { x: number; y: number; jump: boolean; attack: boolean; special: boolean }
interface Fighter {
    id: number;
    char: CharDef;
    x: number;
    y: number; // feet
    vx: number;
    vy: number;
    facing: 1 | -1;
    onGround: boolean;
    jumpsLeft: number;
    recoveryUsed: boolean;
    damage: number;
    stocks: number;
    hitstun: number;
    invuln: number;
    respawnHover: number;
    dropT: number;
    attack: { kind: AttackKind; t: number; hit: boolean } | null;
    specialCd: number;
    walk: number; // run-cycle phase
}
interface Projectile { owner: Fighter; kind: "shuriken" | "fireball"; x: number; y: number; vx: number; vy: number; life: number; spin: number }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }

const TEMPLATE = `
<div class="page-shell">
    <h1>Ring Out</h1>
    <p id="hint">Hit to raise their damage %, then launch them off the screen. P1: A/D move · W/Space jump · S drop/fast-fall · F attack · G special (up+G recovers) · P2: arrows · K attack · L special</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Pick your fighters</p>
                <p id="tally" class="high-score"></p>
                <div class="popup-buttons pick-row">
                    <button id="modeBotBtn" class="mode-btn">vs Bot</button>
                    <button id="mode2pBtn" class="mode-btn">2 Players</button>
                </div>
                <div class="pick-label">Player 1</div>
                <div class="popup-buttons pick-row" id="p1Pick"></div>
                <div class="pick-label" id="p2Label">Bot</div>
                <div class="popup-buttons pick-row" id="p2Pick"></div>
                <p id="charInfo" class="char-info"></p>
                <button id="actionBtn" class="btn-danger">Fight!</button>
            </div>
        </div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render());
    const wrap = $<HTMLDivElement>(shadow, ".canvas-wrap");
    const pause = createPause(shadow, wrap, { isActive: () => running });
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const tallyEl = $<HTMLParagraphElement>(shadow, "#tally");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const p1Pick = $<HTMLDivElement>(shadow, "#p1Pick");
    const p2Pick = $<HTMLDivElement>(shadow, "#p2Pick");
    const p2Label = $<HTMLDivElement>(shadow, "#p2Label");
    const charInfoEl = $<HTMLParagraphElement>(shadow, "#charInfo");
    const modeBotBtn = $<HTMLButtonElement>(shadow, "#modeBotBtn");
    const mode2pBtn = $<HTMLButtonElement>(shadow, "#mode2pBtn");

    let mode: "bot" | "2p" = "bot";
    let pick: [CharId, CharId] = ["brawler", "ninja"];
    let fighters: Fighter[] = [];
    let projectiles: Projectile[] = [];
    let particles: Particle[] = [];
    let running = false;
    let frameNo = 0;
    let shake = 0;
    let koText: { text: string; t: number; color: string } | null = null;
    let endTimer = 0;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    let botThink = 0;
    let botPlan: Input = { x: 0, y: 0, jump: false, attack: false, special: false };

    // Background scenery (fixed random)
    const clouds = Array.from({ length: 6 }, () => ({ x: Math.random() * CANVAS_W, y: 30 + Math.random() * 120, s: 0.6 + Math.random() * 0.8, v: 0.1 + Math.random() * 0.2 }));

    // --- Setup ----------------------------------------------------------------

    function loadTally(): { p1: number; p2: number } {
        try { return JSON.parse(localStorage.getItem(`${TALLY_KEY}:${mode}`) || "") as { p1: number; p2: number }; } catch { return { p1: 0, p2: 0 }; }
    }
    function saveTally(t: { p1: number; p2: number }): void {
        try { localStorage.setItem(`${TALLY_KEY}:${mode}`, JSON.stringify(t)); } catch { /* ignore */ }
    }
    function showTally(): void {
        const t = loadTally();
        tallyEl.textContent = mode === "bot" ? `You ${t.p1} – ${t.p2} Bot` : `Player 1: ${t.p1} | Player 2: ${t.p2}`;
    }

    function renderPicks(): void {
        const row = (i: 0 | 1): string => (Object.values(CHARS) as CharDef[]).map((c) => `<button class="char-btn${pick[i] === c.id ? " active" : ""}" data-p="${i}" data-c="${c.id}" style="--c:${c.color}">${c.name}</button>`).join("");
        p1Pick.innerHTML = row(0);
        p2Pick.innerHTML = row(1);
        p2Label.textContent = mode === "bot" ? "Bot" : "Player 2";
        modeBotBtn.classList.toggle("active", mode === "bot");
        mode2pBtn.classList.toggle("active", mode === "2p");
        charInfoEl.textContent = `${CHARS[pick[0]].name} — ${CHARS[pick[0]].special}`;
        showTally();
    }

    function makeFighter(id: number, c: CharId, x: number): Fighter {
        const ch = CHARS[c];
        return { id, char: ch, x, y: STAGE.y, vx: 0, vy: 0, facing: id === 0 ? 1 : -1, onGround: true, jumpsLeft: ch.jumps - 1, recoveryUsed: false, damage: 0, stocks: STOCKS, hitstun: 0, invuln: 60, respawnHover: 0, dropT: 0, attack: null, specialCd: 0, walk: 0 };
    }

    function start(): void {
        fighters = [makeFighter(0, pick[0], 280), makeFighter(1, pick[1], 520)];
        projectiles = [];
        particles = [];
        koText = { text: "FIGHT!", t: 0, color: "#facc15" };
        endTimer = 0;
        popupEl.classList.add("hidden");
        running = true;
        lastTime = 0;
        accumulator = 0;
        if (rafId === null) rafId = requestAnimationFrame(frame);
    }

    // --- Input ----------------------------------------------------------------

    const held = new Set<string>();
    const pressed = new Set<string>(); // keys pressed since the last step (edges)
    const P1_KEYS = { left: ["KeyA"], right: ["KeyD"], up: ["KeyW"], down: ["KeyS"], jump: ["KeyW", "Space"], attack: ["KeyF"], special: ["KeyG"] };
    const P1_SOLO = { left: ["KeyA", "ArrowLeft"], right: ["KeyD", "ArrowRight"], up: ["KeyW", "ArrowUp"], down: ["KeyS", "ArrowDown"], jump: ["KeyW", "ArrowUp", "Space"], attack: ["KeyF", "KeyJ", "KeyZ"], special: ["KeyG", "KeyK", "KeyX"] };
    const P2_KEYS = { left: ["ArrowLeft"], right: ["ArrowRight"], up: ["ArrowUp"], down: ["ArrowDown"], jump: ["ArrowUp"], attack: ["KeyK", "Period"], special: ["KeyL", "Slash"] };
    const touch = { x: 0, y: 0, jump: false, attack: false, special: false };

    function readKeys(map: typeof P1_KEYS): Input {
        const any = (ks: string[]): boolean => ks.some((k) => held.has(k));
        const edge = (ks: string[]): boolean => ks.some((k) => pressed.has(k));
        return {
            x: (any(map.right) ? 1 : 0) - (any(map.left) ? 1 : 0),
            y: (any(map.down) ? 1 : 0) - (any(map.up) ? 1 : 0),
            jump: edge(map.jump),
            attack: edge(map.attack),
            special: edge(map.special),
        };
    }

    function playerInput(i: number): Input {
        if (i === 0) {
            const k = readKeys(mode === "bot" ? P1_SOLO : P1_KEYS);
            const inp: Input = {
                x: k.x || touch.x,
                y: k.y || touch.y,
                jump: k.jump || touch.jump,
                attack: k.attack || touch.attack,
                special: k.special || touch.special,
            };
            touch.jump = touch.attack = touch.special = false;
            return inp;
        }
        return mode === "2p" ? readKeys(P2_KEYS) : botInput(fighters[1], fighters[0]);
    }

    const GAME_KEYS = new Set([...Object.values(P1_SOLO).flat(), ...Object.values(P2_KEYS).flat()]);
    const onKeyDown = (e: KeyboardEvent): void => {
        if (!GAME_KEYS.has(e.code)) return;
        if (running) e.preventDefault();
        if (!e.repeat) pressed.add(e.code);
        held.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent): void => { held.delete(e.code); };
    const onBlur = (): void => held.clear();
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    const pad = createTouchPad(shadow, wrap, {
        left: { stick: { axes: "xy", onMove: (x, y) => { touch.x = Math.abs(x) > 0.3 ? Math.sign(x) : 0; touch.y = Math.abs(y) > 0.45 ? Math.sign(y) : 0; } } },
        right: {
            buttons: [
                { label: "JUMP", aria: "Jump", onDown: () => { touch.jump = true; } },
                { label: "HIT", aria: "Attack", onDown: () => { touch.attack = true; }, size: "main" },
                { label: "SPC", aria: "Special", onDown: () => { touch.special = true; }, size: "small" },
            ],
        },
    });

    // --- Bot --------------------------------------------------------------------

    function botInput(me: Fighter, foe: Fighter): Input {
        const out: Input = { x: 0, y: 0, jump: false, attack: false, special: false };
        const stageL = STAGE.x, stageR = STAGE.x + STAGE.w;
        const offstage = me.x < stageL - 2 || me.x > stageR + 2 || me.y > STAGE.y + 4;
        if (offstage) {
            // Recover: head for the stage, jump, then use the recovery leap.
            out.x = Math.sign(CANVAS_W / 2 - me.x);
            if (me.vy > -1 && me.y > STAGE.y - 70) {
                if (me.jumpsLeft > 0 && frameNo % 6 === 0) out.jump = true;
                else if (!me.recoveryUsed && me.jumpsLeft === 0) { out.special = true; out.y = -1; }
            }
            return out;
        }
        if (--botThink <= 0) {
            botThink = 8 + Math.floor(Math.random() * 6);
            const dx = foe.x - me.x, dy = foe.y - me.y;
            const plan: Input = { x: 0, y: 0, jump: false, attack: false, special: false };
            const foeOff = foe.x < stageL || foe.x > stageR;
            if (Math.abs(dx) > 48) plan.x = Math.sign(dx);
            // Don't run off the edge after them.
            if (foeOff && (me.x + plan.x * 40 < stageL + 15 || me.x + plan.x * 40 > stageR - 15)) plan.x = 0;
            if (dy < -60 && Math.abs(dx) < 90 && Math.random() < 0.5) plan.jump = true;
            if (Math.abs(dx) < 56 && Math.abs(dy) < 60 && Math.random() < 0.75) {
                plan.attack = true;
                plan.y = dy < -45 ? -1 : 0;
                if (!me.onGround && dy > 20) plan.y = 1;
            }
            if (me.specialCd === 0) {
                if ((me.char.id === "ninja" || me.char.id === "mage") && Math.abs(dx) > 120 && Math.abs(dy) < 40 && Math.random() < 0.4) plan.special = true;
                if (me.char.id === "brawler" && Math.abs(dx) < 80 && Math.abs(dx) > 30 && foe.hitstun > 0 && Math.random() < 0.6) plan.special = true;
            }
            if (foe.attack && Math.abs(dx) < 70 && Math.random() < 0.25) { plan.jump = true; plan.x = -Math.sign(dx); } // dodge
            botPlan = plan;
            return plan;
        }
        // Between decisions keep moving, but don't repeat button presses.
        return { x: botPlan.x, y: botPlan.y, jump: false, attack: false, special: false };
    }

    // --- Simulation ---------------------------------------------------------------

    function burst(x: number, y: number, color: string, n: number, speed: number, size = 3): void {
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, sp = Math.random() * speed;
            const life = 16 + Math.random() * 20;
            particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, max: life, color, size });
        }
    }

    function hit(target: Fighter, attacker: Fighter, dmg: number, base: number, scale: number, angleDeg: number, dir: number, hx: number, hy: number): void {
        if (target.invuln > 0 || target.stocks <= 0) return;
        target.damage += dmg;
        const kb = (base + target.damage * scale) / target.char.weight;
        const a = (angleDeg * Math.PI) / 180;
        target.vx = Math.cos(a) * kb * dir;
        target.vy = -Math.sin(a) * kb;
        target.hitstun = Math.floor(kb * 3.2);
        target.attack = null;
        target.onGround = false;
        shake = Math.min(12, 2 + kb * 0.6);
        burst(hx, hy, "#fde68a", 10 + Math.floor(kb), 2 + kb * 0.3, 3);
        burst(hx, hy, attacker.char.light, 6, 2 + kb * 0.2, 2.5);
        if (kb > 9) playSuccess();
        else playPop();
    }

    function boxHits(box: { x0: number; y0: number; x1: number; y1: number }, f: Fighter): boolean {
        return box.x1 > f.x - FIGHTER_W / 2 && box.x0 < f.x + FIGHTER_W / 2 && box.y1 > f.y - FIGHTER_H && box.y0 < f.y;
    }

    function startAttack(f: Fighter, inp: Input): void {
        if (f.attack || f.hitstun > 0) return;
        const kind: AttackKind = inp.y < -0.5 ? "up" : inp.y > 0.5 && !f.onGround ? "down" : "side";
        if (inp.x) f.facing = inp.x > 0 ? 1 : -1;
        f.attack = { kind, t: 0, hit: false };
    }

    function startSpecial(f: Fighter, inp: Input): void {
        if (f.hitstun > 0) return;
        if (inp.y < -0.5) {
            // Recovery leap (once per trip through the air)
            if (f.recoveryUsed) return;
            f.recoveryUsed = true;
            f.vy = RECOVERY_V;
            f.vx = inp.x * 4;
            f.attack = null;
            burst(f.x, f.y - 10, f.char.light, 14, 3);
            return;
        }
        if (f.attack || f.specialCd > 0) return;
        if (inp.x) f.facing = inp.x > 0 ? 1 : -1;
        if (f.char.id === "brawler") {
            f.attack = { kind: "haymaker", t: 0, hit: false };
            f.specialCd = 70;
        } else if (f.char.id === "ninja") {
            projectiles.push({ owner: f, kind: "shuriken", x: f.x + f.facing * 18, y: f.y - 34, vx: f.facing * 9.5, vy: 0, life: 52, spin: 0 });
            f.specialCd = 32;
            f.attack = { kind: "side", t: ATTACKS.side.end, hit: true }; // throwing pose, no hitbox
        } else {
            projectiles.push({ owner: f, kind: "fireball", x: f.x + f.facing * 20, y: f.y - 32, vx: f.facing * 5.6, vy: 0, life: 95, spin: 0 });
            f.specialCd = 60;
            f.attack = { kind: "side", t: ATTACKS.side.end, hit: true };
        }
    }

    function stepFighter(f: Fighter, inp: Input, foe: Fighter): void {
        if (f.stocks <= 0) return;
        if (f.invuln > 0) f.invuln--;
        if (f.specialCd > 0) f.specialCd--;
        if (f.dropT > 0) f.dropT--;
        // Respawn platform: float until you move (or time runs out).
        if (f.respawnHover > 0) {
            f.respawnHover--;
            if (inp.x || inp.jump || inp.y > 0) f.respawnHover = 0;
            f.vx = f.vy = 0;
            return;
        }
        const prevY = f.y;
        if (f.hitstun > 0) {
            f.hitstun--;
            f.vx *= 0.985;
            if (frameNo % 3 === 0) particles.push({ x: f.x, y: f.y - 30, vx: 0, vy: 0, life: 14, max: 14, color: "rgba(255,255,255,0.6)", size: 4 });
        } else {
            const atk = f.attack;
            const busy = !!atk && atk.kind !== "down";
            const target = inp.x * f.char.speed * (busy && f.onGround ? 0.2 : 1);
            f.vx += (target - f.vx) * (f.onGround ? 0.35 : 0.09);
            if (inp.x && !atk) f.facing = inp.x > 0 ? 1 : -1;
            if (inp.jump) {
                if (f.onGround) { f.vy = JUMP_V; f.onGround = false; }
                else if (f.jumpsLeft > 0) { f.vy = AIR_JUMP_V; f.jumpsLeft--; burst(f.x, f.y, "rgba(255,255,255,0.7)", 6, 1.5); }
            }
            if (inp.y > 0.5) {
                if (f.onGround && platformUnder(f)?.pass) { f.dropT = 12; f.onGround = false; f.y += 2; }
                else if (!f.onGround && f.vy > -2) f.vy = Math.max(f.vy, FAST_FALL * 0.7);
            }
            if (inp.attack) startAttack(f, inp);
            if (inp.special) startSpecial(f, inp);
        }
        // Attack timeline
        if (f.attack) {
            const a = f.attack;
            const def = ATTACKS[a.kind];
            a.t++;
            if (!a.hit && a.t >= def.start && a.t <= def.end && foe.stocks > 0 && boxHits(def.box(f), foe)) {
                a.hit = true;
                const b = def.box(f);
                hit(foe, f, def.dmg(f.char), def.base, def.scale, def.angle, f.facing, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
            }
            if (a.t >= def.total) f.attack = null;
        }
        // Physics
        f.vy = Math.min(f.vy + GRAVITY, inp.y > 0.5 && f.hitstun === 0 ? FAST_FALL : MAX_FALL);
        f.x += f.vx;
        f.y += f.vy;
        f.onGround = false;
        for (const p of PLATFORMS) {
            if (p.pass && f.dropT > 0) continue;
            const within = f.x > p.x - 6 && f.x < p.x + p.w + 6;
            if (within && f.vy >= 0 && prevY <= p.y + 0.5 && f.y >= p.y) {
                // Tumbling fast into the ground bounces you (a "tech" would be nice; keep it simple).
                if (f.hitstun > 0 && f.vy > 8) { f.y = p.y; f.vy = -f.vy * 0.45; continue; }
                f.y = p.y;
                f.vy = 0;
                f.onGround = true;
                f.jumpsLeft = f.char.jumps - 1;
                f.recoveryUsed = false;
            }
        }
        // The main stage is a solid block: no passing through its sides or underside.
        const sx0 = STAGE.x, sx1 = STAGE.x + STAGE.w, sy0 = STAGE.y, sy1 = STAGE.y + 60;
        if (f.x + FIGHTER_W / 2 > sx0 && f.x - FIGHTER_W / 2 < sx1 && f.y > sy0 + 1 && f.y - FIGHTER_H < sy1) {
            const pushL = f.x + FIGHTER_W / 2 - sx0, pushR = sx1 - (f.x - FIGHTER_W / 2), pushD = sy1 - (f.y - FIGHTER_H);
            const m = Math.min(pushL, pushR, pushD);
            if (m === pushD) { f.y = sy1 + FIGHTER_H; f.vy = Math.max(f.vy, 1); }
            else if (m === pushL) { f.x = sx0 - FIGHTER_W / 2; f.vx = Math.min(f.vx, 0); }
            else { f.x = sx1 + FIGHTER_W / 2; f.vx = Math.max(f.vx, 0); }
        }
        if (f.onGround) f.walk += Math.abs(f.vx) * 0.08;
        // Blast zones
        if (f.x < BLAST.left || f.x > BLAST.right || f.y > BLAST.bottom || f.y < BLAST.top) ko(f);
    }

    function platformUnder(f: Fighter): Platform | null {
        for (const p of PLATFORMS) if (Math.abs(f.y - p.y) < 1 && f.x > p.x - 6 && f.x < p.x + p.w + 6) return p;
        return null;
    }

    function ko(f: Fighter): void {
        f.stocks--;
        const bx = Math.max(10, Math.min(CANVAS_W - 10, f.x)), by = Math.max(10, Math.min(CANVAS_H - 10, f.y - 20));
        burst(bx, by, f.char.light, 40, 9, 4);
        burst(bx, by, "#ffffff", 20, 6, 3);
        shake = 14;
        playFail();
        if (f.stocks <= 0) {
            koText = { text: "K.O.!", t: 0, color: "#f87171" };
            endTimer = 120;
            f.x = -999;
            return;
        }
        koText = { text: "Ring out!", t: 0, color: f.char.light };
        f.x = CANVAS_W / 2;
        f.y = 100;
        f.vx = f.vy = 0;
        f.damage = 0;
        f.hitstun = 0;
        f.attack = null;
        f.invuln = RESPAWN_INVULN;
        f.respawnHover = 90;
        f.jumpsLeft = f.char.jumps - 1;
        f.recoveryUsed = false;
    }

    function stepProjectiles(): void {
        for (const pr of projectiles) {
            pr.x += pr.vx;
            pr.y += pr.vy;
            pr.life--;
            pr.spin += 0.5;
            if (pr.kind === "fireball") {
                pr.vy = Math.sin(pr.life * 0.15) * 0.6;
                if (frameNo % 2 === 0) particles.push({ x: pr.x, y: pr.y, vx: -pr.vx * 0.2, vy: (Math.random() - 0.5) * 0.6, life: 16, max: 16, color: Math.random() < 0.5 ? "#f97316" : "#fde047", size: 4 });
            }
            for (const f of fighters) {
                if (f === pr.owner || f.stocks <= 0) continue;
                if (Math.abs(pr.x - f.x) < FIGHTER_W / 2 + 8 && pr.y > f.y - FIGHTER_H && pr.y < f.y) {
                    if (pr.kind === "shuriken") hit(f, pr.owner, 5, 2, 0.04, 25, Math.sign(pr.vx), pr.x, pr.y);
                    else hit(f, pr.owner, 9, 3.5, 0.075, 35, Math.sign(pr.vx), pr.x, pr.y);
                    pr.life = 0;
                }
            }
        }
        projectiles = projectiles.filter((p) => p.life > 0 && p.x > -40 && p.x < CANVAS_W + 40);
    }

    function step(): void {
        frameNo++;
        if (shake > 0) shake *= 0.85;
        if (koText && ++koText.t > 90) koText = null;
        for (const c of clouds) { c.x += c.v; if (c.x > CANVAS_W + 80) c.x = -80; }
        if (running && endTimer === 0) {
            const inputs = fighters.map((_, i) => playerInput(i));
            pressed.clear();
            fighters.forEach((f, i) => stepFighter(f, inputs[i], fighters[1 - i]));
            stepProjectiles();
        } else pressed.clear();
        for (const p of particles) { p.x += p.vx; p.y += p.vy; p.vy += 0.08; p.vx *= 0.96; p.life--; }
        particles = particles.filter((p) => p.life > 0);
        if (endTimer > 0 && --endTimer === 0) finish();
    }

    function finish(): void {
        running = false;
        const winner = fighters[0].stocks > 0 ? 0 : 1;
        const t = loadTally();
        if (winner === 0) t.p1++;
        else t.p2++;
        saveTally(t);
        popupMessageEl.textContent = mode === "bot" ? (winner === 0 ? `You win as the ${fighters[0].char.name}!` : `The bot's ${fighters[1].char.name} wins!`) : `Player ${winner + 1} (${fighters[winner].char.name}) wins!`;
        actionBtn.textContent = "Rematch";
        renderPicks();
        popupEl.classList.remove("hidden");
        if (mode === "bot" && winner === 1) playFail();
        else playSuccess();
    }

    function frame(time: number): void {
        rafId = requestAnimationFrame(frame);
        if (pause.paused) { lastTime = 0; render(); return; }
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
    }

    // --- Rendering ------------------------------------------------------------

    function drawBackground(): void {
        const sky = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
        sky.addColorStop(0, "#1e1b4b");
        sky.addColorStop(0.5, "#7c3aed");
        sky.addColorStop(0.85, "#f472b6");
        sky.addColorStop(1, "#fb923c");
        ctx.fillStyle = sky;
        ctx.fillRect(-20, -20, CANVAS_W + 40, CANVAS_H + 40);
        // Sun
        const sun = ctx.createRadialGradient(610, 300, 10, 610, 300, 140);
        sun.addColorStop(0, "rgba(254, 240, 138, 0.95)");
        sun.addColorStop(0.25, "rgba(253, 186, 116, 0.6)");
        sun.addColorStop(1, "rgba(253, 186, 116, 0)");
        ctx.fillStyle = sun;
        ctx.fillRect(400, 120, 420, 340);
        // Far mountains
        for (const [col, base, amp, f] of [["#4c1d95", 380, 70, 0.011], ["#3b0764", 420, 50, 0.017]] as [string, number, number, number][]) {
            ctx.fillStyle = col;
            ctx.beginPath();
            ctx.moveTo(-20, CANVAS_H + 20);
            for (let x = -20; x <= CANVAS_W + 20; x += 20) ctx.lineTo(x, base - Math.abs(Math.sin(x * f)) * amp - Math.sin(x * f * 2.7) * amp * 0.3);
            ctx.lineTo(CANVAS_W + 20, CANVAS_H + 20);
            ctx.closePath();
            ctx.fill();
        }
        // Clouds
        ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
        for (const c of clouds) {
            for (const [dx, dy, r] of [[0, 0, 22], [22, -8, 18], [42, 2, 16], [-20, 4, 14]] as [number, number, number][]) {
                ctx.beginPath();
                ctx.arc(c.x + dx * c.s, c.y + dy * c.s, r * c.s, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }

    function drawStage(): void {
        // Main island: grass top, layered rock tapering underneath.
        const x0 = STAGE.x, x1 = STAGE.x + STAGE.w, y = STAGE.y;
        const rock = ctx.createLinearGradient(0, y, 0, y + 110);
        rock.addColorStop(0, "#78716c");
        rock.addColorStop(1, "#292524");
        ctx.fillStyle = rock;
        ctx.beginPath();
        ctx.moveTo(x0 - 8, y + 6);
        ctx.lineTo(x1 + 8, y + 6);
        ctx.lineTo(x1 - 20, y + 60);
        ctx.lineTo(x1 - 90, y + 85);
        ctx.lineTo((x0 + x1) / 2 + 20, y + 115);
        ctx.lineTo((x0 + x1) / 2 - 40, y + 100);
        ctx.lineTo(x0 + 70, y + 80);
        ctx.lineTo(x0 + 18, y + 58);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "rgba(0, 0, 0, 0.25)";
        ctx.lineWidth = 2;
        for (const [ax, ay, bx, by] of [[x0 + 60, y + 30, x0 + 110, y + 50], [x1 - 140, y + 28, x1 - 90, y + 44], [x0 + 200, y + 50, x0 + 260, y + 70]] as [number, number, number, number][]) {
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(bx, by);
            ctx.stroke();
        }
        const grass = ctx.createLinearGradient(0, y - 4, 0, y + 12);
        grass.addColorStop(0, "#86efac");
        grass.addColorStop(1, "#15803d");
        ctx.fillStyle = grass;
        ctx.beginPath();
        ctx.roundRect(x0 - 10, y - 4, STAGE.w + 20, 14, 6);
        ctx.fill();
        // Floating platforms: thin stone slabs with grass
        for (const p of PLATFORMS) {
            if (!p.pass) continue;
            ctx.fillStyle = "#57534e";
            ctx.beginPath();
            ctx.roundRect(p.x, p.y + 2, p.w, 10, 5);
            ctx.fill();
            ctx.fillStyle = "#4ade80";
            ctx.beginPath();
            ctx.roundRect(p.x - 3, p.y - 2, p.w + 6, 6, 3);
            ctx.fill();
            // Glow underneath (they float)
            const g = ctx.createRadialGradient(p.x + p.w / 2, p.y + 16, 2, p.x + p.w / 2, p.y + 16, p.w / 2);
            g.addColorStop(0, "rgba(196, 181, 253, 0.35)");
            g.addColorStop(1, "rgba(196, 181, 253, 0)");
            ctx.fillStyle = g;
            ctx.fillRect(p.x - 10, p.y + 8, p.w + 20, 30);
        }
    }

    function drawFighter(f: Fighter): void {
        if (f.stocks <= 0) return;
        if (f.invuln > 0 && f.respawnHover === 0 && Math.floor(f.invuln / 4) % 2 === 0) ctx.globalAlpha = 0.5;
        const c = f.char;
        const x = f.x, y = f.y;
        // Shadow on whatever is below
        let gy: number | null = null;
        for (const p of PLATFORMS) if (x > p.x && x < p.x + p.w && p.y >= y - 1 && (gy === null || p.y < gy)) gy = p.y;
        if (gy !== null) {
            const d = gy - y;
            ctx.fillStyle = `rgba(0, 0, 0, ${Math.max(0.08, 0.3 - d / 600)})`;
            ctx.beginPath();
            ctx.ellipse(x, gy, Math.max(6, 16 - d / 25), 4, 0, 0, Math.PI * 2);
            ctx.fill();
        }
        if (f.respawnHover > 0) {
            ctx.fillStyle = "rgba(196, 181, 253, 0.7)";
            ctx.beginPath();
            ctx.ellipse(x, y + 3, 26, 6, 0, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.save();
        ctx.translate(x, y);
        const tumbling = f.hitstun > 0 && !f.onGround;
        if (tumbling) ctx.rotate(frameNo * 0.35 * Math.sign(f.vx || 1));
        const s = f.facing;
        const run = f.onGround && Math.abs(f.vx) > 0.5 ? Math.sin(f.walk * 3) : 0;
        const air = !f.onGround;
        const hipY = -24, shoulderY = -42, headY = -50;
        ctx.lineCap = "round";
        // Legs
        ctx.strokeStyle = "#1f2937";
        ctx.lineWidth = 6;
        ctx.beginPath();
        const l1 = air ? [-6, -6] : [run * 9 - 4, 0], l2 = air ? [7, -10] : [-run * 9 + 4, 0];
        ctx.moveTo(-3, hipY); ctx.lineTo(l1[0], l1[1]);
        ctx.moveTo(3, hipY); ctx.lineTo(l2[0], l2[1]);
        ctx.stroke();
        // Body
        const body = ctx.createLinearGradient(-10, shoulderY, 10, hipY);
        body.addColorStop(0, c.light);
        body.addColorStop(1, c.color);
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.roundRect(-10, shoulderY - 4, 20, hipY - shoulderY + 10, 7);
        ctx.fill();
        // Arms: attack poses
        ctx.strokeStyle = c.color;
        ctx.lineWidth = 6;
        ctx.beginPath();
        const atk = f.attack;
        const active = atk ? atk.t >= ATTACKS[atk.kind].start && atk.t <= ATTACKS[atk.kind].end + 3 : false;
        if (atk && atk.kind === "up") {
            ctx.moveTo(0, shoulderY); ctx.lineTo(s * 4, active ? shoulderY - 30 : shoulderY - 12);
        } else if (atk && atk.kind === "down") {
            ctx.moveTo(0, shoulderY); ctx.lineTo(s * 6, active ? 8 : -10);
        } else if (atk && atk.kind === "haymaker") {
            const wind = atk.t < ATTACKS.haymaker.start;
            ctx.moveTo(0, shoulderY); ctx.lineTo(wind ? -s * 18 : s * 36, shoulderY + (wind ? 4 : 2));
        } else if (atk) {
            ctx.moveTo(0, shoulderY); ctx.lineTo(s * (active ? 28 : 12), shoulderY + 4);
        } else {
            ctx.moveTo(0, shoulderY); ctx.lineTo(s * 10 + run * 5, shoulderY + 14);
            ctx.moveTo(0, shoulderY); ctx.lineTo(-s * 8 - run * 5, shoulderY + 14);
        }
        ctx.stroke();
        // Fist glow on active hits
        if (atk && active) {
            const b = ATTACKS[atk.kind].box(f);
            ctx.restore();
            ctx.save();
            ctx.fillStyle = atk.kind === "haymaker" ? "rgba(251, 146, 60, 0.55)" : "rgba(255, 255, 255, 0.35)";
            ctx.beginPath();
            ctx.ellipse((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            ctx.save();
            ctx.translate(x, y);
            if (tumbling) ctx.rotate(frameNo * 0.35 * Math.sign(f.vx || 1));
        }
        // Head with character detail
        ctx.fillStyle = "#f5d0a9";
        ctx.beginPath();
        ctx.arc(0, headY, 10, 0, Math.PI * 2);
        ctx.fill();
        if (c.id === "ninja") {
            ctx.fillStyle = "#14532d";
            ctx.fillRect(-10, headY - 3, 20, 7);
            ctx.beginPath();
            ctx.moveTo(-s * 9, headY - 1);
            ctx.lineTo(-s * 20, headY - 5 + Math.sin(frameNo * 0.3) * 3);
            ctx.lineTo(-s * 19, headY + 3);
            ctx.fill();
        } else if (c.id === "mage") {
            ctx.fillStyle = "#5b21b6";
            ctx.beginPath();
            ctx.moveTo(-12, headY - 4);
            ctx.lineTo(12, headY - 4);
            ctx.lineTo(s * 4, headY - 28);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#fde047";
            ctx.fillRect(-2, headY - 16, 4, 4);
        } else {
            ctx.fillStyle = "#7f1d1d";
            ctx.beginPath();
            ctx.arc(0, headY - 3, 10, Math.PI, Math.PI * 2);
            ctx.fill();
        }
        ctx.fillStyle = "#111827";
        ctx.fillRect(s * 4 - 1.5, headY - 1, 3, 3);
        ctx.restore();
        ctx.globalAlpha = 1;
        // Player tag
        ctx.fillStyle = f.id === 0 ? "#60a5fa" : "#f87171";
        ctx.font = canvasFont(11, 800);
        ctx.textAlign = "center";
        ctx.fillText(mode === "bot" && f.id === 1 ? "BOT" : `P${f.id + 1}`, x, y - FIGHTER_H - 14);
        ctx.beginPath();
        ctx.moveTo(x - 5, y - FIGHTER_H - 10);
        ctx.lineTo(x + 5, y - FIGHTER_H - 10);
        ctx.lineTo(x, y - FIGHTER_H - 4);
        ctx.fill();
        ctx.textAlign = "left";
        // Off-screen pointer
        if (y < 0 || x < 0 || x > CANVAS_W) {
            const px = Math.max(16, Math.min(CANVAS_W - 16, x)), py = Math.max(16, Math.min(CANVAS_H - 16, y - 30));
            ctx.fillStyle = c.light;
            ctx.beginPath();
            ctx.arc(px, py, 10, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    function drawProjectiles(): void {
        for (const pr of projectiles) {
            ctx.save();
            ctx.translate(pr.x, pr.y);
            if (pr.kind === "shuriken") {
                ctx.rotate(pr.spin);
                ctx.fillStyle = "#cbd5e1";
                ctx.beginPath();
                for (let k = 0; k < 8; k++) {
                    const r = k % 2 === 0 ? 9 : 3;
                    const a = (k * Math.PI) / 4;
                    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
                }
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = "#334155";
                ctx.beginPath();
                ctx.arc(0, 0, 2, 0, Math.PI * 2);
                ctx.fill();
            } else {
                ctx.shadowColor = "#f97316";
                ctx.shadowBlur = 16;
                const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 10);
                g.addColorStop(0, "#fffbeb");
                g.addColorStop(0.5, "#fb923c");
                g.addColorStop(1, "#dc2626");
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(0, 0, 10, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }
    }

    function drawHud(): void {
        fighters.forEach((f, i) => {
            const w = 170, x = i === 0 ? 150 : CANVAS_W - 150 - w, y = CANVAS_H - 58;
            ctx.fillStyle = "rgba(10, 8, 23, 0.65)";
            ctx.beginPath();
            ctx.roundRect(x, y, w, 48, 10);
            ctx.fill();
            ctx.strokeStyle = i === 0 ? "#60a5fa" : "#f87171";
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.fillStyle = CANVAS_COLORS.textPrimary;
            ctx.font = canvasFont(11, 700);
            ctx.fillText(`${mode === "bot" && i === 1 ? "BOT" : `P${i + 1}`} · ${f.char.name}`, x + 10, y + 16);
            // Damage %: whiter when fresh, redder as it climbs
            const d = Math.min(1, f.damage / 150);
            ctx.fillStyle = `rgb(255, ${Math.round(255 - d * 200)}, ${Math.round(255 - d * 220)})`;
            ctx.font = canvasFont(24, 800);
            ctx.fillText(f.stocks > 0 ? `${Math.round(f.damage)}%` : "—", x + 10, y + 42);
            for (let k = 0; k < STOCKS; k++) {
                ctx.fillStyle = k < f.stocks ? f.char.color : "rgba(255, 255, 255, 0.15)";
                ctx.beginPath();
                ctx.arc(x + w - 18 - k * 16, y + 30, 6, 0, Math.PI * 2);
                ctx.fill();
            }
        });
    }

    function render(): void {
        ctx.save();
        if (shake > 0.5) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
        drawBackground();
        drawStage();
        for (const f of fighters) drawFighter(f);
        drawProjectiles();
        for (const p of particles) {
            ctx.globalAlpha = Math.max(0, p.life / p.max);
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.restore();
        if (fighters.length) drawHud();
        if (koText) {
            ctx.globalAlpha = Math.min(1, (90 - koText.t) / 20);
            ctx.font = canvasFont(48, 800);
            ctx.textAlign = "center";
            ctx.lineWidth = 7;
            ctx.strokeStyle = "rgba(10, 8, 23, 0.85)";
            ctx.strokeText(koText.text, CANVAS_W / 2, 130);
            ctx.fillStyle = koText.color;
            ctx.fillText(koText.text, CANVAS_W / 2, 130);
            ctx.textAlign = "left";
            ctx.globalAlpha = 1;
        }
    }

    // --- Menu -------------------------------------------------------------------

    popupEl.addEventListener("click", (e) => {
        const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(".char-btn");
        if (!btn) return;
        const i = Number(btn.dataset.p) as 0 | 1;
        pick[i] = btn.dataset.c as CharId;
        renderPicks();
        charInfoEl.textContent = `${CHARS[pick[i]].name} — ${CHARS[pick[i]].special}`;
    });
    modeBotBtn.addEventListener("click", () => { mode = "bot"; renderPicks(); });
    mode2pBtn.addEventListener("click", () => { mode = "2p"; renderPicks(); });
    actionBtn.addEventListener("click", start);

    renderPicks();
    fighters = [makeFighter(0, pick[0], 280), makeFighter(1, pick[1], 520)];
    if (rafId === null) rafId = requestAnimationFrame(frame);

    return () => {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        pause.destroy();
        pad.destroy();
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
