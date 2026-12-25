import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { loadKeep, storeKeep } from "../../shared/keep-save";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { playSuccess, playFail, playPop, playThud, playBoom } from "../../shared/sound";
import { createPause } from "../../shared/pause";
import {
    W, H, GRAV, HEAD, CHEST, PELVIS, BOW, STRING, STICKS, HEAD_R,
    type Fighter, type Platform, makeFighter, stepFighter, knockDown, kill, getUp, shove, arrowHit, isRagdoll, fellOff, bounceOff, bounceOffFighter, separateFighters,
} from "./fighter";

// Arrow Brawl. You're a floppy stick archer holding the left of the field
// against waves of archers walking in from the right, with a giant every
// fifth wave, everyone on their own floating island with nothing below.
// Drag back to draw, let go to shoot. Drawing for long, shooting
// and jumping all use stamina. Headshots kill outright (unless there's a
// helmet in the way), heavy hits and blasts can knock archers clean off
// their island, and arrows glance off helmets and the sides of islands. Shoot the apples that get tossed up: red
// heals, green restores stamina, gold does both. Beaten archers leave
// skulls to spend on upgrades, and clearing more waves in one run unlocks
// special arrows.

const SAVE_ID = "arrow-brawl";
const RUN_ID = "arrow-brawl-run";
const SPEED = 21;
const MIN_PULL = 14;
const MAX_PULL = 160;
const PLAYER_X = 150;
const HOME: Platform = { x: 70, w: 170, top: 380, h: 26 };
const JUMP_COST = 9;
const STAM_USE = 0.7; // every arrow costs this share of its listed stamina
const REFILL = 0.28; // stamina per frame while resting (before Recovery upgrades)
const APPLE_PACE = 0.65; // apples fly the same arc, just slower
const JUMP_BTN = { x: 58, y: H - 58, r: 40 };

type ArrowId =
    | "standard" | "fire" | "triple" | "frost" | "poison" | "balloon" | "electro" | "vampire" | "harpoon"
    | "axe" | "magnet" | "rocket" | "tnt" | "piercer" | "chainsaw" | "ghost" | "cluster" | "minigun";

interface ArrowDef { id: ArrowId; name: string; icon: string; unlock: number; dmg: number; stam: number; weight: number; color: string; desc: string }

/** unlock = waves cleared in a single run. */
const ARROWS: ArrowDef[] = [
    { id: "standard", name: "Standard", icon: "➶", unlock: 0, dmg: 25, stam: 7, weight: 1, color: "#e7d3b0", desc: "Plain and reliable." },
    { id: "fire", name: "Fire", icon: "🔥", unlock: 2, dmg: 18, stam: 11, weight: 1, color: "#f97316", desc: "Sets the archer burning." },
    { id: "triple", name: "Triple", icon: "✶", unlock: 3, dmg: 17, stam: 14, weight: 0.9, color: "#c084fc", desc: "Splits into three in flight." },
    { id: "frost", name: "Frost", icon: "❄️", unlock: 4, dmg: 16, stam: 12, weight: 1, color: "#67e8f9", desc: "Freezes the archer; frozen ones take extra damage." },
    { id: "poison", name: "Poison", icon: "🧪", unlock: 5, dmg: 12, stam: 10, weight: 0.9, color: "#84cc16", desc: "Poison eats away at them for a while." },
    { id: "balloon", name: "Balloon", icon: "🎈", unlock: 6, dmg: 10, stam: 12, weight: 0.55, color: "#f472b6", desc: "Floats the archer up helpless, then drops them." },
    { id: "electro", name: "Electro", icon: "⚡", unlock: 7, dmg: 20, stam: 15, weight: 1, color: "#facc15", desc: "Lightning jumps to nearby archers and stuns them." },
    { id: "vampire", name: "Vampire", icon: "🦇", unlock: 8, dmg: 22, stam: 12, weight: 1, color: "#be123c", desc: "Half the damage heals you." },
    { id: "harpoon", name: "Harpoon", icon: "🔱", unlock: 9, dmg: 20, stam: 14, weight: 1.3, color: "#94a3b8", desc: "Yanks the archer off their island towards you." },
    { id: "axe", name: "Axe", icon: "🪓", unlock: 10, dmg: 45, stam: 20, weight: 1.8, color: "#a16207", desc: "Heavy: smashes helmets and knocks archers over." },
    { id: "magnet", name: "Magnet", icon: "🧲", unlock: 11, dmg: 22, stam: 13, weight: 1, color: "#ef4444", desc: "Curves towards the nearest archer." },
    { id: "rocket", name: "Rocket", icon: "🚀", unlock: 12, dmg: 28, stam: 18, weight: 0, color: "#fb923c", desc: "Flies dead straight and goes bang." },
    { id: "tnt", name: "TNT", icon: "🧨", unlock: 13, dmg: 55, stam: 24, weight: 1.4, color: "#dc2626", desc: "Big explosion that throws archers around." },
    { id: "piercer", name: "Piercer", icon: "➹", unlock: 14, dmg: 30, stam: 16, weight: 0.8, color: "#38bdf8", desc: "Goes straight through archer after archer." },
    { id: "chainsaw", name: "Chainsaw", icon: "⚙️", unlock: 15, dmg: 14, stam: 18, weight: 1.2, color: "#9ca3af", desc: "Keeps sawing after it sticks in." },
    { id: "ghost", name: "Ghost", icon: "👻", unlock: 16, dmg: 26, stam: 14, weight: 0.8, color: "#e0e7ff", desc: "Passes through islands and armour." },
    { id: "cluster", name: "Cluster", icon: "💣", unlock: 18, dmg: 20, stam: 22, weight: 1.2, color: "#475569", desc: "Bursts into little bombs." },
    { id: "minigun", name: "Minigun", icon: "⁂", unlock: 20, dmg: 9, stam: 26, weight: 0.7, color: "#fde047", desc: "Lets loose a stream of eight arrows." },
];
for (const a of ARROWS) a.stam = Math.max(3, Math.round(a.stam * STAM_USE));
const DEF = Object.fromEntries(ARROWS.map((a) => [a.id, a])) as Record<ArrowId, ArrowDef>;
const EXPLOSIVE: ArrowId[] = ["tnt", "rocket", "cluster"];

interface Upgrade { id: "hp" | "st" | "rec" | "dmg" | "armor" | "slots"; name: string; icon: string; max: number; base: number; say: (l: number) => string }
/** Armour level → helmet blocks per wave, and the share of a body hit that still gets through (1 = no plate). */
const helmetOf = (l: number): number => Math.ceil(l / 2);
const plateOf = (l: number): number => (l >= 2 ? 0.8 - (l - 2) * 0.1 : 1);
const UPGRADES: Upgrade[] = [
    { id: "hp", name: "Health", icon: "❤️", max: 10, base: 4, say: (l) => `${100 + l * 20} HP` },
    { id: "st", name: "Stamina", icon: "⚡", max: 10, base: 4, say: (l) => `${100 + l * 15} stamina` },
    { id: "rec", name: "Recovery", icon: "💨", max: 10, base: 4, say: (l) => `+${l * 12}% stamina refill` },
    { id: "dmg", name: "Damage", icon: "🏹", max: 10, base: 5, say: (l) => `+${l * 10}% damage` },
    { id: "armor", name: "Armour", icon: "🛡️", max: 5, base: 8, say: (l) => (l ? `${helmetOf(l)} helmet block${helmetOf(l) > 1 ? "s" : ""}/wave${l >= 2 ? ` · body −${Math.round((1 - plateOf(l)) * 100)}%` : ""}` : "no armour") },
    { id: "slots", name: "Arrow slots", icon: "🎯", max: 4, base: 12, say: (l) => `${l + 2} arrow slots` },
];
const upCost = (u: Upgrade, l: number): number => Math.round(u.base * Math.pow(l + 1, 1.6));

interface Keep { skulls: number; best: number; up: Record<Upgrade["id"], number>; loadout: ArrowId[]; v?: number }
interface Run { wave: number; hp: number }

interface Arrow {
    x: number; y: number; vx: number; vy: number; angle: number;
    kind: ArrowId; mine: boolean; dmg: number; weight: number;
    stuck: null | "ground" | { who: Fighter; a: number; b: number; t: number; ox: number; oy: number };
    age: number; hits: Fighter[]; saw: number; split: boolean; dead: boolean;
}
interface Apple { x: number; y: number; vx: number; vy: number; kind: "red" | "green" | "gold" }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number; grav: number }
interface Floater { text: string; x: number; y: number; t: number; color: string }
interface Bolt { pts: { x: number; y: number }[]; t: number }
interface Prop { x: number; y: number; vx: number; vy: number; a: number; va: number; kind: "bow" | "helmet"; life: number; scale: number }

const ENEMY_LOOKS: [string, string][] = [["#dc2626", "#fecaca"], ["#ea580c", "#fed7aa"], ["#db2777", "#fbcfe8"], ["#b91c1c", "#fca5a5"]];

const TEMPLATE = `
<div class="page-shell">
    <h1>Arrow Brawl</h1>
    <p id="hint">Drag back to draw, let go to shoot · Space or ⤒ to jump (and get up) · knock them off their islands · keys 1–6 pick arrows</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card ab-card">
                <p id="popupMessage">Hold the line.</p>
                <p class="ab-stats"><span id="skullCount">💀 0</span> · <span id="bestLine">Best: 0 waves in a row</span></p>
                <div class="ab-buttons">
                    <button id="actionBtn" class="btn-danger">Start</button>
                    <button id="continueBtn" class="btn-success hidden">Continue</button>
                </div>
                <div class="ab-ups" id="ups"></div>
                <p class="ab-label" id="slotLine">Arrows</p>
                <div class="ab-arrows" id="arrowGrid"></div>
                <p class="ab-info" id="arrowInfo">Tap an arrow to equip it.</p>
            </div>
        </div>
    </div>
    <div class="quiver" id="quiver"></div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render());
    const wrap = $<HTMLDivElement>(shadow, ".canvas-wrap");
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const popupMessage = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const skullCountEl = $<HTMLSpanElement>(shadow, "#skullCount");
    const bestLine = $<HTMLSpanElement>(shadow, "#bestLine");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const continueBtn = $<HTMLButtonElement>(shadow, "#continueBtn");
    const upsEl = $<HTMLDivElement>(shadow, "#ups");
    const slotLine = $<HTMLParagraphElement>(shadow, "#slotLine");
    const arrowGrid = $<HTMLDivElement>(shadow, "#arrowGrid");
    const arrowInfo = $<HTMLParagraphElement>(shadow, "#arrowInfo");
    const quiverEl = $<HTMLDivElement>(shadow, "#quiver");

    // ---- saved progress ----------------------------------------------------
    const raw = loadKeep<Partial<Keep>>(SAVE_ID);
    const keep: Keep = {
        skulls: typeof raw?.skulls === "number" ? raw.skulls : 0,
        best: typeof raw?.best === "number" ? raw.best : 0,
        up: { hp: raw?.up?.hp ?? 0, st: raw?.up?.st ?? 0, rec: raw?.up?.rec ?? 0, dmg: raw?.up?.dmg ?? 0, armor: raw?.up?.armor ?? 0, slots: raw?.up?.slots ?? 0 },
        loadout: Array.isArray(raw?.loadout) ? raw.loadout.filter((id): id is ArrowId => id in DEF) : [],
        v: 2,
    };
    // Saves from before the standard arrow took a slot: it goes in first.
    if (raw?.v !== 2 && !keep.loadout.includes("standard")) keep.loadout.unshift("standard");
    const save = (): void => { storeKeep(SAVE_ID, keep); };
    const unlocked = (d: ArrowDef): boolean => keep.best >= d.unlock;
    // The standard arrow takes a slot like any other; you always carry at least one arrow.
    const slots = (): number => 2 + keep.up.slots;
    const equipped = (): ArrowId[] => {
        const eq = keep.loadout.filter((id) => unlocked(DEF[id])).slice(0, slots());
        return eq.length ? eq : ["standard"];
    };

    // ---- run state ---------------------------------------------------------
    let player = makeFighter(PLAYER_X, HOME.top, 1, "#2563eb", "#bfdbfe", 100);
    let foes: Fighter[] = [];
    let plats: Platform[] = [HOME];
    // Each archer's own island: it crumbles away into the clouds once they're gone.
    let islandOf = new Map<Fighter, Platform>();
    let crumbling: { c: Platform; t: number; vy: number }[] = [];
    let arrows: Arrow[] = [];
    let apples: Apple[] = [];
    let particles: Particle[] = [];
    let floaters: Floater[] = [];
    let bolts: Bolt[] = [];
    let props: Prop[] = [];
    let skullFx: { x: number; y: number; t: number }[] = [];
    let wave = 1;
    let stamina = 100, maxStamina = 100, dmgMul = 1;
    let selected: ArrowId = "standard";
    let running = false, over = false;
    let waveClear = 0, banner = 0, deathTimer = 0;
    let appleTimer = 300;
    let aiming = false;
    let dragStart = { x: 0, y: 0 }, pull = { x: 0, y: 0 };
    let holdFrames = 0, restFrames = 0;
    let burstLeft = 0, burstTimer = 0, burstDir = { x: 1, y: 0, p: 1 };
    let harpoonRope: { who: Fighter; t: number } | null = null;
    let frame = 0, shake = 0;
    let raf = 0, last = 0, acc = 0;
    const pause = createPause(shadow, wrap, { isActive: () => running });

    // ---- home screen -------------------------------------------------------
    function drawHome(): void {
        skullCountEl.textContent = `💀 ${keep.skulls}`;
        bestLine.textContent = `Best: ${keep.best} wave${keep.best === 1 ? "" : "s"} in a row`;
        upsEl.innerHTML = UPGRADES.map((u) => {
            const l = keep.up[u.id], maxed = l >= u.max, cost = upCost(u, l);
            return `<button class="ab-up" data-up="${u.id}" ${maxed || keep.skulls < cost ? "disabled" : ""}>
                <span>${u.icon} ${u.name}</span><small>${u.say(l)}</small><b>${maxed ? "Max" : `💀 ${cost}`}</b></button>`;
        }).join("");
        const eq = equipped();
        slotLine.textContent = `Arrows · ${eq.length}/${slots()} slots used · tap to equip or remove`;
        arrowGrid.innerHTML = ARROWS.map((d) => {
            const open = unlocked(d), on = eq.includes(d.id);
            return `<button class="ab-arrow${on ? " on" : ""}" data-arrow="${d.id}" ${open ? "" : "data-locked"} title="${d.name}" style="--c:${d.color}">
                <span>${open ? d.icon : "🔒"}</span><small>${open ? d.name : `${d.unlock} waves`}</small></button>`;
        }).join("");
        const run = loadGame<Run>(RUN_ID);
        continueBtn.classList.toggle("hidden", !run);
        if (run) continueBtn.textContent = `Continue wave ${run.wave}`;
    }

    function describe(d: ArrowDef): string {
        if (!unlocked(d)) return `${d.icon} ${d.name}: clear ${d.unlock} waves in one run to unlock. ${d.desc}`;
        return `${d.icon} ${d.name}: damage ${d.dmg} · stamina ${d.stam} · weight ${d.weight || "none"}. ${d.desc}`;
    }

    upsEl.addEventListener("click", (e) => {
        const id = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-up]")?.dataset.up as Upgrade["id"] | undefined;
        const u = UPGRADES.find((q) => q.id === id);
        if (!u) return;
        const cost = upCost(u, keep.up[u.id]);
        if (keep.up[u.id] >= u.max || keep.skulls < cost) return;
        keep.skulls -= cost;
        keep.up[u.id]++;
        save();
        playSuccess();
        drawHome();
    });
    arrowGrid.addEventListener("click", (e) => {
        const id = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-arrow]")?.dataset.arrow as ArrowId | undefined;
        if (!id) return;
        const d = DEF[id];
        arrowInfo.textContent = describe(d);
        if (!unlocked(d)) return;
        keep.loadout = equipped();
        const at = keep.loadout.indexOf(id);
        if (at >= 0) {
            if (keep.loadout.length === 1) { arrowInfo.textContent = "You need at least one arrow."; return; }
            keep.loadout.splice(at, 1);
        } else {
            keep.loadout = keep.loadout.filter((q) => unlocked(DEF[q])).slice(0, slots());
            if (keep.loadout.length >= slots()) keep.loadout.shift();
            keep.loadout.push(id);
        }
        save();
        playPop();
        drawHome();
        arrowInfo.textContent = describe(d);
    });

    function drawQuiver(): void {
        const eq = equipped();
        quiverEl.innerHTML = eq.map((id, i) => {
            const d = DEF[id];
            return `<button class="arrow-btn${selected === id ? " active" : ""}${stamina < d.stam ? " tired" : ""}" data-kind="${id}" style="--arrow-color:${d.color}">
                <span class="arrow-key">${i + 1}</span><span class="arrow-icon">${d.icon}</span><span class="arrow-name">${d.name}</span><span class="arrow-sub">⚡${d.stam}</span></button>`;
        }).join("");
    }
    let quiverSig = "";
    function refreshQuiver(): void {
        const sig = equipped().map((id) => `${id}${selected === id}${stamina < DEF[id].stam}`).join();
        if (sig !== quiverSig) { quiverSig = sig; drawQuiver(); }
    }
    quiverEl.addEventListener("click", (e) => {
        const id = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-kind]")?.dataset.kind as ArrowId | undefined;
        if (id) { selected = id; refreshQuiver(); }
    });

    // ---- waves -------------------------------------------------------------
    function startRun(fromWave: number, hp?: number): void {
        maxStamina = 100 + keep.up.st * 15;
        dmgMul = 1 + keep.up.dmg * 0.1;
        const maxHp = 100 + keep.up.hp * 20;
        player = makeFighter(PLAYER_X, HOME.top, 1, "#2563eb", "#bfdbfe", maxHp);
        player.hp = Math.min(maxHp, hp ?? maxHp);
        stamina = maxStamina;
        selected = equipped()[0];
        over = false;
        running = true;
        deathTimer = 0;
        arrows = []; apples = []; particles = []; floaters = []; bolts = []; props = []; skullFx = [];
        startWave(fromWave);
        popup.classList.add("hidden");
        refreshQuiver();
    }

    function startWave(n: number): void {
        wave = n;
        player.helmet = helmetOf(keep.up.armor);
        player.plate = keep.up.armor >= 2;
        saveGame<Run>(RUN_ID, { wave, hp: player.hp });
        // Dead bodies and stuck arrows from the last wave are cleared away.
        foes = [];
        arrows = arrows.filter((a) => !a.stuck);
        props = [];
        const boss = n % 5 === 0;
        const count = boss ? (n >= 10 ? 2 : 1) : Math.min(4, 1 + Math.floor((n - 1) / 2));
        // One island each, spread over the right, further ones a little higher.
        plats = [HOME];
        islandOf = new Map();
        crumbling = [];
        const left = 470, right = W - 30, slot = (right - left) / count;
        const spots: Platform[] = [];
        for (let k = 0; k < count; k++) {
            const big = boss && k === count - 1;
            const w = big ? 180 : 96 + Math.random() * 40;
            const x = left + k * slot + Math.random() * Math.max(0, slot - w);
            const top = 200 + Math.random() * 210 - k * 20;
            spots.push({ x: Math.min(x, right - w), w, top, h: 26 });
        }
        plats.push(...spots);
        for (let k = 0; k < count; k++) {
            const isBoss = boss && k === count - 1;
            const [c, l] = isBoss ? ["#6d28d9", "#ddd6fe"] as [string, string] : ENEMY_LOOKS[k % ENEMY_LOOKS.length];
            const hp = isBoss ? 300 + n * 30 : 50 + n * 6;
            const spot = spots[k];
            // They drop in from above onto their island.
            const f = makeFighter(spot.x + spot.w * 0.55, -60 - k * 70, -1, c, l, hp, isBoss ? 1.9 : 1);
            f.homeX = f.footX;
            f.grounded = false;
            if (isBoss) { f.helmet = 2 + Math.floor(n / 10); f.plate = true; }
            else {
                if (n >= 3 && Math.random() < 0.25 + n * 0.02) f.helmet = 1;
                if (n >= 6 && Math.random() < 0.15 + n * 0.015) f.plate = true;
            }
            f.timer = 160 + k * 50 + Math.random() * 60;
            foes.push(f);
            islandOf.set(f, spot);
        }
        banner = 120;
        waveClear = 0;
    }

    function endRun(): void {
        running = false;
        over = true;
        clearGame(RUN_ID);
        const cleared = wave - 1;
        const record = cleared > keep.best;
        const before = ARROWS.filter(unlocked).length;
        keep.best = Math.max(keep.best, cleared);
        save();
        const fresh = ARROWS.filter(unlocked).length - before;
        playFail();
        popupMessage.textContent = `You fell on wave ${wave}. ${cleared} wave${cleared === 1 ? "" : "s"} cleared${record ? " · new best!" : ""}${fresh ? ` · ${fresh} new arrow${fresh > 1 ? "s" : ""} unlocked!` : ""}`;
        actionBtn.textContent = "Fight Again";
        drawHome();
        setTimeout(() => popup.classList.remove("hidden"), 400);
    }

    function waveDone(): void {
        const cleared = wave;
        if (cleared > keep.best) {
            const was = ARROWS.filter(unlocked).map((d) => d.id);
            keep.best = cleared;
            const fresh = ARROWS.filter((d) => unlocked(d) && !was.includes(d.id));
            for (const d of fresh) {
                floaters.push({ text: `New arrow: ${d.icon} ${d.name}!`, x: W / 2, y: 150, t: 0, color: d.color });
                if (equipped().length < slots() && !keep.loadout.includes(d.id)) { keep.loadout = equipped(); keep.loadout.push(d.id); }
                playSuccess();
            }
            save();
            refreshQuiver();
        }
        player.hp = Math.min(player.maxHp, player.hp + 20);
        startWave(wave + 1);
    }

    // ---- shooting ----------------------------------------------------------
    function spawnArrow(x: number, y: number, vx: number, vy: number, kind: ArrowId, mine: boolean, dmg: number, weight: number): Arrow {
        const a: Arrow = { x, y, vx, vy, angle: Math.atan2(vy, vx), kind, mine, dmg, weight, stuck: null, age: 0, hits: [], saw: 0, split: false, dead: false };
        arrows.push(a);
        return a;
    }

    function playerShoot(): void {
        const d = DEF[selected];
        const len = Math.hypot(pull.x, pull.y);
        if (len < MIN_PULL || isRagdoll(player)) return;
        if (stamina < d.stam) { floaters.push({ text: "Too tired!", x: player.footX, y: player.footY - 90, t: 0, color: "#fde047" }); return; }
        stamina -= d.stam;
        restFrames = 0;
        const p = Math.min(len, MAX_PULL) / MAX_PULL;
        const dx = pull.x / len, dy = pull.y / len;
        if (selected === "minigun") { burstLeft = 8; burstTimer = 0; burstDir = { x: dx, y: dy, p }; return; }
        const hand = player.pts[BOW];
        const sp = selected === "rocket" ? 22 : p * SPEED;
        spawnArrow(hand.x, hand.y, dx * sp, dy * sp, selected, true, d.dmg * dmgMul, d.weight);
        if (selected === "harpoon") harpoonRope = null;
        playPop();
    }

    function enemyShoot(f: Fighter): void {
        const hand = f.pts[BOW];
        const goal = player.pts[CHEST];
        const weight = f.boss ? 1.4 : 1;
        const g = GRAV * weight;
        // Search for a launch that passes closest to the player's chest.
        let best = { vx: -10, vy: -5, d: Infinity };
        for (let ai = 0; ai < 34; ai++) {
            const ang = Math.PI + 1.25 - ai * 0.04;
            for (let p = 0.4; p <= 1.001; p += 0.04) {
                let x = hand.x, y = hand.y, vx = Math.cos(ang) * p * SPEED, vy = Math.sin(ang) * p * SPEED, d = Infinity;
                const v0 = { vx, vy };
                for (let i = 0; i < 160; i++) {
                    vy += g; x += vx; y += vy;
                    const dd = Math.hypot(x - goal.x, y - goal.y);
                    if (dd < d) d = dd;
                    if (y > H || x < 0) break;
                    if (plats.some((c) => c !== HOME && x > c.x && x < c.x + c.w && y > c.top && y < c.top + c.h)) { d += 400; break; }
                }
                if (d < best.d) best = { ...v0, d };
            }
        }
        // Fixed, sloppy aim: bots never get sharper as the waves go up.
        const err = 0.24;
        const volley = f.boss ? 3 : 1;
        for (let k = 0; k < volley; k++) {
            const turn = (Math.random() - 0.5) * 2 * err + (k - (volley - 1) / 2) * 0.05;
            const pw = 1 + (Math.random() - 0.5) * 0.3;
            const c = Math.cos(turn), s = Math.sin(turn);
            const vx = (best.vx * c - best.vy * s) * pw, vy = (best.vx * s + best.vy * c) * pw;
            spawnArrow(hand.x, hand.y, vx, vy, "standard", false, f.boss ? 26 : 14 + wave * 0.8, weight);
        }
        f.aim = Math.atan2(best.vy, best.vx);
        playPop();
    }

    // ---- damage ------------------------------------------------------------
    function addParticles(x: number, y: number, color: string, n: number, speed: number, size = 3, grav = 0.15): void {
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, s = Math.random() * speed, life = 20 + Math.random() * 25;
            particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1, life, max: life, color, size, grav });
        }
    }

    function hurt(f: Fighter, dmg: number, x: number, y: number, color = "#fff", text?: string): void {
        if (!f.alive || dmg <= 0) return;
        f.hp -= dmg;
        if (text !== "") floaters.push({ text: text ?? `${Math.round(dmg)}`, x, y: y - 14, t: 0, color });
        if (f === player) { shake = Math.max(shake, 6); playThud(); }
        if (f.hp <= 0) die(f, { vx: 0, vy: 0 });
    }

    function die(f: Fighter, push: { vx: number; vy: number }, headshot = false): void {
        if (!f.alive) return;
        f.hp = 0;
        kill(f, push);
        if (f.armed) dropBow(f);
        if (f === player) { deathTimer = 120; return; }
        const isle = islandOf.get(f);
        if (isle && !crumbling.some((q) => q.c === isle)) crumbling.push({ c: isle, t: 0, vy: 0 });
        const gain = (f.boss ? 8 : 1) + (headshot ? 1 : 0);
        keep.skulls += gain;
        save();
        for (let k = 0; k < gain; k++) skullFx.push({ x: f.pts[CHEST].x + k * 8, y: f.pts[CHEST].y, t: -k * 5 });
        playSuccess();
    }

    function dropBow(f: Fighter): void {
        f.armed = false;
        const h = f.pts[BOW];
        props.push({ x: h.x, y: h.y, vx: -f.facing * 1.5, vy: -3, a: f.aim, va: 0.2, kind: "bow", life: 400, scale: f.scale });
    }

    function explode(x: number, y: number, r: number, dmg: number): void {
        addParticles(x, y, "#f97316", 26, 7, 5, 0.05);
        addParticles(x, y, "#fde047", 14, 5, 4, 0.05);
        addParticles(x, y, "#57534e", 12, 3, 7, -0.03);
        shake = Math.max(shake, 10);
        playBoom();
        for (const f of foes) {
            const c = f.pts[CHEST], d = Math.hypot(c.x - x, c.y - y);
            if (d > r * f.scale) continue;
            const k = 1 - d / (r * f.scale) * 0.6;
            const nx = (c.x - x) / (d || 1), ny = (c.y - y) / (d || 1) - 0.6;
            const push = { vx: nx * 14 * k / f.scale, vy: ny * 12 * k / f.scale };
            if (f.alive && !f.boss) knockDown(f, push, 100);
            else { for (let i = 0; i < f.pts.length; i++) shove(f, i, push.vx, push.vy); if (f.alive) f.kvx += push.vx * 0.25; }
            hurt(f, dmg * k, c.x, c.y - 30, "#fdba74");
        }
        for (const a of apples.slice()) if (Math.hypot(a.x - x, a.y - y) < r) eatApple(a);
    }

    function zap(from: Fighter): void {
        const c = from.pts[CHEST];
        const near = foes.filter((f) => f !== from && f.alive).sort((a, b) => Math.abs(a.footX - c.x) - Math.abs(b.footX - c.x)).slice(0, 2);
        let src = { x: c.x, y: c.y };
        for (const f of near) {
            const t = f.pts[CHEST];
            if (Math.hypot(t.x - src.x, t.y - src.y) > 300) break;
            const pts = [src];
            for (let k = 1; k < 7; k++) pts.push({ x: src.x + (t.x - src.x) * k / 7 + (Math.random() - 0.5) * 24, y: src.y + (t.y - src.y) * k / 7 + (Math.random() - 0.5) * 24 });
            pts.push({ x: t.x, y: t.y });
            bolts.push({ pts, t: 14 });
            f.stun = Math.max(f.stun, 70);
            hurt(f, 15 * dmgMul, t.x, t.y - 30, "#fde047");
            src = { x: t.x, y: t.y };
        }
        from.stun = Math.max(from.stun, 70);
    }

    /** An arrow struck a fighter's body part. */
    function strike(a: Arrow, f: Fighter, hit: NonNullable<ReturnType<typeof arrowHit>>): void {
        const speed = Math.hypot(a.vx, a.vy);
        const stick = (): void => {
            const pa = f.pts[hit.a], pb = f.pts[hit.b];
            const bx = pa.x + (pb.x - pa.x) * hit.t, by = pa.y + (pb.y - pa.y) * hit.t;
            a.x = hit.x; a.y = hit.y;
            a.stuck = { who: f, a: hit.a, b: hit.b, t: hit.t, ox: hit.x - bx, oy: hit.y - by };
        };
        const glance = (): void => {
            a.vx = -a.vx * 0.35; a.vy = -Math.abs(a.vy) * 0.4 - 2; a.x = hit.x - Math.sign(a.vx || 1) * 2; a.y = hit.y;
            a.hits.push(f);
            addParticles(hit.x, hit.y, "#e5e7eb", 8, 3, 2);
            playThud();
        };
        // Shove the body where it was hit.
        const push = Math.min(1.3, 0.4 * a.weight + 0.15);
        for (const i of [hit.a, hit.b]) shove(f, i, a.vx * push / f.scale, a.vy * push * 0.6 / f.scale);
        if (!f.alive) { if (a.kind !== "piercer") stick(); else a.hits.push(f); return; }
        const ghost = a.kind === "ghost";
        // Helmets turn arrows away (an axe knocks the helmet clean off).
        if (hit.part === HEAD && f.helmet > 0 && !ghost) {
            f.helmet = a.kind === "axe" ? 0 : f.helmet - 1;
            floaters.push({ text: "Clang!", x: hit.x, y: hit.y - 16, t: 0, color: "#e5e7eb" });
            if (f.helmet === 0) props.push({ x: hit.x, y: hit.y, vx: a.vx * 0.2, vy: -5, a: 0, va: 0.3, kind: "helmet", life: 300, scale: f.scale });
            if (a.kind !== "axe") { glance(); return; }
        }
        let dmg = a.dmg;
        let headshot = false;
        if (hit.part === HEAD) { headshot = true; dmg *= f.boss ? 2.5 : f === player ? 2 : 1; }
        else if (hit.part === CHEST) dmg *= 1;
        else dmg *= 0.6;
        if (f.frozen > 0) dmg *= 1.5;
        // Breastplates soak most of a body hit and the arrow bounces off.
        let bounced = false;
        if (hit.part === CHEST && f.plate && !ghost && a.kind !== "axe") { dmg *= f === player ? plateOf(keep.up.armor) : 0.35; bounced = true; }
        if (EXPLOSIVE.includes(a.kind)) {
            hurt(f, dmg * 0.5, hit.x, hit.y);
            explode(hit.x, hit.y, a.kind === "tnt" ? 120 : a.kind === "rocket" ? 70 : 60, a.kind === "tnt" ? a.dmg : a.dmg * 0.8);
            if (a.kind === "cluster") bomblets(hit.x, hit.y);
            a.dead = true;
            return;
        }
        if (bounced) glance();
        else if (a.kind === "piercer") a.hits.push(f);
        else stick();
        // A clean shot to the head finishes an ordinary archer.
        if (headshot && a.mine && !f.boss && !bounced) {
            floaters.push({ text: "HEADSHOT!", x: hit.x, y: hit.y - 26, t: 0, color: "#fde047" });
            shake = 6;
            die(f, { vx: a.vx * 0.8, vy: a.vy * 0.5 }, true);
            return;
        }
        if (headshot && !a.mine) floaters.push({ text: "Ouch, head!", x: hit.x, y: hit.y - 26, t: 0, color: "#fca5a5" });
        hurt(f, dmg, hit.x, hit.y, headshot ? "#fde047" : "#fff");
        if (!f.alive) { for (const i of [hit.a, hit.b]) shove(f, i, a.vx * 0.6, a.vy * 0.4); return; }
        // Every hit shoves a standing archer back a bit; enough of them and over the edge they go.
        if (!isRagdoll(f)) f.kvx += (a.vx * 0.045 * Math.max(0.5, a.weight)) / (f.boss ? 3 : f === player && a.weight > 1.2 ? 3 : 1);
        if (bounced) return;
        switch (a.kind) {
            case "fire": f.burn = 240; break;
            case "poison": f.poison = 360; break;
            case "frost": f.frozen = 180; break;
            case "electro": zap(f); break;
            case "vampire": player.hp = Math.min(player.maxHp, player.hp + dmg * 0.5); floaters.push({ text: `+${Math.round(dmg * 0.5)}`, x: player.footX, y: player.footY - 90, t: 0, color: "#f43f5e" }); break;
            case "balloon": if (!f.boss) { f.float = 160; f.walking = false; } break;
            case "harpoon":
                harpoonRope = { who: f, t: 40 };
                if (!f.boss) knockDown(f, { vx: -16, vy: 5 }, 110); else f.stun = 60;
                break;
            case "chainsaw": a.saw = 120; break;
        }
        // Heavy hits bowl archers over; the giant shoots heavy enough to floor you.
        const heavy = a.weight * speed;
        if (f === player ? a.weight >= 1.3 && speed > 12 : !f.boss && (a.kind === "axe" || heavy > 30)) {
            // The giant's arrows floor you, but only a gentle shove (no flying off the island).
            if (f === player) knockDown(f, { vx: a.vx * 0.25, vy: -1 }, Infinity);
            else knockDown(f, { vx: a.vx * 0.9, vy: a.vy * 0.3 - 3 }, 90);
            if (f === player) floaters.push({ text: "Knocked down! Jump to get up", x: W / 2, y: 120, t: 0, color: "#fde047" });
        }
    }

    function bomblets(x: number, y: number): void {
        for (let k = 0; k < 6; k++) {
            const a = spawnArrow(x, y - 6, (Math.random() - 0.5) * 9, -4 - Math.random() * 5, "rocket", true, 18 * dmgMul, 1);
            a.split = true; // marks a bomblet: small blast, drawn as a ball
            a.hits.push(...foes);
        }
    }

    function eatApple(a: Apple): void {
        apples = apples.filter((q) => q !== a);
        const heal = a.kind !== "green", rest = a.kind !== "red";
        if (heal) player.hp = Math.min(player.maxHp, player.hp + (a.kind === "gold" ? 60 : 35));
        if (rest) stamina = maxStamina;
        const color = a.kind === "red" ? "#ef4444" : a.kind === "green" ? "#22c55e" : "#facc15";
        addParticles(a.x, a.y, color, 18, 4, 4);
        floaters.push({ text: a.kind === "red" ? "+Health" : a.kind === "green" ? "+Stamina" : "+Health +Stamina", x: a.x, y: a.y - 20, t: 0, color });
        playSuccess();
    }

    // ---- simulation --------------------------------------------------------
    function stepArrow(a: Arrow): void {
        if (a.stuck === "ground") { a.age++; if (a.age > 900) a.dead = true; return; }
        if (a.stuck) {
            const { who, a: ia, b: ib, t, ox, oy } = a.stuck;
            const pa = who.pts[ia], pb = who.pts[ib];
            a.x = pa.x + (pb.x - pa.x) * t + ox;
            a.y = pa.y + (pb.y - pa.y) * t + oy;
            if (a.saw > 0) {
                a.saw--;
                if (a.saw % 5 === 0 && who.alive) { hurt(who, 2.2 * dmgMul, a.x, a.y, "#d1d5db", a.saw % 20 === 0 ? undefined : ""); addParticles(a.x, a.y, "#fbbf24", 3, 3, 2); shove(who, ia, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4); }
            }
            return;
        }
        a.age++;
        const x0 = a.x, y0 = a.y;
        // Magnet arrows bend towards the nearest standing archer.
        if (a.kind === "magnet" && a.age > 6) {
            const target = foes.filter((f) => f.alive).sort((p, q) => Math.hypot(p.pts[CHEST].x - a.x, p.pts[CHEST].y - a.y) - Math.hypot(q.pts[CHEST].x - a.x, q.pts[CHEST].y - a.y))[0];
            if (target) {
                const want = Math.atan2(target.pts[CHEST].y - a.y, target.pts[CHEST].x - a.x), have = Math.atan2(a.vy, a.vx);
                let d = want - have;
                while (d > Math.PI) d -= Math.PI * 2;
                while (d < -Math.PI) d += Math.PI * 2;
                const turn = Math.max(-0.05, Math.min(0.05, d)), sp = Math.hypot(a.vx, a.vy);
                a.vx = Math.cos(have + turn) * sp;
                a.vy = Math.sin(have + turn) * sp;
            }
        }
        a.vy += GRAV * (a.kind === "balloon" ? 0.55 : a.kind === "rocket" && !a.split ? 0 : a.weight || 1);
        a.x += a.vx;
        a.y += a.vy;
        a.angle = Math.atan2(a.vy, a.vx);
        if (a.kind === "rocket" && !a.split && frame % 2 === 0) particles.push({ x: x0, y: y0, vx: -a.vx * 0.1, vy: Math.random() - 0.5, life: 18, max: 18, color: "#fb923c", size: 4, grav: -0.02 });
        if (a.kind === "fire" && frame % 3 === 0) particles.push({ x: a.x, y: a.y, vx: 0, vy: -0.5, life: 14, max: 14, color: "#f97316", size: 3, grav: -0.03 });
        // Triple arrows split once they're on their way.
        if (a.kind === "triple" && !a.split && a.age === 18) {
            a.split = true;
            for (const turn of [-0.11, 0.11]) {
                const c = Math.cos(turn), s = Math.sin(turn);
                const b = spawnArrow(a.x, a.y, a.vx * c - a.vy * s, a.vx * s + a.vy * c, "triple", true, a.dmg, a.weight);
                b.split = true;
            }
        }
        // Apples (only your arrows count).
        if (a.mine) for (const ap of apples) if (Math.hypot(ap.x - a.x, ap.y - a.y) < 15) { eatApple(ap); break; }
        // Bodies: yours hit them, theirs hit you; anyone's arrows stick in the fallen.
        const bodies = a.mine ? foes : [player];
        for (const f of bodies) {
            if (a.hits.includes(f)) continue;
            if (!a.mine && f === player && Math.hypot(x0 - player.pts[CHEST].x, y0 - player.pts[CHEST].y) < 30 && a.age < 4) continue;
            const hit = arrowHit(f, x0, y0, a.x, a.y);
            if (hit) {
                if (a.split && a.kind === "rocket") { explode(hit.x, hit.y, 45, a.dmg); a.dead = true; return; }
                strike(a, f, hit);
                if (a.stuck || a.dead) return;
            }
        }
        // Islands: arrows stick into the grass on top, glance off the rocky sides
        // and underneath (ghosts drift through, explosives go off).
        for (const c of plats) {
            if (a.x < c.x || a.x > c.x + c.w || a.y < c.top || a.y > c.top + c.h || a.kind === "ghost") continue;
            if (EXPLOSIVE.includes(a.kind)) { blowUp(a); return; }
            const sp = Math.hypot(a.vx, a.vy);
            if (y0 <= c.top) {
                if (Math.abs(a.vy) < sp * 0.38 && sp > 8) { a.y = c.top - 1; a.vy = -Math.abs(a.vy) * 0.5; a.vx *= 0.7; addParticles(a.x, c.top, "#a3e635", 5, 2, 2); }
                else { a.y = c.top + 4; a.stuck = "ground"; a.age = 0; }
                return;
            }
            if (y0 >= c.top + c.h) { a.y = c.top + c.h + 1; a.vy = Math.abs(a.vy) * 0.45; }
            else { a.x = x0 < c.x ? c.x - 1 : c.x + c.w + 1; a.vx = -a.vx * 0.45; a.vy *= 0.6; }
            addParticles(a.x, a.y, "#d6d3d1", 6, 2.5, 2);
            return;
        }
        if (a.y > H + 60) a.dead = true;
        if (a.x < -60 || a.x > W + 60 || a.y < -600) a.dead = true;
    }

    function blowUp(a: Arrow): void {
        a.dead = true;
        if (a.split) { explode(a.x, a.y, 45, a.dmg); return; }
        explode(a.x, a.y, a.kind === "tnt" ? 120 : a.kind === "rocket" ? 70 : 60, a.kind === "tnt" ? a.dmg : a.dmg * 0.8);
        if (a.kind === "cluster") bomblets(a.x, a.y);
    }

    function stepFoe(f: Fighter): void {
        if (f.fade > 0) f.fade++;
        stepFighter(f, plats);
        if (!f.alive) return;
        if (fellOff(f)) { floaters.push({ text: "Into the void!", x: Math.max(80, Math.min(W - 80, f.footX)), y: H - 60, t: 0, color: "#c4b5fd" }); die(f, { vx: 0, vy: 0 }); return; }
        // Status effects.
        if (f.burn > 0) { f.burn--; if (f.burn % 12 === 0) hurt(f, 1.2 * dmgMul, f.pts[HEAD].x, f.pts[HEAD].y, "#fdba74", f.burn % 48 === 0 ? undefined : ""); if (frame % 3 === 0) addParticles(f.pts[CHEST].x, f.pts[CHEST].y, "#f97316", 1, 1, 4, -0.08); }
        if (f.poison > 0) { f.poison--; if (f.poison % 15 === 0) hurt(f, 1 * dmgMul, f.pts[HEAD].x, f.pts[HEAD].y, "#bef264", f.poison % 60 === 0 ? undefined : ""); if (frame % 6 === 0) addParticles(f.pts[HEAD].x, f.pts[HEAD].y, "#84cc16", 1, 0.6, 3, -0.04); }
        if (!f.alive) return;
        if (f.float > 0) {
            f.float--;
            if (f.float === 0) {
                // Pop! Down they come.
                addParticles(f.pts[HEAD].x, f.pts[HEAD].y - 40, "#f472b6", 12, 4, 3);
                playPop();
                const under = plats.find((c) => f.footX > c.x && f.footX < c.x + c.w && c.top >= f.footY);
                const fall = (under ? under.top : H) - f.footY;
                knockDown(f, { vx: 0, vy: 2 }, 80);
                hurt(f, fall * 0.22, f.pts[CHEST].x, f.pts[CHEST].y - 20, "#f9a8d4");
            }
            f.draw = 0;
            return;
        }
        if (f.frozen > 0) { f.frozen--; return; }
        if (f.stun > 0) { f.stun--; f.draw = 0; return; }
        if (isRagdoll(f)) return;
        if (!f.grounded) return;
        // Step back to the middle of the island after being shoved.
        const gap = f.homeX - f.footX;
        f.walking = Math.abs(gap) > 6 && Math.abs(f.kvx) < 0.3;
        if (f.walking) { f.footX += Math.sign(gap) * (f.boss ? 0.6 : 0.8); }
        if (!player.alive) { f.draw = Math.max(0, f.draw - 0.05); return; }
        f.timer--;
        // Turn the bow towards you and draw it before letting go.
        const want = Math.atan2(player.pts[CHEST].y - f.pts[CHEST].y - 80, player.pts[CHEST].x - f.pts[CHEST].x);
        f.aim += (want - f.aim) * 0.05;
        if (f.timer < 45) f.draw = Math.min(1, f.draw + 0.03);
        if (f.timer <= 0) {
            enemyShoot(f);
            f.draw = 0;
            const reload = Math.max(75, 170 - wave * 5);
            f.timer = reload * (f.boss ? 1.3 : 1) + Math.random() * 50;
        }
    }

    function step(): void {
        frame++;
        if (shake > 0) shake--;
        if (banner > 0) banner--;
        if (!running && !over) return;
        // You.
        stepFighter(player, plats);
        if (player.alive && fellOff(player)) die(player, { vx: 0, vy: 0 });
        if (player.alive) {
            if (aiming && !isRagdoll(player)) {
                holdFrames++;
                // Holding the bow drawn for long wears you out.
                if (holdFrames > 60) stamina = Math.max(0, stamina - 0.22);
                const len = Math.hypot(pull.x, pull.y);
                player.aim = len > 2 ? Math.atan2(pull.y, pull.x) : player.aim;
                player.draw = Math.min(1, len / MAX_PULL);
                restFrames = 0;
            } else {
                player.draw = Math.max(0, player.draw - 0.1);
                if (++restFrames > 40) stamina = Math.min(maxStamina, stamina + REFILL * (1 + keep.up.rec * 0.12));
            }
            if (burstLeft > 0 && --burstTimer <= 0) {
                burstLeft--;
                burstTimer = 4;
                const turn = (Math.random() - 0.5) * 0.16, c = Math.cos(turn), s = Math.sin(turn);
                const dx = burstDir.x * c - burstDir.y * s, dy = burstDir.x * s + burstDir.y * c;
                const hand = player.pts[BOW], sp = burstDir.p * SPEED;
                spawnArrow(hand.x, hand.y, dx * sp, dy * sp, "minigun", true, DEF.minigun.dmg * dmgMul, DEF.minigun.weight);
                playPop();
            }
        }
        foes.forEach(stepFoe);
        // Nobody walks or falls through anybody else.
        separateFighters([player, ...foes]);
        // Islands of fallen archers shake for a moment, then drop away (taking the body and any stuck arrows).
        for (const q of crumbling) {
            q.t++;
            if (q.t < 45) { if (q.t % 6 === 0) addParticles(q.c.x + Math.random() * q.c.w, q.c.top + q.c.h, "#a8a29e", 1, 0.5, 3); continue; }
            if (q.t === 45) addParticles(q.c.x + q.c.w / 2, q.c.top + q.c.h, "#a8a29e", 14, 3, 4);
            const was = q.c.top;
            q.vy = Math.min(14, q.vy + GRAV * 1.1);
            q.c.top += q.vy;
            for (const a of arrows) if (a.stuck === "ground" && a.x >= q.c.x - 2 && a.x <= q.c.x + q.c.w + 2 && a.y > was - 10 && a.y < was + q.c.h + 10) a.y += q.vy;
        }
        if (crumbling.some((q) => q.c.top > H + 200)) {
            plats = plats.filter((c) => c.top <= H + 200);
            crumbling = crumbling.filter((q) => q.c.top <= H + 200);
        }
        for (const a of arrows) stepArrow(a);
        arrows = arrows.filter((a) => !a.dead);
        if (arrows.length > 220) arrows.splice(0, arrows.length - 220);
        // Apples tossed up from below now and then.
        if (running && --appleTimer <= 0) {
            appleTimer = 420 + Math.random() * 300;
            const r = Math.random();
            apples.push({ x: 300 + Math.random() * 300, y: H + 20, vx: (Math.random() - 0.5) * 3 * APPLE_PACE, vy: (-12.5 - Math.random() * 2.5) * APPLE_PACE, kind: r < 0.12 ? "gold" : r < 0.5 ? "green" : "red" });
        }
        for (const a of apples) {
            a.vy += 0.16 * APPLE_PACE * APPLE_PACE; a.x += a.vx; a.y += a.vy;
            // Apples knock against islands and archers like everything else.
            bounceOff(a, 11, plats, 0.5);
            for (const f of [player, ...foes]) bounceOffFighter(a, 11, f);
        }
        apples = apples.filter((a) => a.y < H + 40);
        for (const p of particles) { p.vy += p.grav; p.x += p.vx; p.y += p.vy; p.life--; }
        particles = particles.filter((p) => p.life > 0);
        for (const p of props) {
            p.vy += GRAV * 1.2; p.x += p.vx; p.y += p.vy; p.a += p.va; p.life--;
            if (bounceOff(p, 4, plats, 0.3)) { p.vx *= 0.8; p.va *= 0.6; }
        }
        props = props.filter((p) => p.life > 0 && p.y < H + 40);
        floaters = floaters.filter((f) => ++f.t < 70);
        bolts = bolts.filter((b) => --b.t > 0);
        skullFx = skullFx.filter((s) => ++s.t < 45);
        if (harpoonRope && --harpoonRope.t <= 0) harpoonRope = null;
        if (!running) return;
        if (!player.alive) {
            if (--deathTimer <= 0) endRun();
            return;
        }
        // Wave cleared once every archer is down for good.
        if (foes.every((f) => !f.alive)) {
            if (waveClear === 0) { waveClear = 1; floaters.push({ text: `Wave ${wave} cleared!`, x: W / 2, y: 120, t: 0, color: "#86efac" }); }
            if (++waveClear > 110) waveDone();
        }
        if (frame % 10 === 0) refreshQuiver();
    }

    // ---- drawing -----------------------------------------------------------
    function drawBackground(): void {
        const sky = ctx.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, "#fca5a5");
        sky.addColorStop(0.55, "#fde68a");
        sky.addColorStop(1, "#fef3c7");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = "#fff7ed";
        ctx.beginPath();
        ctx.arc(760, 150, 46, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#c08497";
        ctx.beginPath();
        ctx.moveTo(0, 360);
        for (let x = 0; x <= W; x += 80) ctx.lineTo(x, 330 - Math.sin(x * 0.013) * 50 - Math.sin(x * 0.031) * 20);
        ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
        ctx.fillStyle = "#8f6a7c";
        ctx.beginPath();
        ctx.moveTo(0, 420);
        for (let x = 0; x <= W; x += 60) ctx.lineTo(x, 405 - Math.sin(x * 0.02 + 1) * 24);
        ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
        // A sea of cloud far below.
        ctx.fillStyle = "rgba(255,255,255,.75)";
        for (let k = 0; k < 14; k++) {
            const x = ((k * 97 + frame * 0.2) % (W + 160)) - 80;
            ctx.beginPath(); ctx.ellipse(x, H - 18 + (k % 3) * 8, 70, 22, 0, 0, Math.PI * 2); ctx.fill();
        }
        for (const c of plats) {
            const q = crumbling.find((k) => k.c === c);
            ctx.save();
            if (q && q.t < 45) ctx.translate(Math.sin(q.t * 1.9) * (1 + q.t / 20), 0);
            // Rocky underside tapering to a point, grass on top.
            ctx.fillStyle = "#78716c";
            ctx.strokeStyle = "#44403c";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(c.x, c.top + 6);
            ctx.lineTo(c.x + c.w, c.top + 6);
            ctx.lineTo(c.x + c.w - 6, c.top + c.h);
            ctx.lineTo(c.x + c.w * 0.62, c.top + c.h + 34);
            ctx.lineTo(c.x + c.w * 0.4, c.top + c.h + 22);
            ctx.lineTo(c.x + 6, c.top + c.h);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#65a30d";
            ctx.strokeStyle = "#3f6212";
            ctx.beginPath();
            ctx.roundRect(c.x - 3, c.top - 2, c.w + 6, 12, 6);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }
    }

    function drawBow(x: number, y: number, aim: number, s: number, draw: number, sx?: number, sy?: number): void {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(aim);
        ctx.strokeStyle = "#7c2d12";
        ctx.lineWidth = 3.5 * s;
        ctx.beginPath();
        ctx.arc(-4 * s, 0, 20 * s, -1.2, 1.2);
        ctx.stroke();
        ctx.restore();
        const tipA = { x: x + Math.cos(aim - 1.2) * 20 * s - Math.cos(aim) * 4 * s, y: y + Math.sin(aim - 1.2) * 20 * s - Math.sin(aim) * 4 * s };
        const tipB = { x: x + Math.cos(aim + 1.2) * 20 * s - Math.cos(aim) * 4 * s, y: y + Math.sin(aim + 1.2) * 20 * s - Math.sin(aim) * 4 * s };
        ctx.strokeStyle = "rgba(255,255,255,.85)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(tipA.x, tipA.y);
        if (sx !== undefined && sy !== undefined && draw > 0.05) ctx.lineTo(sx, sy);
        ctx.lineTo(tipB.x, tipB.y);
        ctx.stroke();
    }

    function drawFighter(f: Fighter): void {
        const s = f.scale, p = f.pts;
        ctx.globalAlpha = f.fade ? Math.max(0, 1 - f.fade / 60) : 1;
        if (f.float > 0) {
            const h = p[HEAD];
            ctx.strokeStyle = "#1f2937";
            ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.moveTo(h.x, h.y - HEAD_R * s); ctx.lineTo(h.x + 4, h.y - 46); ctx.stroke();
            ctx.fillStyle = "#f472b6";
            ctx.beginPath(); ctx.ellipse(h.x + 4, h.y - 62, 15, 19, 0, 0, Math.PI * 2); ctx.fill();
        }
        ctx.lineCap = "round";
        ctx.strokeStyle = f.frozen > 0 ? "#67e8f9" : f.color;
        ctx.lineWidth = 5 * s;
        for (const [a, b] of STICKS) {
            if (a === HEAD) continue;
            ctx.beginPath(); ctx.moveTo(p[a].x, p[a].y); ctx.lineTo(p[b].x, p[b].y); ctx.stroke();
        }
        ctx.beginPath(); ctx.moveTo(p[HEAD].x, p[HEAD].y); ctx.lineTo(p[CHEST].x, p[CHEST].y); ctx.stroke();
        if (f.plate) {
            ctx.strokeStyle = "#9ca3af";
            ctx.lineWidth = 11 * s;
            ctx.beginPath(); ctx.moveTo(p[CHEST].x, p[CHEST].y + 2); ctx.lineTo(p[PELVIS].x, p[PELVIS].y - 2); ctx.stroke();
        }
        ctx.fillStyle = f.frozen > 0 ? "#cffafe" : f.light;
        ctx.strokeStyle = f.frozen > 0 ? "#0891b2" : f.color;
        ctx.lineWidth = 3 * s;
        ctx.beginPath(); ctx.arc(p[HEAD].x, p[HEAD].y, HEAD_R * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        if (f.helmet > 0) {
            ctx.fillStyle = "#9ca3af";
            ctx.strokeStyle = "#4b5563";
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(p[HEAD].x, p[HEAD].y - 1, (HEAD_R + 2) * s, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        // Eyes: little x's when beaten.
        const ex = p[HEAD].x + f.facing * 3 * s, ey = p[HEAD].y - 1;
        ctx.strokeStyle = "#111827";
        ctx.lineWidth = 1.6;
        if (!f.alive) { ctx.beginPath(); ctx.moveTo(ex - 2.5, ey - 2.5); ctx.lineTo(ex + 2.5, ey + 2.5); ctx.moveTo(ex + 2.5, ey - 2.5); ctx.lineTo(ex - 2.5, ey + 2.5); ctx.stroke(); }
        else { ctx.fillStyle = "#111827"; ctx.beginPath(); ctx.arc(ex, ey, 1.6 * s, 0, Math.PI * 2); ctx.fill(); }
        if (f.armed && !isRagdoll(f)) {
            const a = f.facing > 0 || f === player ? f.aim : f.aim;
            drawBow(p[BOW].x, p[BOW].y, a, s, f.draw, p[STRING].x, p[STRING].y);
            if (f.draw > 0.1) {
                // The nocked arrow.
                ctx.strokeStyle = "#e7d3b0";
                ctx.lineWidth = 2;
                ctx.beginPath(); ctx.moveTo(p[STRING].x, p[STRING].y); ctx.lineTo(p[STRING].x + Math.cos(a) * 32 * s, p[STRING].y + Math.sin(a) * 32 * s); ctx.stroke();
            }
        }
        if (f.stun > 0 && f.alive) {
            ctx.fillStyle = "#fde047";
            for (let k = 0; k < 3; k++) { const a = frame / 8 + k * 2.1; ctx.beginPath(); ctx.arc(p[HEAD].x + Math.cos(a) * 14 * s, p[HEAD].y - 16 * s + Math.sin(a) * 4, 2.5, 0, Math.PI * 2); ctx.fill(); }
        }
        if (f.frozen > 0) {
            ctx.fillStyle = "rgba(165,243,252,.35)";
            ctx.strokeStyle = "rgba(8,145,178,.6)";
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.roundRect(f.footX - 20 * s, f.footY - 74 * s, 40 * s, 76 * s, 6); ctx.fill(); ctx.stroke();
        }
        ctx.globalAlpha = 1;
        // Health bar over enemies.
        if (f !== player && f.alive) {
            const w = 46 * s, x = f.pts[HEAD].x - w / 2, y = f.pts[HEAD].y - 26 * s - (f.float ? 40 : 0);
            ctx.fillStyle = "rgba(0,0,0,.45)";
            ctx.fillRect(x - 1, y - 1, w + 2, 7);
            ctx.fillStyle = f.boss ? "#a855f7" : "#ef4444";
            ctx.fillRect(x, y, w * Math.max(0, f.hp / f.maxHp), 5);
        }
    }

    function drawArrow(a: Arrow): void {
        const d = DEF[a.kind];
        const ang = a.stuck && a.stuck !== "ground" ? Math.atan2(a.stuck.oy, a.stuck.ox) + Math.PI : a.angle;
        ctx.save();
        ctx.translate(a.x, a.y);
        if (a.split && a.kind === "rocket") {
            ctx.fillStyle = "#1f2937";
            ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
            return;
        }
        ctx.rotate(a.stuck && a.stuck !== "ground" ? a.angle : ang);
        const len = a.mine ? 30 : 30 * (a.weight > 1.2 ? 1.5 : 1);
        ctx.strokeStyle = a.mine ? "#78350f" : "#3f3f46";
        ctx.lineWidth = a.weight > 1.2 ? 3 : 2;
        ctx.beginPath(); ctx.moveTo(-len, 0); ctx.lineTo(0, 0); ctx.stroke();
        // Fletching.
        ctx.fillStyle = a.mine ? d.color : "#f87171";
        ctx.beginPath(); ctx.moveTo(-len, 0); ctx.lineTo(-len - 6, -5); ctx.lineTo(-len + 6, 0); ctx.lineTo(-len - 6, 5); ctx.closePath(); ctx.fill();
        // Head, by kind.
        if (a.kind === "axe") {
            ctx.rotate(a.stuck ? 0 : a.age * 0.3);
            ctx.fillStyle = "#9ca3af"; ctx.strokeStyle = "#374151"; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(-2, -2); ctx.quadraticCurveTo(12, -14, 10, 2); ctx.quadraticCurveTo(6, 10, -2, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
        } else if (a.kind === "tnt" || a.kind === "cluster") {
            ctx.fillStyle = a.kind === "tnt" ? "#dc2626" : "#334155";
            ctx.fillRect(-10, -5, 14, 10);
        } else if (a.kind === "rocket") {
            ctx.fillStyle = "#e5e7eb"; ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-6, -5); ctx.lineTo(-6, 5); ctx.fill();
        } else if (a.kind === "chainsaw") {
            ctx.fillStyle = "#9ca3af"; ctx.beginPath(); ctx.arc(2, 0, 6, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = "#374151"; ctx.lineWidth = 1.5;
            for (let k = 0; k < 6; k++) { const r = k + frame * 0.5; ctx.beginPath(); ctx.moveTo(2 + Math.cos(r) * 6, Math.sin(r) * 6); ctx.lineTo(2 + Math.cos(r) * 9, Math.sin(r) * 9); ctx.stroke(); }
        } else {
            ctx.fillStyle = a.kind === "ghost" ? "rgba(224,231,255,.8)" : a.mine && a.kind !== "standard" ? d.color : "#d4d4d8";
            ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(-3, -4); ctx.lineTo(-3, 4); ctx.closePath(); ctx.fill();
        }
        if (a.kind === "balloon" && !a.stuck) {
            ctx.fillStyle = "#f472b6"; ctx.beginPath(); ctx.ellipse(-len / 2, -16, 7, 9, 0, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
    }

    function drawApple(a: Apple): void {
        const c = a.kind === "red" ? "#ef4444" : a.kind === "green" ? "#22c55e" : "#facc15";
        if (a.kind === "gold") { ctx.fillStyle = "rgba(250,204,21,.3)"; ctx.beginPath(); ctx.arc(a.x, a.y, 20, 0, Math.PI * 2); ctx.fill(); }
        ctx.fillStyle = c;
        ctx.strokeStyle = "#1f2937";
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(a.x, a.y, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = "#78350f"; ctx.beginPath(); ctx.moveTo(a.x, a.y - 10); ctx.lineTo(a.x + 2, a.y - 16); ctx.stroke();
        ctx.fillStyle = "#16a34a"; ctx.beginPath(); ctx.ellipse(a.x + 6, a.y - 14, 5, 2.5, -0.4, 0, Math.PI * 2); ctx.fill();
    }

    function drawSkull(x: number, y: number, s: number): void {
        ctx.fillStyle = "#f5f5f4";
        ctx.strokeStyle = "#1c1917";
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(x, y - 1 * s, 7 * s, Math.PI, 0); ctx.lineTo(x + 5 * s, y + 6 * s); ctx.lineTo(x - 5 * s, y + 6 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#1c1917";
        ctx.beginPath(); ctx.arc(x - 2.6 * s, y, 1.8 * s, 0, Math.PI * 2); ctx.arc(x + 2.6 * s, y, 1.8 * s, 0, Math.PI * 2); ctx.fill();
    }

    function drawHud(): void {
        const bar = (y: number, frac: number, color: string, label: string): void => {
            ctx.fillStyle = "rgba(28,25,23,.7)";
            ctx.beginPath(); ctx.roundRect(14, y, 200, 18, 9); ctx.fill();
            ctx.fillStyle = color;
            ctx.beginPath(); ctx.roundRect(16, y + 2, 196 * Math.max(0, Math.min(1, frac)), 14, 7); ctx.fill();
            ctx.fillStyle = "#fff";
            ctx.font = canvasFont(12, 800);
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
            ctx.fillText(label, 22, y + 9.5);
        };
        bar(14, player.hp / player.maxHp, "#ef4444", `HP ${Math.max(0, Math.ceil(player.hp))}`);
        bar(38, stamina / maxStamina, stamina < DEF[selected].stam ? "#a16207" : "#eab308", `Stamina ${Math.floor(stamina)}`);
        drawSkull(232, 23, 1.2);
        ctx.fillStyle = "#1c1917";
        ctx.font = canvasFont(18, 900);
        ctx.textAlign = "left";
        ctx.fillText(String(keep.skulls), 246, 24);
        ctx.textAlign = "center";
        ctx.font = canvasFont(20, 900);
        const left = foes.filter((f) => f.alive).length;
        ctx.fillText(`Wave ${wave}${foes.some((f) => f.boss) ? " · Giant!" : ""} · ${left} left`, W / 2, 26);
        // Jump button.
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = isRagdoll(player) && player.alive ? "#fde047" : "rgba(28,25,23,.55)";
        ctx.beginPath(); ctx.arc(JUMP_BTN.x, JUMP_BTN.y, JUMP_BTN.r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = isRagdoll(player) && player.alive ? "#1c1917" : "#fff";
        ctx.font = canvasFont(15, 900);
        ctx.fillText(isRagdoll(player) && player.alive ? "Get up" : "⤒ Jump", JUMP_BTN.x, JUMP_BTN.y + 1);
        ctx.globalAlpha = 1;
    }

    function render(): void {
        ctx.save();
        if (shake) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
        drawBackground();
        for (const p of props) {
            ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a);
            if (p.kind === "bow") { ctx.strokeStyle = "#7c2d12"; ctx.lineWidth = 3.5 * p.scale; ctx.beginPath(); ctx.arc(0, 0, 20 * p.scale, -1.2, 1.2); ctx.stroke(); }
            else { ctx.fillStyle = "#9ca3af"; ctx.strokeStyle = "#4b5563"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, 11 * p.scale, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); }
            ctx.restore();
        }
        apples.forEach(drawApple);
        if (harpoonRope) {
            ctx.strokeStyle = "#57534e"; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(player.pts[BOW].x, player.pts[BOW].y); ctx.lineTo(harpoonRope.who.pts[CHEST].x, harpoonRope.who.pts[CHEST].y); ctx.stroke();
        }
        foes.forEach(drawFighter);
        drawFighter(player);
        arrows.forEach(drawArrow);
        // Aim guide: the first part of the arc.
        if (aiming && running && !isRagdoll(player)) {
            const len = Math.hypot(pull.x, pull.y);
            if (len >= MIN_PULL) {
                const d = DEF[selected], p = Math.min(len, MAX_PULL) / MAX_PULL;
                const sp = selected === "rocket" ? 22 : p * SPEED;
                let x = player.pts[BOW].x, y = player.pts[BOW].y, vx = pull.x / len * sp, vy = pull.y / len * sp;
                const g = GRAV * (selected === "balloon" ? 0.55 : selected === "rocket" ? 0 : d.weight);
                ctx.fillStyle = stamina < d.stam ? "rgba(239,68,68,.8)" : "rgba(255,255,255,.9)";
                for (let i = 0; i < 26; i++) {
                    vy += g; x += vx; y += vy;
                    if (i % 2 === 0) { ctx.beginPath(); ctx.arc(x, y, 3 - i * 0.08, 0, Math.PI * 2); ctx.fill(); }
                }
            }
        }
        for (const b of bolts) {
            ctx.strokeStyle = `rgba(253, 224, 71, ${b.t / 14})`;
            ctx.lineWidth = 3;
            ctx.beginPath(); b.pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.stroke();
        }
        for (const p of particles) {
            ctx.globalAlpha = Math.max(0, p.life / p.max);
            ctx.fillStyle = p.color;
            ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        }
        ctx.globalAlpha = 1;
        for (const s of skullFx) {
            if (s.t < 0) continue;
            const k = s.t / 45;
            drawSkull(s.x + (232 - s.x) * k * k, s.y + (23 - s.y) * k * k - Math.sin(k * Math.PI) * 60, 1.1);
        }
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (const f of floaters) {
            ctx.globalAlpha = Math.min(1, (70 - f.t) / 20);
            ctx.font = canvasFont(f.text.length > 12 ? 20 : 17, 900);
            ctx.lineWidth = 4;
            ctx.strokeStyle = "#1c1917";
            ctx.strokeText(f.text, f.x, f.y - f.t * 0.5);
            ctx.fillStyle = f.color;
            ctx.fillText(f.text, f.x, f.y - f.t * 0.5);
        }
        ctx.globalAlpha = 1;
        ctx.restore();
        if (running || over) drawHud();
        if (banner > 0 && running) {
            ctx.globalAlpha = Math.min(1, banner / 30);
            ctx.font = canvasFont(46, 900);
            ctx.textAlign = "center";
            ctx.lineWidth = 7;
            ctx.strokeStyle = "#1c1917";
            const t = wave % 5 === 0 ? `Wave ${wave}: a Giant!` : `Wave ${wave}`;
            ctx.strokeText(t, W / 2, H / 2 - 60);
            ctx.fillStyle = wave % 5 === 0 ? "#c4b5fd" : "#fff";
            ctx.fillText(t, W / 2, H / 2 - 60);
            ctx.globalAlpha = 1;
        }
    }

    function loop(t: number): void {
        raf = requestAnimationFrame(loop);
        if (!last) last = t;
        acc = Math.min(acc + (t - last), 100);
        last = t;
        if (!pause.paused) while (acc >= 1000 / 60) { step(); acc -= 1000 / 60; }
        else acc = 0;
        render();
    }

    // ---- input -------------------------------------------------------------
    function jump(): void {
        if (!running || !player.alive) return;
        if (stamina < JUMP_COST) { floaters.push({ text: "Too tired!", x: player.footX, y: player.footY - 90, t: 0, color: "#fde047" }); return; }
        if (isRagdoll(player)) { if (getUp(player, plats)) { stamina -= JUMP_COST; restFrames = 0; playPop(); } return; }
        if (!player.grounded) return;
        player.vy = -8.5;
        stamina -= JUMP_COST;
        restFrames = 0;
        playPop();
    }

    const toLogical = (e: PointerEvent): { x: number; y: number } => {
        const r = canvas.getBoundingClientRect();
        return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
    };
    canvas.addEventListener("pointerdown", (e) => {
        if (!running) return;
        const p = toLogical(e);
        if (Math.hypot(p.x - JUMP_BTN.x, p.y - JUMP_BTN.y) < JUMP_BTN.r + 6) { jump(); return; }
        aiming = true;
        holdFrames = 0;
        dragStart = p;
        pull = { x: 0, y: 0 };
        canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
        if (!aiming) return;
        const p = toLogical(e);
        pull = { x: dragStart.x - p.x, y: dragStart.y - p.y };
    });
    const release = (): void => {
        if (!aiming) return;
        aiming = false;
        if (running && player.alive) playerShoot();
        pull = { x: 0, y: 0 };
    };
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", () => { aiming = false; });

    const onKey = (e: KeyboardEvent): void => {
        if (!running) return;
        if (e.code === "Space" || e.code === "KeyW" || e.code === "ArrowUp") { e.preventDefault(); if (!e.repeat) jump(); return; }
        const n = Number(e.key);
        const eq = equipped();
        if (n >= 1 && n <= eq.length) { selected = eq[n - 1]; refreshQuiver(); }
    };
    document.addEventListener("keydown", onKey);
    actionBtn.addEventListener("click", () => { clearGame(RUN_ID); startRun(1); });
    continueBtn.addEventListener("click", () => {
        const run = loadGame<Run>(RUN_ID);
        startRun(run?.wave ?? 1, run?.hp);
    });

    drawHome();
    drawQuiver();
    raf = requestAnimationFrame(loop);
    Object.defineProperty(canvas, "probe", {
        value: () => ({
            running, wave, hp: player.hp, stamina, down: isRagdoll(player), skulls: keep.skulls, best: keep.best,
            foes: foes.map((f) => ({ alive: f.alive, x: f.pts[HEAD].x, y: f.pts[HEAD].y, cx: f.pts[CHEST].x, cy: f.pts[CHEST].y, boss: f.boss, walking: f.walking })),
            hand: { x: player.pts[BOW].x, y: player.pts[BOW].y },
        }),
    });
    Object.defineProperty(canvas, "shoot", {
        // For automated checks: fire with a given pull.
        value: (px: number, py: number, kind?: ArrowId) => { if (kind) selected = kind; pull = { x: px, y: py }; playerShoot(); pull = { x: 0, y: 0 }; },
    });

    return () => {
        running = false;
        cancelAnimationFrame(raf);
        document.removeEventListener("keydown", onKey);
        pause.destroy();
        destroyCanvas();
    };
}

