import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import type { Difficulty } from "../../shared/difficulty";
import { createTouchPad } from "../../shared/touch-pad";
import { createUpgradeShop, showWalletIn, loadProgress, saveProgress, coinHtml, levelOf, addCoins, type UpgradeDef, type Progress } from "../../shared/upgrades";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";
import { shadeColor, texture } from "../../shared/realism";

// Side-view propeller dogfight. Your plane always flies forward: turn to
// loop, climb, and dive; climbing bleeds speed and too slow (or too high)
// means a stall. The world wraps around horizontally. Shoot down waves of
// fighters and slow, tough bombers; quick kills build a combo. Don't hit
// the ground. Downed planes drop coins that fly to you on their own; spend
// them in the hangar on upgrades that carry over between flights.

// Flexible view: reshaped to fit the screen (see FlexShape).
let W = 800;
let H = 450;
export const WORLD_W = 2400;
export const GROUND_Y = 415;
export const CEILING = 28;
const STEP_MS = 1000 / 60;

const PLAYER_TURN = 0.065;
const CRUISE = 4.6;
const BOOST = 6.8;
export const STALL_SPEED = 2.4;
const PLAYER_HP = 100;
const BULLET_SPEED = 12;
const BULLET_LIFE = 48;
const FIRE_COOLDOWN = 6;

const ENEMY_SPEED: Record<Difficulty, number> = { easy: 3.6, medium: 4.0, hard: 4.4 };
const ENEMY_TURN: Record<Difficulty, number> = { easy: 0.034, medium: 0.043, hard: 0.052 };
const ENEMY_SPREAD: Record<Difficulty, number> = { easy: 0.2, medium: 0.14, hard: 0.1 };
const ENEMY_DAMAGE: Record<Difficulty, number> = { easy: 2.5, medium: 3.5, hard: 5 };
// Frames between an enemy's bursts.
const ENEMY_RELOAD: Record<Difficulty, number> = { easy: 110, medium: 85, hard: 65 };

export type Kind = "player" | "fighter" | "bomber" | "interceptor" | "gunship" | "drone" | "ace";

// Planes you can own and fly; each has a special ability (E / Shift / the ABILITY button).
export type PlaneId = "falcon" | "viper" | "guardian" | "phantom" | "thunderbolt";
export interface PlaneDef {
    id: PlaneId;
    name: string;
    cost: number;
    ability: string;
    desc: string;
    cooldown: number; // frames
    body: string;
    dark: string;
    stripe: string;
    hp: number; // bonus hull
    speed: number; // speed multiplier bonus
    turn: number; // turn multiplier bonus
    damage: number; // damage multiplier bonus
}
export const PLANES: PlaneDef[] = [
    { id: "falcon", name: "Falcon", cost: 0, ability: "Afterburner", desc: "3 s of big speed and sharp turns", cooldown: 540, body: "#60a5fa", dark: "#1d4ed8", stripe: "#f8fafc", hp: 0, speed: 0, turn: 0, damage: 0 },
    { id: "viper", name: "Viper", cost: 150, ability: "Missile Barrage", desc: "4 homing missiles at the nearest enemies", cooldown: 660, body: "#34d399", dark: "#047857", stripe: "#fef08a", hp: 0, speed: 0.05, turn: 0, damage: 0 },
    { id: "guardian", name: "Guardian", cost: 250, ability: "Energy Shield", desc: "4 s of invulnerability", cooldown: 840, body: "#94a3b8", dark: "#334155", stripe: "#38bdf8", hp: 30, speed: -0.04, turn: 0, damage: 0 },
    { id: "phantom", name: "Phantom", cost: 400, ability: "Cloak", desc: "4 s unseen: enemies lose you and hold fire", cooldown: 780, body: "#a78bfa", dark: "#4c1d95", stripe: "#e9d5ff", hp: 0, speed: 0, turn: 0.12, damage: 0 },
    { id: "thunderbolt", name: "Thunderbolt", cost: 650, ability: "EMP Blast", desc: "Shocks and stuns every enemy nearby", cooldown: 900, body: "#facc15", dark: "#a16207", stripe: "#1f2937", hp: 10, speed: 0, turn: 0, damage: 0.1 },
];

const ENEMY_STATS: Record<Exclude<Kind, "player">, { hp: number; r: number; score: number; coins: number; color: string; dark: string }> = {
    fighter: { hp: 3, r: 14, score: 100, coins: 2, color: "#ef4444", dark: "#991b1b" },
    interceptor: { hp: 2, r: 13, score: 150, coins: 3, color: "#c084fc", dark: "#6b21a8" },
    drone: { hp: 1, r: 10, score: 60, coins: 1, color: "#fb923c", dark: "#9a3412" },
    bomber: { hp: 10, r: 24, score: 300, coins: 6, color: "#6b7280", dark: "#374151" },
    gunship: { hp: 18, r: 26, score: 450, coins: 8, color: "#4d7c0f", dark: "#1a2e05" },
    ace: { hp: 25, r: 16, score: 1000, coins: 15, color: "#dc2626", dark: "#facc15" },
};

/** Player stats after upgrades. */
export interface Mods {
    maxHp: number;
    speedMul: number;
    cooldown: number; // frames between shots
    guns: number; // 1 = single, 2 = twin, 3 = twin + center
    damage: number; // per bullet (fighters have 3 hp, bombers 10)
    coinValue: number; // coins per pickup
    turnMul: number;
    repair: number; // hull per frame while repairing
}

export const BASE_MODS: Mods = { maxHp: PLAYER_HP, speedMul: 1, cooldown: FIRE_COOLDOWN, guns: 1, damage: 1, coinValue: 1, turnMul: 1, repair: 0.05 };

const GAME_ID = "sky-ace";
export const UPGRADES: UpgradeDef[] = [
    { id: "hull", name: "Armored Hull", maxLevel: 10, baseCost: 15, growth: 1.45, describe: (l) => `Hull ${PLAYER_HP + l * 25}` },
    { id: "guns", name: "Rapid Guns", maxLevel: 9, baseCost: 20, growth: 1.45, describe: (l) => `Fire rate +${Math.round((1 / (1 - l * 0.08) - 1) * 100)}%` },
    { id: "twin", name: "Extra Guns", maxLevel: 2, baseCost: 60, growth: 2.2, describe: (l) => ["Single gun", "Twin guns", "Triple guns"][l] },
    { id: "ammo", name: "Heavy Rounds", maxLevel: 8, baseCost: 30, growth: 1.5, describe: (l) => `Damage ×${(1 + l * 0.35).toFixed(2)}` },
    { id: "engine", name: "Engine", maxLevel: 7, baseCost: 18, growth: 1.5, describe: (l) => `Speed +${l * 6}%` },
    { id: "flaps", name: "Flaps", maxLevel: 7, baseCost: 18, growth: 1.5, describe: (l) => `Turning +${l * 8}%` },
    { id: "bounty", name: "Bounty", maxLevel: 6, baseCost: 25, growth: 1.6, describe: (l) => `Each coin worth ${1 + l}` },
    { id: "repair", name: "Field Repair", maxLevel: 6, baseCost: 25, growth: 1.5, describe: (l) => `Self-repair ×${1 + l}` },
];

export function modsFrom(p: Progress): Mods {
    const lv = (id: string): number => levelOf(p, id);
    return {
        maxHp: PLAYER_HP + lv("hull") * 25,
        speedMul: 1 + lv("engine") * 0.06,
        cooldown: FIRE_COOLDOWN * (1 - lv("guns") * 0.08),
        guns: 1 + lv("twin"),
        damage: 1 + lv("ammo") * 0.35,
        coinValue: 1 + lv("bounty"),
        turnMul: 1 + lv("flaps") * 0.08,
        repair: 0.05 * (1 + lv("repair")),
    };
}

export interface Pickup { x: number; y: number; vy: number; life: number }

export interface Plane {
    kind: Kind;
    x: number;
    y: number;
    a: number; // heading (radians, screen coords: +y is down)
    speed: number;
    hp: number;
    maxHp: number;
    cooldown: number;
    stalled: boolean;
    flash: number;
    burst: number; // enemy: shots left in the current burst
    evade: number; // enemy: frames left peeling away after a close pass
    stun: number; // enemy: frames left stunned by an EMP
}

export interface Missile { x: number; y: number; a: number; target: Plane | null; life: number }

export interface Bullet { x: number; y: number; vx: number; vy: number; life: number; enemy: boolean }
export interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string }

export interface Game {
    diff: Difficulty;
    player: Plane;
    enemies: Plane[];
    bullets: Bullet[];
    particles: Particle[];
    pickups: Pickup[];
    mods: Mods;
    coins: number; // collected this flight
    wave: number;
    score: number;
    kills: number;
    combo: number;
    comboT: number;
    banner: { text: string; t: number } | null;
    nextWaveIn: number;
    over: boolean;
    cause: string;
    t: number;
    lastHurt: number; // frame the player last took damage
    events: ("shoot" | "hit" | "boom" | "wave" | "hurt" | "coin" | "ability")[];
    rand: () => number;
    plane: PlaneDef;
    abilityCd: number;
    burnT: number;
    shieldT: number;
    cloakT: number;
    missiles: Missile[];
    empRing: { x: number; y: number; t: number } | null;
}

export interface Input {
    turn: number; // -1 (nose up/counter-clockwise) .. 1 (clockwise); ignored when targetAngle is set
    targetAngle: number | null; // pointer steering: turn toward this heading
    boost: boolean;
    fire: boolean;
    ability?: boolean; // pressed this frame
}

/** Signed shortest horizontal distance from a to b on the wrapping world. */
export function wrapDx(a: number, b: number): number {
    let d = (b - a) % WORLD_W;
    if (d > WORLD_W / 2) d -= WORLD_W;
    if (d < -WORLD_W / 2) d += WORLD_W;
    return d;
}

const wrapX = (x: number): number => ((x % WORLD_W) + WORLD_W) % WORLD_W;

function angleDiff(from: number, to: number): number {
    let d = (to - from) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
}

function makePlane(kind: Kind, x: number, y: number, a: number, speed: number): Plane {
    const hp = kind === "player" ? PLAYER_HP : ENEMY_STATS[kind].hp;
    return { kind, x, y, a, speed, hp, maxHp: hp, cooldown: 0, stalled: false, flash: 0, burst: 0, evade: 0, stun: 0 };
}

export function createGame(diff: Difficulty, rand: () => number = Math.random, mods: Mods = BASE_MODS, plane: PlaneDef = PLANES[0]): Game {
    const player = makePlane("player", 300, 220, 0, CRUISE);
    // The plane's own traits on top of the hangar upgrades.
    mods = { ...mods, maxHp: mods.maxHp + plane.hp, speedMul: mods.speedMul + plane.speed, turnMul: mods.turnMul + plane.turn, damage: mods.damage * (1 + plane.damage) };
    player.hp = player.maxHp = mods.maxHp;
    const g: Game = {
        diff,
        player,
        enemies: [], bullets: [], particles: [], pickups: [], mods, coins: 0,
        wave: 0, score: 0, kills: 0, combo: 0, comboT: 0,
        banner: null, nextWaveIn: 40, over: false, cause: "", t: 0, lastHurt: 0, events: [], rand,
        plane, abilityCd: 0, burnT: 0, shieldT: 0, cloakT: 0, missiles: [], empRing: null,
    };
    return g;
}

function spawnWave(g: Game): void {
    g.wave++;
    const w = g.wave;
    const p = g.player;
    const add = (kind: Exclude<Kind, "player">, n: number): void => {
        for (let i = 0; i < n; i++) {
            const side = g.rand() < 0.5 ? -1 : 1;
            const x = wrapX(p.x + side * (650 + g.rand() * 450));
            const heavy = kind === "bomber" || kind === "gunship";
            const y = heavy ? 100 + g.rand() * 130 : 60 + g.rand() * 230;
            const speed = kind === "bomber" ? 2.2 : kind === "gunship" ? 1.8 : kind === "drone" ? 5.4 : kind === "interceptor" ? ENEMY_SPEED[g.diff] * 1.25 : kind === "ace" ? ENEMY_SPEED[g.diff] * 1.15 : ENEMY_SPEED[g.diff];
            g.enemies.push(makePlane(kind, x, y, side > 0 ? Math.PI : 0, speed));
        }
    };
    const interceptors = w >= 4 ? Math.min(5, Math.floor((w - 2) / 2)) : 0;
    add("fighter", Math.max(2, Math.min(2 + w, 9) - interceptors));
    add("interceptor", interceptors);
    add("drone", w >= 3 ? Math.min(6, Math.floor(w / 2)) : 0);
    add("bomber", w >= 3 ? Math.min(4, Math.floor((w - 1) / 2)) : 0);
    add("gunship", w >= 5 ? Math.min(3, Math.floor((w - 2) / 3)) : 0);
    const ace = w % 5 === 0;
    if (ace) add("ace", 1 + Math.floor(w / 15));
    g.banner = { text: ace ? `Wave ${w} · Enemy Ace!` : `Wave ${w}`, t: 0 };
    g.events.push("wave");
}

function explode(g: Game, x: number, y: number, big: boolean): void {
    const n = big ? 30 : 16;
    for (let i = 0; i < n; i++) {
        const a = g.rand() * Math.PI * 2, s = g.rand() * (big ? 4 : 3);
        const fire = g.rand() < 0.6;
        g.particles.push({
            x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 0.5, life: 0, max: 30 + g.rand() * 30,
            size: (big ? 5 : 3.5) + g.rand() * 4, color: fire ? (g.rand() < 0.5 ? "#fbbf24" : "#f97316") : "#4b5563",
        });
    }
}

function fire(g: Game, pl: Plane, spread: number, enemy: boolean): void {
    const a = pl.a + (g.rand() * 2 - 1) * spread;
    const speed = (enemy ? 8 : BULLET_SPEED) + pl.speed;
    g.bullets.push({
        x: wrapX(pl.x + Math.cos(pl.a) * 20), y: pl.y + Math.sin(pl.a) * 20,
        vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: BULLET_LIFE, enemy,
    });
}

function damagePlayer(g: Game, dmg: number): void {
    const p = g.player;
    if (g.shieldT > 0) {
        g.particles.push({ x: p.x, y: p.y, vx: 0, vy: 0, life: 0, max: 12, size: 10, color: "rgba(56, 189, 248, 0.6)" });
        return;
    }
    p.hp -= dmg;
    p.flash = 8;
    g.lastHurt = g.t;
    g.events.push("hurt");
    if (p.hp <= 0 && !g.over) {
        g.over = true;
        g.cause = "Shot down!";
        explode(g, p.x, p.y, true);
        g.events.push("boom");
    }
}

function killEnemy(g: Game, e: Plane): void {
    e.hp = 0;
    const st = ENEMY_STATS[e.kind as Exclude<Kind, "player">];
    explode(g, e.x, e.y, st.r >= 16);
    g.combo = g.comboT > 0 ? Math.min(5, g.combo + 1) : 1;
    g.comboT = 150;
    g.score += st.score * g.combo;
    g.kills++;
    g.events.push("boom");
    const n = st.coins;
    for (let i = 0; i < n; i++) {
        g.pickups.push({ x: wrapX(e.x + (g.rand() - 0.5) * 30), y: e.y + (g.rand() - 0.5) * 20, vy: -1 - g.rand(), life: 600 });
    }
}

/** Flight model shared by everyone: speed trades with altitude, too slow stalls. */
function fly(pl: Plane, wantTurn: number, turnRate: number, targetSpeed: number): void {
    if (pl.stalled) {
        // Nose drops toward straight down until there's airspeed again.
        pl.a += Math.sign(angleDiff(pl.a, Math.PI / 2)) * 0.045;
        if (pl.speed > STALL_SPEED + 1.4 && Math.sin(pl.a) > 0.5) pl.stalled = false;
    } else {
        pl.a += Math.max(-1, Math.min(1, wantTurn)) * turnRate;
    }
    pl.speed += (targetSpeed - pl.speed) * 0.02;
    pl.speed += Math.sin(pl.a) * 0.085; // diving speeds you up, climbing slows you
    pl.speed = Math.max(0.6, Math.min(9.5, pl.speed));
    if (pl.speed < STALL_SPEED || pl.y < CEILING) pl.stalled = true;
    pl.x = wrapX(pl.x + Math.cos(pl.a) * pl.speed);
    pl.y += Math.sin(pl.a) * pl.speed + (pl.stalled ? 1.2 : 0);
}

function nearestEnemy(g: Game, x: number, y: number, exclude: Plane[] = []): Plane | null {
    let best: Plane | null = null, bd = Infinity;
    for (const e of g.enemies) {
        if (e.hp <= 0 || exclude.includes(e)) continue;
        const d = Math.hypot(wrapDx(x, e.x), e.y - y);
        if (d < bd) { bd = d; best = e; }
    }
    return best;
}

function useAbility(g: Game): void {
    const p = g.player;
    const id = g.plane.id;
    g.abilityCd = g.plane.cooldown;
    g.events.push("ability");
    if (id === "falcon") g.burnT = 180;
    else if (id === "guardian") g.shieldT = 240;
    else if (id === "phantom") g.cloakT = 240;
    else if (id === "viper") {
        const taken: Plane[] = [];
        for (let i = 0; i < 4; i++) {
            const t = nearestEnemy(g, p.x, p.y, taken) ?? nearestEnemy(g, p.x, p.y);
            if (t) taken.push(t);
            const side = i % 2 ? 1 : -1;
            g.missiles.push({ x: p.x, y: p.y + side * 6, a: p.a + side * 0.4, target: t, life: 160 });
        }
    } else {
        // EMP: damage and stun everything close by.
        g.empRing = { x: p.x, y: p.y, t: 0 };
        for (const e of g.enemies) {
            if (e.hp <= 0) continue;
            if (Math.hypot(wrapDx(p.x, e.x), e.y - p.y) > 290) continue;
            e.hp -= 2 * g.mods.damage;
            e.stun = 150;
            e.flash = 8;
            if (e.hp <= 0) killEnemy(g, e);
        }
    }
}

/** One fixed-timestep frame. Exported for tests. */
export function stepGame(g: Game, input: Input): void {
    g.events = [];
    g.t++;
    if (g.banner && ++g.banner.t > 100) g.banner = null;
    if (g.comboT > 0 && --g.comboT === 0) g.combo = 0;

    const p = g.player;
    if (!g.over) {
        let want = input.turn;
        if (input.targetAngle !== null) want = angleDiff(p.a, input.targetAngle) / PLAYER_TURN;
        const m = g.mods;
        // Special ability
        if (g.abilityCd > 0) g.abilityCd--;
        if (g.burnT > 0) g.burnT--;
        if (g.shieldT > 0) g.shieldT--;
        if (g.cloakT > 0) g.cloakT--;
        if (input.ability && g.abilityCd === 0) useAbility(g);
        const burning = g.burnT > 0;
        fly(p, want, PLAYER_TURN * m.turnMul * (burning ? 1.35 : 1), (input.boost || burning ? BOOST : CRUISE) * m.speedMul * (burning ? 1.45 : 1));
        if (burning) {
            if (p.stalled && p.speed > STALL_SPEED) p.stalled = false;
            g.particles.push({ x: p.x - Math.cos(p.a) * 20, y: p.y - Math.sin(p.a) * 20, vx: -Math.cos(p.a) * 1.5, vy: -Math.sin(p.a) * 1.5, life: 0, max: 16, size: 4, color: g.t % 2 ? "#fb923c" : "#fde047" });
        }
        if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - 1);
        if (input.fire && p.cooldown === 0 && !p.stalled) {
            // Guns: one on the nose; extra pairs sit on the wings.
            if (m.guns !== 2) fire(g, p, 0.025, false);
            if (m.guns >= 2) {
                for (const side of [-1, 1]) {
                    const ox = -Math.sin(p.a) * 6 * side, oy = Math.cos(p.a) * 6 * side;
                    p.x += ox; p.y += oy;
                    fire(g, p, 0.035, false);
                    p.x -= ox; p.y -= oy;
                }
            }
            p.cooldown += m.cooldown;
            g.events.push("shoot");
        }
        if (p.flash > 0) p.flash--;
        // Field repairs: the hull slowly patches up after a few quiet seconds.
        if (g.t - g.lastHurt > 240 && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + g.mods.repair);
        if (p.y > GROUND_Y - 6) {
            g.over = true;
            g.cause = "Crashed into the ground!";
            p.y = GROUND_Y - 6;
            explode(g, p.x, p.y, true);
            g.events.push("boom");
        }
        // Smoke when damaged
        if (p.hp < p.maxHp * 0.45 && g.t % 4 === 0) {
            g.particles.push({ x: p.x - Math.cos(p.a) * 16, y: p.y - Math.sin(p.a) * 16, vx: 0, vy: -0.3, life: 0, max: 40, size: 4, color: "#6b7280" });
        }
    }

    // Enemies
    const unseen = g.cloakT > 0;
    for (const e of g.enemies) {
        if (e.hp <= 0) continue;
        if (e.flash > 0) e.flash--;
        if (e.cooldown > 0) e.cooldown--;
        const dist = Math.hypot(wrapDx(e.x, p.x), p.y - e.y);
        if (e.stun > 0) {
            // Shocked by an EMP: engine sputters, they glide and sink, no shooting.
            e.stun--;
            e.x = wrapX(e.x + Math.cos(e.a) * e.speed * 0.4);
            e.y += 0.6;
            if (g.t % 6 === 0) g.particles.push({ x: e.x, y: e.y, vx: (g.rand() - 0.5) * 2, vy: (g.rand() - 0.5) * 2, life: 0, max: 10, size: 2, color: "#93c5fd" });
        } else if (e.kind === "fighter" || e.kind === "interceptor" || e.kind === "ace") {
            const agile = e.kind === "interceptor" ? 1.4 : e.kind === "ace" ? 1.6 : 1;
            const turn = ENEMY_TURN[g.diff] * agile;
            const lead = 18;
            const dx = wrapDx(e.x, p.x + Math.cos(p.a) * p.speed * lead);
            const dy = p.y + Math.sin(p.a) * p.speed * lead - e.y;
            let desired = unseen ? e.a + Math.sin(g.t * 0.03 + e.x) * 0.3 : Math.atan2(dy, dx);
            // Keep clear of the ground and the ceiling.
            if (e.y > GROUND_Y - 90 && Math.sin(e.a) > -0.2) desired = -0.7 * (Math.cos(e.a) >= 0 ? 1 : -1) + (Math.cos(e.a) >= 0 ? 0 : Math.PI);
            else if (e.y < CEILING + 50 && Math.sin(e.a) < 0.2) desired = Math.cos(e.a) >= 0 ? 0.5 : Math.PI - 0.5;
            // Peel away after a close pass instead of ramming.
            if (dist < 75 && e.evade === 0 && !unseen) e.evade = 45;
            if (e.evade > 0) {
                e.evade--;
                desired = Math.atan2(e.y - p.y, wrapDx(p.x, e.x)) + 0.6;
            }
            // Don't stack on top of each other.
            for (const o of g.enemies) {
                if (o === e || o.hp <= 0) continue;
                const ox = wrapDx(e.x, o.x), oy = o.y - e.y;
                if (Math.hypot(ox, oy) < 40) e.y -= Math.sign(oy || 1) * 0.6;
            }
            fly(e, angleDiff(e.a, desired) / turn, turn, e.speed > 0 ? (e.kind === "fighter" ? ENEMY_SPEED[g.diff] : ENEMY_SPEED[g.diff] * (e.kind === "interceptor" ? 1.25 : 1.15)) : ENEMY_SPEED[g.diff]);
            if (!g.over && !unseen && dist < 320 && Math.abs(angleDiff(e.a, Math.atan2(p.y - e.y, wrapDx(e.x, p.x)))) < 0.12) {
                if (e.cooldown === 0) {
                    const burst = e.kind === "ace" ? 4 : e.kind === "interceptor" ? 2 : 3;
                    if (e.burst === 0) e.burst = burst;
                    fire(g, e, ENEMY_SPREAD[g.diff] * (e.kind === "ace" ? 0.7 : 1), true);
                    e.burst--;
                    e.cooldown = e.burst > 0 ? 8 : Math.floor((ENEMY_RELOAD[g.diff] + Math.floor(g.rand() * 30)) * (e.kind === "ace" ? 0.7 : 1));
                }
            }
        } else if (e.kind === "drone") {
            // Kamikaze: straight at you, no guns.
            let desired = unseen ? e.a + 0.02 : Math.atan2(p.y - e.y, wrapDx(e.x, p.x));
            if (e.y > GROUND_Y - 60 && Math.sin(e.a) > -0.1) desired = Math.cos(e.a) >= 0 ? -0.5 : Math.PI + 0.5;
            e.a += Math.max(-0.06, Math.min(0.06, angleDiff(e.a, desired)));
            e.x = wrapX(e.x + Math.cos(e.a) * e.speed);
            e.y += Math.sin(e.a) * e.speed;
            if (g.t % 3 === 0) g.particles.push({ x: e.x - Math.cos(e.a) * 10, y: e.y - Math.sin(e.a) * 10, vx: 0, vy: 0, life: 0, max: 12, size: 2.5, color: "#fdba74" });
        } else {
            // Bomber / gunship: steady level flight with gunners firing at you.
            e.x = wrapX(e.x + Math.cos(e.a) * e.speed);
            if (!g.over && !unseen && dist < (e.kind === "gunship" ? 380 : 320) && e.cooldown === 0) {
                const aim = Math.atan2(p.y - e.y, wrapDx(e.x, p.x));
                const saved = e.a;
                if (e.kind === "gunship") {
                    for (const off of [-0.18, 0, 0.18]) {
                        e.a = aim + off;
                        fire(g, e, ENEMY_SPREAD[g.diff] * 0.6, true);
                    }
                    e.cooldown = Math.floor(ENEMY_RELOAD[g.diff] * 1.1);
                } else {
                    e.a = aim;
                    fire(g, e, ENEMY_SPREAD[g.diff] * 1.6, true);
                    e.burst = e.burst > 0 ? e.burst - 1 : 2;
                    e.cooldown = e.burst > 0 ? 9 : ENEMY_RELOAD[g.diff];
                }
                e.a = saved;
            }
        }
        if (e.y > GROUND_Y - 6) killEnemy(g, e);
        // Mid-air collision (drones are built for it)
        const r = ENEMY_STATS[e.kind as Exclude<Kind, "player">].r;
        if (!g.over && e.hp > 0 && dist < r + 6) {
            killEnemy(g, e);
            damagePlayer(g, e.kind === "drone" ? 15 : 20);
        }
    }

    // Homing missiles
    for (const mi of g.missiles) {
        mi.life--;
        if (!mi.target || mi.target.hp <= 0) mi.target = nearestEnemy(g, mi.x, mi.y);
        if (mi.target) {
            const want = Math.atan2(mi.target.y - mi.y, wrapDx(mi.x, mi.target.x));
            mi.a += Math.max(-0.13, Math.min(0.13, angleDiff(mi.a, want)));
        }
        mi.x = wrapX(mi.x + Math.cos(mi.a) * 9);
        mi.y += Math.sin(mi.a) * 9;
        g.particles.push({ x: mi.x - Math.cos(mi.a) * 6, y: mi.y - Math.sin(mi.a) * 6, vx: 0, vy: 0, life: 0, max: 14, size: 2.5, color: "#e2e8f0" });
        for (const e of g.enemies) {
            if (e.hp <= 0) continue;
            if (Math.hypot(wrapDx(mi.x, e.x), e.y - mi.y) < ENEMY_STATS[e.kind as Exclude<Kind, "player">].r + 4) {
                mi.life = 0;
                e.hp -= 4 * g.mods.damage;
                e.flash = 6;
                explode(g, mi.x, mi.y, false);
                if (e.hp <= 0) killEnemy(g, e);
                break;
            }
        }
        if (mi.y > GROUND_Y) mi.life = 0;
    }
    g.missiles = g.missiles.filter((mi) => mi.life > 0);
    if (g.empRing && ++g.empRing.t > 40) g.empRing = null;

    // Bullets
    for (const b of g.bullets) {
        b.x = wrapX(b.x + b.vx);
        b.y += b.vy;
        b.vy += 0.03;
        b.life--;
        if (b.y > GROUND_Y) b.life = 0;
        if (b.life <= 0) continue;
        if (b.enemy) {
            if (!g.over && Math.hypot(wrapDx(b.x, p.x), p.y - b.y) < 13) {
                b.life = 0;
                damagePlayer(g, ENEMY_DAMAGE[g.diff]);
            }
        } else {
            for (const e of g.enemies) {
                if (e.hp <= 0) continue;
                const r = ENEMY_STATS[e.kind as Exclude<Kind, "player">].r;
                if (Math.hypot(wrapDx(b.x, e.x), e.y - b.y) < r) {
                    b.life = 0;
                    e.hp -= g.mods.damage;
                    e.flash = 5;
                    g.events.push("hit");
                    g.particles.push({ x: b.x, y: b.y, vx: 0, vy: 0, life: 0, max: 10, size: 3, color: "#fde68a" });
                    if (e.hp <= 0) killEnemy(g, e);
                    break;
                }
            }
        }
    }
    g.bullets = g.bullets.filter((b) => b.life > 0);
    g.enemies = g.enemies.filter((e) => e.hp > 0);

    for (const q of g.particles) {
        q.x += q.vx;
        q.y += q.vy;
        q.vx *= 0.96;
        q.vy = q.vy * 0.96 + 0.02;
        q.life++;
    }
    g.particles = g.particles.filter((q) => q.life < q.max);

    // Coins drift up, then sink; fly through them to collect.
    for (const c of g.pickups) {
        c.life--;
        if (g.over || c.life > 575) {
            // A short pop upward first, then they head for you.
            c.vy = Math.min(0.8, c.vy + 0.03);
            c.y = Math.min(GROUND_Y - 8, c.y + c.vy);
            continue;
        }
        const dx = wrapDx(c.x, p.x), dy = p.y - c.y;
        const d = Math.hypot(dx, dy);
        const speed = 7 + d * 0.06;
        if (d < speed + 6) {
            c.life = 0;
            g.coins += g.mods.coinValue;
            g.events.push("coin");
        } else {
            c.x = wrapX(c.x + (dx / d) * speed);
            c.y += (dy / d) * speed;
            c.life = Math.max(c.life, 2); // homing coins never fade out
        }
    }
    g.pickups = g.pickups.filter((c) => c.life > 0);

    // Next wave (with a field repair) once the sky is clear.
    if (!g.over && g.enemies.length === 0) {
        if (g.nextWaveIn > 0) g.nextWaveIn--;
        else {
            if (g.wave > 0) p.hp = Math.min(p.maxHp, p.hp + 25);
            spawnWave(g);
            g.nextWaveIn = 90;
        }
    }
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Sky Ace</h1>
    <p id="hint">Hold where you want to fly (it fires too) · or ←/→ turn, ↑ boost, Space fire · E / Shift: your plane's ability.</p>
    <p id="scoreLine">Score: 0</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="game-popup hidden plane-shop" id="planeShop">
            <div class="game-popup-card plane-card">
                <div class="plane-head"><strong>Planes</strong><span id="planeWallet"></span></div>
                <div id="planeList"></div>
                <button id="planeClose">Done</button>
            </div>
        </div>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Take off!</p>
                <p id="highScore" class="high-score">Best: --</p>
                <p id="walletLine" class="wallet-line"></p>
                <div class="popup-buttons">
                    <button id="actionBtn" class="btn-danger">Take Off</button>
                    <button id="hangarBtn">🛠 Hangar</button>
                    <button id="planesBtn">✈ Planes</button>
                </div>
            </div>
        </div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render(), { min: 1.55, max: 2.4, keep: "h", onShape: (w, h) => { W = w; H = h; } });
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => playing });
    const scoreLineEl = $<HTMLParagraphElement>(shadow, "#scoreLine");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const hangarBtn = $<HTMLButtonElement>(shadow, "#hangarBtn");
    const walletLineEl = $<HTMLParagraphElement>(shadow, "#walletLine");
    const planeShopEl = $<HTMLDivElement>(shadow, "#planeShop");
    const planeListEl = $<HTMLDivElement>(shadow, "#planeList");
    const planeWalletEl = $<HTMLSpanElement>(shadow, "#planeWallet");
    let abilityPressed = false;
    const pad = createTouchPad(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), {
        right: { buttons: [{ label: "ABILITY", aria: "Use ability", onDown: () => { abilityPressed = true; }, size: "main" }] },
    });
    if (!shadow.querySelector("style[data-planes]")) {
        const st = document.createElement("style");
        st.dataset.planes = "";
        st.textContent = `
.plane-shop { z-index: 3; }
.plane-card { max-width: 620px; width: 100%; text-align: left; }
.plane-head { display: flex; justify-content: space-between; align-items: center; font-size: 1.2rem; margin-bottom: 6px; }
.plane-row { display: flex; align-items: center; gap: 10px; padding: 7px 4px; border-bottom: 1px solid rgba(255,255,255,0.08); }
.plane-swatch { width: 38px; height: 18px; border-radius: 9px 4px 4px 9px; border: 2px solid rgba(0,0,0,0.4); flex: none; }
.plane-info { flex: 1; font-size: 0.85rem; }
.plane-info b { font-size: 1rem; }
.plane-info small { display: block; opacity: 0.75; }
.plane-row button { margin: 0; padding: 5px 12px; font-size: 0.85rem; }
.plane-row button:disabled { opacity: 0.45; cursor: not-allowed; }
.plane-row.selected { background: rgba(139, 92, 246, 0.2); border-radius: 8px; }
`;
        shadow.appendChild(st);
    }

    // Owned planes and the one you fly live with the hangar upgrades (levels "plane:<id>", "selected").
    function ownedPlane(id: PlaneId): boolean {
        return id === "falcon" || levelOf(loadProgress(GAME_ID), `plane:${id}`) > 0;
    }
    function selectedPlane(): PlaneDef {
        const i = levelOf(loadProgress(GAME_ID), "selected");
        const def = PLANES[i] ?? PLANES[0];
        return ownedPlane(def.id) ? def : PLANES[0];
    }
    function renderPlanes(): void {
        const prog = loadProgress(GAME_ID);
        planeWalletEl.innerHTML = coinHtml(prog.coins);
        const sel = selectedPlane().id;
        planeListEl.innerHTML = PLANES.map((d, i) => {
            const owned = ownedPlane(d.id);
            const stats = [d.hp ? `+${d.hp} hull` : "", d.speed ? `${d.speed > 0 ? "+" : ""}${Math.round(d.speed * 100)}% speed` : "", d.turn ? `+${Math.round(d.turn * 100)}% turning` : "", d.damage ? `+${Math.round(d.damage * 100)}% damage` : ""].filter(Boolean).join(" · ");
            const btn = !owned
                ? `<button data-buy="${i}" ${prog.coins < d.cost ? "disabled" : ""}>Buy · ${coinHtml(d.cost)}</button>`
                : sel === d.id ? `<button disabled>Flying</button>` : `<button data-pick="${i}">Fly this</button>`;
            return `<div class="plane-row${sel === d.id ? " selected" : ""}"><span class="plane-swatch" style="background:linear-gradient(90deg, ${d.dark}, ${d.body})"></span>
                <span class="plane-info"><b>${d.name}</b> — ${d.ability}<small>${d.desc} · recharges in ${Math.round(d.cooldown / 60)} s${stats ? ` · ${stats}` : ""}</small></span>${btn}</div>`;
        }).join("");
    }
    planeListEl.addEventListener("click", (e) => {
        const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
        if (!btn || btn.disabled) return;
        const prog = loadProgress(GAME_ID);
        if (btn.dataset.buy) {
            const d = PLANES[Number(btn.dataset.buy)];
            if (prog.coins < d.cost) return;
            prog.coins -= d.cost;
            prog.levels[`plane:${d.id}`] = 1;
            prog.levels.selected = Number(btn.dataset.buy);
            playSuccess();
        } else if (btn.dataset.pick) {
            prog.levels.selected = Number(btn.dataset.pick);
            playPop();
        }
        saveProgress(GAME_ID, prog);
        renderPlanes();
        showWallet();
        game = createGame(difficulty, Math.random, modsFrom(loadProgress(GAME_ID)), selectedPlane());
        render();
    });
    $<HTMLButtonElement>(shadow, "#planeClose").addEventListener("click", () => planeShopEl.classList.add("hidden"));
    $<HTMLButtonElement>(shadow, "#planesBtn").addEventListener("click", () => { shop.close(); renderPlanes(); planeShopEl.classList.remove("hidden"); });
    const shop = createUpgradeShop(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), {
        game: GAME_ID,
        title: "Hangar",
        upgrades: UPGRADES,
        finishWhenMaxed: true,
        onBuy: () => showWallet(),
    });

    // Upgrades are the progression here, so there is one fixed difficulty
    // (records keep their old ":medium" keys).
    const difficulty: Difficulty = "medium";
    let game = createGame(difficulty);
    let playing = false;
    let overTimer = 0;
    let camX = game.player.x; // world x at screen center
    let camU = 0; // unwrapped camera travel, for parallax
    const keys = { left: false, right: false, up: false, fire: false };
    let pointer: { x: number; y: number } | null = null;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;

    const bestKey = (): string => `sky-ace:best-score:${difficulty}`;


    function showBest(): void {
        const best = getHighScore(bestKey());
        highScoreEl.textContent = best === null ? `Best: --` : `Best: ${best}`;
        highScoreEl.classList.remove("is-new-record");
    }

    function showWallet(): void {
        showWalletIn(walletLineEl, GAME_ID);
    }

    function showIntro(): void {
        playing = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
        game = createGame(difficulty, Math.random, modsFrom(loadProgress(GAME_ID)), selectedPlane());
        camX = game.player.x;
        showBest();
        showWallet();
        popupMessageEl.textContent = "Shoot down every wave. Watch your speed: climb too steep and you'll stall.";
        actionBtn.textContent = "Take Off";
        popupEl.classList.remove("hidden");
        scoreLineEl.textContent = "Score: 0";
        render();
    }

    function newGame(): void {
        shop.close();
        planeShopEl.classList.add("hidden");
        game = createGame(difficulty, Math.random, modsFrom(loadProgress(GAME_ID)), selectedPlane());
        camX = game.player.x;
        overTimer = 0;
        playing = true;
        popupEl.classList.add("hidden");
        lastTime = 0;
        accumulator = 0;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(frame);
    }

    function endGame(): void {
        playing = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
        const { best, isNewRecord } = updateHighScore(bestKey(), game.score, "max");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);
        // Bank the coins picked up, plus a bonus for each wave reached.
        const bonus = Math.max(0, game.wave - 1) * 2;
        addCoins(GAME_ID, game.coins + bonus);
        popupMessageEl.textContent = `${game.cause} Score ${game.score} · Wave ${game.wave} · ${game.kills} kills · +${game.coins + bonus} coins`;
        showWallet();
        actionBtn.textContent = "Fly Again";
        popupEl.classList.remove("hidden");
        render();
    }

    /** Screen position of the player's plane. */
    function playerScreen(): { x: number; y: number } {
        return { x: W / 2 + wrapDx(camX, game.player.x), y: game.player.y };
    }

    function step(): void {
        const p = game.player;
        let targetAngle: number | null = null;
        if (pointer) {
            const ps = playerScreen();
            if (Math.hypot(pointer.x - ps.x, pointer.y - ps.y) > 18) targetAngle = Math.atan2(pointer.y - ps.y, pointer.x - ps.x);
        }
        stepGame(game, {
            turn: (keys.right ? 1 : 0) - (keys.left ? 1 : 0),
            targetAngle,
            boost: keys.up,
            fire: keys.fire || pointer !== null,
            ability: abilityPressed,
        });
        abilityPressed = false;
        for (const ev of game.events) {
            if (ev === "boom") playSuccess();
            else if (ev === "hurt") playFail();
            else if (ev === "shoot" && game.t % 3 === 0) playPop();
            else if (ev === "coin") playPop();
            else if (ev === "ability") playSuccess();
        }
        // Camera leads a little in the direction of flight.
        const want = wrapX(p.x + Math.cos(p.a) * 90);
        const d = wrapDx(camX, want) * 0.08;
        camX = wrapX(camX + d);
        camU += d;
        scoreLineEl.textContent = `Score: ${game.score}  ·  Wave ${game.wave}  ·  ${game.coins} coins${game.combo > 1 ? `  ·  Combo ×${game.combo}` : ""}`;
        if (game.over && ++overTimer > 70) endGame();
    }

    function frame(time: number): void {
        if (!playing) return;
        if (pause.paused) {
            lastTime = 0;
            rafId = requestAnimationFrame(frame);
            return;
        }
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

    const sx = (x: number): number => W / 2 + wrapDx(camX, x);

    function render(): void {
        const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
        // Late-afternoon sky: deep blue overhead warming to a hazy gold horizon.
        sky.addColorStop(0, "#1c2b5e");
        sky.addColorStop(0.45, "#4f62a8");
        sky.addColorStop(0.78, "#d99a8a");
        sky.addColorStop(1, "#f6c88f");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);
        // Sun with a wide soft bloom
        const sunX = W * 0.7 - ((camU * 0.02) % W), sunY = 300;
        const bloom = ctx.createRadialGradient(sunX, sunY, 20, sunX, sunY, 260);
        bloom.addColorStop(0, "rgba(255, 236, 180, 0.75)");
        bloom.addColorStop(0.25, "rgba(255, 200, 140, 0.3)");
        bloom.addColorStop(1, "rgba(255, 190, 140, 0)");
        ctx.fillStyle = bloom;
        ctx.fillRect(0, 0, W, H);
        const disc = ctx.createRadialGradient(sunX - 8, sunY - 8, 4, sunX, sunY, 40);
        disc.addColorStop(0, "#fffbea");
        disc.addColorStop(1, "#fde68a");
        ctx.fillStyle = disc;
        ctx.beginPath();
        ctx.arc(sunX, sunY, 38, 0, Math.PI * 2);
        ctx.fill();
        // Far mountains, near hills (parallax), fading into the haze
        drawRidge(0.15, 330, 60, "#6c5f9a", 0.004);
        drawRidge(0.35, 370, 45, "#3d3a6e", 0.009);
        // Clouds: puffy, lit gold on the sun side and shaded lilac underneath
        for (let i = 0; i < 7; i++) {
            const span = W + 300;
            const x = ((((i * 420 - camU * 0.6) % span) + span) % span) - 150;
            const y = 70 + ((i * 97) % 200);
            const sc = 0.8 + ((i * 37) % 5) * 0.12;
            const puffs = [[0, 0, 26], [24, 6, 20], [-24, 8, 18], [8, -10, 18], [-10, -6, 16], [38, 10, 13]];
            ctx.fillStyle = "rgba(120, 110, 170, 0.35)";
            for (const [ox, oy, r] of puffs) { ctx.beginPath(); ctx.arc(x + ox * sc, y + oy * sc + 5, r * sc, 0, Math.PI * 2); ctx.fill(); }
            for (const [ox, oy, r] of puffs) {
                const cx = x + ox * sc, cy = y + oy * sc, rr = r * sc;
                const g = ctx.createRadialGradient(cx + rr * 0.3, cy - rr * 0.45, rr * 0.1, cx, cy, rr);
                g.addColorStop(0, "rgba(255, 246, 228, 0.95)");
                g.addColorStop(0.7, "rgba(236, 214, 226, 0.75)");
                g.addColorStop(1, "rgba(200, 180, 215, 0)");
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(cx, cy, rr, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        // Ground: fields seen from the air, with a lit edge along the horizon
        ctx.fillStyle = "#2f5a2a";
        ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);
        ctx.fillStyle = texture(ctx, "grass", { scale: 0.45, tint: "#a8cf86", dx: -camU });
        ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);
        for (let i = -1; i < 14; i++) {
            const span = 70 + ((i * 29) % 40);
            const x = i * 70 - (((camU % 70) + 70) % 70);
            ctx.fillStyle = ["rgba(214, 190, 96, 0.35)", "rgba(40, 80, 30, 0.3)", "rgba(150, 170, 70, 0.3)"][(((i + Math.floor(camU / 70)) % 3) + 3) % 3];
            ctx.fillRect(x, GROUND_Y + 5, span, H - GROUND_Y - 5);
        }
        const gl = ctx.createLinearGradient(0, GROUND_Y, 0, GROUND_Y + 14);
        gl.addColorStop(0, "rgba(255, 214, 150, 0.45)");
        gl.addColorStop(1, "rgba(255, 214, 150, 0)");
        ctx.fillStyle = gl;
        ctx.fillRect(0, GROUND_Y, W, 14);
        ctx.fillStyle = "rgba(20, 50, 20, 0.6)";
        ctx.fillRect(0, GROUND_Y, W, 2);
        // Ceiling haze
        const haze = ctx.createLinearGradient(0, 0, 0, CEILING + 20);
        haze.addColorStop(0, "rgba(10, 8, 23, 0.6)");
        haze.addColorStop(1, "rgba(10, 8, 23, 0)");
        ctx.fillStyle = haze;
        ctx.fillRect(0, 0, W, CEILING + 20);

        for (const q of game.particles) {
            ctx.globalAlpha = Math.max(0, 1 - q.life / q.max);
            ctx.fillStyle = q.color;
            ctx.beginPath();
            ctx.arc(sx(q.x), q.y, q.size * (1 + q.life / q.max), 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = 1;

        for (const c of game.pickups) {
            const x = sx(c.x);
            if (x < -10 || x > W + 10) continue;
            const squash = Math.abs(Math.cos(game.t * 0.12 + c.x));
            ctx.globalAlpha = c.life < 90 && Math.floor(c.life / 6) % 2 === 0 ? 0.4 : 1;
            ctx.fillStyle = "#facc15";
            ctx.strokeStyle = "#a16207";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.ellipse(x, c.y, 6 * Math.max(0.25, squash), 6, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.globalAlpha = 1;
        }

        for (const b of game.bullets) {
            ctx.strokeStyle = b.enemy ? "#fca5a5" : "#fde68a";
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            const x = sx(b.x);
            ctx.moveTo(x, b.y);
            ctx.lineTo(x - b.vx * 0.6, b.y - b.vy * 0.6);
            ctx.stroke();
        }

        for (const e of game.enemies) {
            const x = sx(e.x);
            if (x < -60 || x > W + 60) continue;
            drawPlane(x, e.y, e.a, e.kind, e.flash > 0);
            if (e.stun > 0) {
                ctx.strokeStyle = `rgba(147, 197, 253, ${0.5 + 0.3 * Math.sin(game.t * 0.5)})`;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(x, e.y, ENEMY_STATS[e.kind as Exclude<Kind, "player">].r + 6, 0, Math.PI * 2);
                ctx.stroke();
            }
            if (e.kind === "ace" || e.kind === "gunship") {
                // Health bar over the big ones
                const fr = Math.max(0, e.hp) / e.maxHp;
                ctx.fillStyle = "rgba(10, 8, 23, 0.7)";
                ctx.fillRect(x - 22, e.y - 34, 44, 5);
                ctx.fillStyle = e.kind === "ace" ? "#facc15" : CANVAS_COLORS.danger;
                ctx.fillRect(x - 22, e.y - 34, 44 * fr, 5);
            }
        }
        for (const mi of game.missiles) {
            const x = sx(mi.x);
            ctx.save();
            ctx.translate(x, mi.y);
            ctx.rotate(mi.a);
            ctx.fillStyle = "#e2e8f0";
            ctx.fillRect(-6, -1.5, 10, 3);
            ctx.fillStyle = "#ef4444";
            ctx.beginPath();
            ctx.moveTo(4, -1.5);
            ctx.lineTo(8, 0);
            ctx.lineTo(4, 1.5);
            ctx.fill();
            ctx.restore();
        }
        const p = game.player;
        if (!game.over) {
            if (game.cloakT > 0) ctx.globalAlpha = 0.35 + 0.1 * Math.sin(game.t * 0.4);
            drawPlane(sx(p.x), p.y, p.a, "player", p.flash > 0);
            ctx.globalAlpha = 1;
            if (game.shieldT > 0) {
                const g2 = ctx.createRadialGradient(sx(p.x), p.y, 10, sx(p.x), p.y, 30);
                g2.addColorStop(0, "rgba(56, 189, 248, 0)");
                g2.addColorStop(1, `rgba(56, 189, 248, ${game.shieldT < 60 && Math.floor(game.t / 5) % 2 ? 0.15 : 0.45})`);
                ctx.fillStyle = g2;
                ctx.beginPath();
                ctx.arc(sx(p.x), p.y, 30, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        if (game.empRing) {
            const r = game.empRing.t * 8;
            ctx.strokeStyle = `rgba(147, 197, 253, ${1 - game.empRing.t / 40})`;
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.arc(sx(game.empRing.x), game.empRing.y, r, 0, Math.PI * 2);
            ctx.stroke();
        }

        // Off-screen enemy markers
        for (const e of game.enemies) {
            const x = sx(e.x);
            if (x >= 0 && x <= W) continue;
            const left = x < 0;
            const ex = left ? 10 : W - 10;
            ctx.fillStyle = ENEMY_STATS[e.kind as Exclude<Kind, "player">].color;
            ctx.beginPath();
            ctx.moveTo(ex + (left ? -4 : 4), e.y);
            ctx.lineTo(ex + (left ? 8 : -8), e.y - 7);
            ctx.lineTo(ex + (left ? 8 : -8), e.y + 7);
            ctx.closePath();
            ctx.fill();
        }

        drawHud();
    }

    function drawRidge(parallax: number, base: number, amp: number, color: string, freq: number): void {
        const g = ctx.createLinearGradient(0, base - amp * 1.3, 0, GROUND_Y);
        g.addColorStop(0, shadeColor(color, 12));
        g.addColorStop(0.55, color);
        g.addColorStop(1, "rgba(230, 170, 140, 0.9)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, GROUND_Y);
        for (let x = 0; x <= W; x += 10) {
            const wx = x + camU * parallax;
            ctx.lineTo(x, base - Math.abs(Math.sin(wx * freq)) * amp - Math.sin(wx * freq * 2.7 + 1) * amp * 0.3);
        }
        ctx.lineTo(W, GROUND_Y);
        ctx.fill();
    }

    // Planes, drawn facing +x and flipped so they're never upside down.
    function drawPlane(x: number, y: number, a: number, kind: Kind, flash: boolean): void {
        const pd = game.plane;
        const est = kind === "player" ? null : ENEMY_STATS[kind];
        const body = flash ? "#ffffff" : kind === "player" ? pd.body : est!.color;
        const dark = kind === "player" ? pd.dark : est!.dark;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        if (Math.cos(a) < 0) ctx.scale(1, -1);
        ctx.lineJoin = "round";
        ctx.strokeStyle = CANVAS_COLORS.outline;
        ctx.lineWidth = 1.5;
        if (kind === "drone") {
            // Small delta-wing drone with a glowing eye
            ctx.fillStyle = body;
            ctx.beginPath();
            ctx.moveTo(10, 0);
            ctx.lineTo(-8, -8);
            ctx.lineTo(-4, 0);
            ctx.lineTo(-8, 8);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = game.t % 10 < 5 ? "#fef08a" : "#ef4444";
            ctx.beginPath();
            ctx.arc(3, 0, 2, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            return;
        }
        if (kind === "interceptor") {
            // Swept-wing jet with an engine glow
            ctx.fillStyle = "rgba(251, 146, 60, 0.8)";
            ctx.beginPath();
            ctx.ellipse(-19, 0, 5 + Math.random() * 2, 2, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = dark;
            ctx.beginPath();
            ctx.moveTo(2, 0);
            ctx.lineTo(-10, 10);
            ctx.lineTo(-6, 0);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = body;
            ctx.beginPath();
            ctx.moveTo(18, 0);
            ctx.quadraticCurveTo(4, -5, -16, -3);
            ctx.lineTo(-16, 3);
            ctx.quadraticCurveTo(4, 5, 18, 0);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = dark;
            ctx.beginPath();
            ctx.moveTo(-10, -3);
            ctx.lineTo(-17, -10);
            ctx.lineTo(-15, -3);
            ctx.fill();
            ctx.fillStyle = "#e0f2fe";
            ctx.beginPath();
            ctx.ellipse(6, -2.5, 4, 2, 0, Math.PI, 0);
            ctx.fill();
            ctx.restore();
            return;
        }
        const s = kind === "bomber" ? 1.7 : kind === "gunship" ? 2 : kind === "ace" ? 1.1 : 1;
        ctx.scale(s, s);
        ctx.lineWidth = 1.5 / s;
        // Tail fin + stabilizer
        ctx.fillStyle = dark;
        ctx.beginPath();
        ctx.moveTo(-14, -3);
        ctx.lineTo(-22, -12);
        ctx.lineTo(-19, -3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillRect(-23, -1, 9, 2.5);
        // Fuselage: lit along the top, shaded underneath
        const fg = ctx.createLinearGradient(0, -6, 0, 6);
        fg.addColorStop(0, flash ? body : shadeColor(body, 35));
        fg.addColorStop(0.45, body);
        fg.addColorStop(1, flash ? body : shadeColor(body, -35));
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(-21, -2);
        ctx.quadraticCurveTo(-4, -6, 14, -4.5);
        ctx.lineTo(16, 4.5);
        ctx.quadraticCurveTo(-4, 6, -21, 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Panel lines
        ctx.strokeStyle = "rgba(0, 0, 0, 0.22)";
        ctx.lineWidth = 0.8 / s;
        ctx.beginPath();
        ctx.moveTo(-14, -3.5); ctx.lineTo(-14, 3.5);
        ctx.moveTo(8, -4.5); ctx.lineTo(8, 4.5);
        ctx.stroke();
        ctx.strokeStyle = CANVAS_COLORS.outline;
        ctx.lineWidth = 1.5 / s;
        // Stripe(s)
        ctx.fillStyle = kind === "player" ? pd.stripe : kind === "ace" ? "#facc15" : "#fde68a";
        ctx.fillRect(-10, -4, 3, 8.5);
        if (kind === "ace") {
            ctx.fillRect(-4, -4.5, 2, 9);
            ctx.fillStyle = "#1f2937";
            ctx.beginPath();
            ctx.arc(-17, -6, 2, 0, Math.PI * 2);
            ctx.fill();
        }
        if (kind === "gunship") {
            // Gun turrets on the back
            ctx.fillStyle = "#1a2e05";
            for (const gx of [-8, 4]) {
                ctx.beginPath();
                ctx.arc(gx, -5, 2.5, Math.PI, 0);
                ctx.fill();
                ctx.fillRect(gx, -7, 5, 1.2);
            }
        }
        // Canopy: glass with a sky reflection and a glint
        const cg = ctx.createLinearGradient(0, -8, 0, -4);
        cg.addColorStop(0, "#e0f2fe");
        cg.addColorStop(1, "#3b6ea8");
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.ellipse(2, -4.5, 5, 3.2, 0, Math.PI, 0);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
        ctx.fillRect(0, -7, 2.5, 1);
        // Wing
        ctx.fillStyle = dark;
        ctx.beginPath();
        ctx.roundRect(-6, 0.5, 15, 3.5, 1.5);
        ctx.fill();
        ctx.stroke();
        // Nose + spinning propeller(s)
        ctx.fillStyle = "#1f2937";
        ctx.beginPath();
        ctx.arc(16, 0, 3.6, 0, Math.PI * 2);
        ctx.fill();
        const blade = 11 * Math.abs(Math.sin(game.t * 0.9 + x));
        ctx.strokeStyle = "rgba(226, 232, 240, 0.75)";
        ctx.lineWidth = 2 / s;
        ctx.beginPath();
        ctx.moveTo(19, -blade);
        ctx.lineTo(19, blade);
        ctx.stroke();
        ctx.restore();
    }

    function drawHud(): void {
        const p = game.player;
        // Health
        ctx.fillStyle = "rgba(10, 8, 23, 0.6)";
        ctx.fillRect(12, 12, 164, 16);
        const hp = Math.max(0, p.hp) / p.maxHp;
        ctx.fillStyle = hp > 0.5 ? CANVAS_COLORS.success : hp > 0.25 ? CANVAS_COLORS.warning : CANVAS_COLORS.danger;
        ctx.fillRect(14, 14, 160 * hp, 12);
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(11, 700);
        ctx.fillText("HULL", 18, 24);
        // Speed
        ctx.fillStyle = "rgba(10, 8, 23, 0.6)";
        ctx.fillRect(12, 32, 164, 8);
        ctx.fillStyle = p.speed < STALL_SPEED + 0.8 ? CANVAS_COLORS.danger : CANVAS_COLORS.cyan;
        ctx.fillRect(14, 34, 160 * Math.min(1, p.speed / 9.5), 4);
        if (p.stalled && !game.over && Math.floor(game.t / 10) % 2 === 0) {
            ctx.fillStyle = CANVAS_COLORS.danger;
            ctx.font = canvasFont(22, 700);
            ctx.textAlign = "center";
            ctx.fillText("STALL! Dive to recover", W / 2, 70);
            ctx.textAlign = "left";
        }
        // Ability meter
        const pl = game.plane;
        const ready = game.abilityCd === 0;
        ctx.fillStyle = "rgba(10, 8, 23, 0.6)";
        ctx.fillRect(12, 44, 164, 16);
        ctx.fillStyle = ready ? pl.body : "rgba(148, 163, 184, 0.6)";
        ctx.fillRect(14, 46, 160 * (1 - game.abilityCd / pl.cooldown), 12);
        ctx.fillStyle = ready ? "#0a0817" : CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(10, 800);
        ctx.fillText(ready ? `E: ${pl.ability.toUpperCase()} READY` : pl.ability.toUpperCase(), 18, 56);
        if (game.combo > 1) {
            ctx.fillStyle = CANVAS_COLORS.warning;
            ctx.font = canvasFont(18, 700);
            ctx.textAlign = "right";
            ctx.fillText(`Combo ×${game.combo}`, W - 14, 64);
            ctx.textAlign = "left";
        }
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(12, 700);
        ctx.textAlign = "right";
        ctx.fillText(`Enemies: ${game.enemies.length}`, W - 14, game.combo > 1 ? 82 : 64);
        ctx.textAlign = "left";
        if (game.banner) {
            ctx.globalAlpha = Math.min(1, (100 - game.banner.t) / 25);
            ctx.fillStyle = CANVAS_COLORS.textPrimary;
            ctx.font = canvasFont(34, 700);
            ctx.textAlign = "center";
            ctx.fillText(game.banner.text, W / 2, H / 2 - 40);
            ctx.textAlign = "left";
            ctx.globalAlpha = 1;
        }
    }

    // --- Input --------------------------------------------------------------

    function toLogical(event: PointerEvent): { x: number; y: number } {
        const rect = canvas.getBoundingClientRect();
        return { x: ((event.clientX - rect.left) / rect.width) * W, y: ((event.clientY - rect.top) / rect.height) * H };
    }

    canvas.addEventListener("pointerdown", (e) => {
        if (!playing) return;
        canvas.setPointerCapture(e.pointerId);
        pointer = toLogical(e);
    });
    canvas.addEventListener("pointermove", (e) => { if (pointer) pointer = toLogical(e); });
    canvas.addEventListener("pointerup", () => { pointer = null; });
    canvas.addEventListener("pointercancel", () => { pointer = null; });

    function onKey(event: KeyboardEvent, down: boolean): void {
        if (event.code === "ArrowLeft" || event.code === "KeyA") keys.left = down;
        else if (event.code === "ArrowRight" || event.code === "KeyD") keys.right = down;
        else if (event.code === "ArrowUp" || event.code === "KeyW") keys.up = down;
        else if (event.code === "Space") keys.fire = down;
        else if (event.code === "KeyE" || event.code === "ShiftLeft" || event.code === "ShiftRight") {
            if (down && !event.repeat) abilityPressed = true;
        } else return;
        if (playing) event.preventDefault();
    }
    const onKeyDown = (e: KeyboardEvent): void => onKey(e, true);
    const onKeyUp = (e: KeyboardEvent): void => onKey(e, false);
    const onBlur = (): void => { keys.left = keys.right = keys.up = keys.fire = false; pointer = null; };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    actionBtn.addEventListener("click", newGame);
    hangarBtn.addEventListener("click", () => shop.open());
    showIntro();

    // Survive a reload: the same dogfight (planes, wave, hull, coins picked up), paused.
    type Saved = Omit<Game, "rand">;
    const saved = loadGame<Saved>("sky-ace");
    if (saved && saved.player && Array.isArray(saved.enemies) && !saved.over) {
        newGame();
        game = { ...saved, rand: Math.random, plane: PLANES.find((p) => p.id === saved.plane?.id) ?? selectedPlane(), particles: [], events: [] };
        camX = game.player.x;
        pause.pause();
    }
    const keeper = autoSave<Saved>("sky-ace", () => {
        if (!playing || game.over) return null;
        const { rand: _rand, ...rest } = game;
        return { ...rest, particles: [], events: [] };
    });

    return () => {
        keeper.stop();
        pause.destroy();
        pad.destroy();
        playing = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
