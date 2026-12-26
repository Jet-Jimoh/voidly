import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { texture } from "../../shared/realism";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { createPause } from "../../shared/pause";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { createUpgradeShop, showWalletIn, loadProgress, saveProgress, levelOf, addCoins, type UpgradeDef } from "../../shared/upgrades";
import { markComplete } from "../../src/completion";

// Colony builder on Mars. Balance metal, food, water and oxygen; solar only
// works by day, so batteries and later reactors carry the night. Colonists
// walk to their jobs by day and home at night; new ones arrive by shuttle
// when there's room and morale is good. Dust storms, meteor showers and
// supply drops shake things up. Grow the colony to 50 people to win.

const W = 800;
const H = 480;
const TILE = 20;
const COLS = W / TILE; // 40
const ROWS = H / TILE; // 24
const STEP_MS = 1000 / 60;
const DAY = 75; // seconds per sol
const WIN_POP = 50;
const GAME_ID = "red-haven";
const SHIELD_R = 140;

const RESEARCH: UpgradeDef[] = [
    { id: "prefab", name: "Prefab Kits", maxLevel: 5, baseCost: 20, growth: 1.5, describe: (l) => `Start with ${160 + l * 40} metal` },
    { id: "solar", name: "Thin-film Solar", maxLevel: 5, baseCost: 25, growth: 1.5, describe: (l) => `Solar output +${l * 12}%` },
    { id: "hydro", name: "Hydroponics", maxLevel: 5, baseCost: 25, growth: 1.5, describe: (l) => `Greenhouses +${l * 15}% food` },
    { id: "recruit", name: "Recruitment", maxLevel: 5, baseCost: 30, growth: 1.5, describe: (l) => `Shuttles arrive ${l * 10}% sooner` },
];

type Diff = "easy" | "normal" | "hard";
const DIFFS: Record<Diff, { use: number; events: number; label: string }> = {
    easy: { use: 0.8, events: 1.4, label: "Easy" },
    normal: { use: 1, events: 1, label: "Normal" },
    hard: { use: 1.25, events: 0.7, label: "Hard" },
};

type BKind = "hq" | "hab" | "solar" | "battery" | "drill" | "mine" | "greenhouse" | "oxy" | "reactor" | "lounge" | "shield";
interface BDef { name: string; icon: string; cost: number; workers: number; power: number; housing?: number; needs?: 1 | 2; unlock: number; desc: string }
const DEF: Record<BKind, BDef> = {
    hq: { name: "Landing Base", icon: "🚀", cost: 0, workers: 0, power: 2, housing: 6, unlock: 0, desc: "Shuttle pad, life support, a little power and scavenged metal" },
    hab: { name: "Habitat", icon: "🏠", cost: 40, workers: 0, power: -1, housing: 6, unlock: 0, desc: "Homes for 6 colonists" },
    solar: { name: "Solar Array", icon: "☀", cost: 25, workers: 0, power: 5, unlock: 0, desc: "Power by day, nothing at night" },
    battery: { name: "Battery", icon: "🔋", cost: 30, workers: 0, power: 0, unlock: 0, desc: "Stores 60 power for the night" },
    drill: { name: "Ice Drill", icon: "💧", cost: 35, workers: 2, power: -2, needs: 2, unlock: 0, desc: "Water from ice — build on ice" },
    mine: { name: "Mine", icon: "⛏", cost: 30, workers: 2, power: -2, needs: 1, unlock: 0, desc: "Metal from ore — build on ore" },
    greenhouse: { name: "Greenhouse", icon: "🌱", cost: 45, workers: 2, power: -2, unlock: 0, desc: "Food (uses water)" },
    oxy: { name: "Oxygenator", icon: "O₂", cost: 50, workers: 1, power: -3, unlock: 0, desc: "Oxygen (uses water)" },
    lounge: { name: "Lounge", icon: "☕", cost: 60, workers: 1, power: -1, unlock: 8, desc: "Raises morale" },
    reactor: { name: "Reactor", icon: "☢", cost: 180, workers: 2, power: 18, unlock: 15, desc: "Big power, day and night" },
    shield: { name: "Shield Dome", icon: "🛡", cost: 150, workers: 0, power: -4, unlock: 12, desc: "Stops meteors nearby" },
};
const BUILDABLE: BKind[] = ["hab", "solar", "battery", "drill", "mine", "greenhouse", "oxy", "lounge", "reactor", "shield"];
const PRIORITY: Partial<Record<BKind, number>> = { oxy: 0, drill: 1, greenhouse: 2, reactor: 3, mine: 4, lounge: 5 };

interface Building { id: number; kind: BKind; c: number; r: number; paused: boolean; staff: number; eff: number; deposit: number }
interface State {
    seed: number; diff: Diff; buildings: Building[];
    metal: number; food: number; water: number; oxygen: number; battery: number;
    pop: number; morale: number; sec: number; nextId: number; immCd: number;
    nextEvent: number; storm: number; meteorWarn: number;
    suffocate: number; starve: number; leave: number; peak: number;
}
interface Colonist { x: number; y: number; home: number; job: number; off: number; inside: boolean }
interface Meteor { x: number; y: number; t: number }
interface Note { text: string; color: string; t: number }

const TEMPLATE = `
<div class="page-shell">
    <h1>Red Colony</h1>
    <p id="hint">Build on Mars · keep metal, food, water, oxygen and power flowing · grow to ${WIN_POP} colonists</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="rh-bar">
            <span class="rh-builds" id="buildBar"></span>
            <button id="speedBtn">1×</button>
        </div>
        <div class="rh-panel hidden" id="panel"></div>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Found a colony on Mars.</p>
                <p id="popupSub" class="high-score"></p>
                <p id="walletLine" class="wallet-line"></p>
                <div class="setup-row" id="diffRow"></div>
                <div class="popup-buttons">
                    <button id="continueBtn" class="hidden">Continue colony</button>
                    <button id="actionBtn" class="btn-danger">Land</button>
                    <button id="shopBtn">🔬 Research</button>
                </div>
            </div>
        </div>
    </div>
</div>
`;

function rng(seed: number): () => number {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render());
    const wrap = $<HTMLDivElement>(shadow, ".canvas-wrap");
    const pause = createPause(shadow, wrap, { isActive: () => running });
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const popupSubEl = $<HTMLParagraphElement>(shadow, "#popupSub");
    const walletLineEl = $<HTMLParagraphElement>(shadow, "#walletLine");
    const diffRowEl = $<HTMLDivElement>(shadow, "#diffRow");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const continueBtn = $<HTMLButtonElement>(shadow, "#continueBtn");
    const buildBar = $<HTMLSpanElement>(shadow, "#buildBar");
    const speedBtn = $<HTMLButtonElement>(shadow, "#speedBtn");
    const panelEl = $<HTMLDivElement>(shadow, "#panel");
    const shop = createUpgradeShop(shadow, wrap, { game: GAME_ID, title: "Research", upgrades: RESEARCH, onBuy: () => showWalletIn(walletLineEl, GAME_ID) });

    let diff: Diff = ((): Diff => {
        const v = localStorage.getItem(`voidly-progress:${GAME_ID}-diff`);
        return v === "easy" || v === "hard" ? v : "normal";
    })();
    let g: State = freshState(Date.now() % 100000 + 1);
    let terrain = new Uint8Array(COLS * ROWS);
    let occ = new Int32Array(COLS * ROWS);
    const bg = document.createElement("canvas");
    bg.width = W;
    bg.height = H;
    const bgCtx = bg.getContext("2d")!;
    let colonists: Colonist[] = [];
    let meteors: Meteor[] = [];
    let notes: Note[] = [];
    let booms: { x: number; y: number; t: number; shield: boolean }[] = [];
    let shuttle: { t: number; n: number } | null = null;
    let rates = { metal: 0, food: 0, water: 0, oxygen: 0, power: 0 };
    let powerEff = 1;
    let battCap = 20;
    let idle = 0;
    let running = false;
    let speed = 1;
    let frame = 0;
    let sub = 0;
    let placing: BKind | null = null;
    let selected: number | null = null;
    let hover: { c: number; r: number } | null = null;
    let solarMul = 1, hydroMul = 1, recruitMul = 1;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;

    function freshState(seed: number): State {
        return {
            seed, diff, buildings: [], metal: 160, food: 30, water: 30, oxygen: 40, battery: 20,
            pop: 5, morale: 70, sec: 0, nextId: 1, immCd: 30, nextEvent: 130, storm: 0, meteorWarn: 0,
            suffocate: 0, starve: 0, leave: 0, peak: 5,
        };
    }

    // --- Terrain -------------------------------------------------------------------

    function generateTerrain(seed: number): void {
        const rnd = rng(seed);
        terrain = new Uint8Array(COLS * ROWS);
        const blob = (code: number, count: number, rMin: number, rMax: number): void => {
            for (let k = 0; k < count; k++) {
                let cx = 0, cy = 0;
                for (let tries = 0; tries < 30; tries++) {
                    cx = 2 + rnd() * (COLS - 4);
                    cy = 3 + rnd() * (ROWS - 5);
                    if (Math.hypot(cx - 20, cy - 12) > (code === 3 ? 7 : 5)) break;
                }
                const rad = rMin + rnd() * (rMax - rMin);
                for (let r = Math.floor(cy - rad - 1); r <= cy + rad + 1; r++) for (let c = Math.floor(cx - rad - 1); c <= cx + rad + 1; c++) {
                    if (c < 0 || r < 0 || c >= COLS || r >= ROWS) continue;
                    if (Math.hypot(c + 0.5 - cx, r + 0.5 - cy) < rad + (rnd() - 0.5) * 1.2) terrain[r * COLS + c] = code;
                }
            }
        };
        blob(1, 6, 1.6, 2.8); // ore
        blob(2, 5, 1.6, 2.8); // ice
        blob(3, 8, 1.0, 2.0); // craters
        // Keep a little ore and ice near the base so the start is fair
        const near = (code: number, cx: number, cy: number): void => {
            for (let r = cy - 1; r <= cy + 1; r++) for (let c = cx - 1; c <= cx + 1; c++) if (Math.hypot(c - cx, r - cy) < 1.6) terrain[r * COLS + c] = code;
        };
        near(1, 13, 7);
        near(2, 27, 16);
        for (let r = 10; r <= 13; r++) for (let c = 18; c <= 21; c++) terrain[r * COLS + c] = 0;
        paintTerrain(rnd);
    }

    function paintTerrain(rnd: () => number): void {
        const b = bgCtx;
        const BW = COLS * TILE, BH = ROWS * TILE;
        // Regolith: rust-tinted sand with rocky grain, then broad dune light and shade.
        b.fillStyle = texture(b, "sand", { tint: "#e88a58", scale: 0.9 });
        b.fillRect(0, 0, BW, BH);
        b.save();
        b.globalAlpha = 0.35;
        b.globalCompositeOperation = "multiply";
        b.fillStyle = texture(b, "rock", { tint: "#e0a080", scale: 1.6 });
        b.fillRect(0, 0, BW, BH);
        b.restore();
        for (let k = 0; k < 7; k++) { // dune swells lit from the upper left
            const dx = rnd() * BW, dy = rnd() * BH, rr = 120 + rnd() * 160;
            const dg = b.createRadialGradient(dx - rr * 0.25, dy - rr * 0.25, 0, dx, dy, rr);
            dg.addColorStop(0, "rgba(255, 200, 150, 0.16)");
            dg.addColorStop(0.55, "rgba(0, 0, 0, 0)");
            dg.addColorStop(0.8, "rgba(90, 30, 10, 0.12)");
            dg.addColorStop(1, "rgba(90, 30, 10, 0)");
            b.fillStyle = dg;
            b.fillRect(dx - rr, dy - rr, rr * 2, rr * 2);
        }
        // Pebbles with tiny shadows
        for (let k = 0; k < COLS * ROWS * 0.9; k++) {
            const px = rnd() * BW, py = rnd() * BH, ps = 0.8 + rnd() * 1.6;
            b.fillStyle = "rgba(60, 20, 8, 0.35)";
            b.beginPath(); b.ellipse(px + 0.8, py + 0.8, ps, ps * 0.7, 0, 0, Math.PI * 2); b.fill();
            b.fillStyle = rnd() < 0.5 ? "#a2553a" : "#c9805a";
            b.beginPath(); b.ellipse(px, py, ps, ps * 0.7, 0, 0, Math.PI * 2); b.fill();
        }
        // Mineral outcrops: dark shaded boulders with metallic flecks
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
            if (terrain[r * COLS + c] !== 1) continue;
            const x = c * TILE, y = r * TILE;
            for (let k = 0; k < 3; k++) {
                const rx = x + 3 + rnd() * 14, ry = y + 3 + rnd() * 14, rs = 3 + rnd() * 3, rot = rnd() * 3;
                b.fillStyle = "rgba(50, 15, 5, 0.45)";
                b.beginPath(); b.ellipse(rx + 2, ry + 2, rs * 1.1, rs * 0.8, rot, 0, Math.PI * 2); b.fill();
                const rg = b.createRadialGradient(rx - rs * 0.4, ry - rs * 0.4, 0.3, rx, ry, rs * 1.1);
                rg.addColorStop(0, "#8a8090"); rg.addColorStop(0.6, "#4b4552"); rg.addColorStop(1, "#262230");
                b.fillStyle = rg;
                b.beginPath(); b.ellipse(rx, ry, rs, rs * 0.75, rot, 0, Math.PI * 2); b.fill();
                b.fillStyle = "#e2e8f0";
                b.fillRect(rx - 1, ry - 1, 1.6, 1.2);
                b.fillRect(rx + rs * 0.3, ry + rs * 0.1, 1, 1);
            }
        }
        // Union of circles over every cell of one terrain code, optionally offset
        const blob = (code: number, fill: string | CanvasPattern | CanvasGradient, rad: number, ox = 0, oy = 0): void => {
            b.fillStyle = fill;
            b.beginPath();
            for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
                if (terrain[r * COLS + c] !== code) continue;
                const x = c * TILE + TILE / 2 + ox, y = r * TILE + TILE / 2 + oy;
                b.moveTo(x + rad, y);
                b.arc(x, y, rad, 0, Math.PI * 2);
            }
            b.fill();
        };
        // Ice: frost built up in feathered layers so the edge fades into the soil
        b.save();
        b.globalAlpha = 0.3;
        for (const k of [1.1, 1.0, 0.92, 0.84, 0.76]) blob(2, texture(b, "snow", { tint: "#dceaf8", scale: 0.6 }), TILE * k);
        b.globalAlpha = 0.5;
        blob(2, texture(b, "snow", { tint: "#f4f9ff", scale: 0.45 }), TILE * 0.74);
        b.restore();
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
            if (terrain[r * COLS + c] !== 2) continue;
            const x = c * TILE, y = r * TILE;
            b.strokeStyle = "rgba(120, 170, 230, 0.4)";
            b.lineWidth = 0.8;
            b.beginPath(); const fx = x + 3 + rnd() * 12, fy = y + 3 + rnd() * 12; b.moveTo(fx, fy); b.lineTo(fx + 5, fy + 2); b.lineTo(fx + 8, fy + 1); b.stroke();
            b.fillStyle = "#ffffff";
            b.fillRect(x + 3 + rnd() * 12, y + 3 + rnd() * 12, 2, 1.2);
        }
        // Craters: one merged depression per cluster. Raised bright rim, the
        // upper-left inner wall in shadow, the floor catching light lower right.
        b.save();
        b.globalAlpha = 0.5;
        blob(3, "rgba(250, 190, 140, 0.5)", TILE * 1.05, 1, 1);
        b.globalAlpha = 1;
        blob(3, "#7a2e14", TILE * 0.88);
        blob(3, "#94401e", TILE * 0.78, 2, 2);
        blob(3, "#a8502a", TILE * 0.66, 4, 4);
        b.globalAlpha = 0.35;
        b.globalCompositeOperation = "multiply";
        blob(3, texture(b, "rock", { tint: "#e0a080", scale: 1 }), TILE * 0.88);
        b.restore();
    }

    // --- Buildings -------------------------------------------------------------------

    const byId = (id: number): Building | undefined => g.buildings.find((b) => b.id === id);
    const centre = (b: Building): { x: number; y: number } => ({ x: (b.c + 1) * TILE, y: (b.r + 1) * TILE });

    function rebuildOcc(): void {
        occ = new Int32Array(COLS * ROWS);
        for (const b of g.buildings) for (let dr = 0; dr < 2; dr++) for (let dc = 0; dc < 2; dc++) occ[(b.r + dr) * COLS + b.c + dc] = b.id;
    }

    function depositCount(kind: BKind, c: number, r: number): number {
        const need = DEF[kind].needs;
        if (!need) return 0;
        let n = 0;
        for (let dr = 0; dr < 2; dr++) for (let dc = 0; dc < 2; dc++) if (terrain[(r + dr) * COLS + c + dc] === need) n++;
        return n;
    }

    function canPlace(kind: BKind, c: number, r: number): boolean {
        if (c < 0 || r < 1 || c + 1 >= COLS || r + 1 >= ROWS) return false;
        for (let dr = 0; dr < 2; dr++) for (let dc = 0; dc < 2; dc++) {
            const k = (r + dr) * COLS + c + dc;
            if (terrain[k] === 3 || occ[k]) return false;
        }
        if (DEF[kind].needs && depositCount(kind, c, r) === 0) return false;
        return true;
    }

    const unlocked = (k: BKind): boolean => g.peak >= DEF[k].unlock;

    function place(kind: BKind, c: number, r: number): boolean {
        if (!canPlace(kind, c, r) || g.metal < DEF[kind].cost || !unlocked(kind)) return false;
        g.metal -= DEF[kind].cost;
        g.buildings.push({ id: g.nextId++, kind, c, r, paused: false, staff: 0, eff: 1, deposit: depositCount(kind, c, r) });
        rebuildOcc();
        return true;
    }

    // --- Economy (once per in-game second) ---------------------------------------------

    function light(t = g.sec + sub / 60): number {
        const phase = (t % DAY) / DAY;
        return Math.max(0, Math.min(1, 0.5 + 0.9 * Math.sin(phase * Math.PI * 2)));
    }

    function housing(): number {
        return g.buildings.reduce((s, b) => s + (DEF[b.kind].housing ?? 0), 0);
    }

    function note(text: string, color = "#fde68a"): void {
        notes.unshift({ text, color, t: 0 });
        notes = notes.slice(0, 4);
    }

    function econTick(): void {
        g.sec++;
        const d = DIFFS[g.diff];
        // Staff the workplaces in priority order
        for (const b of g.buildings) b.staff = 0;
        let free = g.pop;
        const jobs = g.buildings.filter((b) => DEF[b.kind].workers > 0 && !b.paused)
            .sort((a, b) => (PRIORITY[a.kind] ?? 9) - (PRIORITY[b.kind] ?? 9) || a.id - b.id);
        const slots: number[] = [];
        for (const b of jobs) {
            const n = Math.min(free, DEF[b.kind].workers);
            b.staff = n;
            free -= n;
            for (let i = 0; i < n; i++) slots.push(b.id);
        }
        idle = free;
        // Power
        const sunny = light() * solarMul * (g.storm > 0 ? 0.25 : 1);
        let supply = 0, demand = 0;
        battCap = 20;
        for (const b of g.buildings) {
            const def = DEF[b.kind];
            if (b.kind === "battery") battCap += 60;
            if (b.paused) continue;
            const sf = def.workers ? b.staff / def.workers : 1;
            if (b.kind === "solar") supply += def.power * sunny;
            else if (def.power > 0) supply += def.power * sf;
            else if (def.power < 0 && (def.workers === 0 || b.staff > 0)) demand -= def.power;
        }
        const net = supply - demand;
        powerEff = 1;
        if (net >= 0) g.battery = Math.min(battCap, g.battery + net);
        else {
            const draw = Math.min(g.battery, -net);
            g.battery -= draw;
            powerEff = demand > 0 ? Math.min(1, (supply + draw) / demand) : 1;
        }
        rates.power = net;
        // Production
        const dl = { metal: 0.15, food: 0, water: 0, oxygen: 0.3 }; // the base scavenges a little metal and makes a little air
        const wet = g.water > 0.5 ? 1 : 0.3;
        let lounges = 0;
        for (const b of g.buildings) {
            const def = DEF[b.kind];
            if (b.paused) { b.eff = 0; continue; }
            const sf = def.workers ? b.staff / def.workers : 1;
            const e = (def.power < 0 ? powerEff : 1) * sf;
            b.eff = e;
            const dep = 0.55 + 0.15 * b.deposit;
            if (b.kind === "drill") dl.water += 0.6 * e * dep;
            else if (b.kind === "mine") dl.metal += 0.8 * e * dep;
            else if (b.kind === "greenhouse") { dl.food += 0.6 * e * wet * hydroMul; dl.water -= 0.15 * e * wet; }
            else if (b.kind === "oxy") { dl.oxygen += 0.9 * e * wet; dl.water -= 0.15 * e * wet; }
            else if (b.kind === "lounge") lounges += e;
        }
        dl.food -= g.pop * 0.03 * d.use;
        dl.water -= g.pop * 0.03 * d.use;
        dl.oxygen -= g.pop * 0.05 * d.use;
        rates = { ...rates, ...dl };
        g.metal = Math.max(0, g.metal + dl.metal);
        g.food = Math.max(0, g.food + dl.food);
        g.water = Math.max(0, g.water + dl.water);
        g.oxygen = Math.max(0, g.oxygen + dl.oxygen);
        // Shortages
        const noAir = g.oxygen <= 0, noFood = g.food <= 0, noWater = g.water <= 0;
        if (noAir) {
            if (++g.suffocate % 6 === 0) lose(1, "A colonist suffocated! Build oxygenators.", "#f87171");
            else if (g.suffocate === 1) note("Oxygen has run out!", "#f87171");
        } else g.suffocate = 0;
        if (noFood || noWater) {
            if (++g.starve % 15 === 0) lose(1, noFood ? "A colonist starved." : "A colonist died of thirst.", "#f87171");
            else if (g.starve === 1) note(noFood ? "Food has run out!" : "Water has run out!", "#f87171");
        } else g.starve = 0;
        // Morale drifts toward a target
        const target = Math.max(0, Math.min(100, 68 + Math.min(32, lounges * 8) - (noAir ? 40 : 0) - (noFood ? 25 : 0) - (noWater ? 25 : 0) - (powerEff < 0.6 ? 12 : 0) - (idle > 8 ? 8 : 0)));
        g.morale += Math.sign(target - g.morale) * Math.min(Math.abs(target - g.morale), 0.6);
        if (g.morale < 20) {
            if (++g.leave % 12 === 0) lose(1, "An unhappy colonist took the shuttle home.", "#fca5a5");
        } else g.leave = 0;
        // Immigration
        g.immCd -= 1;
        const room = housing() - g.pop;
        if (g.immCd <= 0) {
            if (room > 0 && g.morale >= 50 && g.oxygen > 8 && g.food > 8 && g.water > 8) {
                const n = Math.min(room, 1 + Math.floor(g.morale / 40));
                shuttle = { t: 0, n };
                g.immCd = Math.round(32 * recruitMul);
            } else g.immCd = 5;
        }
        // Events
        if (g.storm > 0 && --g.storm === 0) note("The dust storm has passed.", "#fde68a");
        if (g.meteorWarn > 0 && --g.meteorWarn === 0) {
            const n = 1 + Math.floor(Math.random() * 2) + Math.floor(g.sec / 700);
            for (let i = 0; i < n; i++) {
                const targets = g.buildings.filter((b) => b.kind !== "hq");
                let x: number, y: number;
                if (targets.length && Math.random() < 0.4) {
                    const c = centre(targets[Math.floor(Math.random() * targets.length)]);
                    x = c.x + (Math.random() - 0.5) * 10;
                    y = c.y + (Math.random() - 0.5) * 10;
                } else { x = 30 + Math.random() * (W - 60); y = 40 + Math.random() * (H - 70); }
                meteors.push({ x, y, t: -i * 50 });
            }
        }
        if (--g.nextEvent <= 0) {
            g.nextEvent = Math.round((80 + Math.random() * 60) * d.events);
            const roll = Math.random();
            if (roll < 0.38) { g.storm = 40; note("Dust storm! Solar output down for 40s.", "#fdba74"); }
            else if (roll < 0.72 && g.sec > DAY * 3) { g.meteorWarn = 6; note("Meteor shower incoming!", "#f87171"); playFail(); }
            else { g.metal += 60; g.food += 15; note("Supply drop: +60 metal, +15 food.", "#86efac"); playSuccess(); }
        }
        // Assign homes and jobs to the walking colonists
        syncColonists(slots);
        if (g.pop <= 0) return endGame(false);
        if (g.sec % 5 === 0) saveGame(GAME_ID, g);
        updateBar();
    }

    function lose(n: number, text: string, color: string): void {
        g.pop = Math.max(0, g.pop - n);
        note(text, color);
        playFail();
    }

    function syncColonists(slots: number[]): void {
        const hq = g.buildings.find((b) => b.kind === "hq")!;
        while (colonists.length < g.pop) {
            const c = centre(hq);
            colonists.push({ x: c.x + (Math.random() - 0.5) * 20, y: c.y + 14, home: hq.id, job: 0, off: Math.random(), inside: false });
        }
        colonists.length = g.pop;
        const homes: number[] = [];
        for (const b of g.buildings) for (let i = 0; i < (DEF[b.kind].housing ?? 0); i++) homes.push(b.id);
        colonists.forEach((c, i) => {
            c.home = homes[i] ?? hq.id;
            c.job = slots[i] ?? 0;
        });
    }

    // --- Flow ------------------------------------------------------------------------------

    function renderDiff(): void {
        diffRowEl.innerHTML = (Object.keys(DIFFS) as Diff[]).map((k) => `<button class="setup-btn${k === diff ? " active" : ""}" data-diff="${k}">${DIFFS[k].label}</button>`).join("");
    }

    function showMenu(message: string, sub2: string, label: string): void {
        running = false;
        popupMessageEl.textContent = message;
        const best = levelOf(loadProgress(GAME_ID), "bestPop");
        popupSubEl.textContent = sub2 || (best ? `Biggest colony: ${best} colonists` : `Grow to ${WIN_POP} colonists to win.`);
        actionBtn.textContent = label;
        continueBtn.classList.toggle("hidden", !loadGame<State>(GAME_ID));
        showWalletIn(walletLineEl, GAME_ID);
        renderDiff();
        popupEl.classList.remove("hidden");
        panelEl.classList.add("hidden");
    }

    function applyResearch(): void {
        const p = loadProgress(GAME_ID);
        solarMul = 1 + levelOf(p, "solar") * 0.12;
        hydroMul = 1 + levelOf(p, "hydro") * 0.15;
        recruitMul = 1 - levelOf(p, "recruit") * 0.1;
        return void p;
    }

    function begin(): void {
        shop.close();
        applyResearch();
        generateTerrain(g.seed);
        rebuildOcc();
        colonists = [];
        meteors = [];
        notes = [];
        booms = [];
        shuttle = null;
        placing = null;
        selected = null;
        frame = 0;
        sub = 0;
        popupEl.classList.add("hidden");
        running = true;
        lastTime = 0;
        accumulator = 0;
        syncColonists([]);
        econTickPreview();
        updateBar();
    }

    // Staff and power numbers before the first tick, so the HUD isn't blank.
    function econTickPreview(): void {
        g.sec--;
        const keep = { ...g };
        econTick();
        Object.assign(g, { metal: keep.metal, food: keep.food, water: keep.water, oxygen: keep.oxygen, battery: keep.battery, morale: keep.morale, immCd: keep.immCd, nextEvent: keep.nextEvent });
    }

    function newGame(): void {
        g = freshState(Math.floor(Math.random() * 2147483000) + 1);
        g.metal = 160 + levelOf(loadProgress(GAME_ID), "prefab") * 40;
        g.buildings.push({ id: g.nextId++, kind: "hq", c: 19, r: 11, paused: false, staff: 0, eff: 1, deposit: 0 });
        clearGame(GAME_ID);
        begin();
        note("Welcome to Mars. Start with solar, an ice drill and a greenhouse.", "#fde68a");
    }

    function continueGame(): void {
        const s = loadGame<State>(GAME_ID);
        if (!s) return;
        g = s;
        diff = g.diff;
        begin();
        note(`Welcome back — sol ${Math.floor(g.sec / DAY) + 1}.`, "#fde68a");
    }

    function endGame(won: boolean): void {
        running = false;
        if (won) markComplete();
        clearGame(GAME_ID);
        const p = loadProgress(GAME_ID);
        if (g.peak > levelOf(p, "bestPop")) {
            p.levels.bestPop = g.peak;
            saveProgress(GAME_ID, p);
        }
        const sols = Math.floor(g.sec / DAY) + 1;
        const coins = g.peak + sols * 2 + (won ? 40 : 0);
        addCoins(GAME_ID, coins);
        if (won) playSuccess();
        else playFail();
        showMenu(won ? `Red Colony thrives — ${g.pop} colonists on sol ${sols}!` : `The colony was lost on sol ${sols}.`, `Peak population ${g.peak} · +${coins} coins for research`, "New colony");
    }

    function step(): void {
        frame++;
        if (++sub >= 60) {
            sub = 0;
            econTick();
            if (!running) return;
        }
        // Shuttle arrival animation
        if (shuttle) {
            shuttle.t++;
            if (shuttle.t === 120) {
                g.pop += shuttle.n;
                g.peak = Math.max(g.peak, g.pop);
                note(`Shuttle landed: ${shuttle.n} new colonist${shuttle.n > 1 ? "s" : ""}.`, "#86efac");
                playPop();
                syncColonists([]);
                updateBar();
                if (g.pop >= WIN_POP) return endGame(true);
            }
            if (shuttle.t > 220) shuttle = null;
        }
        // Meteors
        for (const m of meteors) {
            m.t++;
            if (m.t === 50) impact(m);
        }
        meteors = meteors.filter((m) => m.t < 50);
        for (const b of booms) b.t++;
        booms = booms.filter((b) => b.t < 40);
        for (const n of notes) n.t++;
        notes = notes.filter((n) => n.t < 600);
        moveColonists();
    }

    function impact(m: Meteor): void {
        const shielded = g.buildings.some((b) => b.kind === "shield" && !b.paused && powerEff > 0.5 && Math.hypot(centre(b).x - m.x, centre(b).y - m.y) < SHIELD_R);
        booms.push({ x: m.x, y: m.y, t: 0, shield: shielded });
        if (shielded) return;
        const c = Math.floor(m.x / TILE), r = Math.floor(m.y / TILE);
        const id = occ[r * COLS + c];
        const b = id ? byId(id) : undefined;
        if (b && b.kind !== "hq") {
            g.buildings = g.buildings.filter((x) => x !== b);
            if (selected === b.id) { selected = null; panelEl.classList.add("hidden"); }
            rebuildOcc();
            note(`A meteor destroyed a ${DEF[b.kind].name}!`, "#f87171");
            playFail();
        }
    }

    function moveColonists(): void {
        const day = light() > 0.18;
        for (const c of colonists) {
            const dest = (day && c.job ? byId(c.job) : undefined) ?? byId(c.home) ?? g.buildings[0];
            if (!dest) continue;
            const p = centre(dest);
            const tx = p.x + (c.off - 0.5) * 14, ty = p.y + 6;
            const dx = tx - c.x, dy = ty - c.y, len = Math.hypot(dx, dy);
            c.inside = len < 2;
            if (len >= 1.2) { c.x += (dx / len) * 1.2; c.y += (dy / len) * 1.2; }
            else { c.x = tx; c.y = ty; }
        }
    }

    function loop(time: number): void {
        rafId = requestAnimationFrame(loop);
        if (pause.paused || !running) { lastTime = 0; render(); return; }
        if (lastTime === 0) lastTime = time;
        accumulator += Math.min(time - lastTime, 100);
        lastTime = time;
        while (accumulator >= STEP_MS) {
            for (let k = 0; k < speed && running; k++) step();
            accumulator -= STEP_MS;
        }
        render();
    }

    // --- UI -----------------------------------------------------------------------------------

    buildBar.innerHTML = BUILDABLE.map((k) => `<button data-build="${k}"><span class="bi">${DEF[k].icon}</span> ${DEF[k].cost}</button>`).join("");
    function updateBar(): void {
        for (const k of BUILDABLE) {
            const b = buildBar.querySelector<HTMLButtonElement>(`[data-build="${k}"]`)!;
            const open = unlocked(k);
            b.disabled = !open || g.metal < DEF[k].cost;
            b.classList.toggle("active", placing === k);
            b.title = open ? `${DEF[k].name} — ${DEF[k].cost} metal. ${DEF[k].desc}${DEF[k].workers ? ` · ${DEF[k].workers} workers` : ""}${DEF[k].power ? ` · ${DEF[k].power > 0 ? "+" : ""}${DEF[k].power} power` : ""}` : `${DEF[k].name} — unlocks at ${DEF[k].unlock} colonists`;
            b.innerHTML = open ? `<span class="bi">${DEF[k].icon}</span> ${DEF[k].cost}` : `🔒<small>${DEF[k].unlock}</small>`;
        }
        if (selected !== null) renderPanel();
    }

    buildBar.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-build]");
        if (!b || b.disabled) return;
        const k = b.dataset.build as BKind;
        placing = placing === k ? null : k;
        selected = null;
        panelEl.classList.add("hidden");
        updateBar();
    });

    function renderPanel(): void {
        const b = selected !== null ? byId(selected) : undefined;
        if (!b) { panelEl.classList.add("hidden"); return; }
        const def = DEF[b.kind];
        const lines: string[] = [];
        if (def.housing) lines.push(`Houses ${def.housing}`);
        if (def.workers) lines.push(`Crew ${b.staff}/${def.workers}${b.staff < def.workers && !b.paused ? " — not enough colonists" : ""}`);
        if (def.power > 0 && b.kind === "solar") lines.push(`Power +${(def.power * light() * solarMul * (g.storm > 0 ? 0.25 : 1)).toFixed(1)} now`);
        else if (def.power > 0) lines.push(`Power +${def.power}`);
        else if (def.power < 0) lines.push(`Uses ${-def.power} power${powerEff < 1 ? ` (only ${Math.round(powerEff * 100)}% supplied)` : ""}`);
        if (def.needs) lines.push(`Deposit ${b.deposit}/4 tiles · output ×${(0.55 + 0.15 * b.deposit).toFixed(2)}`);
        if (b.kind !== "hq" && def.workers + -Math.min(0, def.power) > 0) lines.push(`Working at ${Math.round(b.eff * 100)}%`);
        panelEl.innerHTML = `<b>${def.icon} ${def.name}</b><small>${def.desc}</small><small>${lines.join("<br>")}</small>
            ${b.kind === "hq" ? "" : `<div class="row"><button data-act="pause">${b.paused ? "▶ Resume" : "⏸ Switch off"}</button><button data-act="demolish" class="btn-danger">Demolish · +${Math.round(def.cost / 2)}</button></div>`}`;
        panelEl.classList.remove("hidden");
    }

    panelEl.addEventListener("click", (e) => {
        const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-act]");
        const b = selected !== null ? byId(selected) : undefined;
        if (!btn || !b) return;
        if (btn.dataset.act === "pause") b.paused = !b.paused;
        else {
            g.metal += Math.round(DEF[b.kind].cost / 2);
            g.buildings = g.buildings.filter((x) => x !== b);
            rebuildOcc();
            selected = null;
            playPop();
        }
        updateBar();
        renderPanel();
    });

    function toCell(e: PointerEvent): { c: number; r: number } {
        const rect = canvas.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * W, y = ((e.clientY - rect.top) / rect.height) * H;
        return { c: Math.floor(x / TILE), r: Math.floor(y / TILE) };
    }
    // Buildings are 2×2: the pointer marks the middle, so the top-left is up-left of it.
    const anchor = (p: { c: number; r: number }): { c: number; r: number } => ({ c: p.c - 1, r: p.r - 1 });
    canvas.addEventListener("pointermove", (e) => { hover = toCell(e); });
    canvas.addEventListener("pointerleave", () => { hover = null; });
    canvas.addEventListener("pointerdown", (e) => {
        if (!running || pause.paused || e.button !== 0) return;
        const p = toCell(e);
        hover = p;
        if (placing) {
            const a = anchor(p);
            if (place(placing, a.c, a.r)) {
                playPop();
                if (g.metal < DEF[placing].cost) placing = null;
                updateBar();
            }
            return;
        }
        const id = p.c >= 0 && p.r >= 0 && p.c < COLS && p.r < ROWS ? occ[p.r * COLS + p.c] : 0;
        selected = id || null;
        renderPanel();
    });

    const cancelAction = (): boolean => {
        if (!placing && selected === null) return false;
        placing = null;
        selected = null;
        panelEl.classList.add("hidden");
        updateBar();
        return true;
    };
    const onEsc = (e: KeyboardEvent): void => {
        if (e.code === "Escape" && running && !pause.paused && cancelAction()) { e.preventDefault(); e.stopImmediatePropagation(); }
    };
    window.addEventListener("keydown", onEsc, true);
    canvas.addEventListener("contextmenu", (e) => { e.preventDefault(); cancelAction(); });
    const onKey = (e: KeyboardEvent): void => {
        if (!running || pause.paused) return;
        const idx = e.key === "0" ? 9 : Number(e.key) - 1;
        if (idx >= 0 && idx < BUILDABLE.length && /^[0-9]$/.test(e.key)) {
            const k = BUILDABLE[idx];
            if (unlocked(k) && g.metal >= DEF[k].cost) { placing = k; selected = null; panelEl.classList.add("hidden"); updateBar(); }
        }
    };
    document.addEventListener("keydown", onKey);
    speedBtn.addEventListener("click", () => { speed = speed === 1 ? 2 : speed === 2 ? 4 : 1; speedBtn.textContent = `${speed}×`; });
    diffRowEl.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-diff]");
        if (!b) return;
        diff = b.dataset.diff as Diff;
        try { localStorage.setItem(`voidly-progress:${GAME_ID}-diff`, diff); } catch { /* storage unavailable */ }
        renderDiff();
    });
    actionBtn.addEventListener("click", newGame);
    continueBtn.addEventListener("click", continueGame);
    $<HTMLButtonElement>(shadow, "#shopBtn").addEventListener("click", () => shop.open());

    // --- Rendering -------------------------------------------------------------------------------

    function dome(x: number, y: number, r: number, color: string, glass = false): void {
        const gr = ctx.createRadialGradient(x - r * 0.35, y - r * 0.45, 1, x, y, r);
        gr.addColorStop(0, glass ? "rgba(240, 253, 250, 0.95)" : "#ffffff");
        gr.addColorStop(0.5, color);
        gr.addColorStop(1, "#334155");
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(x, y, r, Math.PI, 0);
        ctx.lineTo(x + r, y + 3);
        ctx.lineTo(x - r, y + 3);
        ctx.closePath();
        ctx.fill();
        // Panel seams and a hard specular glint, like a real pressurised dome
        ctx.save();
        ctx.clip();
        ctx.strokeStyle = glass ? "rgba(255,255,255,0.45)" : "rgba(51, 65, 85, 0.28)";
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (const k of [0.45, 0.78]) { ctx.moveTo(x + r * k, y); ctx.arc(x, y, r * k, 0, Math.PI, true); }
        for (const a of [-0.5, 0.5]) { ctx.moveTo(x, y - r); ctx.quadraticCurveTo(x + a * r * 0.9, y - r * 0.5, x + a * r * 1.5, y); }
        ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        ctx.beginPath(); ctx.ellipse(x - r * 0.42, y - r * 0.55, r * 0.2, r * 0.09, -0.6, 0, Math.PI * 2); ctx.fill();
        const rim = ctx.createLinearGradient(0, y - 2, 0, y + 3);
        rim.addColorStop(0, "rgba(0,0,0,0)"); rim.addColorStop(1, "rgba(15, 23, 42, 0.45)");
        ctx.fillStyle = rim; ctx.fillRect(x - r, y - 2, r * 2, 5);
        ctx.restore();
    }

    function drawBuilding(b: Building, night: number): void {
        const x0 = b.c * TILE, y0 = b.r * TILE;
        const cx = x0 + TILE, cy = y0 + TILE;
        // Foundation pad
        ctx.fillStyle = "rgba(60, 15, 5, 0.35)";
        ctx.beginPath();
        ctx.ellipse(cx + 6, cy + 12, 21, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = texture(ctx, "concrete", { tint: "#c8bcb4", scale: 0.4 });
        ctx.beginPath();
        ctx.roundRect(x0 + 2, y0 + 22, 36, 15, 4);
        ctx.fill();
        const pad = ctx.createLinearGradient(0, y0 + 22, 0, y0 + 37);
        pad.addColorStop(0, "rgba(255,255,255,0.18)"); pad.addColorStop(1, "rgba(40, 20, 10, 0.4)");
        ctx.fillStyle = pad; ctx.fill();
        ctx.strokeStyle = "rgba(250, 204, 21, 0.55)"; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        ctx.strokeRect(x0 + 5, y0 + 33.5, 30, 0.1); ctx.setLineDash([]);
        // Every structure casts a soft shadow toward the lower right
        ctx.fillStyle = "rgba(60, 15, 5, 0.22)";
        ctx.beginPath(); ctx.ellipse(cx + 8, cy + 6, 17, 9, 0.5, 0, Math.PI * 2); ctx.fill();
        const lit = night > 0.3;
        switch (b.kind) {
            case "hq": {
                ctx.fillStyle = "#a8a29e";
                ctx.beginPath();
                ctx.arc(cx, cy + 8, 19, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = "#facc15";
                ctx.setLineDash([4, 4]);
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(cx, cy + 8, 15, 0, Math.PI * 2);
                ctx.stroke();
                ctx.setLineDash([]);
                dome(cx, cy + 6, 13, "#e2e8f0");
                ctx.fillStyle = "#64748b";
                ctx.fillRect(cx + 9, y0 - 4, 2, 16);
                ctx.fillStyle = frame % 60 < 30 ? "#ef4444" : "#7f1d1d";
                ctx.beginPath();
                ctx.arc(cx + 10, y0 - 4, 2.5, 0, Math.PI * 2);
                ctx.fill();
                break;
            }
            case "hab":
                dome(cx, cy + 6, 16, "#f1f5f9");
                for (const wx of [-7, 0, 7]) {
                    ctx.fillStyle = lit ? "#fde68a" : "#1e3a8a";
                    ctx.beginPath();
                    ctx.arc(cx + wx, cy + 1, 2.2, 0, Math.PI * 2);
                    ctx.fill();
                }
                break;
            case "solar": {
                for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
                    const px = x0 + 3 + i * 17, py = y0 + 5 + j * 15;
                    const sg = ctx.createLinearGradient(px, py, px + 15, py + 13);
                    sg.addColorStop(0, "#3b5cb8"); sg.addColorStop(0.5, "#1e3a8a"); sg.addColorStop(1, "#0f1f50");
                    ctx.fillStyle = "rgba(40, 10, 5, 0.35)"; ctx.fillRect(px + 2, py + 2, 15, 13);
                    ctx.fillStyle = sg;
                    ctx.fillRect(px, py, 15, 13);
                    ctx.strokeStyle = "#60a5fa";
                    ctx.lineWidth = 1;
                    ctx.strokeRect(px + 0.5, py + 0.5, 14, 12);
                    ctx.beginPath();
                    ctx.moveTo(px + 7.5, py);
                    ctx.lineTo(px + 7.5, py + 13);
                    ctx.moveTo(px, py + 6.5);
                    ctx.lineTo(px + 15, py + 6.5);
                    ctx.stroke();
                    if (light() > 0.4 && g.storm === 0) {
                        ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
                        ctx.fillRect(px + 1, py + 1, 5, 3);
                    }
                }
                break;
            }
            case "battery":
                for (let i = 0; i < 3; i++) {
                    const px = x0 + 5 + i * 11;
                    ctx.fillStyle = "#14532d";
                    ctx.beginPath();
                    ctx.roundRect(px, y0 + 6, 9, 26, 3);
                    ctx.fill();
                    const fill = battCap > 0 ? g.battery / battCap : 0;
                    ctx.fillStyle = "#4ade80";
                    ctx.fillRect(px + 2, y0 + 8 + 22 * (1 - fill), 5, 22 * fill);
                    ctx.fillStyle = "#94a3b8";
                    ctx.fillRect(px + 3, y0 + 4, 3, 2);
                }
                break;
            case "drill": {
                ctx.strokeStyle = "#cbd5e1";
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(cx - 10, cy + 12);
                ctx.lineTo(cx, y0 + 2);
                ctx.lineTo(cx + 10, cy + 12);
                ctx.moveTo(cx - 6, cy);
                ctx.lineTo(cx + 6, cy);
                ctx.stroke();
                ctx.fillStyle = "#0ea5e9";
                ctx.beginPath();
                ctx.roundRect(cx + 7, cy - 2, 10, 14, 3);
                ctx.fill();
                const spin = b.eff > 0 ? frame * 0.3 : 0;
                ctx.fillStyle = "#f97316";
                ctx.fillRect(cx - 2, y0 + 6 + (Math.sin(spin) + 1) * 4, 4, 8);
                break;
            }
            case "mine": {
                ctx.fillStyle = "#57534e";
                ctx.beginPath();
                ctx.moveTo(x0 + 4, cy + 12);
                ctx.lineTo(cx - 2, y0 + 8);
                ctx.lineTo(cx + 8, cy + 12);
                ctx.fill();
                ctx.fillStyle = "#facc15";
                ctx.beginPath();
                ctx.roundRect(cx + 2, cy - 2, 14, 10, 2);
                ctx.fill();
                ctx.strokeStyle = "#facc15";
                ctx.lineWidth = 2.5;
                const arm = b.eff > 0 ? Math.sin(frame * 0.12) * 0.4 : 0;
                ctx.beginPath();
                ctx.moveTo(cx + 6, cy);
                ctx.lineTo(cx - 4 + Math.cos(-2.2 + arm) * 4, cy - 10 + Math.sin(-2.2 + arm) * 4);
                ctx.stroke();
                ctx.fillStyle = "#cbd5e1";
                ctx.beginPath();
                ctx.arc(cx - 6, cy - 10, 3, 0, Math.PI * 2);
                ctx.fill();
                break;
            }
            case "greenhouse": {
                dome(cx, cy + 6, 16, "rgba(167, 243, 208, 0.85)", true);
                ctx.fillStyle = "#16a34a";
                for (let i = -2; i <= 2; i++) {
                    ctx.beginPath();
                    ctx.arc(cx + i * 5, cy + 4 - (i % 2 ? 2 : 0), 3, 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.strokeStyle = "rgba(255,255,255,0.6)";
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.arc(cx, cy + 6, 16, Math.PI, 0);
                ctx.moveTo(cx, cy - 10);
                ctx.lineTo(cx, cy + 6);
                ctx.stroke();
                break;
            }
            case "oxy": {
                for (const [ox, h] of [[-8, 26], [6, 20]] as const) {
                    const gr = ctx.createLinearGradient(cx + ox - 6, 0, cx + ox + 6, 0);
                    gr.addColorStop(0, "#0e7490");
                    gr.addColorStop(0.5, "#67e8f9");
                    gr.addColorStop(1, "#0e7490");
                    ctx.fillStyle = gr;
                    ctx.beginPath();
                    ctx.roundRect(cx + ox - 6, cy + 12 - h, 12, h, 5);
                    ctx.fill();
                }
                if (b.eff > 0) for (let i = 0; i < 3; i++) {
                    const t = ((frame + i * 25) % 75) / 75;
                    ctx.fillStyle = `rgba(207, 250, 254, ${1 - t})`;
                    ctx.beginPath();
                    ctx.arc(cx - 8 + Math.sin(t * 6 + i) * 3, y0 + 4 - t * 12, 2, 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.fillStyle = "#083344";
                ctx.font = canvasFont(8, 800);
                ctx.textAlign = "center";
                ctx.fillText("O₂", cx - 8, cy + 4);
                ctx.textAlign = "left";
                break;
            }
            case "reactor": {
                ctx.fillStyle = "#475569";
                ctx.beginPath();
                ctx.arc(cx, cy + 2, 16, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "#facc15";
                for (let i = 0; i < 3; i++) {
                    ctx.beginPath();
                    ctx.moveTo(cx, cy + 2);
                    ctx.arc(cx, cy + 2, 12, i * (Math.PI * 2 / 3), i * (Math.PI * 2 / 3) + Math.PI / 3);
                    ctx.fill();
                }
                const glow = b.eff > 0 ? 0.6 + Math.sin(frame * 0.1) * 0.3 : 0.1;
                ctx.fillStyle = `rgba(163, 230, 53, ${glow})`;
                ctx.beginPath();
                ctx.arc(cx, cy + 2, 5, 0, Math.PI * 2);
                ctx.fill();
                break;
            }
            case "lounge":
                dome(cx, cy + 6, 16, "#c4b5fd");
                ctx.fillStyle = lit ? "#fde68a" : "#4c1d95";
                ctx.beginPath();
                ctx.roundRect(cx - 9, cy - 2, 18, 5, 2);
                ctx.fill();
                ctx.fillStyle = "#f472b6";
                ctx.font = canvasFont(10, 800);
                ctx.textAlign = "center";
                ctx.fillText("★", cx, cy - 6);
                ctx.textAlign = "left";
                break;
            case "shield":
                ctx.fillStyle = "#334155";
                ctx.fillRect(cx - 3, cy - 8, 6, 20);
                ctx.fillStyle = "#22d3ee";
                ctx.beginPath();
                ctx.arc(cx, cy - 10, 6, 0, Math.PI * 2);
                ctx.fill();
                break;
        }
        // Status badge
        const def = DEF[b.kind];
        let badge = "";
        if (b.paused) badge = "off";
        else if (def.workers && b.staff < def.workers) badge = "crew";
        else if (def.power < 0 && powerEff < 0.7) badge = "power";
        if (badge) {
            ctx.fillStyle = badge === "off" ? "#64748b" : "#dc2626";
            ctx.beginPath();
            ctx.arc(x0 + 35, y0 + 5, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.font = canvasFont(9, 900);
            ctx.textAlign = "center";
            ctx.fillText(badge === "off" ? "Ⅱ" : badge === "crew" ? "!" : "⚡", x0 + 35, y0 + 8.5);
            ctx.textAlign = "left";
        }
    }

    function drawColonist(c: Colonist): void {
        if (c.inside) return;
        const bob = Math.abs(Math.sin(frame * 0.25 + c.off * 10)) * 1.2;
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        ctx.fillRect(c.x - 2, c.y + 3, 5, 1.5);
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(c.x - 2, c.y - 2 - bob, 4, 5);
        ctx.beginPath();
        ctx.arc(c.x, c.y - 4 - bob, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#f97316";
        ctx.fillRect(c.x - 0.5, c.y - 5 - bob, 2.5, 1.6);
    }

    function hudItem(x: number, label: string, value: string, color: string, rate?: number): void {
        ctx.fillStyle = color;
        ctx.font = canvasFont(11, 800);
        ctx.fillText(label, x, 18);
        const lw = ctx.measureText(label).width + 4;
        ctx.fillStyle = "#f8fafc";
        ctx.font = canvasFont(12, 800);
        ctx.fillText(value, x + lw, 18);
        if (rate !== undefined) {
            const vw = ctx.measureText(value).width + 3;
            ctx.font = canvasFont(9, 700);
            ctx.fillStyle = rate >= 0 ? "#86efac" : "#fca5a5";
            ctx.fillText(`${rate >= 0 ? "+" : ""}${rate.toFixed(1)}`, x + lw + vw, 18);
        }
    }

    function render(): void {
        if (!g.buildings.length) {
            // Menu backdrop: an empty landing site
            if (terrain.every((t) => t === 0)) generateTerrain(g.seed);
        }
        ctx.drawImage(bg, 0, 0);
        const L = light();
        const night = 1 - L;
        // Shield domes
        for (const b of g.buildings) {
            if (b.kind !== "shield" || b.paused) continue;
            const p = centre(b);
            ctx.fillStyle = "rgba(34, 211, 238, 0.07)";
            ctx.strokeStyle = "rgba(34, 211, 238, 0.35)";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(p.x, p.y, SHIELD_R, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        }
        for (const b of [...g.buildings].sort((a, b2) => a.r - b2.r)) drawBuilding(b, night);
        for (const c of colonists) drawColonist(c);
        // Shuttle
        if (shuttle) {
            const hq = g.buildings.find((b) => b.kind === "hq");
            if (hq) {
                const p = centre(hq);
                const t = shuttle.t;
                const y = t < 120 ? p.y - 260 * Math.pow(1 - t / 120, 2) : p.y - 260 * Math.pow((t - 120) / 100, 2);
                ctx.save();
                ctx.translate(p.x, y - 4);
                ctx.fillStyle = "#e2e8f0";
                ctx.beginPath();
                ctx.moveTo(0, -14);
                ctx.lineTo(7, 4);
                ctx.lineTo(-7, 4);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = "#94a3b8";
                ctx.fillRect(-9, 2, 18, 4);
                ctx.fillStyle = `rgba(251, 146, 60, ${0.6 + Math.random() * 0.4})`;
                ctx.beginPath();
                ctx.moveTo(-4, 6);
                ctx.lineTo(4, 6);
                ctx.lineTo(0, 14 + Math.random() * 8);
                ctx.fill();
                ctx.restore();
            }
        }
        // Night
        if (night > 0) {
            ctx.fillStyle = `rgba(15, 23, 62, ${night * 0.55})`;
            ctx.fillRect(0, 0, W, H);
            if (night > 0.3) for (const b of g.buildings) {
                if (b.kind !== "hab" && b.kind !== "hq" && b.kind !== "lounge" && b.kind !== "greenhouse") continue;
                const p = centre(b);
                const gl = ctx.createRadialGradient(p.x, p.y + 2, 1, p.x, p.y + 2, 26);
                gl.addColorStop(0, `rgba(253, 224, 71, ${0.35 * night})`);
                gl.addColorStop(1, "rgba(253, 224, 71, 0)");
                ctx.fillStyle = gl;
                ctx.beginPath();
                ctx.arc(p.x, p.y + 2, 26, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        // Dust storm
        if (g.storm > 0) {
            ctx.fillStyle = "rgba(194, 120, 60, 0.28)";
            ctx.fillRect(0, 0, W, H);
            ctx.strokeStyle = "rgba(253, 186, 116, 0.35)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let i = 0; i < 60; i++) {
                const x = ((i * 137 + frame * (4 + (i % 3))) % (W + 60)) - 30;
                const y = (i * 71) % H;
                ctx.moveTo(x, y);
                ctx.lineTo(x - 26, y + 3);
            }
            ctx.stroke();
        }
        // Meteors and impacts
        for (const m of meteors) {
            if (m.t < 0) continue;
            const k = m.t / 50;
            const x = m.x + 160 * (1 - k), y = m.y - 220 * (1 - k);
            ctx.strokeStyle = "rgba(251, 146, 60, 0.7)";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + 30, y - 40);
            ctx.stroke();
            ctx.fillStyle = "#fef3c7";
            ctx.beginPath();
            ctx.arc(x, y, 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = "rgba(239, 68, 68, 0.6)";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(m.x, m.y, 10 - k * 4, 0, Math.PI * 2);
            ctx.stroke();
        }
        for (const b of booms) {
            const k = b.t / 40;
            ctx.fillStyle = b.shield ? `rgba(103, 232, 249, ${0.7 * (1 - k)})` : `rgba(249, 115, 22, ${0.8 * (1 - k)})`;
            ctx.beginPath();
            ctx.arc(b.x, b.y, 6 + k * 22, 0, Math.PI * 2);
            ctx.fill();
        }
        // Placement ghost
        if (placing && hover) {
            const a = anchor(hover);
            const ok = canPlace(placing, a.c, a.r);
            ctx.fillStyle = ok ? "rgba(74, 222, 128, 0.35)" : "rgba(239, 68, 68, 0.4)";
            ctx.fillRect(a.c * TILE, a.r * TILE, TILE * 2, TILE * 2);
            ctx.strokeStyle = ok ? "#4ade80" : "#ef4444";
            ctx.lineWidth = 2;
            ctx.strokeRect(a.c * TILE + 1, a.r * TILE + 1, TILE * 2 - 2, TILE * 2 - 2);
            if (placing === "shield") {
                ctx.strokeStyle = "rgba(34, 211, 238, 0.6)";
                ctx.beginPath();
                ctx.arc((a.c + 1) * TILE, (a.r + 1) * TILE, SHIELD_R, 0, Math.PI * 2);
                ctx.stroke();
            }
            if (DEF[placing].needs) {
                ctx.font = canvasFont(10, 800);
                ctx.fillStyle = "#ffffff";
                const n = ok ? depositCount(placing, a.c, a.r) : 0;
                ctx.fillText(ok ? `${n}/4 ${DEF[placing].needs === 1 ? "ore" : "ice"}` : `needs ${DEF[placing].needs === 1 ? "ore" : "ice"}`, a.c * TILE, a.r * TILE - 4);
            }
        }
        if (selected !== null) {
            const b = byId(selected);
            if (b) {
                ctx.strokeStyle = "#fde047";
                ctx.lineWidth = 2;
                ctx.strokeRect(b.c * TILE, b.r * TILE, TILE * 2, TILE * 2);
            }
        }
        // HUD
        ctx.fillStyle = "rgba(10, 8, 23, 0.78)";
        ctx.fillRect(0, 0, W, 26);
        hudItem(8, "Metal", String(Math.floor(g.metal)), "#cbd5e1", rates.metal);
        hudItem(112, "Food", String(Math.floor(g.food)), "#86efac", rates.food);
        hudItem(208, "Water", String(Math.floor(g.water)), "#7dd3fc", rates.water);
        hudItem(310, "O₂", String(Math.floor(g.oxygen)), "#67e8f9", rates.oxygen);
        hudItem(398, "⚡", `${Math.floor(g.battery)}/${battCap}`, "#fde047", rates.power);
        hudItem(510, "Pop", `${g.pop}/${housing()}`, "#f9a8d4");
        hudItem(592, "Mood", `${Math.round(g.morale)}%`, g.morale >= 50 ? "#a7f3d0" : "#fca5a5");
        const sol = Math.floor(g.sec / DAY) + 1;
        hudItem(688, L > 0.18 ? "☀" : "☾", `Sol ${sol}`, L > 0.18 ? "#fde047" : "#c7d2fe");
        if (idle > 0 && running) {
            ctx.font = canvasFont(9, 700);
            ctx.fillStyle = "#cbd5e1";
            ctx.fillText(`${idle} idle`, 556, 36);
        }
        // Notifications
        notes.forEach((n, i) => {
            const a = Math.min(1, (600 - n.t) / 60);
            ctx.globalAlpha = a;
            ctx.font = canvasFont(12, 800);
            const w = ctx.measureText(n.text).width;
            ctx.fillStyle = "rgba(10, 8, 23, 0.7)";
            ctx.beginPath();
            ctx.roundRect(8, 34 + i * 22, w + 14, 19, 6);
            ctx.fill();
            ctx.fillStyle = n.color;
            ctx.fillText(n.text, 15, 48 + i * 22);
            ctx.globalAlpha = 1;
        });
    }

    if (new URLSearchParams(location.search).has("demo")) {
        (window as unknown as { __col: unknown }).__col = {
            state: () => ({ ...g, buildings: g.buildings.length, counts: g.buildings.reduce((m: Record<string, number>, b) => { m[b.kind] = (m[b.kind] ?? 0) + 1; return m; }, {}), housing: housing(), idle, powerEff, battCap, rates, running }),
            place: (k: BKind, c: number, r: number) => place(k, c, r),
            find: (k: BKind): { c: number; r: number } | null => {
                // Best spot for a building near the base (deposits first for drills/mines).
                let best: { c: number; r: number; s: number } | null = null;
                for (let r = 1; r < ROWS - 2; r++) for (let c = 0; c < COLS - 1; c++) {
                    if (!canPlace(k, c, r)) continue;
                    const s = (DEF[k].needs ? depositCount(k, c, r) * 100 : 0) - Math.hypot(c - 19, r - 11);
                    if (!best || s > best.s) best = { c, r, s };
                }
                return best;
            },
            set: (patch: Partial<State>) => Object.assign(g, patch),
            setSpeed: (n: number) => { speed = n; },
            event: (kind: "storm" | "meteor" | "drop") => { if (kind === "storm") g.storm = 40; else if (kind === "meteor") g.meteorWarn = 1; else g.nextEvent = 1; },
        };
    }

    showMenu("Found a colony on Mars.", "", "Land");
    rafId = requestAnimationFrame(loop);

    return () => {
        if (running) saveGame(GAME_ID, g);
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        pause.destroy();
        document.removeEventListener("keydown", onKey);
        window.removeEventListener("keydown", onEsc, true);
        destroyCanvas();
    };
}
