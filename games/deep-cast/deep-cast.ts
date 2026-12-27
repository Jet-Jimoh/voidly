import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { createUpgradeShop, loadProgress, saveProgress, levelOf, addCoins, showWalletIn, type UpgradeDef } from "../../shared/upgrades";
import { createPause } from "../../shared/pause";
import { createTouchPad } from "../../shared/touch-pad";
import { shadeColor, texture } from "../../shared/realism";

// Side-view lake fishing. Hold to charge a cast, release to throw. The lure
// sinks; hold to reel it up (and stop at the depth you want). Fish live at
// different depths: the deeper, the rarer and the more valuable. When one
// bites it's hooked automatically and the fight starts: a meter shows the
// fish darting up and down; hold (Space / screen / button) to push your
// green catch bar up, let go and it sinks. Keep the fish inside the bar to
// fill the catch meter and reel it in; let the meter empty and it escapes.
// Every catch sells for coins; spend them on gear that carries over.
// Two places to fish: the lake, and (once you've bought a boat) the ocean,
// which is deeper, with its own fish. Now and then a legendary fish passes
// through for a minute: a banner says how deep it is.

const CANVAS_W = 800;
const CANVAS_H = 500;
const STEP_MS = 1000 / 60;
const DT = 1 / 60;
const SURFACE_Y = 150; // screen y of the water surface when the camera is at the top
const PX_PER_M = 8;
type Area = "lake" | "ocean";
const BED: Record<Area, number> = { lake: 120, ocean: 180 }; // how deep the bottom is, m
const FISH_COUNT: Record<Area, number> = { lake: 26, ocean: 36 };
const LINE_REACH = [25, 45, 70, 95, 120]; // m, by Line level
const OCEAN_REACH = 1.5; // the boat's rig lets the same line go deeper
const OCEAN_PRICE = 800;
// Legendary visits, in seconds: how long between them and how long one stays.
const LEGEND_GAP: [number, number] = [60, 110];
const LEGEND_STAY = 75;
/** Deep ones wait longer: a hook takes 45 s to sink 140 m. */
const LEGEND_STAY_PER_M = 0.7;
const DOCK_X = 110;
const LURE_STEER = 120; // px/s sideways when steering the lure underwater
const ROD_TIP = { x: DOCK_X + 52, y: SURFACE_Y - 70 };
const MAX_CAST_PX = 560;
const GAME_ID = "deep-cast";
const JOURNAL_KEY = "voidly-progress:deep-cast-journal";
const AREA_KEY = "voidly-progress:deep-cast-area";
// Catch meter tuning (meter runs 0 at the bottom to 1 at the top).
const BAR_BASE = 0.32; // green bar height with the starter rod
const BAR_PER_ROD = 0.022;
const BAR_LIFT = 2.8; // upward push while holding (meter/s²)
const BAR_FALL = 2.4; // fall when released
const CATCH_RATE = 0.26; // catch meter fill per second while on the fish
const ESCAPE_RATE = 0.1; // drain per second while off it

export interface Species {
    id: string;
    name: string;
    minDepth: number;
    maxDepth: number;
    minKg: number;
    maxKg: number;
    pricePerKg: number;
    basePrice: number;
    strength: number; // fight strength at max weight
    speed: number; // swim speed px/s
    rarity: number; // spawn weight (higher = more common)
    color: string;
    belly: string;
    len: number; // body length px at max weight
    junk?: boolean;
    glow?: boolean;
    /** Lives in the ocean (otherwise the lake). */
    ocean?: boolean;
    /** Never just around: visits now and then. */
    legend?: boolean;
    shape?: "long" | "slim" | "bill" | "squid" | "shark";
    /** A light on a stalk. */
    lamp?: boolean;
}

export const SPECIES: Species[] = [
    { id: "bluegill", name: "Bluegill", minDepth: 0, maxDepth: 12, minKg: 0.1, maxKg: 0.6, pricePerKg: 4, basePrice: 2, strength: 0.35, speed: 40, rarity: 10, color: "#3b82f6", belly: "#fbbf24", len: 26 },
    { id: "perch", name: "Yellow Perch", minDepth: 2, maxDepth: 22, minKg: 0.2, maxKg: 1.1, pricePerKg: 5, basePrice: 3, strength: 0.5, speed: 45, rarity: 9, color: "#a3a32a", belly: "#fde68a", len: 32 },
    { id: "trout", name: "Rainbow Trout", minDepth: 5, maxDepth: 35, minKg: 0.5, maxKg: 5, pricePerKg: 5, basePrice: 6, strength: 0.95, speed: 70, rarity: 7, color: "#64748b", belly: "#f9a8d4", len: 50 },
    { id: "bass", name: "Largemouth Bass", minDepth: 4, maxDepth: 30, minKg: 0.5, maxKg: 4.5, pricePerKg: 5, basePrice: 6, strength: 0.95, speed: 55, rarity: 7, color: "#4d7c0f", belly: "#d9f99d", len: 48 },
    { id: "pike", name: "Northern Pike", minDepth: 10, maxDepth: 45, minKg: 1, maxKg: 9, pricePerKg: 5, basePrice: 10, strength: 1.4, speed: 80, rarity: 5, color: "#3f6212", belly: "#ecfccb", len: 72, shape: "slim" },
    { id: "catfish", name: "Channel Catfish", minDepth: 25, maxDepth: 70, minKg: 2, maxKg: 16, pricePerKg: 4, basePrice: 12, strength: 1.6, speed: 35, rarity: 5, color: "#57534e", belly: "#d6d3d1", len: 70 },
    { id: "sturgeon", name: "Lake Sturgeon", minDepth: 50, maxDepth: 110, minKg: 10, maxKg: 60, pricePerKg: 2.5, basePrice: 30, strength: 2.4, speed: 30, rarity: 2.5, color: "#44403c", belly: "#a8a29e", len: 110 },
    { id: "eel", name: "Glowfin Eel", minDepth: 70, maxDepth: 120, minKg: 3, maxKg: 12, pricePerKg: 8, basePrice: 40, strength: 1.9, speed: 60, rarity: 2, color: "#0e7490", belly: "#67e8f9", len: 90, glow: true, shape: "long" },
    { id: "lantern", name: "Abyss Lanternfish", minDepth: 95, maxDepth: 120, minKg: 1, maxKg: 6, pricePerKg: 25, basePrice: 60, strength: 1.5, speed: 50, rarity: 1, color: "#312e81", belly: "#c4b5fd", len: 46, glow: true, lamp: true },
    { id: "boot", name: "Old Boot", minDepth: 0, maxDepth: 120, minKg: 0.8, maxKg: 1.2, pricePerKg: 0, basePrice: 0, strength: 0.15, speed: 0, rarity: 1.2, color: "#78350f", belly: "#78350f", len: 28, junk: true },
    { id: "moonscale", name: "Moonscale Koi", minDepth: 6, maxDepth: 24, minKg: 8, maxKg: 14, pricePerKg: 3, basePrice: 80, strength: 1.8, speed: 45, rarity: 0, color: "#e2e8f0", belly: "#fb7185", len: 84, glow: true, legend: true },
    { id: "whiskers", name: "Old Whiskers", minDepth: 28, maxDepth: 66, minKg: 40, maxKg: 70, pricePerKg: 1.5, basePrice: 90, strength: 2.3, speed: 35, rarity: 0, color: "#8a6f3a", belly: "#fde68a", len: 130, legend: true },
    { id: "abyssking", name: "The Abyss King", minDepth: 92, maxDepth: 118, minKg: 60, maxKg: 95, pricePerKg: 1.2, basePrice: 140, strength: 2.6, speed: 45, rarity: 0, color: "#6d28d9", belly: "#f0abfc", len: 140, glow: true, lamp: true, legend: true },

    { id: "mackerel", name: "Mackerel", ocean: true, minDepth: 0, maxDepth: 25, minKg: 0.3, maxKg: 1.6, pricePerKg: 6, basePrice: 5, strength: 0.6, speed: 85, rarity: 10, color: "#2f7f9e", belly: "#e2e8f0", len: 36 },
    { id: "mahi", name: "Mahi-mahi", ocean: true, minDepth: 0, maxDepth: 35, minKg: 3, maxKg: 18, pricePerKg: 4, basePrice: 12, strength: 1.3, speed: 90, rarity: 5, color: "#16a34a", belly: "#fde047", len: 74 },
    { id: "snapper", name: "Red Snapper", ocean: true, minDepth: 10, maxDepth: 60, minKg: 1, maxKg: 9, pricePerKg: 5, basePrice: 10, strength: 1.1, speed: 50, rarity: 7, color: "#dc4b4b", belly: "#fecaca", len: 54 },
    { id: "barracuda", name: "Barracuda", ocean: true, minDepth: 3, maxDepth: 45, minKg: 2, maxKg: 16, pricePerKg: 3.5, basePrice: 14, strength: 1.5, speed: 110, rarity: 4, color: "#64748b", belly: "#f1f5f9", len: 88, shape: "slim" },
    { id: "tuna", name: "Bluefin Tuna", ocean: true, minDepth: 30, maxDepth: 95, minKg: 20, maxKg: 180, pricePerKg: 0.8, basePrice: 35, strength: 2.2, speed: 95, rarity: 3, color: "#1e3a8a", belly: "#cbd5e1", len: 118 },
    { id: "grouper", name: "Giant Grouper", ocean: true, minDepth: 40, maxDepth: 110, minKg: 8, maxKg: 60, pricePerKg: 1.8, basePrice: 25, strength: 1.9, speed: 30, rarity: 5, color: "#7c5a3c", belly: "#e7d3b8", len: 96 },
    { id: "swordfish", name: "Swordfish", ocean: true, minDepth: 60, maxDepth: 145, minKg: 30, maxKg: 200, pricePerKg: 0.8, basePrice: 55, strength: 2.4, speed: 90, rarity: 2.2, color: "#334155", belly: "#e2e8f0", len: 120, shape: "bill" },
    { id: "squid", name: "Giant Squid", ocean: true, minDepth: 95, maxDepth: 180, minKg: 10, maxKg: 80, pricePerKg: 1.8, basePrice: 65, strength: 2.1, speed: 55, rarity: 2.4, color: "#be3455", belly: "#fda4af", len: 112, shape: "squid" },
    { id: "angler", name: "Anglerfish", ocean: true, minDepth: 115, maxDepth: 180, minKg: 2, maxKg: 22, pricePerKg: 6, basePrice: 70, strength: 1.6, speed: 30, rarity: 2.4, color: "#3f2d56", belly: "#a78bfa", len: 60, glow: true, lamp: true },
    { id: "oarfish", name: "Oarfish", ocean: true, minDepth: 140, maxDepth: 180, minKg: 20, maxKg: 90, pricePerKg: 1.6, basePrice: 95, strength: 2.2, speed: 45, rarity: 1.6, color: "#94a3b8", belly: "#fb7185", len: 150, glow: true, shape: "long" },
    { id: "bottle", name: "Message in a Bottle", ocean: true, minDepth: 0, maxDepth: 180, minKg: 0.4, maxKg: 0.6, pricePerKg: 0, basePrice: 15, strength: 0.15, speed: 0, rarity: 1, color: "#5eead4", belly: "#99f6e4", len: 24, junk: true },
    { id: "goldmarlin", name: "Golden Marlin", ocean: true, minDepth: 12, maxDepth: 60, minKg: 150, maxKg: 320, pricePerKg: 0.4, basePrice: 150, strength: 2.4, speed: 100, rarity: 0, color: "#eab308", belly: "#fef9c3", len: 150, shape: "bill", glow: true, legend: true },
    { id: "ghostshark", name: "Ghost Shark", ocean: true, minDepth: 66, maxDepth: 130, minKg: 200, maxKg: 500, pricePerKg: 0.3, basePrice: 180, strength: 2.6, speed: 70, rarity: 0, color: "#cbd5e1", belly: "#f8fafc", len: 165, shape: "shark", glow: true, legend: true },
    { id: "leviathan", name: "The Leviathan", ocean: true, minDepth: 140, maxDepth: 178, minKg: 600, maxKg: 990, pricePerKg: 0.2, basePrice: 260, strength: 2.8, speed: 55, rarity: 0, color: "#0f766e", belly: "#5eead4", len: 210, shape: "long", glow: true, legend: true },
];
const inArea = (sp: Species, area: Area): boolean => !!sp.ocean === (area === "ocean");

export const UPGRADES: UpgradeDef[] = [
    { id: "rod", name: "Rod", maxLevel: 9, baseCost: 25, growth: 1.45, describe: (l) => `Catch bar ${Math.round((BAR_BASE + l * BAR_PER_ROD) * 100)}% of the meter` },
    { id: "reel", name: "Reel", maxLevel: 9, baseCost: 20, growth: 1.45, describe: (l) => `Reels in ${l * 10}% faster` },
    { id: "line", name: "Line", maxLevel: 4, baseCost: 30, growth: 2.1, describe: (l) => `Reaches ${LINE_REACH[l]} m (${Math.round(LINE_REACH[l] * OCEAN_REACH)} m in the ocean)` },
    { id: "bait", name: "Bait", maxLevel: 7, baseCost: 35, growth: 1.55, describe: (l) => (l ? `Bites +${l * 20}%, rarer fish more likely` : "Plain worm") },
    { id: "glow", name: "Glow Lure", maxLevel: 2, baseCost: 60, growth: 2.5, describe: (l) => ["Fish can't see it past 60 m", "Visible to 100 m", "Visible everywhere"][l] },
];

interface Fish {
    sp: Species;
    kg: number;
    x: number;
    depth: number;
    vx: number;
    phase: number;
    state: "swim" | "approach" | "nibble" | "flee";
    timer: number;
    ignore: number;
}

interface Journal { [id: string]: { count: number; bestKg: number } }

type Phase = "ready" | "charging" | "flying" | "sinking" | "fight" | "result";

function loadJournal(): Journal {
    try {
        return JSON.parse(localStorage.getItem(JOURNAL_KEY) || "{}") as Journal;
    } catch {
        return {};
    }
}

/** Fish's sell price in coins. */
export function priceOf(sp: Species, kg: number): number {
    return Math.round(sp.basePrice + sp.pricePerKg * kg);
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Deep Cast</h1>
    <p id="hint">Hold to cast · hold to reel up · A/D, arrows or the joystick move your hook left/right · when a fish bites, hold/release to keep the green bar on it</p>
    <p id="status">Ready to cast</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="game-popup hidden" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage"></p>
                <p id="popupSub" class="high-score"></p>
                <button id="actionBtn" class="btn-danger">Keep Fishing</button>
            </div>
        </div>
    </div>
    <div class="fish-controls">
        <button id="reelBtn" class="btn-danger reel-btn">Hold: Cast / Reel</button>
        <button id="shopBtn">🎣 Tackle Shop</button>
        <button id="areaBtn"></button>
        <button id="journalBtn">📖 Journal</button>
    </div>
    <p id="walletLine" class="wallet-line"></p>
    <div class="journal hidden" id="journal"></div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render());
    const wrap = $<HTMLDivElement>(shadow, ".canvas-wrap");
    const pause = createPause(shadow, wrap, { isActive: () => phase === "sinking" || phase === "fight" });
    const statusEl = $<HTMLParagraphElement>(shadow, "#status");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const popupSubEl = $<HTMLParagraphElement>(shadow, "#popupSub");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const reelBtn = $<HTMLButtonElement>(shadow, "#reelBtn");
    const walletLineEl = $<HTMLParagraphElement>(shadow, "#walletLine");
    const journalEl = $<HTMLDivElement>(shadow, "#journal");
    const shop = createUpgradeShop(shadow, wrap, { game: GAME_ID, title: "Tackle Shop", upgrades: UPGRADES, finishWhenMaxed: true, onBuy: () => { showWalletIn(walletLineEl, GAME_ID); applyGear(); } });

    // Gear (from upgrades)
    let barSize = BAR_BASE, reelMul = 1, reelSpeed = 3, maxDepth = 25, baitLevel = 0, glowLevel = 0;
    function applyGear(): void {
        const p = loadProgress(GAME_ID);
        barSize = BAR_BASE + levelOf(p, "rod") * BAR_PER_ROD;
        reelMul = 1 + levelOf(p, "reel") * 0.1;
        reelSpeed = 3 + levelOf(p, "reel") * 0.9;
        maxDepth = Math.round(LINE_REACH[levelOf(p, "line")] * (area === "ocean" ? OCEAN_REACH : 1));
        baitLevel = levelOf(p, "bait");
        glowLevel = levelOf(p, "glow");
    }

    // Where you're fishing. The boat (for the ocean) is bought once.
    const areaBtn = $<HTMLButtonElement>(shadow, "#areaBtn");
    const hasBoat = (): boolean => levelOf(loadProgress(GAME_ID), "boat") > 0;
    let area: Area = "lake";
    try {
        if (localStorage.getItem(AREA_KEY) === "ocean" && hasBoat()) area = "ocean";
    } catch { /* storage unavailable */ }
    const bed = (): number => BED[area];
    function showArea(): void {
        areaBtn.textContent = area === "ocean" ? "🏞️ Back to the lake" : hasBoat() ? "🌊 Sail to the ocean" : `🌊 Buy a boat · ${OCEAN_PRICE} coins`;
    }
    applyGear();

    let phase: Phase = "ready";
    let holding = false;
    let charge = 0;
    let chargeDir = 1;
    let lure = { x: ROD_TIP.x, y: ROD_TIP.y, depth: 0, vx: 0, vy: 0 };
    let fish: Fish[] = [];
    let hooked: Fish | null = null;
    // The legendary fish passing through (if any), and seconds until it leaves or the next one comes.
    let legend: Fish | null = null;
    let legendTimer = LEGEND_GAP[0] * 0.6;
    // Fight: the green bar (bottom edge + velocity), the fish marker and where
    // it's heading, and the catch meter.
    let barPos = 0;
    let barVel = 0;
    let fishPos = 0.5;
    let fishTarget = 0.5;
    let fishTimer = 0;
    let progress = 0.3;
    let onFish = false;
    let lineStart = 0;
    let lineOut = 0;
    let camDepth = 0; // meters the camera has scrolled down
    let t = 0;
    let journal = loadJournal();
    let bubbles: { x: number; depth: number; r: number }[] = [];
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;

    const glowLimit = (): number => [60, 100, 999][glowLevel];

    function setStatus(text: string): void {
        statusEl.textContent = text;
    }

    function pickSpecies(depth: number): Species {
        const options = SPECIES.filter((s) => inArea(s, area) && !s.legend && depth >= s.minDepth && depth <= s.maxDepth);
        // Better bait tilts the odds toward rarer fish (and away from boots).
        const weight = (s: Species): number => (s.junk ? s.rarity / (1 + baitLevel) : s.rarity * (1 + (baitLevel * 0.5) / s.rarity));
        const total = options.reduce((a, s) => a + weight(s), 0);
        let r = Math.random() * total;
        for (const s of options) {
            r -= weight(s);
            if (r <= 0) return s;
        }
        return options[0];
    }

    function spawnFish(): Fish {
        const depth = 1 + Math.random() * (bed() - 2);
        return makeFish(pickSpecies(depth), depth);
    }

    function makeFish(sp: Species, depth: number): Fish {
        const kg = sp.minKg + Math.pow(Math.random(), 2.2) * (sp.maxKg - sp.minKg);
        const dir = Math.random() < 0.5 ? -1 : 1;
        return { sp, kg, x: 200 + Math.random() * 560, depth: Math.max(sp.minDepth + 0.5, Math.min(sp.maxDepth - 0.5, depth)), vx: dir * sp.speed * (0.4 + Math.random() * 0.4), phase: Math.random() * 6, state: "swim", timer: 0, ignore: 0 };
    }

    function fillLake(): void {
        while (fish.length < FISH_COUNT[area]) fish.push(spawnFish());
    }

    /** Legendary fish come one at a time, only where your line and lure can reach them. */
    function stepLegend(): void {
        legendTimer -= DT;
        if (legendTimer > 0 || (legend && (legend === hooked || legend.state === "nibble"))) return;
        if (legend) {
            fish = fish.filter((f) => f !== legend);
            legend = null;
            legendTimer = LEGEND_GAP[0] + Math.random() * (LEGEND_GAP[1] - LEGEND_GAP[0]);
            return;
        }
        const reach = Math.min(maxDepth, glowLimit()) - 1;
        const options = SPECIES.filter((s) => s.legend && inArea(s, area) && s.minDepth + 3 < reach);
        if (!options.length) { legendTimer = 20; return; }
        // One you haven't caught yet is more likely to show up.
        const fresh = options.filter((s) => !journal[s.id]);
        const pool = fresh.length && Math.random() < 0.7 ? fresh : options;
        const sp = pool[Math.floor(Math.random() * pool.length)];
        const top = sp.minDepth + 1, bottom = Math.min(sp.maxDepth, reach);
        legend = makeFish(sp, top + Math.random() * (bottom - top));
        fish.push(legend);
        legendTimer = LEGEND_STAY + legend.depth * LEGEND_STAY_PER_M;
        playPop();
    }

    function setArea(next: Area): void {
        area = next;
        try { localStorage.setItem(AREA_KEY, area); } catch { /* storage unavailable */ }
        applyGear();
        fish = [];
        bubbles = [];
        legend = null;
        legendTimer = LEGEND_GAP[0] * 0.6;
        popupEl.classList.add("hidden");
        retrieve();
        fillLake();
        showArea();
        setStatus(area === "ocean" ? "Out on the open ocean. Ready to cast" : "Back at the lake. Ready to cast");
    }

    function cast(power: number): void {
        const dist = 90 + power * MAX_CAST_PX;
        const flightT = 0.9 + power * 0.5;
        lure = { x: ROD_TIP.x, y: ROD_TIP.y, depth: 0, vx: dist / flightT, vy: -260 };
        phase = "flying";
        playPop();
        setStatus("Casting…");
    }

    function retrieve(): void {
        phase = "ready";
        lure = { x: ROD_TIP.x, y: ROD_TIP.y, depth: 0, vx: 0, vy: 0 };
        setStatus("Ready to cast");
    }

    function weightFactor(f: Fish): number {
        return 0.55 + 0.45 * ((f.kg - f.sp.minKg) / Math.max(0.01, f.sp.maxKg - f.sp.minKg));
    }

    function startFight(f: Fish): void {
        hooked = f;
        phase = "fight";
        barPos = 0.1;
        barVel = 0;
        fishPos = 0.35;
        fishTarget = 0.5;
        fishTimer = 0.6;
        progress = 0.4;
        lineStart = Math.hypot((lure.x - ROD_TIP.x) / PX_PER_M, lure.depth + 9);
        lineOut = lineStart;
        setStatus(f.sp.junk ? "Snagged something heavy…" : "Fish on! Hold to raise the green bar and keep the fish inside it");
        playSuccess();
    }

    function land(f: Fish): void {
        const price = priceOf(f.sp, f.kg);
        addCoins(GAME_ID, price);
        showWalletIn(walletLineEl, GAME_ID);
        const entry = journal[f.sp.id] ?? { count: 0, bestKg: 0 };
        const record = f.kg > entry.bestKg;
        entry.count++;
        entry.bestKg = Math.max(entry.bestKg, f.kg);
        journal[f.sp.id] = entry;
        try { localStorage.setItem(JOURNAL_KEY, JSON.stringify(journal)); } catch { /* ignore */ }
        fish = fish.filter((x) => x !== f);
        if (f === legend) {
            legend = null;
            legendTimer = LEGEND_GAP[1];
        }
        hooked = null;
        phase = "result";
        popupMessageEl.textContent = f.sp.junk ? (f.sp.id === "boot" ? "You reeled in… an old boot." : "A message in a bottle! It says: “Fish deeper.”") : f.sp.legend ? `✨ Legendary! ${f.sp.name} · ${f.kg.toFixed(1)} kg` : `${entry.count === 1 ? "New species! " : ""}${f.sp.name} · ${f.kg.toFixed(2)} kg`;
        popupSubEl.textContent = f.sp.id === "boot" ? "Worth nothing, but it's yours now." : `Sold for ${price} coins${record && entry.count > 1 ? " · personal best!" : ""}`;
        popupEl.classList.remove("hidden");
        playSuccess();
        renderJournal();
    }

    function lose(why: string): void {
        if (hooked) {
            hooked.state = "flee";
            hooked.ignore = 6;
            hooked.vx = Math.sign(hooked.vx || 1) * hooked.sp.speed * 2;
        }
        hooked = null;
        playFail();
        retrieve();
        setStatus(why);
    }

    // --- Simulation ---------------------------------------------------------

    function stepFish(f: Fish): void {
        f.phase += DT * 8;
        if (f.ignore > 0) f.ignore -= DT;
        const lureIn = phase === "sinking" && lure.depth > 0.5;
        const dx = lure.x - f.x, dd = lure.depth - f.depth;
        const distM = Math.hypot(dx / PX_PER_M, dd);
        const visible = lure.depth <= glowLimit();
        if (f.state === "swim") {
            f.x += f.vx * DT;
            if (f.x < 170 || f.x > CANVAS_W + 40) f.vx = -f.vx;
            f.depth += Math.sin(f.phase * 0.2) * 0.02;
            // Other fish keep their distance while a legend is about, so your hook can get down to it.
            const sight = legend && !f.sp.legend ? 2.5 : (6 + baitLevel * 1.5) * (f.sp.legend ? 1.6 : 1);
            if (lureIn && visible && f.ignore <= 0 && distM < sight && !f.sp.junk && Math.random() < 0.02 * (1 + baitLevel * 0.2)) f.state = "approach";
            // Junk just sits on the bottom-ish and gets snagged if the lure drags by.
            if (f.sp.junk && lureIn && distM < 1.5 && !hooked) startFight(f);
        } else if (f.state === "approach") {
            if (!lureIn || !visible) { f.state = "swim"; return; }
            const sp = f.sp.speed * 0.6 * DT;
            f.x += Math.sign(dx) * Math.min(Math.abs(dx), sp);
            f.depth += Math.sign(dd) * Math.min(Math.abs(dd), sp / PX_PER_M);
            f.vx = Math.sign(dx) * Math.abs(f.vx || 1);
            if (distM < 1.2) {
                f.state = "nibble";
                f.timer = 0.6 + Math.random() * 2;
            }
        } else if (f.state === "nibble") {
            f.x = lure.x - Math.sign(f.vx || 1) * f.sp.len * 0.4;
            f.depth = lure.depth;
            f.timer -= DT;
            if (!lureIn) { f.state = "swim"; f.ignore = 3; return; }
            if (f.timer <= 0 && !hooked) startFight(f); // it bites: hooked automatically
        } else if (f.state === "flee") {
            f.x += f.vx * DT;
            if (f.x < 170 || f.x > CANVAS_W + 60) {
                f.vx = -f.vx * 0.5;
                f.state = "swim";
            }
        }
    }

    function step(): void {
        t += DT;
        fillLake();
        if (phase !== "result") stepLegend();
        if (Math.random() < 0.05) bubbles.push({ x: 180 + Math.random() * 600, depth: 5 + Math.random() * bed(), r: 1 + Math.random() * 3 });
        for (const b of bubbles) b.depth -= DT * 3;
        bubbles = bubbles.filter((b) => b.depth > 0);

        if (phase === "charging") {
            charge += chargeDir * DT * 0.9;
            if (charge >= 1) { charge = 1; chargeDir = -1; }
            if (charge <= 0) { charge = 0; chargeDir = 1; }
        } else if (phase === "flying") {
            lure.vy += 520 * DT;
            lure.x += lure.vx * DT;
            lure.y += lure.vy * DT;
            if (lure.y >= SURFACE_Y) {
                lure.y = SURFACE_Y;
                lure.depth = 0;
                phase = "sinking";
                setStatus("Sinking… hold to reel up, let go to sink");
            }
        } else if (phase === "sinking") {
            // Steer the lure sideways under water.
            const steer = (keysSteer.right ? 1 : 0) - (keysSteer.left ? 1 : 0) || stickSteer;
            if (steer) lure.x = Math.max(DOCK_X + 80, Math.min(CANVAS_W - 20, lure.x + steer * LURE_STEER * DT));
            if (holding) {
                lure.depth = Math.max(0, lure.depth - reelSpeed * DT);
                lure.x -= reelSpeed * PX_PER_M * DT * 0.6; // reeling also brings it toward the dock
                if (lure.depth <= 0.05 || lure.x <= DOCK_X + 70) return retrieve();
            } else {
                lure.depth = Math.min(maxDepth, bed() - 0.5, lure.depth + 3.2 * DT);
            }
            setStatus(`Depth ${lure.depth.toFixed(0)} m${lure.depth >= maxDepth - 0.1 ? " (end of your line)" : ""}`);
        } else if (phase === "fight" && hooked) {
            stepFight(hooked);
        }
        for (const f of fish) if (f !== hooked) stepFish(f);

        const targetCam = phase === "fight" && hooked ? Math.max(0, hooked.depth - 20) : phase === "sinking" ? Math.max(0, lure.depth - 22) : 0;
        camDepth += (targetCam - camDepth) * 0.06;
    }

    /** How lively a fish is on the line: 0 (boot) .. ~1.6 (big sturgeon). */
    function liveliness(f: Fish): number {
        return f.sp.junk ? 0.1 : f.sp.strength * (0.6 + 0.4 * weightFactor(f)) * 0.65;
    }

    function stepFight(f: Fish): void {
        const live = liveliness(f);
        // Your bar: holding pushes it up, letting go lets it sink; it bumps off the ends.
        barVel += (holding ? BAR_LIFT : -BAR_FALL) * DT;
        barVel = Math.max(-1.6, Math.min(1.6, barVel));
        barPos += barVel * DT;
        if (barPos < 0) { barPos = 0; barVel = Math.max(0, -barVel * 0.25); }
        if (barPos > 1 - barSize) { barPos = 1 - barSize; barVel = Math.min(0, -barVel * 0.25); }
        // The fish picks new spots to dart to; livelier fish move farther, faster, more often.
        fishTimer -= DT;
        if (fishTimer <= 0) {
            const reach = 0.2 + live * 0.45;
            fishTarget = Math.max(0.04, Math.min(0.96, fishPos + (Math.random() * 2 - 1) * reach));
            fishTimer = (0.5 + Math.random() * 1.3) / (1 + live * 0.6);
        }
        const speed = 0.2 + live * 0.45;
        fishPos += Math.max(-speed * DT, Math.min(speed * DT, fishTarget - fishPos));
        // Catch meter
        onFish = fishPos >= barPos && fishPos <= barPos + barSize;
        progress += onFish ? CATCH_RATE * reelMul * DT : -ESCAPE_RATE * (1 + live * 0.25) * DT;
        progress = Math.min(1, progress);
        // On screen, the fish comes closer as the meter fills.
        lineOut = Math.max(2, lineStart * (1 - progress));
        const ang = Math.sin(t * 1.3 + f.phase) * 0.5;
        const horiz = Math.max(2, lineOut * 0.75);
        f.x = Math.min(CANVAS_W - 20, ROD_TIP.x + horiz * PX_PER_M * (0.8 + Math.cos(ang) * 0.2));
        f.depth = Math.max(0.5, Math.min(bed() - 1, Math.sqrt(Math.max(0, lineOut * lineOut - horiz * horiz)) + 2 + (fishPos - 0.5) * 3));
        f.vx = fishTarget > fishPos ? f.sp.speed : -f.sp.speed;
        lure.x = f.x;
        lure.depth = f.depth;
        if (progress >= 1) return land(f);
        if (progress <= 0) return lose("It got away! Keep the green bar on the fish");
        setStatus(onFish ? "Reeling in! Keep it in the green" : "Hold to raise the bar, let go to drop it");
    }

    function frame(time: number): void {
        if (pause.paused) {
            lastTime = 0;
            rafId = requestAnimationFrame(frame);
            return;
        }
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

    /** Screen y for a depth (m) below the surface. */
    const dy = (depth: number): number => SURFACE_Y + (depth - camDepth) * PX_PER_M;
    const surfY = (): number => SURFACE_Y - camDepth * PX_PER_M;

    function render(): void {
        const sY = surfY();
        // Sky
        if (sY > 0) {
            const sky = ctx.createLinearGradient(0, sY - 160, 0, sY);
            sky.addColorStop(0, "#5fb4e8");
            sky.addColorStop(0.7, "#bfe3f6");
            sky.addColorStop(1, "#eef7fb");
            ctx.fillStyle = sky;
            ctx.fillRect(0, 0, CANVAS_W, sY);
            const bloom = ctx.createRadialGradient(640, sY - 105, 10, 640, sY - 105, 150);
            bloom.addColorStop(0, "rgba(255, 250, 225, 0.8)");
            bloom.addColorStop(1, "rgba(255, 250, 225, 0)");
            ctx.fillStyle = bloom;
            ctx.fillRect(0, 0, CANVAS_W, sY);
            ctx.fillStyle = "#fffbeb";
            ctx.beginPath();
            ctx.arc(640, sY - 105, 24, 0, Math.PI * 2);
            ctx.fill();
            // Thin high clouds drifting
            for (let i = 0; i < 4; i++) {
                const cx = ((i * 260 + t * 6) % (CANVAS_W + 300)) - 150, cy = sY - 140 + i * 17;
                const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 70);
                g.addColorStop(0, "rgba(255, 255, 255, 0.55)");
                g.addColorStop(1, "rgba(255, 255, 255, 0)");
                ctx.fillStyle = g;
                ctx.save();
                ctx.translate(cx, cy);
                ctx.scale(1, 0.28);
                ctx.translate(-cx, -cy);
                ctx.fillRect(cx - 70, cy - 70, 140, 140);
                ctx.restore();
            }
            if (area === "ocean") drawIslands(sY);
            else {
            // Far shore: a hazy blue ridge, then the wooded hills and pines
            ctx.fillStyle = "#8fb3c4";
            ctx.beginPath();
            ctx.moveTo(0, sY);
            for (let x = 0; x <= CANVAS_W; x += 20) ctx.lineTo(x, sY - 44 - Math.sin(x * 0.006 + 2) * 14);
            ctx.lineTo(CANVAS_W, sY);
            ctx.fill();
            const hill = ctx.createLinearGradient(0, sY - 40, 0, sY);
            hill.addColorStop(0, "#5f8d68");
            hill.addColorStop(1, "#3a6447");
            ctx.fillStyle = hill;
            ctx.beginPath();
            ctx.moveTo(0, sY);
            for (let x = 0; x <= CANVAS_W; x += 20) ctx.lineTo(x, sY - 26 - Math.sin(x * 0.01) * 10 - Math.sin(x * 0.033) * 5);
            ctx.lineTo(CANVAS_W, sY);
            ctx.fill();
            for (let x = 200; x < CANVAS_W; x += 17) {
                const h = 14 + ((x * 13) % 14), jx = x + ((x * 7) % 9);
                ctx.fillStyle = "#24472f";
                ctx.beginPath();
                ctx.moveTo(jx, sY - 22 - h);
                ctx.lineTo(jx - 6, sY - 18);
                ctx.lineTo(jx + 6, sY - 18);
                ctx.fill();
                ctx.fillStyle = "#3b6b45"; // sunlit right side
                ctx.beginPath();
                ctx.moveTo(jx, sY - 22 - h);
                ctx.lineTo(jx + 6, sY - 18);
                ctx.lineTo(jx + 1, sY - 18);
                ctx.fill();
            }
            }
        }
        // Water, darkening with depth
        const bottomY = dy(bed());
        const sea = area === "ocean";
        const water = ctx.createLinearGradient(0, sY, 0, bottomY);
        water.addColorStop(0, sea ? "#1593c4" : "#2a8fb8");
        water.addColorStop(0.2, sea ? "#0f6aa8" : "#1d6a92");
        water.addColorStop(0.55, sea ? "#0a3566" : "#103e5e");
        water.addColorStop(1, sea ? "#020816" : "#050f1f");
        ctx.fillStyle = water;
        ctx.fillRect(0, Math.max(0, sY), CANVAS_W, Math.min(CANVAS_H, bottomY) - Math.max(0, sY));
        if (sY > -200) {
            // The shore and sky reflected just under the surface
            if (sY > 0) {
                const refl = ctx.createLinearGradient(0, sY, 0, sY + 34);
                refl.addColorStop(0, sea ? "rgba(190, 235, 255, 0.3)" : "rgba(40, 80, 55, 0.45)");
                refl.addColorStop(1, sea ? "rgba(190, 235, 255, 0)" : "rgba(40, 80, 55, 0)");
                ctx.fillStyle = refl;
                ctx.fillRect(0, sY, CANVAS_W, 34);
            }
            // Dancing caustic light in the top few metres
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            ctx.fillStyle = texture(ctx, "caustics", { scale: 0.8, dx: Math.sin(t * 0.3) * 30, dy: sY + t * 4 });
            for (let k = 0; k < 16; k++) {
                const y0 = sY + k * 12;
                if (y0 + 12 < 0) continue;
                ctx.globalAlpha = 0.24 * (1 - k / 16) ** 1.5;
                ctx.fillRect(0, y0, CANVAS_W, 12);
            }
            ctx.restore();
            // Light shafts, fading as they go down
            ctx.save();
            for (let i = 0; i < 6; i++) {
                const x = 160 + i * 115 + Math.sin(t * 0.4 + i) * 20;
                const g = ctx.createLinearGradient(0, sY, 0, sY + 300);
                g.addColorStop(0, `rgba(224, 242, 254, ${0.12 + 0.04 * Math.sin(t * 0.7 + i * 2)})`);
                g.addColorStop(1, "rgba(224, 242, 254, 0)");
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.moveTo(x, sY);
                ctx.lineTo(x + 34, sY);
                ctx.lineTo(x + 120, sY + 300);
                ctx.lineTo(x + 50, sY + 300);
                ctx.fill();
            }
            ctx.restore();
        }
        // Specks drifting in the water, pinned to depth so they slide past as you go down
        ctx.fillStyle = "rgba(200, 225, 235, 0.25)";
        for (let i = 0; i < 70; i++) {
            const d = (i * 17.3) % bed(), y = dy(d);
            if (y < sY || y > CANVAS_H) continue;
            const x = (i * 113 + Math.sin(t * 0.3 + i) * 8) % CANVAS_W;
            ctx.fillRect(x, y, i % 3 ? 1.5 : 2.5, i % 3 ? 1.5 : 2.5);
        }
        // Depth markers
        ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
        ctx.font = canvasFont(11, 700);
        for (let d = 10; d < bed(); d += 10) {
            const y = dy(d);
            if (y < 0 || y > CANVAS_H) continue;
            ctx.fillRect(CANVAS_W - 34, y, 10, 1);
            ctx.fillText(`${d}m`, CANVAS_W - 30, y - 3);
        }
        // Lakebed: sand, rocks, weeds
        if (bottomY < CANVAS_H + 40) {
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(0, CANVAS_H + 60);
            for (let x = 0; x <= CANVAS_W; x += 20) ctx.lineTo(x, bottomY - Math.sin(x * 0.02) * 6);
            ctx.lineTo(CANVAS_W, CANVAS_H + 60);
            ctx.closePath();
            ctx.fillStyle = "#2d2a20";
            ctx.fill();
            ctx.clip();
            ctx.globalAlpha = 0.5;
            ctx.fillStyle = texture(ctx, "sand", { scale: 0.6, tint: "#6b6450", dy: bottomY });
            ctx.fillRect(0, bottomY - 10, CANVAS_W, CANVAS_H - bottomY + 70);
            ctx.restore();
            // Rocks half-buried in the silt, lit faintly from above
            for (let i = 0; i < 9; i++) {
                const rx = 40 + i * 92 + ((i * 37) % 30), rr = 8 + ((i * 13) % 12);
                const ry = bottomY - Math.sin(rx * 0.02) * 6 + 2;
                const g = ctx.createRadialGradient(rx - rr * 0.3, ry - rr * 0.5, 1, rx, ry, rr);
                g.addColorStop(0, "#5b6470");
                g.addColorStop(1, "#1a1f26");
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.ellipse(rx, ry, rr, rr * 0.65, 0, Math.PI, 0);
                ctx.fill();
            }
            // Weeds: ribbon leaves swaying, darker at the root
            for (let i = 0; i < 26; i++) {
                const x = 18 + i * 31 + ((i * 17) % 12), tall = 4 + (i % 4);
                const g = ctx.createLinearGradient(0, bottomY, 0, bottomY - tall * 10);
                g.addColorStop(0, sea ? "#4a1438" : "#143823");
                g.addColorStop(1, sea ? ["#f472b6", "#fb923c", "#a78bfa"][i % 3] : i % 2 ? "#3c8a4c" : "#4f9b46"); // coral in the ocean
                ctx.strokeStyle = g;
                ctx.lineWidth = 3.2;
                ctx.lineCap = "round";
                ctx.beginPath();
                ctx.moveTo(x, bottomY);
                for (let k = 1; k <= tall; k++) ctx.lineTo(x + Math.sin(t * 1.2 + i + k * 0.7) * (2 + k * 1.3), bottomY - k * 10);
                ctx.stroke();
            }
        }
        // Bubbles
        ctx.strokeStyle = "rgba(224, 242, 254, 0.4)";
        ctx.lineWidth = 1;
        for (const b of bubbles) {
            const y = dy(b.depth);
            if (y < sY || y > CANVAS_H) continue;
            ctx.beginPath();
            ctx.arc(b.x, y, b.r, 0, Math.PI * 2);
            ctx.stroke();
        }
        // Fish
        for (const f of fish) {
            const y = dy(f.depth);
            if (y < sY - 20 || y > CANVAS_H + 30) continue;
            drawFish(f, y);
        }
        // Surface line with waves
        if (sY > -10 && sY < CANVAS_H) {
            ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let x = 0; x <= CANVAS_W; x += 8) {
                const y = sY + Math.sin(x * 0.05 + t * 2) * 1.5;
                if (x === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.stroke();
        }
        drawDock(sY);
        drawLine(sY);
        drawHud();
    }

    /** Out at sea: a couple of palm islands on the horizon. */
    function drawIslands(sY: number): void {
        for (const [x, w, h] of [[330, 90, 16], [705, 60, 11]]) {
            ctx.fillStyle = "#7fa9a0";
            ctx.beginPath();
            ctx.ellipse(x, sY, w, h, 0, Math.PI, 0);
            ctx.fill();
            ctx.strokeStyle = "#5c7f72";
            ctx.lineWidth = 2;
            for (const [ox, lean] of [[-w * 0.2, -5], [w * 0.15, 6]]) {
                const tx = x + ox + lean, ty = sY - h - 20;
                ctx.beginPath();
                ctx.moveTo(x + ox, sY - h + 2);
                ctx.quadraticCurveTo(x + ox, ty + 8, tx, ty);
                for (const a of [-2.7, -2, -1.1, -0.4]) { ctx.moveTo(tx, ty); ctx.quadraticCurveTo(tx + Math.cos(a) * 9, ty + Math.sin(a) * 9, tx + Math.cos(a) * 13, ty + 3); }
                ctx.stroke();
            }
        }
    }

    function drawSquid(sp: Species, len: number, phase: number, dim: number): void {
        const col = shadeColor(sp.color, -dim), pale = shadeColor(sp.belly, -dim);
        // Arms trail behind, two long ones with paddles
        ctx.strokeStyle = col;
        ctx.lineCap = "round";
        for (let i = 0; i < 8; i++) {
            const long = i === 1 || i === 6, reach = len * (long ? 0.62 : 0.4), y0 = (i - 3.5) * len * 0.025;
            ctx.lineWidth = long ? 2 : 3.5;
            ctx.beginPath();
            ctx.moveTo(-len * 0.05, y0);
            ctx.quadraticCurveTo(-reach * 0.6, y0 * 2 + Math.sin(phase + i) * 7, -reach, y0 * 3 + Math.sin(phase * 0.8 + i) * 8);
            ctx.stroke();
        }
        const g = ctx.createLinearGradient(0, -len * 0.13, 0, len * 0.13);
        g.addColorStop(0, col);
        g.addColorStop(1, pale);
        ctx.fillStyle = g;
        ctx.beginPath(); // mantle and fins
        ctx.moveTo(len * 0.5, 0);
        ctx.quadraticCurveTo(len * 0.2, -len * 0.16, -len * 0.08, -len * 0.08);
        ctx.lineTo(-len * 0.08, len * 0.08);
        ctx.quadraticCurveTo(len * 0.2, len * 0.16, len * 0.5, 0);
        ctx.moveTo(len * 0.46, 0);
        ctx.lineTo(len * 0.26, -len * 0.19);
        ctx.lineTo(len * 0.22, 0);
        ctx.lineTo(len * 0.26, len * 0.19);
        ctx.fill();
        ctx.fillStyle = "#fef3c7";
        ctx.beginPath();
        ctx.arc(-len * 0.03, -len * 0.02, len * 0.035, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(-len * 0.03, -len * 0.02, len * 0.018, 0, Math.PI * 2);
        ctx.fill();
    }

    function drawFish(f: Fish, y: number): void {
        const sp = f.sp;
        const len = sp.len * (0.6 + 0.4 * weightFactor(f));
        const dir = f.vx >= 0 ? 1 : -1;
        ctx.save();
        ctx.translate(f.x, y);
        ctx.scale(dir, 1);
        // Deep water dims everything except glowing fish.
        const darkness = Math.min(0.75, f.depth / (bed() + 20));
        if (sp.glow) {
            const g = ctx.createRadialGradient(0, 0, 2, 0, 0, len);
            g.addColorStop(0, "rgba(103, 232, 249, 0.45)");
            g.addColorStop(1, "rgba(103, 232, 249, 0)");
            ctx.fillStyle = g;
            ctx.fillRect(-len, -len, len * 2, len * 2);
        }
        if (sp.legend) {
            // A golden shimmer with sparkles, so you know it when you see it.
            const g = ctx.createRadialGradient(0, 0, 4, 0, 0, len * 0.8);
            g.addColorStop(0, "rgba(253, 224, 71, 0.4)");
            g.addColorStop(1, "rgba(253, 224, 71, 0)");
            ctx.fillStyle = g;
            ctx.fillRect(-len * 0.8, -len * 0.8, len * 1.6, len * 1.6);
            ctx.fillStyle = "#fef9c3";
            for (let i = 0; i < 6; i++) {
                const a = t * 0.7 + i * 1.05, r = 1 + Math.abs(Math.sin(t * 3 + i * 2)) * 1.8;
                ctx.beginPath();
                ctx.arc(Math.cos(a) * len * 0.6, Math.sin(a) * len * 0.3, r, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        if (sp.id === "bottle") {
            ctx.rotate(0.35);
            ctx.fillStyle = "rgba(94, 234, 212, 0.75)";
            ctx.beginPath();
            ctx.roundRect(-12, -6, 18, 12, 4);
            ctx.fill();
            ctx.fillRect(5, -3, 7, 6);
            ctx.fillStyle = "#b45309";
            ctx.fillRect(11, -3, 4, 6);
            ctx.fillStyle = "#fef3c7";
            ctx.fillRect(-9, -3, 11, 6);
            ctx.restore();
            return;
        }
        if (sp.junk) {
            ctx.fillStyle = sp.color;
            ctx.beginPath();
            ctx.moveTo(-12, -8);
            ctx.lineTo(4, -8);
            ctx.lineTo(4, 2);
            ctx.lineTo(14, 4);
            ctx.lineTo(14, 9);
            ctx.lineTo(-12, 9);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
            return;
        }
        // Deeper fish look darker (glowing ones don't).
        const dim = sp.glow ? 0 : darkness * 85;
        if (sp.shape === "squid") {
            drawSquid(sp, len, f.phase, dim);
            ctx.restore();
            return;
        }
        const col = shadeColor(sp.color, -dim), back = shadeColor(sp.color, -Math.min(90, dim + 30)), belly = shadeColor(sp.belly, -dim);
        const wag = Math.sin(f.phase) * 0.35;
        const h = len * (sp.shape === "long" ? 0.14 : sp.shape === "slim" ? 0.2 : sp.shape === "bill" || sp.shape === "shark" ? 0.25 : 0.32);
        // Tail, a little see-through at the edge
        const tg = ctx.createLinearGradient(-len * 0.45, 0, -len * 0.68, 0);
        tg.addColorStop(0, col);
        tg.addColorStop(1, shadeColor(sp.color, -Math.min(90, dim + 20)));
        ctx.fillStyle = tg;
        ctx.save();
        ctx.translate(-len * 0.45, 0);
        ctx.rotate(wag);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-len * 0.22, -h * 0.75);
        ctx.lineTo(-len * 0.17, 0);
        ctx.lineTo(-len * 0.22, h * 0.75);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        // Body
        const body = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
        // Countershaded: dark back, the species colour along the flank, pale belly
        body.addColorStop(0, back);
        body.addColorStop(0.35, col);
        body.addColorStop(0.7, col);
        body.addColorStop(1, belly);
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.ellipse(0, 0, len * 0.5, h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        // Scale sheen and the lateral line
        const sheen = ctx.createLinearGradient(0, -h / 2, 0, h / 6);
        sheen.addColorStop(0, `rgba(255, 255, 255, ${0.28 * (1 - darkness)})`);
        sheen.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = sheen;
        ctx.beginPath();
        ctx.ellipse(len * 0.05, -h * 0.12, len * 0.38, h * 0.26, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(0, 0, 0, ${0.18 * (1 - darkness)})`;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(-len * 0.4, h * 0.02);
        ctx.quadraticCurveTo(0, -h * 0.08, len * 0.3, h * 0.02);
        ctx.stroke();
        // Gill line
        ctx.beginPath();
        ctx.arc(len * 0.26, 0, h * 0.32, -1, 1);
        ctx.stroke();
        // Dorsal fin + stripe details
        ctx.fillStyle = back;
        ctx.beginPath();
        ctx.moveTo(-len * 0.15, -h * 0.4);
        ctx.quadraticCurveTo(0, -h * 0.95, len * 0.12, -h * 0.42);
        ctx.fill();
        if (sp.shape === "bill") {
            ctx.fillStyle = back;
            ctx.beginPath();
            ctx.moveTo(len * 0.45, -h * 0.16);
            ctx.lineTo(len * 0.78, -h * 0.02);
            ctx.lineTo(len * 0.45, h * 0.08);
            ctx.fill();
        }
        if (sp.shape === "bill" || sp.shape === "shark") {
            // A tall fin on top and one underneath
            ctx.fillStyle = back;
            ctx.beginPath();
            ctx.moveTo(len * 0.02, -h * 0.42);
            ctx.lineTo(-len * 0.06, -h * 1.25);
            ctx.lineTo(-len * 0.14, -h * 0.4);
            ctx.moveTo(len * 0.14, h * 0.35);
            ctx.lineTo(-len * 0.02, h * 0.95);
            ctx.lineTo(len * 0.02, h * 0.4);
            ctx.fill();
        }
        if (sp.id === "trout") {
            ctx.fillStyle = "rgba(244, 114, 182, 0.6)";
            ctx.fillRect(-len * 0.4, -h * 0.05, len * 0.8, h * 0.18);
        }
        // Eye
        ctx.fillStyle = "#f8fafc";
        ctx.beginPath();
        ctx.arc(len * 0.32, -h * 0.1, Math.max(1.5, h * 0.12), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(len * 0.34, -h * 0.1, Math.max(0.8, h * 0.06), 0, Math.PI * 2);
        ctx.fill();
        if (sp.lamp) {
            ctx.strokeStyle = "#a5b4fc";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(len * 0.3, -h * 0.45);
            ctx.quadraticCurveTo(len * 0.55, -h * 1.3, len * 0.7, -h * 0.8);
            ctx.stroke();
            ctx.fillStyle = "#e0f2fe";
            ctx.beginPath();
            ctx.arc(len * 0.7, -h * 0.8, 3, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    function drawDock(sY: number): void {
        if (sY < -120) return;
        if (area === "ocean") drawBoat(sY);
        else {
        // Pilings: round posts, shaded, with a dark wet band and weed below the waterline
        for (const px of [20, 60, 100]) {
            const g = ctx.createLinearGradient(px, 0, px + 10, 0);
            g.addColorStop(0, "#7a5230");
            g.addColorStop(0.4, "#5b3a1e");
            g.addColorStop(1, "#2e1c0e");
            ctx.fillStyle = g;
            ctx.fillRect(px, sY - 30, 10, 70);
            ctx.fillStyle = "rgba(10, 30, 25, 0.55)";
            ctx.fillRect(px, sY - 2, 10, 42);
            ctx.fillStyle = "rgba(60, 110, 60, 0.6)";
            ctx.fillRect(px, sY + 2, 10, 3);
        }
        // Deck: wood planks seen end-on, lit on top
        ctx.fillStyle = texture(ctx, "wood", { scale: 0.5, tint: "#d4a373" });
        ctx.fillRect(0, sY - 34, DOCK_X + 20, 10);
        ctx.fillStyle = "rgba(255, 230, 190, 0.35)";
        ctx.fillRect(0, sY - 34, DOCK_X + 20, 2);
        ctx.fillStyle = "rgba(40, 25, 10, 0.5)";
        ctx.fillRect(0, sY - 25, DOCK_X + 20, 1);
        for (let x = 0; x < DOCK_X + 20; x += 16) ctx.fillRect(x, sY - 34, 1.5, 10);
        // Its shadow on the water
        ctx.fillStyle = "rgba(10, 30, 50, 0.25)";
        ctx.fillRect(0, sY, DOCK_X + 26, 6);
        }
        // Angler (simple, original): boots, coat, hat
        const ax = DOCK_X - 5, ay = sY - 34;
        ctx.fillStyle = "#1e3a8a";
        ctx.fillRect(ax - 8, ay - 22, 7, 22);
        ctx.fillRect(ax + 1, ay - 22, 7, 22);
        ctx.fillStyle = "#d97706";
        ctx.beginPath();
        ctx.roundRect(ax - 11, ay - 50, 22, 30, 6);
        ctx.fill();
        ctx.fillStyle = "#fcd9b6";
        ctx.beginPath();
        ctx.arc(ax, ay - 58, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#166534";
        ctx.fillRect(ax - 11, ay - 66, 22, 5);
        ctx.fillRect(ax - 7, ay - 72, 14, 7);
        // Rod (bends under tension)
        const tipY = sY - 70 + (phase === "fight" ? (onFish ? 16 : 8) : 0);
        ctx.strokeStyle = "#292524";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(ax + 6, ay - 38);
        ctx.quadraticCurveTo(ROD_TIP.x - 10, sY - 80, ROD_TIP.x, tipY);
        ctx.stroke();
    }

    /** Your boat: the deck is where the dock would be, so the angler stands in the same spot. */
    function drawBoat(sY: number): void {
        const deck = sY - 34;
        ctx.fillStyle = "rgba(10, 30, 50, 0.3)";
        ctx.fillRect(0, sY + 8, DOCK_X + 10, 6);
        // Wheelhouse
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(4, deck - 48, 56, 48);
        ctx.fillStyle = "#dc2626";
        ctx.fillRect(-2, deck - 54, 68, 7);
        ctx.fillStyle = "#7dd3fc";
        ctx.fillRect(12, deck - 38, 17, 16);
        ctx.fillRect(35, deck - 38, 17, 16);
        // Hull: white strake over blue, red below the waterline
        const hull = (top: number, bottom: number, color: string): void => {
            const edge = (y: number): number => DOCK_X + 34 - ((y - deck) / 48) * 34;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.moveTo(0, top);
            ctx.lineTo(edge(top), top);
            ctx.lineTo(edge(bottom), bottom);
            ctx.lineTo(0, bottom);
            ctx.fill();
        };
        hull(deck, deck + 48, "#7f1d1d");
        hull(deck, sY + 2, "#1d4ed8");
        hull(deck, deck + 8, "#f8fafc");
        ctx.fillStyle = "rgba(0, 0, 0, 0.18)";
        ctx.fillRect(0, sY - 6, DOCK_X + 8, 8);
    }

    function drawLine(sY: number): void {
        if (phase === "ready" || phase === "charging") return;
        const tipX = ROD_TIP.x, tipY = sY - 70 + (phase === "fight" ? (onFish ? 16 : 8) : 0);
        const lx = lure.x, ly = phase === "flying" ? lure.y - camDepth * PX_PER_M : dy(lure.depth);
        ctx.strokeStyle = "rgba(241, 245, 249, 0.7)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        const sag = phase === "fight" ? 6 : 20;
        ctx.quadraticCurveTo((tipX + lx) / 2, Math.max(tipY, ly) + sag - 40, lx, ly);
        ctx.stroke();
        // Lure
        ctx.fillStyle = glowLevel ? "#67e8f9" : "#f43f5e";
        ctx.beginPath();
        ctx.arc(lx, ly, 3.5, 0, Math.PI * 2);
        ctx.fill();
        if (glowLevel && lure.depth > 20) {
            const g = ctx.createRadialGradient(lx, ly, 1, lx, ly, 30);
            g.addColorStop(0, "rgba(103, 232, 249, 0.5)");
            g.addColorStop(1, "rgba(103, 232, 249, 0)");
            ctx.fillStyle = g;
            ctx.fillRect(lx - 30, ly - 30, 60, 60);
        }
    }

    function drawHud(): void {
        if (phase === "charging") {
            const x0 = 300, y0 = CANVAS_H - 40;
            ctx.fillStyle = "rgba(10, 8, 23, 0.7)";
            ctx.fillRect(x0 - 10, y0 - 24, 220, 44);
            ctx.fillStyle = "#3f3a5e";
            ctx.fillRect(x0, y0, 200, 12);
            ctx.fillStyle = CANVAS_COLORS.warning;
            ctx.fillRect(x0, y0, 200 * charge, 12);
            ctx.fillStyle = CANVAS_COLORS.textPrimary;
            ctx.font = canvasFont(12, 700);
            ctx.fillText("Release to cast", x0, y0 - 8);
        }
        if (phase === "fight" && hooked) drawCatchMeter(hooked);
        else if (legend) {
            // Drawn low enough to clear the pause button.
            const text = `✨ ${journal[legend.sp.id] ? legend.sp.name : "Something legendary"} is ${Math.round(legend.depth)} m down · ${Math.max(0, Math.ceil(legendTimer))}s`;
            ctx.font = canvasFont(15, 700);
            const w = ctx.measureText(text).width + 28;
            ctx.fillStyle = "rgba(10, 8, 23, 0.8)";
            ctx.beginPath();
            ctx.roundRect(CANVAS_W / 2 - w / 2, 12, w, 30, 15);
            ctx.fill();
            ctx.strokeStyle = "#fde047";
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.fillStyle = "#fde047";
            ctx.textAlign = "center";
            ctx.fillText(text, CANVAS_W / 2, 32);
            ctx.textAlign = "left";
        }
    }

    /** The fight meter: fish marker, your green bar, and the catch progress beside it. */
    function drawCatchMeter(f: Fish): void {
        const x0 = CANVAS_W - 96, y0 = 84, h = 320, w = 34; // below the pause button
        const toY = (v: number): number => y0 + h - v * h;
        ctx.fillStyle = "rgba(10, 8, 23, 0.75)";
        ctx.beginPath();
        ctx.roundRect(x0 - 14, y0 - 34, 96, h + 66, 12);
        ctx.fill();
        // Water column
        const col = ctx.createLinearGradient(0, y0, 0, y0 + h);
        col.addColorStop(0, "#1d6a92");
        col.addColorStop(1, "#0b2a44");
        ctx.fillStyle = col;
        ctx.fillRect(x0, y0, w, h);
        // Your green bar
        ctx.fillStyle = onFish ? "rgba(74, 222, 128, 0.85)" : "rgba(74, 222, 128, 0.55)";
        ctx.fillRect(x0 + 2, toY(barPos + barSize), w - 4, barSize * h);
        ctx.strokeStyle = "#bbf7d0";
        ctx.lineWidth = 2;
        ctx.strokeRect(x0 + 2, toY(barPos + barSize), w - 4, barSize * h);
        // Fish marker
        const fy = toY(fishPos);
        ctx.save();
        ctx.translate(x0 + w / 2, fy);
        ctx.fillStyle = f.sp.junk ? "#a16207" : "#fde68a";
        ctx.beginPath();
        ctx.ellipse(0, 0, 11, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-9, 0);
        ctx.lineTo(-16, -6);
        ctx.lineTo(-16, 6);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(5, -1.5, 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        // Catch progress (fills up)
        const px = x0 + w + 12;
        ctx.fillStyle = "#3f3a5e";
        ctx.fillRect(px, y0, 12, h);
        ctx.fillStyle = progress > 0.25 ? CANVAS_COLORS.warning : CANVAS_COLORS.danger;
        ctx.fillRect(px, toY(progress), 12, progress * h);
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(11, 700);
        ctx.textAlign = "center";
        ctx.fillText("CATCH", x0 + 34, y0 - 16);
        ctx.fillText(holding ? "▲ holding" : "hold to rise", x0 + 34, y0 + h + 22);
        ctx.textAlign = "left";
    }

    function renderJournal(): void {
        const row = (sp: Species): string => {
            const e = journal[sp.id];
            return `<div class="j-row${e ? "" : " unknown"}"><span class="j-name">${sp.legend ? "✨ " : ""}${e ? sp.name : "???"}</span><span>${e ? `${e.count} caught · best ${e.bestKg.toFixed(2)} kg` : `${sp.minDepth}–${sp.maxDepth} m`}</span></div>`;
        };
        const section = (title: string, list: Species[]): string => `<h3>${title} · ${list.filter((sp) => journal[sp.id]).length}/${list.length} found</h3>${list.map(row).join("")}`;
        journalEl.innerHTML = section("🏞️ Lake", SPECIES.filter((sp) => inArea(sp, "lake"))) + section("🌊 Ocean", SPECIES.filter((sp) => inArea(sp, "ocean")));
    }

    // --- Input ----------------------------------------------------------------

    const keysSteer = { left: false, right: false };
    let stickSteer = 0;

    function press(): void {
        if (shop.isOpen() || pause.paused) return;
        holding = true;
        if (phase === "ready") {
            phase = "charging";
            charge = 0;
            chargeDir = 1;
        }
    }

    function release(): void {
        holding = false;
        if (phase === "charging") cast(charge);
    }

    canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); press(); });
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
    reelBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); reelBtn.setPointerCapture(e.pointerId); press(); });
    reelBtn.addEventListener("pointerup", release);
    reelBtn.addEventListener("pointercancel", release);
    const onKeyDown = (e: KeyboardEvent): void => {
        if (e.code === "ArrowLeft" || e.code === "KeyA") { keysSteer.left = true; e.preventDefault(); return; }
        if (e.code === "ArrowRight" || e.code === "KeyD") { keysSteer.right = true; e.preventDefault(); return; }
        if (e.code !== "Space") return;
        e.preventDefault();
        if (!e.repeat) press();
    };
    const onKeyUp = (e: KeyboardEvent): void => {
        if (e.code === "ArrowLeft" || e.code === "KeyA") keysSteer.left = false;
        if (e.code === "ArrowRight" || e.code === "KeyD") keysSteer.right = false;
        if (e.code === "Space") release();
    };
    const onBlur = (): void => {
        keysSteer.left = keysSteer.right = false;
        release();
    };
    const pad = createTouchPad(shadow, wrap, {
        left: { stick: { axes: "x", onMove: (x) => { stickSteer = Math.abs(x) > 0.25 ? x : 0; } } },
    });
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    actionBtn.addEventListener("click", () => {
        popupEl.classList.add("hidden");
        retrieve();
    });
    $<HTMLButtonElement>(shadow, "#shopBtn").addEventListener("click", () => { if (phase === "ready" || phase === "result") shop.open(); });
    areaBtn.addEventListener("click", () => {
        if (phase !== "ready" && phase !== "result") { setStatus("Reel in first, then you can move"); return; }
        if (area === "lake" && !hasBoat()) {
            const p = loadProgress(GAME_ID);
            if (p.coins < OCEAN_PRICE) {
                playFail();
                setStatus(`A boat costs ${OCEAN_PRICE} coins. ${OCEAN_PRICE - p.coins} to go!`);
                return;
            }
            p.coins -= OCEAN_PRICE;
            p.levels.boat = 1;
            saveProgress(GAME_ID, p);
            showWalletIn(walletLineEl, GAME_ID);
            playSuccess();
        }
        setArea(area === "lake" ? "ocean" : "lake");
    });
    $<HTMLButtonElement>(shadow, "#journalBtn").addEventListener("click", () => journalEl.classList.toggle("hidden"));

    showWalletIn(walletLineEl, GAME_ID);
    renderJournal();
    showArea();
    // "?demo" in the address: lets a test watch what's going on.
    if (typeof location !== "undefined" && location.search.includes("demo")) {
        (window as unknown as { __dc: () => unknown }).__dc = () => ({ phase, area, maxDepth, lure: { x: lure.x, depth: lure.depth }, fishPos, barPos, barSize, barVel, progress, hooked: hooked?.sp.id, legend: legend && { id: legend.sp.id, x: legend.x, depth: legend.depth }, fish: fish.map((f) => f.sp.id) });
    }
    fillLake();
    rafId = requestAnimationFrame(frame);

    return () => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        pause.destroy();
        pad.destroy();
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
