import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { createUpgradeShop, loadProgress, levelOf, addCoins, showWalletIn, type UpgradeDef } from "../../shared/upgrades";
import { createTouchPad } from "../../shared/touch-pad";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";
import { texture } from "../../shared/realism";
import { markComplete } from "../../src/completion";
import { HEROES, heroStats, updateHeroStats, type HeroDef, type HeroId, type WeaponId } from "./heroes";

// Survive the night: a lantern-bearer in an endless dark field. You only
// move; your weapons fire on their own. Monsters pour in from every side,
// more and tougher each minute. Collect their crystals to level up and pick
// one of three upgrades (new weapons or boosts). Elites drop chests, a boss
// arrives at 3:20, and the Hollow King at 6:40; beat it to see the dawn.
// Gold you pick up buys permanent upgrades between runs, and there are six
// heroes to earn (heroes.ts), each with their own starting weapon.

// Flexible view: reshaped to fit the screen (see FlexShape).
let CANVAS_W = 800;
let CANVAS_H = 500;
// The whole night runs at 1.5x: 90 simulation steps per second. Spawn and
// difficulty pacing count in "game" units of 60 steps; the on-screen clock
// shows real time (90 steps a second), so the night ends at 6:40.
const STEP_MS = 1000 / 90;
const STEPS_PER_SECOND = 90;
const RUN_FRAMES = 60 * 60 * 10; // 10 minutes
const BOSS1_AT = 60 * 60 * 5;
const MAX_ENEMIES = 260;
const GAME_ID = "last-light";
const BEST_KEY = "last-light:best-seconds";

type PassiveId = "boots" | "heart" | "magnet" | "haste" | "might" | "area";

interface WeaponDef { id: WeaponId; name: string; icon: string; desc: (l: number) => string }
interface PassiveDef { id: PassiveId; name: string; icon: string; desc: (l: number) => string }

const WEAPONS: WeaponDef[] = [
    { id: "bolt", name: "Arc Bolt", icon: "✦", desc: (l) => `${1 + Math.floor(l / 2)} bolt(s) at the nearest foe${l >= 3 ? ", piercing" : ""}` },
    { id: "orbit", name: "Orbit Blades", icon: "◈", desc: (l) => `${1 + l} blades circle you` },
    { id: "nova", name: "Nova Pulse", icon: "◎", desc: (l) => `A blast around you every ${(2.5 - l * 0.25).toFixed(1)}s` },
    { id: "chain", name: "Chain Spark", icon: "ϟ", desc: (l) => `Lightning jumps between ${2 + l} foes` },
    { id: "frost", name: "Frost Shards", icon: "❄", desc: (l) => `${2 + l} shards fanned at the nearest foe; they slow` },
    { id: "star", name: "Falling Stars", icon: "☄", desc: (l) => `${1 + Math.floor(l / 2)} star(s) crash down on nearby foes` },
    { id: "glaive", name: "Moon Glaive", icon: "☾", desc: (l) => `${l >= 4 ? "Two blades fly" : "A blade flies"} out, cutting through all, and back` },
    { id: "wisp", name: "Spirit Wisps", icon: "❂", desc: (l) => `${1 + Math.floor((l + 1) / 2)} wisp(s) chase foes down` },
    { id: "rune", name: "Rune Traps", icon: "✧", desc: (l) => `Leave traps that blow up under foes, every ${((100 - l * 10) / 60).toFixed(1)}s` },
    { id: "fire", name: "Ember Trail", icon: "♨", desc: (l) => `You leave burning ground (${(1.2 + l * 0.4).toFixed(1)}s)` },
];
const PASSIVES: PassiveDef[] = [
    { id: "boots", name: "Swift Boots", icon: "»", desc: (l) => `Move speed +${l * 10}%` },
    { id: "heart", name: "Hearty", icon: "♥", desc: (l) => `Max health +${l * 20}, regen` },
    { id: "magnet", name: "Lodestone", icon: "⊕", desc: (l) => `Pickup range +${l * 30}%` },
    { id: "haste", name: "Haste", icon: "⧗", desc: (l) => `Weapons fire ${l * 8}% faster` },
    { id: "might", name: "Might", icon: "✊", desc: (l) => `Damage +${l * 12}%` },
    { id: "area", name: "Reach", icon: "◌", desc: (l) => `Weapon size +${l * 12}%` },
];
const MAX_LEVEL = 5;
const MAX_WEAPONS = 5;

export const META: UpgradeDef[] = [
    { id: "vitality", name: "Vitality", maxLevel: 10, baseCost: 20, growth: 1.45, describe: (l) => `Start with ${100 + l * 15} health` },
    { id: "power", name: "Power", maxLevel: 10, baseCost: 25, growth: 1.45, describe: (l) => `Damage +${l * 8}%` },
    { id: "swift", name: "Swiftness", maxLevel: 6, baseCost: 25, growth: 1.5, describe: (l) => `Move speed +${l * 6}%` },
    { id: "pull", name: "Attraction", maxLevel: 6, baseCost: 15, growth: 1.5, describe: (l) => `Pickup range +${l * 25}%` },
    { id: "greed", name: "Greed", maxLevel: 6, baseCost: 30, growth: 1.6, describe: (l) => `Gold +${l * 20}%` },
    { id: "revive", name: "Second Wind", maxLevel: 3, baseCost: 150, growth: 2.2, describe: (l) => (l ? `Revive ${l === 1 ? "once" : `${l} times`} per run` : "No revive") },
];

// Wraiths (from 2:40 on the clock) blink toward you; Colossi (from 4:20) shake the ground.
type EnemyKind = "husk" | "bat" | "brute" | "spitter" | "wraith" | "colossus" | "elite" | "boss";
interface Enemy {
    kind: EnemyKind;
    x: number;
    y: number;
    hp: number;
    maxHp: number;
    speed: number;
    r: number;
    dmg: number;
    xp: number;
    slow: number;
    hitCd: number; // contact damage cooldown
    flash: number;
    t: number;
    shotCd: number;
    orbitHit: number; // blades can't hit the same foe every frame
    burn: number;
}
interface Shot { x: number; y: number; vx: number; vy: number; life: number; dmg: number; pierce: number; r: number; kind: "bolt" | "frost" | "spit" | "wisp"; hit: Set<Enemy> | null }
interface Gem { x: number; y: number; value: number; kind: "xp" | "gold" | "chest" | "heal"; pulled: boolean }
interface Ember { x: number; y: number; life: number; max: number }
interface Star { x: number; y: number; t: number; r: number; dmg: number }
interface Glaive { x: number; y: number; vx: number; vy: number; t: number; dmg: number; r: number; hit: Set<Enemy> }
interface Rune { x: number; y: number; life: number; r: number; dmg: number }
const STAR_FALL = 26; // steps from the warning to the crash
const GLAIVE_OUT = 42; // steps flying out before it turns back
const MAX_RUNES = 14;
interface FloatText { x: number; y: number; text: string; t: number; color: string }
interface Fx { x: number; y: number; r: number; t: number; max: number; color: string; kind: "ring" | "zap"; pts?: { x: number; y: number }[] }

const TEMPLATE = `
<div class="page-shell">
    <h1>Night Survivors</h1>
    <p id="hint">Move with WASD / arrows (or the joystick) · your weapons fire on their own · survive until dawn (6:40)</p>
    <p id="statusLine">Survive the night</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="levelup hidden" id="levelup">
            <p class="lu-title">Level up! Choose one:</p>
            <div class="lu-choices" id="luChoices"></div>
        </div>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">The dark is coming. Keep your lantern lit until dawn.</p>
                <div id="heroRow" class="hero-row" role="group" aria-label="Choose your hero"></div>
                <p id="heroInfo" class="hero-info"></p>
                <p id="highScore" class="high-score">Best: --</p>
                <p id="walletLine" class="wallet-line"></p>
                <div class="popup-buttons">
                    <button id="actionBtn" class="btn-danger">Begin</button>
                    <button id="shopBtn">🕯️ Upgrades</button>
                </div>
            </div>
        </div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render(), { min: 0.55, max: 2.1, keep: "area", onShape: (w, h) => { CANVAS_W = w; CANVAS_H = h; } });
    const wrap = $<HTMLDivElement>(shadow, ".canvas-wrap");
    const statusEl = $<HTMLParagraphElement>(shadow, "#statusLine");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const walletLineEl = $<HTMLParagraphElement>(shadow, "#walletLine");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const levelupEl = $<HTMLDivElement>(shadow, "#levelup");
    const luChoicesEl = $<HTMLDivElement>(shadow, "#luChoices");
    const shop = createUpgradeShop(shadow, wrap, { game: GAME_ID, title: "Lantern Upgrades", upgrades: META, onBuy: () => showWalletIn(walletLineEl, GAME_ID) });
    const pause = createPause(shadow, wrap, { isActive: () => running && !choosing });

    const heroRowEl = $<HTMLDivElement>(shadow, "#heroRow");
    const heroInfoEl = $<HTMLParagraphElement>(shadow, "#heroInfo");

    // Run state
    let who: HeroDef = HEROES[0];
    let openAtStart = new Set<HeroId>(); // heroes earned before this night
    let running = false;
    let choosing = false;
    let frame = 0;
    let hero = { x: 0, y: 0, hp: 100, maxHp: 100, speed: 2.3, inv: 0, facing: { x: 1, y: 0 }, revives: 0 };
    let level = 1;
    let xp = 0;
    let xpNext = 5;
    let kills = 0;
    let gold = 0;
    let weapons = new Map<WeaponId, number>();
    let passives = new Map<PassiveId, number>();
    let cds = new Map<WeaponId, number>();
    let enemies: Enemy[] = [];
    let shots: Shot[] = [];
    let gems: Gem[] = [];
    let embers: Ember[] = [];
    let stars: Star[] = [];
    let glaives: Glaive[] = [];
    let runes: Rune[] = [];
    let floats: FloatText[] = [];
    let fx: Fx[] = [];
    let spawnAcc = 0;
    let boss1 = false;
    let boss2 = false;
    let won = false;
    let meta = { dmg: 1, speed: 1, pull: 1, greed: 1, hp: 100 };
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    const keys = { up: false, down: false, left: false, right: false };
    let stick = { x: 0, y: 0 };
    let pendingLevelUps = 0;
    // "?demo" in the address: the hero wanders on its own and takes the first upgrade.
    const demo = typeof location !== "undefined" && location.search.includes("demo");
    if (demo) (window as unknown as { __ll: () => unknown }).__ll = () => ({ frame, level, kills, hp: hero.hp, enemies: enemies.length, running, who: who.id, weapons: [...weapons], stars: stars.length, glaives: glaives.length, runes: runes.length, wisps: shots.filter((s) => s.kind === "wisp").length });

    const pLvl = (id: PassiveId): number => passives.get(id) ?? 0;
    const dmgMul = (): number => meta.dmg * who.damage * (1 + pLvl("might") * 0.12);
    const cdMul = (): number => (1 - pLvl("haste") * 0.08) * who.cooldown;
    const areaMul = (): number => (1 + pLvl("area") * 0.12) * who.area;
    const pickupR = (): number => 60 * meta.pull * who.pull * (1 + pLvl("magnet") * 0.3);
    const minutes = (): number => frame / 3600;

    function showBest(): void {
        const best = getHighScore(BEST_KEY);
        highScoreEl.textContent = best === null ? "Best: --" : best >= 600 ? "Best: survived until dawn!" : `Best: ${fmtTime(best * 60)}`; // best is in game seconds; ×60 = steps
        highScoreEl.classList.remove("is-new-record");
        showWalletIn(walletLineEl, GAME_ID);
    }

    /** The hero picker: who's earned, who's picked, and what the rest take. */
    function showHeroes(look?: HeroId): void {
        const stats = heroStats();
        const picked = HEROES.find((h) => h.id === stats.pick && h.open(stats)) ?? HEROES[0];
        const shown = HEROES.find((h) => h.id === look) ?? picked;
        heroRowEl.replaceChildren(...HEROES.map((h) => {
            const open = h.open(stats);
            const b = document.createElement("button");
            b.type = "button";
            b.className = `hero-btn${h === picked ? " active" : ""}${open ? "" : " locked"}`;
            b.textContent = h.icon;
            b.title = h.name;
            b.setAttribute("aria-label", open ? h.name : `${h.name}, locked: ${h.goal}`);
            b.setAttribute("aria-pressed", String(h === picked));
            b.addEventListener("click", () => {
                if (open) updateHeroStats((s) => { s.pick = h.id; });
                showHeroes(h.id);
                heroRowEl.querySelectorAll("button")[HEROES.indexOf(h)]?.focus();
            });
            return b;
        }));
        const won = stats.wins[shown.id];
        heroInfoEl.textContent = shown.open(stats)
            ? `${shown.name}: ${shown.about}${won ? ` 🌅 ${won}` : ""}`
            : `🔒 ${shown.name}: ${shown.goal}${/monsters/.test(shown.goal) ? ` (${stats.kills.toLocaleString()} so far)` : ""}`;
    }

    /** Simulation steps → real clock time (m:ss). */
    function fmtTime(f: number): string {
        const s = Math.floor(f / STEPS_PER_SECOND);
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    }

    // --- Run lifecycle ------------------------------------------------------

    function newRun(): void {
        shop.close();
        const stats = heroStats();
        who = HEROES.find((h) => h.id === stats.pick && h.open(stats)) ?? HEROES[0];
        openAtStart = new Set(HEROES.filter((h) => h.open(stats)).map((h) => h.id));
        const p = loadProgress(GAME_ID);
        meta = {
            dmg: 1 + levelOf(p, "power") * 0.08,
            speed: 1 + levelOf(p, "swift") * 0.06,
            pull: 1 + levelOf(p, "pull") * 0.25,
            greed: 1 + levelOf(p, "greed") * 0.2,
            hp: 100 + levelOf(p, "vitality") * 15 + who.hp,
        };
        hero = { x: 0, y: 0, hp: meta.hp, maxHp: meta.hp, speed: 2.3, inv: 0, facing: { x: 1, y: 0 }, revives: levelOf(p, "revive") };
        level = 1;
        xp = 0;
        xpNext = 5;
        kills = 0;
        gold = 0;
        weapons = new Map([[who.weapon, 1]]);
        passives = new Map();
        cds = new Map();
        enemies = [];
        shots = [];
        gems = [];
        embers = [];
        stars = [];
        glaives = [];
        runes = [];
        floats = [];
        fx = [];
        frame = 0;
        spawnAcc = 0;
        boss1 = boss2 = won = false;
        pendingLevelUps = 0;
        choosing = false;
        levelupEl.classList.add("hidden");
        popupEl.classList.add("hidden");
        running = true;
        lastTime = 0;
        accumulator = 0;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(loop);
    }

    function endRun(victory: boolean): void {
        running = false;
        const secs = Math.floor(frame / 60);
        const earned = Math.round((gold + Math.floor(secs / 60) * 5 + (victory ? 60 : 0)) * meta.greed);
        addCoins(GAME_ID, earned);
        const { isNewRecord } = updateHighScore(BEST_KEY, Math.min(600, secs), "max");
        const stats = updateHeroStats((s) => { s.kills += kills; });
        const newHeroes = HEROES.filter((h) => h.open(stats) && !openAtStart.has(h.id));
        showBest();
        showHeroes();
        highScoreEl.classList.toggle("is-new-record", isNewRecord);
        popupMessageEl.textContent = victory
            ? `Dawn breaks! You survived the night. Level ${level} · ${kills} defeated · +${earned} gold`
            : `Your light went out at ${fmtTime(frame)}. Level ${level} · ${kills} defeated · +${earned} gold`;
        if (newHeroes.length) popupMessageEl.textContent += ` New hero${newHeroes.length > 1 ? "es" : ""}: ${newHeroes.map((h) => `${h.icon} ${h.name}`).join(", ")}!`;
        actionBtn.textContent = "Try Again";
        popupEl.classList.remove("hidden");
        if (victory) playSuccess();
        else playFail();
    }

    // --- Spawning -------------------------------------------------------------

    function spawnEnemy(kind: EnemyKind): void {
        if (enemies.length >= MAX_ENEMIES && kind !== "boss" && kind !== "elite" && kind !== "colossus") return;
        const ang = Math.random() * Math.PI * 2;
        const dist = Math.hypot(CANVAS_W, CANVAS_H) / 2 + 40;
        const m = minutes();
        const scale = 1 + m * 0.32;
        const base: Record<EnemyKind, [number, number, number, number, number]> = {
            // hp, speed, radius, damage, xp
            husk: [10, 0.95, 11, 5, 1],
            bat: [5, 1.9, 9, 5, 1],
            brute: [55, 0.7, 18, 14, 5],
            spitter: [16, 0.9, 12, 8, 3],
            wraith: [70, 1.5, 13, 12, 8],
            colossus: [650, 0.5, 30, 24, 45],
            elite: [130, 1.0, 22, 18, 25],
            boss: [m < 7 ? 1800 : 5200, 1.05, 40, 26, 200],
        };
        const [hp, sp, r, dmg, xpv] = base[kind];
        const hpScaled = kind === "boss" ? hp : hp * scale;
        enemies.push({
            kind, x: hero.x + Math.cos(ang) * dist, y: hero.y + Math.sin(ang) * dist,
            hp: hpScaled, maxHp: hpScaled, speed: sp * (1 + Math.min(0.35, m * 0.03)), r, dmg: dmg * (1 + m * 0.06), xp: xpv,
            slow: 0, hitCd: 0, flash: 0, t: Math.random() * 100, shotCd: 120, orbitHit: 0, burn: 0,
        });
    }

    function spawnStep(): void {
        const m = minutes();
        // Spawns per second ramp up over the night.
        spawnAcc += (0.8 + m * 0.85 + m * m * 0.05) / 60;
        while (spawnAcc >= 1) {
            spawnAcc--;
            const r = Math.random();
            let kind: EnemyKind = "husk";
            if (m > 0.6 && r < 0.25) kind = "bat";
            if (m > 2 && r > 0.82) kind = "brute";
            if (m > 3 && r > 0.94) kind = "spitter";
            if (m > 4 && Math.random() < 0.05 + (m - 4) * 0.012) kind = "wraith";
            if (m > 6.5 && Math.random() < 0.012 + (m - 6.5) * 0.006) kind = "colossus";
            spawnEnemy(kind);
        }
        // A bat swarm every 90 seconds, an elite every minute.
        if (frame > 0 && frame % (60 * 90) === 0) for (let i = 0; i < 14 + m * 3; i++) spawnEnemy("bat");
        if (frame > 0 && frame % 3600 === 1800) spawnEnemy("elite");
        if (!boss1 && frame >= BOSS1_AT) {
            boss1 = true;
            spawnEnemy("boss");
            floats.push({ x: hero.x, y: hero.y - 60, text: "A boss approaches!", t: 0, color: CANVAS_COLORS.danger });
        }
        if (!boss2 && frame >= RUN_FRAMES) {
            boss2 = true;
            spawnEnemy("boss");
            floats.push({ x: hero.x, y: hero.y - 60, text: "The Hollow King rises!", t: 0, color: CANVAS_COLORS.danger });
        }
    }

    // --- Weapons -----------------------------------------------------------------

    function nearest(x: number, y: number, maxD = 600, exclude?: Set<Enemy>): Enemy | null {
        let best: Enemy | null = null, bd = maxD * maxD;
        for (const e of enemies) {
            if (exclude && exclude.has(e)) continue;
            const d = (e.x - x) ** 2 + (e.y - y) ** 2;
            if (d < bd) { bd = d; best = e; }
        }
        return best;
    }

    function damage(e: Enemy, amount: number, color = "#fef3c7"): void {
        const dmg = amount * dmgMul();
        e.hp -= dmg;
        e.flash = 5;
        if (Math.random() < 0.35 || dmg > 30) floats.push({ x: e.x, y: e.y - e.r, text: String(Math.round(dmg)), t: 0, color });
    }

    function fireWeapons(): void {
        for (const [id, lvl] of weapons) {
            let cd = cds.get(id) ?? 0;
            if (cd > 0) { cds.set(id, cd - 1); continue; }
            if (id === "bolt") {
                const count = 1 + Math.floor(lvl / 2);
                const used = new Set<Enemy>();
                for (let i = 0; i < count; i++) {
                    const t = nearest(hero.x, hero.y, 520, used);
                    if (!t) break;
                    used.add(t);
                    const a = Math.atan2(t.y - hero.y, t.x - hero.x);
                    shots.push({ x: hero.x, y: hero.y, vx: Math.cos(a) * 8, vy: Math.sin(a) * 8, life: 80, dmg: 8 + lvl * 3, pierce: lvl >= 3 ? 1 + (lvl >= 5 ? 1 : 0) : 0, r: 5 * areaMul(), kind: "bolt", hit: new Set() });
                }
                cd = (40 - lvl * 3) * cdMul();
            } else if (id === "nova") {
                const r = (95 + lvl * 18) * areaMul();
                for (const e of enemies) {
                    const d = Math.hypot(e.x - hero.x, e.y - hero.y);
                    if (d < r + e.r) {
                        damage(e, 12 + lvl * 5, "#c4b5fd");
                        const k = 14 / (d || 1);
                        if (e.kind !== "boss") { e.x += (e.x - hero.x) * k; e.y += (e.y - hero.y) * k; }
                    }
                }
                fx.push({ x: hero.x, y: hero.y, r, t: 0, max: 22, color: "#a78bfa", kind: "ring" });
                cd = (150 - lvl * 15) * cdMul();
            } else if (id === "chain") {
                const hit = new Set<Enemy>();
                let from = { x: hero.x, y: hero.y };
                const pts = [from];
                for (let i = 0; i < 2 + lvl; i++) {
                    const t = nearest(from.x, from.y, i === 0 ? 300 : 150 * areaMul(), hit);
                    if (!t) break;
                    hit.add(t);
                    damage(t, 14 + lvl * 4, "#fde047");
                    from = { x: t.x, y: t.y };
                    pts.push(from);
                }
                if (pts.length > 1) fx.push({ x: 0, y: 0, r: 0, t: 0, max: 12, color: "#fde047", kind: "zap", pts });
                cd = (95 - lvl * 8) * cdMul();
            } else if (id === "frost") {
                const n = 2 + lvl;
                // At the nearest foe in reach (it can be your only weapon), or straight ahead.
                const foe = nearest(hero.x, hero.y, 340);
                const base = foe ? Math.atan2(foe.y - hero.y, foe.x - hero.x) : Math.atan2(hero.facing.y, hero.facing.x);
                for (let i = 0; i < n; i++) {
                    const a = base + (i - (n - 1) / 2) * 0.22;
                    shots.push({ x: hero.x, y: hero.y, vx: Math.cos(a) * 6.5, vy: Math.sin(a) * 6.5, life: 55, dmg: 6 + lvl * 2, pierce: 1, r: 6 * areaMul(), kind: "frost", hit: new Set() });
                }
                cd = (70 - lvl * 5) * cdMul();
            } else if (id === "star") {
                const near = enemies.filter((e) => Math.hypot(e.x - hero.x, e.y - hero.y) < 330);
                if (!near.length) continue; // hold it until something's close
                for (let i = 0; i < 1 + Math.floor(lvl / 2); i++) {
                    const e = near[Math.floor(Math.random() * near.length)];
                    stars.push({ x: e.x, y: e.y, t: 0, r: (46 + lvl * 6) * areaMul(), dmg: 14 + lvl * 6 });
                }
                cd = (110 - lvl * 9) * cdMul();
            } else if (id === "glaive") {
                const t = nearest(hero.x, hero.y, 420);
                if (!t) continue;
                const a = Math.atan2(t.y - hero.y, t.x - hero.x);
                for (const turn of lvl >= 4 ? [-0.35, 0.35] : [0]) {
                    glaives.push({ x: hero.x, y: hero.y, vx: Math.cos(a + turn) * 6.5, vy: Math.sin(a + turn) * 6.5, t: 0, dmg: 9 + lvl * 4, r: 13 * areaMul(), hit: new Set() });
                }
                cd = (95 - lvl * 8) * cdMul();
            } else if (id === "wisp") {
                if (!enemies.length) continue;
                const n = 1 + Math.floor((lvl + 1) / 2);
                for (let i = 0; i < n; i++) {
                    const a = frame * 0.05 + (i / n) * Math.PI * 2;
                    shots.push({ x: hero.x, y: hero.y, vx: Math.cos(a) * 3.4, vy: Math.sin(a) * 3.4, life: 220, dmg: 10 + lvl * 3, pierce: 0, r: 6 * areaMul(), kind: "wisp", hit: new Set() });
                }
                cd = (80 - lvl * 6) * cdMul();
            } else if (id === "rune") {
                runes.push({ x: hero.x, y: hero.y, life: 60 * 14, r: (58 + lvl * 8) * areaMul(), dmg: 18 + lvl * 8 });
                if (runes.length > MAX_RUNES) runes.shift();
                cd = (100 - lvl * 10) * cdMul();
            } else if (id === "fire") {
                const moving = keys.up || keys.down || keys.left || keys.right || stick.x !== 0 || stick.y !== 0;
                if (moving) embers.push({ x: hero.x, y: hero.y, life: (1.2 + lvl * 0.4) * 60, max: (1.2 + lvl * 0.4) * 60 });
                cd = 10;
            }
            cds.set(id, cd);
        }
    }

    /** Hurts everything within `r`. */
    function blast(x: number, y: number, r: number, dmg: number, color: string): void {
        for (const e of enemies) if (Math.hypot(e.x - x, e.y - y) < r + e.r * 0.6) damage(e, dmg, color);
        fx.push({ x, y, r, t: 0, max: 20, color, kind: "ring" });
    }

    function stepSpecials(): void {
        for (const s of stars) if (++s.t >= STAR_FALL) blast(s.x, s.y, s.r, s.dmg, "#fdba74");
        stars = stars.filter((s) => s.t < STAR_FALL);
        for (const g of glaives) {
            g.t++;
            if (g.t === GLAIVE_OUT) g.hit.clear(); // the way back cuts again
            if (g.t >= GLAIVE_OUT) {
                const dx = hero.x - g.x, dy = hero.y - g.y, d = Math.hypot(dx, dy) || 1;
                g.vx = (dx / d) * 8;
                g.vy = (dy / d) * 8;
                if (d < 14) g.t = Infinity; // caught
            }
            g.x += g.vx;
            g.y += g.vy;
            for (const e of enemies) {
                if (g.hit.has(e) || Math.hypot(e.x - g.x, e.y - g.y) > e.r + g.r) continue;
                damage(e, g.dmg, "#e2e8f0");
                g.hit.add(e);
            }
        }
        glaives = glaives.filter((g) => g.t < 400);
        for (const r of runes) {
            r.life--;
            if (enemies.some((e) => Math.hypot(e.x - r.x, e.y - r.y) < e.r + 14)) {
                blast(r.x, r.y, r.r, r.dmg, "#d8b4fe");
                r.life = 0;
            }
        }
        runes = runes.filter((r) => r.life > 0);
    }

    function orbitBlades(): { x: number; y: number }[] {
        const lvl = weapons.get("orbit");
        if (!lvl) return [];
        const n = 1 + lvl;
        const r = 64 * areaMul();
        const out = [];
        for (let i = 0; i < n; i++) {
            const a = frame * 0.06 + (i / n) * Math.PI * 2;
            out.push({ x: hero.x + Math.cos(a) * r, y: hero.y + Math.sin(a) * r });
        }
        return out;
    }

    // --- Level ups -----------------------------------------------------------------

    function offerChoices(): void {
        type Choice = { label: string; icon: string; desc: string; apply: () => void };
        const options: Choice[] = [];
        for (const w of WEAPONS) {
            const lvl = weapons.get(w.id) ?? 0;
            if (lvl >= MAX_LEVEL) continue;
            if (lvl === 0 && weapons.size >= MAX_WEAPONS) continue;
            options.push({ label: lvl ? `${w.name} ${lvl + 1}` : `${w.name} (new)`, icon: w.icon, desc: w.desc(lvl + 1), apply: () => weapons.set(w.id, lvl + 1) });
        }
        for (const ps of PASSIVES) {
            const lvl = passives.get(ps.id) ?? 0;
            if (lvl >= MAX_LEVEL) continue;
            options.push({ label: `${ps.name} ${lvl + 1}`, icon: ps.icon, desc: ps.desc(lvl + 1), apply: () => {
                passives.set(ps.id, lvl + 1);
                if (ps.id === "heart") { hero.maxHp += 20; hero.hp += 20; }
            } });
        }
        if (!options.length) options.push({ label: "Fresh Oil", icon: "♥", desc: "Restore 40 health", apply: () => { hero.hp = Math.min(hero.maxHp, hero.hp + 40); } });
        // Three random, different choices.
        for (let i = options.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [options[i], options[j]] = [options[j], options[i]];
        }
        const picks = options.slice(0, 3);
        luChoicesEl.innerHTML = "";
        picks.forEach((c, i) => {
            const b = document.createElement("button");
            b.className = "lu-choice";
            b.innerHTML = `<span class="lu-icon">${c.icon}</span><span class="lu-text"><span class="lu-name">${i + 1}. ${c.label}</span><span class="lu-desc">${c.desc}</span></span>`;
            b.addEventListener("click", () => choose(c.apply));
            luChoicesEl.appendChild(b);
        });
        choosing = true;
        levelupEl.classList.remove("hidden");
        playSuccess();
        if (demo) setTimeout(() => luChoicesEl.querySelector<HTMLButtonElement>(".lu-choice")?.click(), 50);
    }

    function choose(apply: () => void): void {
        apply();
        pendingLevelUps--;
        if (pendingLevelUps > 0) offerChoices();
        else {
            choosing = false;
            levelupEl.classList.add("hidden");
            lastTime = 0;
        }
    }

    function gainXp(v: number): void {
        xp += v;
        while (xp >= xpNext) {
            xp -= xpNext;
            level++;
            xpNext = Math.round(4 + level * 3 + level * level * 0.12);
            pendingLevelUps++;
        }
        if (pendingLevelUps > 0 && !choosing) offerChoices();
    }

    // --- Simulation --------------------------------------------------------------------

    function step(): void {
        frame++;
        if (!won) spawnStep();
        // Hero movement
        let mx = stick.x || (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
        let my = stick.y || (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
        if (demo) {
            mx = Math.cos(frame / 140);
            my = Math.sin(frame / 140);
        }
        const ml = Math.hypot(mx, my);
        if (ml > 0) {
            mx /= Math.max(1, ml);
            my /= Math.max(1, ml);
            hero.facing = { x: mx / Math.max(0.01, Math.hypot(mx, my)), y: my / Math.max(0.01, Math.hypot(mx, my)) };
        }
        const spd = hero.speed * meta.speed * who.speed * (1 + pLvl("boots") * 0.1);
        hero.x += mx * spd;
        hero.y += my * spd;
        if (hero.inv > 0) hero.inv--;
        if (pLvl("heart") > 0 && frame % 60 === 0) hero.hp = Math.min(hero.maxHp, hero.hp + pLvl("heart") * 0.4);

        fireWeapons();
        stepSpecials();
        const blades = orbitBlades();
        const bladeR = 10 * areaMul();
        const bladeDmg = 6 + (weapons.get("orbit") ?? 0) * 3;

        // Enemies
        for (const e of enemies) {
            e.t++;
            if (e.flash > 0) e.flash--;
            if (e.hitCd > 0) e.hitCd--;
            if (e.orbitHit > 0) e.orbitHit--;
            if (e.slow > 0) e.slow--;
            const dx = hero.x - e.x, dy = hero.y - e.y;
            const d = Math.hypot(dx, dy) || 1;
            let sp = e.speed * (e.slow > 0 ? 0.55 : 1);
            if (e.kind === "spitter") {
                // Keep some distance and lob orbs.
                if (d < 210) sp = -sp * 0.7;
                if (--e.shotCd <= 0 && d < 420) {
                    shots.push({ x: e.x, y: e.y, vx: (dx / d) * 3.2, vy: (dy / d) * 3.2, life: 180, dmg: e.dmg, pierce: 0, r: 6, kind: "spit", hit: null });
                    e.shotCd = 160;
                }
            }
            if (e.kind === "bat") {
                const wob = Math.sin(e.t * 0.15) * 1.2;
                e.x += (-dy / d) * wob;
                e.y += (dx / d) * wob;
            }
            if (e.kind === "boss" && e.t % 300 === 0) for (let i = 0; i < 6; i++) spawnEnemy("bat");
            if (e.kind === "wraith" && e.t % 170 === 0 && d > 90) {
                // Blink: vanish and reappear a good way closer.
                fx.push({ x: e.x, y: e.y, r: 18, t: 0, max: 16, color: "#e0e7ff", kind: "ring" });
                const jump = Math.min(110, d - 50);
                e.x += (dx / d) * jump;
                e.y += (dy / d) * jump;
                fx.push({ x: e.x, y: e.y, r: 18, t: 0, max: 16, color: "#e0e7ff", kind: "ring" });
            }
            if (e.kind === "colossus" && e.t % 240 === 0 && d < 420) {
                // Ground slam: a shockwave that hurts if you're close.
                const R = 150;
                fx.push({ x: e.x, y: e.y, r: R, t: 0, max: 26, color: "#fb923c", kind: "ring" });
                if (d < R && hero.inv <= 0) {
                    hero.hp -= e.dmg * 0.7;
                    hero.inv = 24;
                    floats.push({ x: hero.x, y: hero.y - 22, text: `-${Math.round(e.dmg * 0.7)}`, t: 0, color: CANVAS_COLORS.danger });
                }
            }
            e.x += (dx / d) * sp;
            e.y += (dy / d) * sp;
            // Touching the hero
            if (d < e.r + 12 && e.hitCd <= 0 && hero.inv <= 0) {
                hero.hp -= e.dmg;
                hero.inv = 24;
                e.hitCd = 30;
                floats.push({ x: hero.x, y: hero.y - 22, text: `-${Math.round(e.dmg)}`, t: 0, color: CANVAS_COLORS.danger });
            }
            // Orbit blades
            if (blades.length && e.orbitHit <= 0) {
                for (const b of blades) {
                    if (Math.hypot(b.x - e.x, b.y - e.y) < e.r + bladeR) {
                        damage(e, bladeDmg, "#93c5fd");
                        e.orbitHit = 18;
                        break;
                    }
                }
            }
            // Ember trail
            if (e.burn > 0) e.burn--;
            else if (embers.length) {
                for (const em of embers) {
                    if (Math.hypot(em.x - e.x, em.y - e.y) < e.r + 14 * areaMul()) {
                        damage(e, 3 + (weapons.get("fire") ?? 0) * 1.5, "#fb923c");
                        e.burn = 14;
                        break;
                    }
                }
            }
        }
        // Keep enemies from stacking into one blob (cheap grid separation).
        const grid = new Map<string, Enemy[]>();
        for (const e of enemies) {
            const key = `${Math.floor(e.x / 40)},${Math.floor(e.y / 40)}`;
            const cell = grid.get(key);
            if (cell) cell.push(e);
            else grid.set(key, [e]);
        }
        for (const cell of grid.values()) {
            for (let i = 0; i < cell.length; i++) {
                for (let j = i + 1; j < cell.length; j++) {
                    const a = cell[i], b = cell[j];
                    const dx = b.x - a.x, dy = b.y - a.y, dd = Math.hypot(dx, dy) || 0.01;
                    const min = (a.r + b.r) * 0.8;
                    if (dd < min) {
                        const push = (min - dd) / 2;
                        a.x -= (dx / dd) * push;
                        a.y -= (dy / dd) * push;
                        b.x += (dx / dd) * push;
                        b.y += (dy / dd) * push;
                    }
                }
            }
        }
        // Projectiles
        for (const s of shots) {
            if (s.kind === "wisp") {
                const t = nearest(s.x, s.y, 500);
                if (t) {
                    // Turn towards the nearest foe, a little at a time.
                    const d = Math.hypot(t.x - s.x, t.y - s.y) || 1;
                    s.vx += (((t.x - s.x) / d) * 5 - s.vx) * 0.12;
                    s.vy += (((t.y - s.y) / d) * 5 - s.vy) * 0.12;
                }
            }
            s.x += s.vx;
            s.y += s.vy;
            s.life--;
            if (s.kind === "spit") {
                if (Math.hypot(s.x - hero.x, s.y - hero.y) < 12 + s.r && hero.inv <= 0) {
                    hero.hp -= s.dmg;
                    hero.inv = 24;
                    s.life = 0;
                    floats.push({ x: hero.x, y: hero.y - 22, text: `-${Math.round(s.dmg)}`, t: 0, color: CANVAS_COLORS.danger });
                }
                continue;
            }
            for (const e of enemies) {
                if (s.life <= 0) break;
                if (s.hit!.has(e)) continue;
                if (Math.hypot(e.x - s.x, e.y - s.y) < e.r + s.r) {
                    damage(e, s.dmg, s.kind === "frost" ? "#a5f3fc" : s.kind === "wisp" ? "#86efac" : "#fef3c7");
                    s.hit!.add(e);
                    if (s.kind === "frost") e.slow = 60;
                    if (s.pierce-- <= 0) s.life = 0;
                }
            }
        }
        shots = shots.filter((s) => s.life > 0);
        for (const em of embers) em.life--;
        embers = embers.filter((e) => e.life > 0);
        // Deaths and drops
        const alive: Enemy[] = [];
        for (const e of enemies) {
            if (e.hp > 0) {
                // Cull stragglers far behind so the count stays manageable.
                if (Math.hypot(e.x - hero.x, e.y - hero.y) > 1100 && e.kind !== "boss" && e.kind !== "elite" && e.kind !== "colossus") continue;
                alive.push(e);
                continue;
            }
            kills++;
            gems.push({ x: e.x, y: e.y, value: e.xp, kind: "xp", pulled: false });
            if (Math.random() < 0.05 || e.kind === "brute" || e.kind === "wraith") gems.push({ x: e.x + 8, y: e.y, value: 1, kind: "gold", pulled: false });
            if (e.kind === "colossus") for (let i = 0; i < 4; i++) gems.push({ x: e.x + (Math.random() - 0.5) * 50, y: e.y + (Math.random() - 0.5) * 50, value: 1, kind: "gold", pulled: false });
            if (e.kind === "elite") {
                gems.push({ x: e.x, y: e.y - 10, value: 1, kind: "chest", pulled: false });
                for (let i = 0; i < 5; i++) gems.push({ x: e.x + (Math.random() - 0.5) * 40, y: e.y + (Math.random() - 0.5) * 40, value: 1, kind: "gold", pulled: false });
            }
            if (e.kind === "boss") {
                for (let i = 0; i < 25; i++) gems.push({ x: e.x + (Math.random() - 0.5) * 80, y: e.y + (Math.random() - 0.5) * 80, value: 1, kind: "gold", pulled: false });
                gems.push({ x: e.x, y: e.y, value: 1, kind: "chest", pulled: false });
                if (frame >= RUN_FRAMES) {
                    won = true;
                    updateHeroStats((s) => { s.wins[who.id] = (s.wins[who.id] ?? 0) + 1; });
                    markComplete();
                    floats.push({ x: hero.x, y: hero.y - 60, text: "The Hollow King falls!", t: 0, color: CANVAS_COLORS.warning });
                } else updateHeroStats((s) => { s.boss = true; });
            }
            if (Math.random() < 0.006) gems.push({ x: e.x, y: e.y, value: 30, kind: "heal", pulled: false });
            fx.push({ x: e.x, y: e.y, r: e.r, t: 0, max: 14, color: "#fde68a", kind: "ring" });
        }
        enemies = alive;
        // Pickups
        const pr = pickupR();
        for (const g of gems) {
            const dx = hero.x - g.x, dy = hero.y - g.y, d = Math.hypot(dx, dy);
            if (d < pr) g.pulled = true;
            if (g.pulled) {
                const sp = Math.max(4, 12 - d * 0.05);
                g.x += (dx / (d || 1)) * Math.min(sp, d);
                g.y += (dy / (d || 1)) * Math.min(sp, d);
            }
            if (d < 14) {
                g.value = -g.value; // mark collected
                if (g.kind === "xp") gainXp(-g.value);
                else if (g.kind === "gold") { gold++; playPop(); }
                else if (g.kind === "heal") hero.hp = Math.min(hero.maxHp, hero.hp + 30);
                else if (g.kind === "chest") {
                    // A free upgrade to something you own.
                    const owned = [...weapons.entries()].filter(([, l]) => l < MAX_LEVEL);
                    if (owned.length) {
                        const [id, l] = owned[Math.floor(Math.random() * owned.length)];
                        weapons.set(id, l + 1);
                        floats.push({ x: hero.x, y: hero.y - 40, text: `${WEAPONS.find((w) => w.id === id)!.name} ${l + 1}!`, t: 0, color: CANVAS_COLORS.warning });
                    } else hero.hp = hero.maxHp;
                    playSuccess();
                }
            }
        }
        gems = gems.filter((g) => g.value > 0);
        if (gems.length > 400) gems.splice(0, gems.length - 400);
        for (const f of floats) { f.t++; f.y -= 0.6; }
        floats = floats.filter((f) => f.t < 50);
        for (const f of fx) f.t++;
        fx = fx.filter((f) => f.t < f.max);

        if (hero.hp <= 0) {
            if (hero.revives > 0) {
                hero.revives--;
                hero.hp = hero.maxHp * 0.5;
                hero.inv = 120;
                // Blast nearby foes back.
                for (const e of enemies) {
                    const d = Math.hypot(e.x - hero.x, e.y - hero.y);
                    if (d < 220 && e.kind !== "boss") { e.x += ((e.x - hero.x) / (d || 1)) * 120; e.y += ((e.y - hero.y) / (d || 1)) * 120; }
                }
                floats.push({ x: hero.x, y: hero.y - 50, text: "Second Wind!", t: 0, color: CANVAS_COLORS.success });
            } else return endRun(false);
        }
        if (won && !enemies.some((e) => e.kind === "boss")) {
            // Give the last pickups a moment, then dawn.
            if (frame % 60 === 0 && gems.length === 0) return endRun(true);
            if (frame > RUN_FRAMES + 60 * 60) return endRun(true);
        }
        if (frame % 15 === 0) statusEl.textContent = `${fmtTime(Math.min(frame, RUN_FRAMES))} / ${fmtTime(RUN_FRAMES)} · Level ${level} · ${kills} defeated · ${gold} gold`;
    }

    function loop(time: number): void {
        if (!running) return;
        if (pause.paused || choosing) {
            lastTime = 0;
            render();
            rafId = requestAnimationFrame(loop);
            return;
        }
        if (lastTime === 0) lastTime = time;
        accumulator += Math.min(time - lastTime, 100);
        lastTime = time;
        let n = 0;
        while (accumulator >= STEP_MS && n < 6 && running && !choosing) {
            step();
            accumulator -= STEP_MS;
            n++;
        }
        render();
        if (running) rafId = requestAnimationFrame(loop);
    }

    // --- Rendering ---------------------------------------------------------------------

    const sx = (x: number): number => x - hero.x + CANVAS_W / 2;
    const sy = (y: number): number => y - hero.y + CANVAS_H / 2;

    function hash(a: number, b: number): number {
        let h = (a * 374761393 + b * 668265263) | 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }

    function drawGround(): void {
        // Dawn slowly lightens the sky over the night.
        const night = Math.min(1, frame / RUN_FRAMES);
        // Real grass and patches of bare earth, anchored to the world so they scroll with it.
        const ox = sx(0), oy = sy(0);
        ctx.fillStyle = texture(ctx, "grass", { tint: won ? "#a8c090" : "#7a9480", scale: 1.1, dx: ox, dy: oy });
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        ctx.save();
        ctx.globalAlpha = 0.45;
        ctx.globalCompositeOperation = "multiply";
        ctx.fillStyle = texture(ctx, "grass", { tint: "#b0aaa0", scale: 5, dx: ox, dy: oy, rotate: 0.7 });
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        ctx.restore();
        const T = 64;
        const x0 = Math.floor((hero.x - CANVAS_W / 2) / T) - 1, y0 = Math.floor((hero.y - CANVAS_H / 2) / T) - 1;
        // Night tint that eases toward dawn
        ctx.fillStyle = won ? "rgba(40,60,30,0.1)" : `rgba(${8 + night * 30}, ${12 + night * 24}, ${30 - night * 6}, ${0.32 - night * 0.12})`;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        for (let tx = x0; tx < x0 + CANVAS_W / T + 3; tx++) {
            for (let ty = y0; ty < y0 + CANVAS_H / T + 3; ty++) {
                const h = hash(tx, ty);
                const px = sx(tx * T), py = sy(ty * T);
                if (h < 0.5) { // tufts of grass
                    const gx = px + h * 40, gy = py + hash(ty, tx) * 40;
                    ctx.strokeStyle = "rgba(110,150,90,0.5)";
                    ctx.lineWidth = 1.5;
                    ctx.beginPath();
                    for (let k = 0; k < 4; k++) { ctx.moveTo(gx + k * 2.5, gy + 6); ctx.lineTo(gx + k * 2.5 + (k - 1.5) * 1.6, gy - 1 - (k % 2) * 2); }
                    ctx.stroke();
                } else if (h < 0.56) { // a stone with a shadow
                    const r = 5 + (h - 0.5) * 80;
                    ctx.fillStyle = "rgba(0,0,0,0.35)";
                    ctx.beginPath(); ctx.ellipse(px + 32, py + 33, r * 1.1, r * 0.6, 0, 0, Math.PI * 2); ctx.fill();
                    const g = ctx.createRadialGradient(px + 30 - r * 0.3, py + 28 - r * 0.3, 0.5, px + 30, py + 30, r);
                    g.addColorStop(0, "#a8a49c"); g.addColorStop(1, "#4a4844");
                    ctx.fillStyle = g;
                    ctx.beginPath(); ctx.ellipse(px + 30, py + 30, r, r * 0.72, 0.3, 0, Math.PI * 2); ctx.fill();
                } else if (h > 0.985) { // a weathered headstone
                    const gx = px + 22, gy = py + 30;
                    ctx.fillStyle = "rgba(0,0,0,0.4)";
                    ctx.beginPath(); ctx.ellipse(gx + 4, gy + 1, 12, 4, 0, 0, Math.PI * 2); ctx.fill();
                    const g = ctx.createLinearGradient(gx - 8, 0, gx + 8, 0);
                    g.addColorStop(0, "#9a968c"); g.addColorStop(1, "#55524c");
                    ctx.fillStyle = g;
                    ctx.beginPath(); ctx.moveTo(gx - 8, gy); ctx.lineTo(gx - 8, gy - 14); ctx.arc(gx, gy - 14, 8, Math.PI, 0); ctx.lineTo(gx + 8, gy); ctx.closePath(); ctx.fill();
                    ctx.fillStyle = "rgba(30,30,30,0.5)"; ctx.fillRect(gx - 4, gy - 16, 8, 1.5); ctx.fillRect(gx - 4, gy - 12, 6, 1.5);
                    ctx.fillStyle = "rgba(90,120,70,0.6)"; ctx.fillRect(gx - 8, gy - 3, 16, 3);
                }
            }
        }
    }

    function drawEnemy(e: Enemy): void {
        const x = sx(e.x), y = sy(e.y);
        if (x < -60 || x > CANVAS_W + 60 || y < -60 || y > CANVAS_H + 60) return;
        ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
        ctx.beginPath();
        ctx.ellipse(x, y + e.r * 0.8, e.r, e.r * 0.4, 0, 0, Math.PI * 2);
        ctx.fill();
        const flash = e.flash > 0;
        const face = hero.x < e.x ? -1 : 1;
        if (e.kind === "bat") {
            const flap = Math.sin(e.t * 0.5) * 6;
            ctx.fillStyle = flash ? "#fff" : "#6d28d9";
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x - 14, y - 4 - flap);
            ctx.lineTo(x - 8, y + 3);
            ctx.lineTo(x, y + 2);
            ctx.lineTo(x + 8, y + 3);
            ctx.lineTo(x + 14, y - 4 - flap);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = flash ? "#fff" : "#4c1d95";
            ctx.beginPath();
            ctx.arc(x, y, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#f87171";
            ctx.fillRect(x - 3, y - 2, 2, 2);
            ctx.fillRect(x + 1, y - 2, 2, 2);
            return;
        }
        if (e.kind === "wraith") {
            // A pale, see-through ghost with a trailing hem.
            ctx.globalAlpha = flash ? 1 : 0.62 + Math.sin(e.t * 0.1) * 0.15;
            ctx.fillStyle = flash ? "#ffffff" : "#c7d2fe";
            ctx.beginPath();
            ctx.arc(x, y - 4, e.r, Math.PI, 0);
            for (let i = 0; i <= 4; i++) {
                const hx = x + e.r - (i / 4) * e.r * 2;
                ctx.lineTo(hx, y + e.r * 0.9 + (i % 2 === 0 ? 0 : -5) + Math.sin(e.t * 0.2 + i) * 2);
            }
            ctx.closePath();
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.fillStyle = "#1e1b4b";
            ctx.beginPath();
            ctx.ellipse(x - 4, y - 6, 2.5, 4, 0, 0, Math.PI * 2);
            ctx.ellipse(x + 4, y - 6, 2.5, 4, 0, 0, Math.PI * 2);
            ctx.fill();
            return;
        }
        if (e.kind === "colossus") {
            // Hulking stone giant with glowing cracks; it rocks as it walks.
            const sway = Math.sin(e.t * 0.08) * 0.08;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(sway);
            ctx.fillStyle = flash ? "#ffffff" : "#57534e";
            ctx.beginPath();
            ctx.roundRect(-e.r, -e.r * 0.9, e.r * 2, e.r * 1.8, e.r * 0.35);
            ctx.fill();
            ctx.fillStyle = flash ? "#ffffff" : "#78716c";
            ctx.beginPath();
            ctx.roundRect(-e.r * 0.8, -e.r * 0.75, e.r * 1.2, e.r * 0.9, e.r * 0.25);
            ctx.fill();
            // Fists
            ctx.fillStyle = flash ? "#ffffff" : "#44403c";
            ctx.beginPath();
            ctx.arc(-e.r * 1.15, e.r * 0.3, e.r * 0.4, 0, Math.PI * 2);
            ctx.arc(e.r * 1.15, e.r * 0.3, e.r * 0.4, 0, Math.PI * 2);
            ctx.fill();
            // Molten cracks and eyes
            ctx.strokeStyle = "#fb923c";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(-e.r * 0.5, e.r * 0.1);
            ctx.lineTo(-e.r * 0.15, e.r * 0.4);
            ctx.lineTo(e.r * 0.1, e.r * 0.2);
            ctx.lineTo(e.r * 0.45, e.r * 0.6);
            ctx.stroke();
            ctx.fillStyle = "#fdba74";
            ctx.fillRect(-e.r * 0.4, -e.r * 0.45, e.r * 0.22, e.r * 0.12);
            ctx.fillRect(e.r * 0.18, -e.r * 0.45, e.r * 0.22, e.r * 0.12);
            ctx.restore();
            const w = e.r * 2;
            ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
            ctx.fillRect(x - w / 2, y - e.r - 12, w, 4);
            ctx.fillStyle = CANVAS_COLORS.danger;
            ctx.fillRect(x - w / 2, y - e.r - 12, w * Math.max(0, e.hp / e.maxHp), 4);
            return;
        }
        const palette: Record<EnemyKind, [string, string]> = {
            husk: ["#4d7c0f", "#365314"],
            bat: ["#6d28d9", "#4c1d95"],
            brute: ["#7c2d12", "#431407"],
            spitter: ["#0e7490", "#164e63"],
            wraith: ["#c7d2fe", "#818cf8"],
            colossus: ["#78716c", "#44403c"],
            elite: ["#be123c", "#4c0519"],
            boss: ["#1e1b4b", "#020617"],
        };
        const [c1, c2] = palette[e.kind];
        if (e.kind === "elite" || e.kind === "boss") {
            const g = ctx.createRadialGradient(x, y, e.r * 0.5, x, y, e.r * 1.8);
            g.addColorStop(0, e.kind === "boss" ? "rgba(168, 85, 247, 0.35)" : "rgba(244, 63, 94, 0.3)");
            g.addColorStop(1, "rgba(0, 0, 0, 0)");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(x, y, e.r * 1.8, 0, Math.PI * 2);
            ctx.fill();
        }
        const wob = Math.sin(e.t * 0.2) * (e.kind === "brute" ? 1 : 2);
        // Flat body with a highlight (cheap enough for hundreds on screen).
        ctx.fillStyle = flash ? "#ffffff" : c2;
        ctx.beginPath();
        ctx.ellipse(x, y + wob * 0.3, e.r * (1 + wob * 0.02), e.r * (1 - wob * 0.02), 0, 0, Math.PI * 2);
        ctx.fill();
        if (!flash) {
            ctx.fillStyle = c1;
            ctx.beginPath();
            ctx.ellipse(x - e.r * 0.15, y - e.r * 0.2 + wob * 0.3, e.r * 0.75, e.r * 0.68, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "rgba(255,255,255,0.22)";
            ctx.beginPath();
            ctx.ellipse(x - e.r * 0.35, y - e.r * 0.45 + wob * 0.3, e.r * 0.32, e.r * 0.2, -0.5, 0, Math.PI * 2);
            ctx.fill();
            // Lantern light catches the side facing the hero
            ctx.strokeStyle = "rgba(255,200,120,0.28)";
            ctx.lineWidth = Math.max(1.5, e.r * 0.14);
            const la = Math.atan2(hero.y - e.y, hero.x - e.x);
            ctx.beginPath(); ctx.arc(x, y + wob * 0.3, e.r * 0.88, la - 0.9, la + 0.9); ctx.stroke();
        }
        // Arms / horns
        ctx.strokeStyle = c2;
        ctx.lineWidth = Math.max(2, e.r * 0.25);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(x - e.r * 0.7, y);
        ctx.lineTo(x - e.r * 1.2 * face * -1 - e.r * 0.4, y + e.r * 0.5 + wob);
        ctx.moveTo(x + e.r * 0.7, y);
        ctx.lineTo(x + e.r * 1.2, y + e.r * 0.5 - wob);
        ctx.stroke();
        if (e.kind === "boss") {
            ctx.fillStyle = "#fbbf24";
            for (let i = -2; i <= 2; i++) {
                ctx.beginPath();
                ctx.moveTo(x + i * 9 - 5, y - e.r * 0.85);
                ctx.lineTo(x + i * 9, y - e.r * 1.35);
                ctx.lineTo(x + i * 9 + 5, y - e.r * 0.85);
                ctx.fill();
            }
        }
        // Glowing eyes
        ctx.fillStyle = e.kind === "spitter" ? "#67e8f9" : e.kind === "boss" ? "#c084fc" : "#fde047";
        ctx.beginPath();
        ctx.arc(x + face * e.r * 0.25 - e.r * 0.2, y - e.r * 0.2, Math.max(1.6, e.r * 0.13), 0, Math.PI * 2);
        ctx.arc(x + face * e.r * 0.25 + e.r * 0.2, y - e.r * 0.2, Math.max(1.6, e.r * 0.13), 0, Math.PI * 2);
        ctx.fill();
        if (e.kind === "boss" || e.kind === "elite" || e.kind === "brute") {
            const w = e.r * 2;
            ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
            ctx.fillRect(x - w / 2, y - e.r - 12, w, 4);
            ctx.fillStyle = CANVAS_COLORS.danger;
            ctx.fillRect(x - w / 2, y - e.r - 12, w * Math.max(0, e.hp / e.maxHp), 4);
        }
    }

    function drawHero(): void {
        const x = CANVAS_W / 2, y = CANVAS_H / 2;
        const moving = keys.up || keys.down || keys.left || keys.right || stick.x !== 0 || stick.y !== 0;
        const bob = moving ? Math.sin(frame * 0.3) * 1.5 : 0;
        ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
        ctx.beginPath();
        ctx.ellipse(x, y + 13, 11, 4, 0, 0, Math.PI * 2);
        ctx.fill();
        if (hero.inv > 0 && Math.floor(hero.inv / 4) % 2 === 0) ctx.globalAlpha = 0.5;
        // Cloak
        const g = ctx.createLinearGradient(x, y - 16, x, y + 12);
        g.addColorStop(0, who.cloak[0]);
        g.addColorStop(1, who.cloak[1]);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x, y - 16 + bob);
        ctx.quadraticCurveTo(x + 13, y - 4 + bob, x + 10, y + 12);
        ctx.lineTo(x - 10, y + 12);
        ctx.quadraticCurveTo(x - 13, y - 4 + bob, x, y - 16 + bob);
        ctx.fill();
        // Face in the hood
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.ellipse(x + hero.facing.x * 2, y - 7 + bob, 5, 4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fde68a";
        ctx.fillRect(x + hero.facing.x * 2 - 3, y - 8 + bob, 2, 2);
        ctx.fillRect(x + hero.facing.x * 2 + 1, y - 8 + bob, 2, 2);
        // Lantern held on the facing side
        const lx = x + (hero.facing.x >= 0 ? 12 : -12), ly = y + 2 + bob;
        ctx.strokeStyle = "#78716c";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(lx, ly - 7);
        ctx.lineTo(lx, ly - 3);
        ctx.stroke();
        ctx.fillStyle = "#fde68a";
        ctx.shadowColor = "#fbbf24";
        ctx.shadowBlur = 14;
        ctx.fillRect(lx - 3, ly - 3, 6, 7);
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
        // Health bar under the hero
        ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
        ctx.fillRect(x - 18, y + 18, 36, 4);
        ctx.fillStyle = hero.hp / hero.maxHp > 0.35 ? CANVAS_COLORS.success : CANVAS_COLORS.danger;
        ctx.fillRect(x - 18, y + 18, 36 * Math.max(0, hero.hp / hero.maxHp), 4);
    }

    function render(): void {
        drawGround();
        // Ember trail
        for (const em of embers) {
            const a = em.life / em.max;
            ctx.fillStyle = `rgba(234, 88, 12, ${0.35 * a})`;
            ctx.beginPath();
            ctx.arc(sx(em.x), sy(em.y), 16 * areaMul(), 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = `rgba(253, 186, 116, ${0.6 * a})`;
            ctx.beginPath();
            ctx.arc(sx(em.x), sy(em.y), 7 * areaMul(), 0, Math.PI * 2);
            ctx.fill();
        }
        // Rune traps glow on the ground
        for (const r of runes) {
            const x = sx(r.x), y = sy(r.y), a = Math.min(1, r.life / 60) * (0.7 + Math.sin(frame * 0.1 + r.x) * 0.2);
            ctx.save();
            ctx.globalAlpha = a;
            ctx.translate(x, y);
            ctx.rotate(frame * 0.01);
            ctx.strokeStyle = "#d8b4fe";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(0, 0, 13, 0, Math.PI * 2);
            for (let i = 0; i < 4; i++) {
                const p = (i * 3 * Math.PI) / 4 + Math.PI / 4; // corner to corner: a four-point star
                if (i === 0) ctx.moveTo(Math.cos(p) * 11, Math.sin(p) * 11);
                else ctx.lineTo(Math.cos(p) * 11, Math.sin(p) * 11);
            }
            ctx.stroke();
            ctx.restore();
        }
        // Where a star is about to land
        for (const s of stars) {
            const k = s.t / STAR_FALL;
            ctx.strokeStyle = `rgba(253, 186, 116, ${0.25 + k * 0.5})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(sx(s.x), sy(s.y), s.r * k, 0, Math.PI * 2);
            ctx.stroke();
        }
        // Pickups
        for (const g of gems) {
            const x = sx(g.x), y = sy(g.y);
            if (x < -10 || x > CANVAS_W + 10 || y < -10 || y > CANVAS_H + 10) continue;
            if (g.kind === "xp") {
                const big = g.value >= 5;
                ctx.fillStyle = big ? "#22d3ee" : "#60a5fa";
                const s = big ? 6 : 4;
                ctx.beginPath();
                ctx.moveTo(x, y - s);
                ctx.lineTo(x + s * 0.7, y);
                ctx.lineTo(x, y + s);
                ctx.lineTo(x - s * 0.7, y);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = "rgba(255,255,255,0.55)";
                ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x - s * 0.7, y); ctx.lineTo(x, y); ctx.closePath(); ctx.fill();
                ctx.fillStyle = "rgba(0,0,40,0.25)";
                ctx.beginPath(); ctx.moveTo(x, y + s); ctx.lineTo(x + s * 0.7, y); ctx.lineTo(x, y); ctx.closePath(); ctx.fill();
            } else if (g.kind === "gold") {
                ctx.fillStyle = "#facc15";
                ctx.beginPath();
                ctx.arc(x, y, 4.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = "#a16207";
                ctx.lineWidth = 1;
                ctx.stroke();
                ctx.fillStyle = "rgba(255,255,230,0.8)";
                ctx.beginPath(); ctx.arc(x - 1.5, y - 1.5, 1.4, 0, Math.PI * 2); ctx.fill();
            } else if (g.kind === "heal") {
                ctx.fillStyle = "#f43f5e";
                ctx.font = canvasFont(14, 700);
                ctx.textAlign = "center";
                ctx.fillText("♥", x, y + 5);
                ctx.textAlign = "left";
            } else {
                ctx.fillStyle = "#b45309";
                ctx.fillRect(x - 9, y - 6, 18, 12);
                ctx.fillStyle = "#facc15";
                ctx.fillRect(x - 9, y - 2, 18, 3);
                ctx.fillRect(x - 2, y - 6, 4, 12);
            }
        }
        for (const e of enemies) drawEnemy(e);
        // Shots
        for (const s of shots) {
            const x = sx(s.x), y = sy(s.y);
            if (s.kind === "spit") {
                ctx.fillStyle = "#22d3ee";
                ctx.beginPath();
                ctx.arc(x, y, s.r, 0, Math.PI * 2);
                ctx.fill();
            } else if (s.kind === "frost") {
                ctx.fillStyle = "#cffafe";
                ctx.save();
                ctx.translate(x, y);
                ctx.rotate(Math.atan2(s.vy, s.vx));
                ctx.beginPath();
                ctx.moveTo(s.r * 1.6, 0);
                ctx.lineTo(-s.r, -s.r * 0.6);
                ctx.lineTo(-s.r, s.r * 0.6);
                ctx.fill();
                ctx.restore();
            } else if (s.kind === "wisp") {
                ctx.fillStyle = "rgba(134, 239, 172, 0.3)";
                ctx.beginPath();
                ctx.arc(x, y, s.r * 2.1, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "#dcfce7";
                ctx.beginPath();
                ctx.arc(x, y, s.r * 0.8, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "rgba(134, 239, 172, 0.5)";
                ctx.beginPath();
                ctx.arc(x - s.vx * 2, y - s.vy * 2, s.r * 0.6, 0, Math.PI * 2);
                ctx.fill();
            } else {
                ctx.fillStyle = "rgba(253, 230, 138, 0.35)";
                ctx.beginPath();
                ctx.arc(x, y, s.r * 2, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "#fef3c7";
                ctx.beginPath();
                ctx.arc(x, y, s.r, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        // Moon glaives: spinning crescents
        for (const g of glaives) {
            ctx.save();
            ctx.translate(sx(g.x), sy(g.y));
            ctx.rotate(g.t * 0.45);
            ctx.fillStyle = "#f1f5f9";
            ctx.beginPath();
            ctx.arc(0, 0, g.r, -Math.PI * 0.6, Math.PI * 0.6);
            ctx.arc(-g.r * 0.5, 0, g.r * 0.85, Math.PI * 0.45, -Math.PI * 0.45, true);
            ctx.fill();
            ctx.restore();
        }
        // Falling stars, streaking in from the top right
        for (const s of stars) {
            const up = (1 - s.t / STAR_FALL) * 260, x = sx(s.x) + up * 0.5, y = sy(s.y) - up;
            ctx.strokeStyle = "rgba(251, 146, 60, 0.6)";
            ctx.lineWidth = 6;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + 18, y - 36);
            ctx.stroke();
            ctx.fillStyle = "#fef3c7";
            ctx.beginPath();
            ctx.arc(x, y, 7, 0, Math.PI * 2);
            ctx.fill();
        }
        // Orbit blades
        for (const b of orbitBlades()) {
            ctx.save();
            ctx.translate(sx(b.x), sy(b.y));
            ctx.rotate(frame * 0.3);
            ctx.fillStyle = "#bfdbfe";
            ctx.shadowColor = "#60a5fa";
            ctx.shadowBlur = 8;
            const r = 10 * areaMul();
            ctx.beginPath();
            for (let i = 0; i < 4; i++) {
                const a = (i / 4) * Math.PI * 2;
                ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
                ctx.lineTo(Math.cos(a + 0.785) * r * 0.35, Math.sin(a + 0.785) * r * 0.35);
            }
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }
        ctx.shadowBlur = 0;
        // Effects
        for (const f of fx) {
            const a = 1 - f.t / f.max;
            if (f.kind === "ring") {
                ctx.strokeStyle = f.color;
                ctx.globalAlpha = a;
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.arc(sx(f.x), sy(f.y), f.r * (0.4 + 0.6 * (f.t / f.max)), 0, Math.PI * 2);
                ctx.stroke();
            } else if (f.pts) {
                ctx.strokeStyle = f.color;
                ctx.globalAlpha = a;
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                f.pts.forEach((p, i) => {
                    const jx = i && i < f.pts!.length ? (Math.random() - 0.5) * 6 : 0;
                    if (i === 0) ctx.moveTo(sx(p.x), sy(p.y));
                    else ctx.lineTo(sx(p.x) + jx, sy(p.y) + jx);
                });
                ctx.stroke();
            }
        }
        ctx.globalAlpha = 1;
        drawHero();
        // Warm lantern light on the ground around the hero
        if (!won) {
            const flick = 1 + Math.sin(frame * 0.21) * 0.03 + Math.sin(frame * 0.53) * 0.02;
            const warm = ctx.createRadialGradient(CANVAS_W / 2, CANVAS_H / 2, 0, CANVAS_W / 2, CANVAS_H / 2, 200 * flick);
            warm.addColorStop(0, "rgba(255,190,100,0.22)");
            warm.addColorStop(1, "rgba(255,150,60,0)");
            ctx.save(); ctx.globalCompositeOperation = "lighter";
            ctx.fillStyle = warm; ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
            ctx.restore();
        }
        // The darkness: only the lantern's glow is clear.
        const light = won ? 900 : 230 + Math.min(1, frame / RUN_FRAMES) * 140;
        const dark = ctx.createRadialGradient(CANVAS_W / 2, CANVAS_H / 2, light * 0.35, CANVAS_W / 2, CANVAS_H / 2, light);
        dark.addColorStop(0, "rgba(5, 4, 15, 0)");
        dark.addColorStop(1, "rgba(5, 4, 15, 0.82)");
        ctx.fillStyle = dark;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        for (const f of floats) {
            ctx.globalAlpha = 1 - f.t / 50;
            ctx.fillStyle = f.color;
            ctx.font = canvasFont(f.text.length > 6 ? 15 : 12, 700);
            ctx.textAlign = "center";
            ctx.fillText(f.text, sx(f.x), sy(f.y));
        }
        ctx.globalAlpha = 1;
        ctx.textAlign = "left";
        drawHud();
    }

    function drawHud(): void {
        // XP bar across the top
        ctx.fillStyle = "rgba(10, 8, 23, 0.7)";
        ctx.fillRect(0, 0, CANVAS_W, 12);
        ctx.fillStyle = "#38bdf8";
        ctx.fillRect(0, 0, CANVAS_W * (xp / xpNext), 12);
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(10, 700);
        ctx.fillText(`LV ${level}`, 6, 10);
        // Timer
        ctx.font = canvasFont(22, 700);
        ctx.textAlign = "center";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "rgba(10, 8, 23, 0.8)";
        const tt = fmtTime(Math.min(frame, RUN_FRAMES));
        ctx.strokeText(tt, CANVAS_W / 2, 38);
        ctx.fillText(tt, CANVAS_W / 2, 38);
        ctx.textAlign = "left";
        // Weapons and passives owned
        let x = 8;
        ctx.font = canvasFont(13, 700);
        for (const [id, l] of weapons) {
            const w = WEAPONS.find((v) => v.id === id)!;
            ctx.fillStyle = "rgba(10, 8, 23, 0.6)";
            ctx.fillRect(x, 18, 30, 24);
            ctx.fillStyle = "#fde68a";
            ctx.fillText(w.icon, x + 4, 35);
            ctx.font = canvasFont(9, 700);
            ctx.fillStyle = "#ffffff";
            ctx.fillText(String(l), x + 22, 39);
            ctx.font = canvasFont(13, 700);
            x += 33;
        }
        x = 8;
        for (const [id, l] of passives) {
            const ps = PASSIVES.find((v) => v.id === id)!;
            ctx.fillStyle = "rgba(10, 8, 23, 0.6)";
            ctx.fillRect(x, 45, 30, 20);
            ctx.fillStyle = "#a5b4fc";
            ctx.fillText(ps.icon, x + 4, 60);
            ctx.font = canvasFont(9, 700);
            ctx.fillStyle = "#ffffff";
            ctx.fillText(String(l), x + 22, 62);
            ctx.font = canvasFont(13, 700);
            x += 33;
        }
        ctx.fillStyle = "#facc15";
        ctx.font = canvasFont(13, 700);
        ctx.textAlign = "right";
        ctx.fillText(`${kills} defeated · ${gold} gold`, CANVAS_W - 54, 32);
        ctx.textAlign = "left";
    }

    // --- Input -------------------------------------------------------------------------

    function onKey(e: KeyboardEvent, down: boolean): void {
        const c = e.code;
        if (c === "ArrowUp" || c === "KeyW") keys.up = down;
        else if (c === "ArrowDown" || c === "KeyS") keys.down = down;
        else if (c === "ArrowLeft" || c === "KeyA") keys.left = down;
        else if (c === "ArrowRight" || c === "KeyD") keys.right = down;
        else if (down && choosing && /^Digit[1-3]$/.test(c)) {
            const btns = luChoicesEl.querySelectorAll<HTMLButtonElement>(".lu-choice");
            btns[Number(c.slice(5)) - 1]?.click();
        } else return;
        if (running) e.preventDefault();
    }
    const onKeyDown = (e: KeyboardEvent): void => onKey(e, true);
    const onKeyUp = (e: KeyboardEvent): void => onKey(e, false);
    const onBlur = (): void => { keys.up = keys.down = keys.left = keys.right = false; stick = { x: 0, y: 0 }; };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    const pad = createTouchPad(shadow, wrap, { left: { stick: { onMove: (x, y) => { stick = { x, y }; } } } });

    actionBtn.addEventListener("click", newRun);
    $<HTMLButtonElement>(shadow, "#shopBtn").addEventListener("click", () => shop.open());

    showBest();
    showHeroes();
    render();

    // Survive a reload: the same night (hero, weapons, level, gold, enemies and gems), paused.
    interface Saved {
        hero: typeof hero; level: number; xp: number; xpNext: number; kills: number; gold: number;
        weapons: [WeaponId, number][]; passives: [PassiveId, number][]; enemies: Enemy[]; gems: Gem[];
        frame: number; spawnAcc: number; boss1: boolean; boss2: boolean; who?: HeroId;
    }
    const saved = loadGame<Saved>("last-light");
    if (saved && saved.hero && saved.hero.hp > 0 && Array.isArray(saved.weapons)) {
        newRun();
        ({ hero, level, xp, xpNext, kills, gold, enemies, gems, frame, spawnAcc, boss1, boss2 } = saved);
        who = HEROES.find((h) => h.id === saved.who) ?? HEROES[0];
        weapons = new Map(saved.weapons);
        passives = new Map(saved.passives ?? []);
        pause.pause();
    }
    const keeper = autoSave<Saved>("last-light", () => {
        if (!running || won || hero.hp <= 0) return null;
        if (choosing) return undefined; // picking an upgrade: keep the save from just before
        return { hero, level, xp, xpNext, kills, gold, weapons: [...weapons], passives: [...passives], enemies, gems, frame, spawnAcc, boss1, boss2, who: who.id };
    });

    return () => {
        keeper.stop();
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
