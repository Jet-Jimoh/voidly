import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { shadeColor, texture } from "../../shared/realism";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { createPause } from "../../shared/pause";
import { createTouchPad } from "../../shared/touch-pad";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { createUpgradeShop, showWalletIn, loadProgress, saveProgress, levelOf, addCoins, type UpgradeDef } from "../../shared/upgrades";
import { markComplete } from "../../src/completion";

// Pirate sailing. Sail an open sea of islands: the wind decides how fast you
// go, broadsides decide fights. Trade goods between ports, plunder merchants,
// fight rival pirates and the navy, buy bigger ships. Every ship sunk raises
// your infamy; at 12 the Dread Galleon comes hunting — sink it to win.

// Flexible view: reshaped to fit the screen (see FlexShape).
let W = 800;
let H = 480;
const WW = 2400;
const WH = 1600;
const LC = 16; // land-mask cell
const LGW = WW / LC;
const LGH = WH / LC;
const STEP_MS = 1000 / 60;
const BOSS_AT = 12;
const GAME_ID = "corsair-tides";

const RESEARCH: UpgradeDef[] = [
    { id: "oak", name: "Oak Hull", maxLevel: 5, baseCost: 25, growth: 1.5, describe: (l) => `Hull +${l * 10}%` },
    { id: "gunners", name: "Gun Crew", maxLevel: 5, baseCost: 30, growth: 1.5, describe: (l) => `Reload ${l * 10}% faster` },
    { id: "charter", name: "Trade Charter", maxLevel: 5, baseCost: 20, growth: 1.5, describe: (l) => `Start with ${200 + l * 150} gold` },
    { id: "navigator", name: "Navigator", maxLevel: 5, baseCost: 25, growth: 1.5, describe: (l) => `Sail ${l * 5}% faster` },
];

type Good = "rum" | "sugar" | "spice" | "silk";
const GOODS: Good[] = ["rum", "sugar", "spice", "silk"];
const GOOD_INFO: Record<Good, { name: string; base: number; color: string }> = {
    rum: { name: "Rum", base: 18, color: "#b45309" },
    sugar: { name: "Sugar", base: 28, color: "#f5f5f4" },
    spice: { name: "Spice", base: 55, color: "#dc2626" },
    silk: { name: "Silk", base: 95, color: "#a855f7" },
};

interface ShipClass { name: string; hp: number; speed: number; turn: number; guns: number; cargo: number; cost: number; len: number }
const CLASSES: ShipClass[] = [
    { name: "Sloop", hp: 100, speed: 3.3, turn: 0.04, guns: 2, cargo: 20, cost: 0, len: 30 },
    { name: "Brigantine", hp: 170, speed: 3.1, turn: 0.034, guns: 3, cargo: 40, cost: 1500, len: 36 },
    { name: "Frigate", hp: 260, speed: 2.9, turn: 0.029, guns: 5, cargo: 60, cost: 4000, len: 44 },
    { name: "Galleon", hp: 380, speed: 2.6, turn: 0.024, guns: 7, cargo: 100, cost: 9000, len: 52 },
];

type EKind = "merchant" | "pirate" | "navy" | "boss";
const ENEMY: Record<EKind, { hp: number; speed: number; guns: number; dmg: number; reload: number; len: number; sail: string; flag: string; gold: [number, number]; infamy: number }> = {
    merchant: { hp: 50, speed: 2.1, guns: 1, dmg: 4, reload: 200, len: 32, sail: "#f5f5f4", flag: "#16a34a", gold: [80, 220], infamy: 1 },
    pirate: { hp: 70, speed: 2.7, guns: 2, dmg: 5, reload: 150, len: 32, sail: "#44403c", flag: "#dc2626", gold: [60, 160], infamy: 1 },
    navy: { hp: 130, speed: 2.6, guns: 3, dmg: 6, reload: 140, len: 40, sail: "#f8fafc", flag: "#2563eb", gold: [120, 260], infamy: 2 },
    boss: { hp: 700, speed: 2.2, guns: 7, dmg: 8, reload: 120, len: 60, sail: "#1c1917", flag: "#7f1d1d", gold: [2000, 2000], infamy: 5 },
};

const PORT_NAMES = ["Port Saffron", "Gullhaven", "Tortuga Rest", "Coral Key", "Blackwater", "San Ysidro", "Mistral Bay"];

interface Port { name: string; x: number; y: number; ix: number; iy: number; price: Record<Good, number> }
interface Ship { x: number; y: number; ang: number; v: number; hp: number; sail: number; reloadL: number; reloadR: number }
interface Enemy extends Ship { id: number; kind: EKind; maxHp: number; sink: number; wp: { x: number; y: number } | null; aggro: boolean }
interface Ball { x: number; y: number; vx: number; vy: number; life: number; mine: boolean; dmg: number }
interface Loot { x: number; y: number; gold: number; good: Good | null; n: number; t: number }
interface State {
    seed: number; gold: number; cls: number; heavy: boolean; infamy: number; sunk: number;
    cargo: Record<Good, number>; ship: Ship; ports: Port[]; windA: number; bossSpawned: boolean;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Corsair Tides</h1>
    <p id="hint">A/D steer · W/S sails · Q/E fire port/starboard (or click a side) · F to dock · sink the Dread Galleon at ${BOSS_AT} infamy</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <button id="dockBtn" class="ct-dock hidden">⚓ Dock</button>
        <div class="ct-port hidden" id="portPanel"></div>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">The sea is yours to take.</p>
                <p id="popupSub" class="high-score"></p>
                <p id="walletLine" class="wallet-line"></p>
                <div class="popup-buttons">
                    <button id="continueBtn" class="hidden">Continue voyage</button>
                    <button id="actionBtn" class="btn-danger">Set sail</button>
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
const angDiff = (a: number, b: number): number => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render(), { min: 0.6, max: 2.1, keep: "area", onShape: (w, h) => { W = w; H = h; } });
    const wrap = $<HTMLDivElement>(shadow, ".canvas-wrap");
    const pause = createPause(shadow, wrap, { isActive: () => running && !docked });
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const popupSubEl = $<HTMLParagraphElement>(shadow, "#popupSub");
    const walletLineEl = $<HTMLParagraphElement>(shadow, "#walletLine");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const continueBtn = $<HTMLButtonElement>(shadow, "#continueBtn");
    const dockBtn = $<HTMLButtonElement>(shadow, "#dockBtn");
    const portEl = $<HTMLDivElement>(shadow, "#portPanel");
    const shop = createUpgradeShop(shadow, wrap, { game: GAME_ID, title: "Research", upgrades: RESEARCH, onBuy: () => showWalletIn(walletLineEl, GAME_ID) });

    let g: State = blankState(1);
    let land = new Uint8Array(LGW * LGH);
    const world = document.createElement("canvas");
    world.width = WW;
    world.height = WH;
    const wctx = world.getContext("2d")!;
    let enemies: Enemy[] = [];
    let balls: Ball[] = [];
    let loot: Loot[] = [];
    let fx: { x: number; y: number; t: number; kind: "smoke" | "splash" | "boom" | "wake" }[] = [];
    let notes: { text: string; color: string; t: number }[] = [];
    let running = false;
    let docked: Port | null = null;
    let frame = 0;
    let nextId = 1;
    let bumpCd = 0;
    let winAt = 0;
    let hpMul = 1, reloadMul = 1, speedMul = 1;
    const keys = { left: false, right: false };
    let stickX = 0;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;

    function blankState(seed: number): State {
        return {
            seed, gold: 200, cls: 0, heavy: false, infamy: 0, sunk: 0, cargo: { rum: 0, sugar: 0, spice: 0, silk: 0 },
            ship: { x: 0, y: 0, ang: 0, v: 0, hp: 100, sail: 1, reloadL: 0, reloadR: 0 }, ports: [], windA: 0, bossSpawned: false,
        };
    }

    const cls = (): ShipClass => CLASSES[g.cls];
    const maxHp = (): number => Math.round(cls().hp * hpMul);
    const isLand = (x: number, y: number): boolean => {
        if (x < 0 || y < 0 || x >= WW || y >= WH) return true;
        return land[Math.floor(y / LC) * LGW + Math.floor(x / LC)] === 1;
    };
    const cargoUsed = (): number => GOODS.reduce((s, k) => s + g.cargo[k], 0);

    // --- World ---------------------------------------------------------------------

    function generate(seed: number, makePorts: boolean): void {
        const rnd = rng(seed);
        land = new Uint8Array(LGW * LGH);
        const islands: { x: number; y: number; r: number; a: number; b: number; c: number }[] = [];
        for (let k = 0; k < 40 && islands.length < 13; k++) {
            const r = 60 + rnd() * 120;
            const x = 180 + rnd() * (WW - 360), y = 180 + rnd() * (WH - 360);
            if (islands.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + r + 110)) continue;
            islands.push({ x, y, r, a: rnd() * 6, b: rnd() * 6, c: rnd() * 6 });
        }
        const radiusAt = (i: typeof islands[0], th: number): number => i.r * (1 + 0.22 * Math.sin(3 * th + i.a) + 0.14 * Math.sin(5 * th + i.b) + 0.08 * Math.sin(9 * th + i.c));
        for (let gy = 0; gy < LGH; gy++) for (let gx = 0; gx < LGW; gx++) {
            const x = gx * LC + LC / 2, y = gy * LC + LC / 2;
            for (const i of islands) {
                const d = Math.hypot(x - i.x, y - i.y);
                if (d > i.r * 1.5) continue;
                if (d < radiusAt(i, Math.atan2(y - i.y, x - i.x))) { land[gy * LGW + gx] = 1; break; }
            }
        }
        // Paint: deep ocean with swell, then feathered shallows around each island
        wctx.fillStyle = "#0b3a63";
        wctx.fillRect(0, 0, WW, WH);
        wctx.fillStyle = texture(wctx, "water", { tint: "#7ab0e0", scale: 3 });
        wctx.fillRect(0, 0, WW, WH);
        const sea = wctx.createLinearGradient(0, 0, WW, WH);
        sea.addColorStop(0, "rgba(20, 90, 140, 0.25)");
        sea.addColorStop(1, "rgba(5, 25, 60, 0.3)");
        wctx.fillStyle = sea;
        wctx.fillRect(0, 0, WW, WH);
        wctx.globalAlpha = 0.3;
        wctx.fillStyle = texture(wctx, "waves", { scale: 2 });
        wctx.fillRect(0, 0, WW, WH);
        wctx.globalAlpha = 1;
        const blobPath = (i: typeof islands[0], grow: number): void => {
            wctx.beginPath();
            for (let s = 0; s <= 64; s++) {
                const th = (s / 64) * Math.PI * 2;
                const r = radiusAt(i, th) + grow;
                const px = i.x + Math.cos(th) * r, py = i.y + Math.sin(th) * r;
                if (s) wctx.lineTo(px, py);
                else wctx.moveTo(px, py);
            }
            wctx.closePath();
        };
        // Turquoise reef water, built up in thin layers so it fades smoothly
        for (let grow = 70; grow >= 8; grow -= 4) {
            const k = 1 - (grow - 8) / 62;
            for (const i of islands) { blobPath(i, grow); wctx.fillStyle = `rgba(${Math.round(40 + k * 60)}, ${Math.round(170 + k * 50)}, ${Math.round(200 + k * 20)}, 0.07)`; wctx.fill(); }
        }
        wctx.save();
        wctx.globalAlpha = 0.5;
        for (const i of islands) { blobPath(i, 26); wctx.fillStyle = texture(wctx, "caustics", { tint: "#c8f8ff", scale: 1 }); wctx.fill(); }
        wctx.restore();
        // Surf line and wet sand
        for (const i of islands) { blobPath(i, 10); wctx.strokeStyle = "rgba(255, 255, 255, 0.45)"; wctx.lineWidth = 3; wctx.stroke(); }
        for (const i of islands) { blobPath(i, 7); wctx.fillStyle = "#c8b080"; wctx.fill(); }
        for (const i of islands) { blobPath(i, 4); wctx.fillStyle = texture(wctx, "sand", { scale: 0.8 }); wctx.fill(); }
        for (const i of islands) {
            blobPath(i, -10);
            wctx.save();
            wctx.shadowColor = "rgba(80, 60, 20, 0.5)"; wctx.shadowBlur = 10;
            wctx.fillStyle = texture(wctx, "grass", { tint: "#c8e8a0", scale: 0.9 });
            wctx.fill();
            wctx.restore();
            const gr = wctx.createRadialGradient(i.x - i.r * 0.3, i.y - i.r * 0.3, 4, i.x, i.y, i.r);
            gr.addColorStop(0, "rgba(255, 255, 200, 0.15)");
            gr.addColorStop(1, "rgba(20, 50, 10, 0.3)");
            wctx.fillStyle = gr;
            wctx.fill();
            if (i.r > 110) {
                // A rocky hill, lit from the upper left
                const hx = i.x + i.r * 0.1, hy = i.y;
                wctx.fillStyle = "rgba(20, 40, 10, 0.35)";
                wctx.beginPath(); wctx.ellipse(hx + 8, hy + 8, i.r * 0.36, i.r * 0.26, 0.4, 0, Math.PI * 2); wctx.fill();
                const hg = wctx.createRadialGradient(hx - i.r * 0.12, hy - i.r * 0.1, 2, hx, hy, i.r * 0.36);
                hg.addColorStop(0, "#6a9a3a"); hg.addColorStop(1, "#2e5212");
                wctx.fillStyle = hg;
                wctx.beginPath(); wctx.ellipse(hx, hy, i.r * 0.35, i.r * 0.25, 0.4, 0, Math.PI * 2); wctx.fill();
                wctx.fillStyle = texture(wctx, "rock", { tint: "#d8d0c4", scale: 0.6 });
                wctx.beginPath(); wctx.ellipse(hx + i.r * 0.02, hy - 2, i.r * 0.15, i.r * 0.11, 0.4, 0, Math.PI * 2); wctx.fill();
                const rg = wctx.createLinearGradient(hx - i.r * 0.15, hy - i.r * 0.11, hx + i.r * 0.15, hy + i.r * 0.11);
                rg.addColorStop(0, "rgba(255,255,255,0.35)"); rg.addColorStop(1, "rgba(0,0,0,0.4)");
                wctx.fillStyle = rg; wctx.fill();
            }
            // Jungle clumps then palms, each with a shadow
            for (let k = 0; k < i.r / 14; k++) {
                const th = rnd() * Math.PI * 2, d = rnd() * (i.r * 0.65);
                const px = i.x + Math.cos(th) * d, py = i.y + Math.sin(th) * d, pr = 6 + rnd() * 8;
                if (!isLand(px, py)) continue;
                wctx.fillStyle = "rgba(10, 30, 5, 0.3)";
                wctx.beginPath(); wctx.arc(px + 4, py + 4, pr, 0, Math.PI * 2); wctx.fill();
                const cg = wctx.createRadialGradient(px - pr * 0.4, py - pr * 0.4, 1, px, py, pr);
                cg.addColorStop(0, "#5aa840"); cg.addColorStop(1, "#1e5020");
                wctx.fillStyle = cg;
                wctx.beginPath(); wctx.arc(px, py, pr, 0, Math.PI * 2); wctx.fill();
            }
            for (let k = 0; k < i.r / 10; k++) {
                const th = rnd() * Math.PI * 2, d = rnd() * (i.r * 0.75);
                const px = i.x + Math.cos(th) * d, py = i.y + Math.sin(th) * d;
                if (!isLand(px, py)) continue;
                for (let f = 0; f < 6; f++) {
                    const fa = (f / 6) * Math.PI * 2 + th;
                    wctx.fillStyle = "rgba(10, 30, 5, 0.3)";
                    wctx.beginPath(); wctx.ellipse(px + 3 + Math.cos(fa) * 6, py + 3 + Math.sin(fa) * 6, 7, 2.2, fa, 0, Math.PI * 2); wctx.fill();
                }
                for (let f = 0; f < 6; f++) {
                    const fa = (f / 6) * Math.PI * 2 + th;
                    const lg = wctx.createLinearGradient(px, py, px + Math.cos(fa) * 12, py + Math.sin(fa) * 12);
                    lg.addColorStop(0, "#2f7a3a"); lg.addColorStop(1, "#7ac060");
                    wctx.fillStyle = lg;
                    wctx.beginPath(); wctx.ellipse(px + Math.cos(fa) * 6, py + Math.sin(fa) * 6, 7, 2.2, fa, 0, Math.PI * 2); wctx.fill();
                }
                wctx.fillStyle = "#8a5a2a";
                wctx.beginPath(); wctx.arc(px, py, 2, 0, Math.PI * 2); wctx.fill();
            }
        }
        if (makePorts) {
            g.ports = [];
            const names = [...PORT_NAMES].sort(() => rnd() - 0.5);
            const order = [...islands].sort(() => rnd() - 0.5).slice(0, 7);
            for (const i of order) {
                // Walk out from the island centre to the first open water
                for (let tries = 0; tries < 12; tries++) {
                    const th = rnd() * Math.PI * 2;
                    let d = 0;
                    while (d < i.r * 2 && isLand(i.x + Math.cos(th) * d, i.y + Math.sin(th) * d)) d += 4;
                    const px = i.x + Math.cos(th) * (d + 22), py = i.y + Math.sin(th) * (d + 22);
                    if (px < 60 || py < 60 || px > WW - 60 || py > WH - 60 || isLand(px, py)) continue;
                    const price = {} as Record<Good, number>;
                    for (const gd of GOODS) price[gd] = Math.round(GOOD_INFO[gd].base * (0.55 + rnd() * 1.1));
                    g.ports.push({ name: names.pop()!, x: px, y: py, ix: i.x + Math.cos(th) * (d - 14), iy: i.y + Math.sin(th) * (d - 14), price });
                    break;
                }
            }
        }
        for (const p of g.ports) paintPort(p);
    }

    function paintPort(p: Port): void {
        // Pier from the town out to the anchorage
        const ex = p.x - (p.x - p.ix) * 0.35, ey = p.y - (p.y - p.iy) * 0.35;
        wctx.lineCap = "butt";
        wctx.strokeStyle = "rgba(0, 20, 40, 0.35)"; wctx.lineWidth = 7;
        wctx.beginPath(); wctx.moveTo(p.ix + 3, p.iy + 3); wctx.lineTo(ex + 3, ey + 3); wctx.stroke();
        wctx.strokeStyle = texture(wctx, "wood", { tint: "#c89060", scale: 0.4 }); wctx.lineWidth = 6;
        wctx.beginPath(); wctx.moveTo(p.ix, p.iy); wctx.lineTo(ex, ey); wctx.stroke();
        const pl = Math.hypot(ex - p.ix, ey - p.iy) || 1, ux = (ex - p.ix) / pl, uy = (ey - p.iy) / pl;
        wctx.strokeStyle = "rgba(60, 30, 10, 0.5)"; wctx.lineWidth = 0.8;
        wctx.beginPath(); for (let d = 0; d < pl; d += 3) { wctx.moveTo(p.ix + ux * d - uy * 3, p.iy + uy * d + ux * 3); wctx.lineTo(p.ix + ux * d + uy * 3, p.iy + uy * d - ux * 3); } wctx.stroke();
        let seed = Math.round(p.x * 7 + p.y);
        const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
        for (let k = 0; k < 9; k++) {
            const hx = p.ix + (rnd() - 0.5) * 46, hy = p.iy + (rnd() - 0.5) * 46;
            if (!isLand(hx, hy)) continue;
            wctx.fillStyle = "rgba(30, 20, 5, 0.35)"; wctx.fillRect(hx - 3, hy - 2, 10, 9);
            wctx.fillStyle = "#f4e6c8"; wctx.fillRect(hx - 5, hy - 4, 10, 8);
            const roof = ["#b91c1c", "#c2410c", "#7c2d12"][k % 3];
            const rg = wctx.createLinearGradient(hx - 6, hy - 6, hx - 6, hy + 1);
            rg.addColorStop(0, shadeColor(roof, 20)); rg.addColorStop(0.5, roof); rg.addColorStop(0.51, shadeColor(roof, -30)); rg.addColorStop(1, shadeColor(roof, -40));
            wctx.fillStyle = rg; wctx.fillRect(hx - 6, hy - 6, 12, 7);
            wctx.fillStyle = "rgba(0,0,0,0.25)"; for (let rx = hx - 5; rx < hx + 6; rx += 2) wctx.fillRect(rx, hy - 6, 0.6, 7);
        }
        wctx.fillStyle = "#57534e";
        wctx.fillRect(p.ix - 2, p.iy - 18, 3, 18);
        wctx.fillStyle = "#facc15";
        wctx.fillRect(p.ix + 1, p.iy - 18, 10, 6);
    }

    // --- Ships ----------------------------------------------------------------------

    /** How well a ship sails at this angle to the wind (1 = best). */
    function windEff(ang: number): number {
        const rel = Math.abs(angDiff(g.windA, ang)); // 0 = wind behind you
        const table = [0.82, 1, 0.92, 0.5, 0.14]; // 0°, 45°, 90°, 135°, 180°
        const f = (rel / Math.PI) * 4;
        const i = Math.min(3, Math.floor(f));
        return table[i] + (table[i + 1] - table[i]) * (f - i);
    }

    function fire(s: Ship, side: 1 | -1, guns: number, len: number, dmg: number, mine: boolean): void {
        const n = s.ang + (side * Math.PI) / 2;
        for (let i = 0; i < guns; i++) {
            const off = guns === 1 ? 0 : (i / (guns - 1) - 0.5) * len * 0.6;
            const x = s.x + Math.cos(s.ang) * off + Math.cos(n) * 8, y = s.y + Math.sin(s.ang) * off + Math.sin(n) * 8;
            const spread = (Math.random() - 0.5) * 0.08;
            balls.push({ x, y, vx: Math.cos(n + spread) * 9 + Math.cos(s.ang) * s.v * 0.3, vy: Math.sin(n + spread) * 9 + Math.sin(s.ang) * s.v * 0.3, life: 33, mine, dmg });
            fx.push({ x: x + Math.cos(n) * 4, y: y + Math.sin(n) * 4, t: 0, kind: "smoke" });
        }
    }

    function playerFire(side: 1 | -1): void {
        if (!running || docked || pause.paused) return;
        const s = g.ship;
        if (side === 1 ? s.reloadR > 0 : s.reloadL > 0) return;
        fire(s, side, cls().guns, cls().len, g.heavy ? 18 : 12, true);
        const r = Math.round(100 * reloadMul);
        if (side === 1) s.reloadR = r;
        else s.reloadL = r;
        playPop();
    }

    function waterSpot(minD: number, maxD: number): { x: number; y: number } | null {
        for (let k = 0; k < 60; k++) {
            const a = Math.random() * Math.PI * 2, d = minD + Math.random() * (maxD - minD);
            const x = g.ship.x + Math.cos(a) * d, y = g.ship.y + Math.sin(a) * d;
            if (x < 80 || y < 80 || x > WW - 80 || y > WH - 80) continue;
            let ok = true;
            for (let j = 0; j < 8 && ok; j++) if (isLand(x + Math.cos(j) * 50, y + Math.sin(j) * 50)) ok = false;
            if (ok && !isLand(x, y)) return { x, y };
        }
        return null;
    }

    function spawnEnemy(kind?: EKind): void {
        const k: EKind = kind ?? (() => {
            const r = Math.random();
            const navy = Math.min(0.4, g.infamy * 0.035);
            return r < navy ? "navy" : r < navy + 0.3 ? "pirate" : "merchant";
        })();
        const p = waterSpot(kind === "boss" ? 600 : 520, 1000);
        if (!p) return;
        const d = ENEMY[k];
        enemies.push({ id: nextId++, kind: k, x: p.x, y: p.y, ang: Math.random() * Math.PI * 2, v: 0, hp: d.hp, maxHp: d.hp, sail: 2, reloadL: 60, reloadR: 60, sink: 0, wp: null, aggro: k !== "merchant" });
    }

    function steerToward(e: Enemy, target: number, rate: number): void {
        // Avoid land ahead
        const look = 70;
        for (const off of [0, 0.5, -0.5]) {
            if (isLand(e.x + Math.cos(e.ang + off) * look, e.y + Math.sin(e.ang + off) * look)) {
                const lft = isLand(e.x + Math.cos(e.ang - 0.9) * look, e.y + Math.sin(e.ang - 0.9) * look);
                target = e.ang + (lft ? 1.4 : -1.4);
                break;
            }
        }
        const d = angDiff(e.ang, target);
        e.ang += Math.max(-rate, Math.min(rate, d));
    }

    function stepEnemy(e: Enemy): void {
        const d = ENEMY[e.kind];
        if (e.sink > 0) { e.sink++; e.v *= 0.95; return; }
        const p = g.ship;
        const dx = p.x - e.x, dy = p.y - e.y, dist = Math.hypot(dx, dy);
        const toP = Math.atan2(dy, dx);
        let target = e.ang;
        if (e.kind === "merchant" && !e.aggro) {
            if (dist < 330) target = toP + Math.PI; // flee
            else {
                if (!e.wp || Math.hypot(e.wp.x - e.x, e.wp.y - e.y) < 60) { const port = g.ports[Math.floor(Math.random() * g.ports.length)]; e.wp = port ? { x: port.x, y: port.y } : null; }
                if (e.wp) target = Math.atan2(e.wp.y - e.y, e.wp.x - e.x);
            }
        } else if (dist < 700) {
            // Close in, then turn side-on for a broadside
            target = dist > 230 ? toP : toP + (angDiff(toP, e.ang) > 0 ? Math.PI / 2 : -Math.PI / 2);
        } else if (!e.wp || Math.hypot(e.wp.x - e.x, e.wp.y - e.y) < 60) {
            const s = waterSpot(100, 600);
            e.wp = s;
        } else target = Math.atan2(e.wp.y - e.y, e.wp.x - e.x);
        steerToward(e, target, e.kind === "boss" ? 0.018 : 0.028);
        const want = d.speed * (0.55 + 0.45 * windEff(e.ang)) * (e.kind === "merchant" && dist > 330 ? 0.7 : 1);
        e.v += (want - e.v) * 0.02;
        const nx = e.x + Math.cos(e.ang) * e.v, ny = e.y + Math.sin(e.ang) * e.v;
        if (!isLand(nx, ny)) { e.x = nx; e.y = ny; } else { e.v = 0; e.ang += 0.08; }
        // Fire when the player is off one side and in range
        if (e.reloadL > 0) e.reloadL--;
        if (e.reloadR > 0) e.reloadR--;
        if ((e.aggro || e.kind !== "merchant") && dist < 270 && !docked) {
            const rel = angDiff(e.ang, toP);
            if (Math.abs(rel - Math.PI / 2) < 0.3 && e.reloadR === 0) { fire(e, 1, d.guns, d.len, d.dmg, false); e.reloadR = d.reload; }
            if (Math.abs(rel + Math.PI / 2) < 0.3 && e.reloadL === 0) { fire(e, -1, d.guns, d.len, d.dmg, false); e.reloadL = d.reload; }
        }
    }

    function sinkEnemy(e: Enemy): void {
        e.sink = 1;
        const d = ENEMY[e.kind];
        g.infamy += d.infamy;
        g.sunk++;
        const good = e.kind === "boss" ? null : GOODS[Math.floor(Math.random() * (e.kind === "merchant" ? 4 : 3))];
        if (e.kind !== "boss") loot.push({ x: e.x, y: e.y, gold: Math.round(d.gold[0] + Math.random() * (d.gold[1] - d.gold[0])), good, n: e.kind === "merchant" ? 8 + Math.floor(Math.random() * 10) : 4, t: 0 });
        fx.push({ x: e.x, y: e.y, t: 0, kind: "boom" });
        playSuccess();
        if (e.kind === "boss") { note("The Dread Galleon is sinking!", "#fde047"); g.gold += 2000; winAt = frame + 150; markComplete(); return; }
        note(`${e.kind === "merchant" ? "Merchant" : e.kind === "pirate" ? "Rival pirate" : "Navy ship"} sunk · infamy ${g.infamy}`, "#fde68a");
        if (g.infamy >= BOSS_AT && !g.bossSpawned) {
            g.bossSpawned = true;
            spawnEnemy("boss");
            note("The Dread Galleon has come for you!", "#f87171");
            playFail();
        }
    }

    function note(text: string, color: string): void {
        notes.unshift({ text, color, t: 0 });
        notes = notes.slice(0, 4);
    }

    function step(): void {
        frame++;
        const s = g.ship;
        // Wind drifts
        if (frame % 60 === 0) g.windA += (Math.random() - 0.5) * 0.12;
        // Player
        const turn = (keys.left ? -1 : 0) + (keys.right ? 1 : 0) + stickX;
        const maxV = cls().speed * speedMul;
        s.ang += Math.max(-1, Math.min(1, turn)) * cls().turn * Math.min(1, 0.4 + s.v / maxV);
        const want = maxV * (s.sail / 2) * windEff(s.ang);
        s.v += (want - s.v) * 0.015;
        const nx = s.x + Math.cos(s.ang) * s.v, ny = s.y + Math.sin(s.ang) * s.v;
        const bow = { x: nx + Math.cos(s.ang) * cls().len * 0.45, y: ny + Math.sin(s.ang) * cls().len * 0.45 };
        if (isLand(bow.x, bow.y)) {
            // A real collision hurts; nudging the shore just stops you
            if (s.v > 1.6 && bumpCd === 0) { s.hp -= Math.round(s.v * 3); bumpCd = 60; note("Ran aground!", "#fca5a5"); }
            s.v = -0.6;
            s.x -= Math.cos(s.ang) * 1.5;
            s.y -= Math.sin(s.ang) * 1.5;
        } else { s.x = nx; s.y = ny; }
        if (bumpCd > 0) bumpCd--;
        if (s.reloadL > 0) s.reloadL--;
        if (s.reloadR > 0) s.reloadR--;
        if (frame % 6 === 0 && s.v > 0.8) fx.push({ x: s.x - Math.cos(s.ang) * cls().len * 0.5, y: s.y - Math.sin(s.ang) * cls().len * 0.5, t: 0, kind: "wake" });
        // Enemies
        const want2 = 6 + Math.min(4, Math.floor(g.infamy / 3));
        if (enemies.filter((e) => e.kind !== "boss").length < want2 && frame % 90 === 0) spawnEnemy();
        for (const e of enemies) {
            stepEnemy(e);
            if (frame % 8 === 0 && e.v > 0.8 && !e.sink) fx.push({ x: e.x - Math.cos(e.ang) * ENEMY[e.kind].len * 0.5, y: e.y - Math.sin(e.ang) * ENEMY[e.kind].len * 0.5, t: 0, kind: "wake" });
        }
        enemies = enemies.filter((e) => e.sink < 120 && (e.kind === "boss" || Math.hypot(e.x - s.x, e.y - s.y) < 1600));
        // Cannonballs
        for (const b of balls) {
            b.x += b.vx;
            b.y += b.vy;
            b.life--;
            if (b.mine) {
                for (const e of enemies) {
                    if (e.sink || Math.hypot(e.x - b.x, e.y - b.y) > ENEMY[e.kind].len * 0.5 + 3) continue;
                    e.hp -= b.dmg;
                    e.aggro = true;
                    b.life = 0;
                    fx.push({ x: b.x, y: b.y, t: 0, kind: "boom" });
                    if (e.hp <= 0) sinkEnemy(e);
                    break;
                }
            } else if (Math.hypot(s.x - b.x, s.y - b.y) < cls().len * 0.45) {
                s.hp -= b.dmg;
                b.life = 0;
                fx.push({ x: b.x, y: b.y, t: 0, kind: "boom" });
            }
            if (b.life === 0 && !isLand(b.x, b.y)) fx.push({ x: b.x, y: b.y, t: 0, kind: "splash" });
        }
        balls = balls.filter((b) => b.life > 0);
        // Loot
        for (const l of loot) {
            l.t++;
            if (Math.hypot(l.x - s.x, l.y - s.y) < cls().len * 0.6 + 10) {
                g.gold += l.gold;
                let got = 0;
                if (l.good) { got = Math.min(l.n, cls().cargo - cargoUsed()); g.cargo[l.good] += got; }
                note(`+${l.gold} gold${got ? `, ${got} ${GOOD_INFO[l.good!].name.toLowerCase()}` : ""}`, "#fde047");
                playSuccess();
                l.t = 99999;
            }
        }
        loot = loot.filter((l) => l.t < 3600);
        for (const f of fx) f.t++;
        fx = fx.filter((f) => f.t < (f.kind === "wake" ? 90 : 30));
        for (const n of notes) n.t++;
        notes = notes.filter((n) => n.t < 300);
        // Near a port?
        const near = nearPort();
        dockBtn.classList.toggle("hidden", !near);
        if (winAt && frame >= winAt) return endGame(true);
        if (s.hp <= 0) return endGame(false);
        if (frame % 300 === 0) saveGame(GAME_ID, g);
    }

    const nearPort = (): Port | null => g.ports.find((p) => Math.hypot(p.x - g.ship.x, p.y - g.ship.y) < 80) ?? null;

    // --- Ports ------------------------------------------------------------------------------

    const sellPrice = (p: Port, gd: Good): number => Math.round(p.price[gd] * 0.88);

    function dock(): void {
        const p = nearPort();
        if (!p || !running || docked) return;
        docked = p;
        g.ship.v = 0;
        balls = [];
        // Prices drift a little between visits
        for (const q of g.ports) for (const gd of GOODS) q.price[gd] = Math.max(4, Math.round(q.price[gd] * (0.94 + Math.random() * 0.12)));
        renderPort();
        saveGame(GAME_ID, g);
    }

    function renderPort(): void {
        const p = docked;
        if (!p) return;
        const s = g.ship;
        const room = cls().cargo - cargoUsed();
        const repair = Math.ceil((maxHp() - s.hp) * 2);
        const next = CLASSES[g.cls + 1];
        portEl.innerHTML = `
            <h3>⚓ ${p.name}</h3>
            <p class="ct-sub">Gold ${g.gold} · Hold ${cargoUsed()}/${cls().cargo} · Hull ${Math.ceil(s.hp)}/${maxHp()}</p>
            <table class="ct-market"><tr><th>Good</th><th>Buy</th><th>Sell</th><th>Hold</th><th></th></tr>
            ${GOODS.map((gd) => {
                const cheapest = Math.min(...g.ports.map((q) => q.price[gd])), dearest = Math.max(...g.ports.map((q) => q.price[gd]));
                const tag = p.price[gd] <= cheapest * 1.05 ? `<span class="ct-good">cheap</span>` : p.price[gd] >= dearest * 0.95 ? `<span class="ct-bad">dear</span>` : "";
                return `<tr><td><i style="background:${GOOD_INFO[gd].color}"></i>${GOOD_INFO[gd].name} ${tag}</td><td>${p.price[gd]}</td><td>${sellPrice(p, gd)}</td><td>${g.cargo[gd]}</td>
                <td><button data-buy="${gd}" ${g.gold < p.price[gd] || room <= 0 ? "disabled" : ""}>Buy 5</button><button data-sell="${gd}" ${g.cargo[gd] ? "" : "disabled"}>Sell all</button></td></tr>`;
            }).join("")}</table>
            <div class="ct-row">
                <button data-act="repair" ${repair === 0 || g.gold < 1 ? "disabled" : ""}>🔨 Repair${repair ? ` · ${Math.min(repair, g.gold)}` : ""}</button>
                ${next ? `<button data-act="ship" ${g.gold < next.cost ? "disabled" : ""}>⛵ ${next.name} · ${next.cost} <small>(${next.guns} guns, ${next.cargo} hold)</small></button>` : `<button disabled>Finest ship afloat</button>`}
                <button data-act="heavy" ${g.heavy || g.gold < 1200 ? "disabled" : ""}>${g.heavy ? "Heavy shot ✓" : "💣 Heavy shot · 1200"}</button>
            </div>
            <div class="ct-row"><button data-act="leave" class="btn-danger">Set sail</button></div>`;
        portEl.classList.remove("hidden");
    }

    portEl.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
        const p = docked;
        if (!b || b.disabled || !p) return;
        if (b.dataset.buy) {
            const gd = b.dataset.buy as Good;
            const n = Math.min(5, cls().cargo - cargoUsed(), Math.floor(g.gold / p.price[gd]));
            g.cargo[gd] += n;
            g.gold -= n * p.price[gd];
            p.price[gd] = Math.round(p.price[gd] * (1 + n * 0.01)); // buying raises the price
        } else if (b.dataset.sell) {
            const gd = b.dataset.sell as Good;
            const n = g.cargo[gd];
            g.gold += n * sellPrice(p, gd);
            g.cargo[gd] = 0;
            p.price[gd] = Math.max(4, Math.round(p.price[gd] * (1 - n * 0.008)));
            playSuccess();
        } else if (b.dataset.act === "repair") {
            const cost = Math.min(Math.ceil((maxHp() - g.ship.hp) * 2), g.gold);
            g.gold -= cost;
            g.ship.hp = Math.min(maxHp(), g.ship.hp + cost / 2);
        } else if (b.dataset.act === "ship") {
            const next = CLASSES[g.cls + 1];
            if (!next || g.gold < next.cost) return;
            g.gold -= next.cost;
            g.cls++;
            g.ship.hp = maxHp();
            playSuccess();
        } else if (b.dataset.act === "heavy") {
            g.gold -= 1200;
            g.heavy = true;
        } else if (b.dataset.act === "leave") {
            docked = null;
            portEl.classList.add("hidden");
            // Push off from the pier
            const a = Math.atan2(p.y - p.iy, p.x - p.ix);
            g.ship.ang = a;
            g.ship.x = p.x + Math.cos(a) * 20;
            g.ship.y = p.y + Math.sin(a) * 20;
            lastTime = 0;
            return;
        }
        renderPort();
    });

    // --- Flow ------------------------------------------------------------------------------------

    function applyResearch(): void {
        const p = loadProgress(GAME_ID);
        hpMul = 1 + levelOf(p, "oak") * 0.1;
        reloadMul = 1 - levelOf(p, "gunners") * 0.1;
        speedMul = 1 + levelOf(p, "navigator") * 0.05;
    }

    function showMenu(message: string, sub: string, label: string): void {
        running = false;
        docked = null;
        portEl.classList.add("hidden");
        dockBtn.classList.add("hidden");
        popupMessageEl.textContent = message;
        const best = levelOf(loadProgress(GAME_ID), "bestInfamy");
        popupSubEl.textContent = sub || (best ? `Most infamous: ${best} infamy` : `Reach ${BOSS_AT} infamy to draw out the Dread Galleon.`);
        actionBtn.textContent = label;
        continueBtn.classList.toggle("hidden", !loadGame<State>(GAME_ID));
        showWalletIn(walletLineEl, GAME_ID);
        popupEl.classList.remove("hidden");
    }

    function begin(): void {
        shop.close();
        enemies = [];
        balls = [];
        loot = [];
        fx = [];
        notes = [];
        docked = null;
        frame = 0;
        winAt = 0;
        popupEl.classList.add("hidden");
        running = true;
        lastTime = 0;
        accumulator = 0;
        for (let i = 0; i < 5; i++) spawnEnemy();
        if (g.bossSpawned) spawnEnemy("boss");
    }

    function newGame(): void {
        applyResearch();
        g = blankState(Math.floor(Math.random() * 2147483000) + 1);
        g.gold = 200 + levelOf(loadProgress(GAME_ID), "charter") * 150;
        generate(g.seed, true);
        const home = g.ports[0];
        const a = Math.atan2(home.y - home.iy, home.x - home.ix);
        g.ship = { x: home.x + Math.cos(a) * 30, y: home.y + Math.sin(a) * 30, ang: a, v: 0, hp: 0, sail: 1, reloadL: 0, reloadR: 0 };
        g.ship.hp = maxHp();
        g.windA = Math.random() * Math.PI * 2;
        clearGame(GAME_ID);
        begin();
        note(`You set sail from ${home.name}. Trade, plunder, grow infamous.`, "#fde68a");
    }

    function continueGame(): void {
        const s = loadGame<State>(GAME_ID);
        if (!s) return;
        applyResearch();
        g = s;
        generate(g.seed, false);
        begin();
    }

    function endGame(won: boolean): void {
        running = false;
        clearGame(GAME_ID);
        const p = loadProgress(GAME_ID);
        if (g.infamy > levelOf(p, "bestInfamy")) { p.levels.bestInfamy = g.infamy; saveProgress(GAME_ID, p); }
        const coins = g.infamy * 2 + Math.floor(g.gold / 200) + (won ? 50 : 0);
        addCoins(GAME_ID, coins);
        if (won) playSuccess();
        else playFail();
        showMenu(won ? `The Dread Galleon is sunk — you rule the tides!` : `Your ship went down with ${g.gold} gold aboard.`, `Infamy ${g.infamy} · ${g.sunk} ships sunk · +${coins} coins`, "Set sail again");
    }

    function loop(time: number): void {
        rafId = requestAnimationFrame(loop);
        if (pause.paused || !running || docked) { lastTime = 0; render(); return; }
        if (lastTime === 0) lastTime = time;
        accumulator += Math.min(time - lastTime, 100);
        lastTime = time;
        while (accumulator >= STEP_MS && running && !docked) {
            step();
            accumulator -= STEP_MS;
        }
        render();
    }

    // --- Input ------------------------------------------------------------------------------------

    const onKeyDown = (e: KeyboardEvent): void => {
        if (!running || docked) return;
        const k = e.code;
        if (k === "KeyA" || k === "ArrowLeft") keys.left = true;
        else if (k === "KeyD" || k === "ArrowRight") keys.right = true;
        else if (k === "KeyW" || k === "ArrowUp") { g.ship.sail = Math.min(2, g.ship.sail + 1); e.preventDefault(); }
        else if (k === "KeyS" || k === "ArrowDown") { g.ship.sail = Math.max(0, g.ship.sail - 1); e.preventDefault(); }
        else if (k === "KeyQ") playerFire(-1);
        else if (k === "KeyE") playerFire(1);
        else if (k === "Space") { e.preventDefault(); playerFire(-1); playerFire(1); }
        else if (k === "KeyF") dock();
    };
    const onKeyUp = (e: KeyboardEvent): void => {
        if (e.code === "KeyA" || e.code === "ArrowLeft") keys.left = false;
        if (e.code === "KeyD" || e.code === "ArrowRight") keys.right = false;
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    const onBlur = (): void => { keys.left = keys.right = false; };
    window.addEventListener("blur", onBlur);
    // Click/tap on the water: fire the broadside facing that way
    canvas.addEventListener("pointerdown", (e) => {
        if (!running || docked || pause.paused || e.pointerType === "touch") return;
        const rect = canvas.getBoundingClientRect();
        const cam = camera();
        const x = ((e.clientX - rect.left) / rect.width) * W + cam.x, y = ((e.clientY - rect.top) / rect.height) * H + cam.y;
        const rel = angDiff(g.ship.ang, Math.atan2(y - g.ship.y, x - g.ship.x));
        playerFire(rel > 0 ? 1 : -1);
    });
    dockBtn.addEventListener("click", dock);
    const pad = createTouchPad(shadow, wrap, {
        left: { stick: { axes: "xy", onMove: (x, y) => {
            stickX = Math.abs(x) > 0.25 ? x : 0;
            if (y < -0.6) g.ship.sail = 2;
            else if (y > 0.6) g.ship.sail = 0;
        } } },
        right: { buttons: [
            { label: "💥▶", aria: "Fire starboard broadside", onDown: () => playerFire(1), size: "main" },
            { label: "◀💥", aria: "Fire port broadside", onDown: () => playerFire(-1), size: "main" },
            { label: "⛵", aria: "Raise or lower sails", onDown: () => { g.ship.sail = g.ship.sail === 2 ? 1 : 2; }, size: "small" },
        ] },
    });
    actionBtn.addEventListener("click", newGame);
    continueBtn.addEventListener("click", continueGame);
    $<HTMLButtonElement>(shadow, "#shopBtn").addEventListener("click", () => shop.open());

    // --- Rendering -----------------------------------------------------------------------------------

    function camera(): { x: number; y: number } {
        return { x: Math.max(0, Math.min(WW - W, g.ship.x - W / 2)), y: Math.max(0, Math.min(WH - H, g.ship.y - H / 2)) };
    }

    function drawShip(x: number, y: number, ang: number, len: number, sailLevel: number, sailColor: string, flag: string, sink = 0, hpFrac = 1): void {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(ang);
        if (sink) {
            ctx.globalAlpha = Math.max(0, 1 - sink / 120);
            ctx.scale(1 - sink / 300, 1 - sink / 300);
            ctx.rotate(sink * 0.004);
        }
        const L = len, B = len * 0.34;
        // Hull
        ctx.fillStyle = "rgba(0, 10, 30, 0.3)";
        ctx.beginPath();
        ctx.ellipse(3, 4, L * 0.54, B * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(255, 255, 255, 0.25)"; // water foaming along the hull
        ctx.beginPath(); ctx.ellipse(0, 0, L * 0.57, B * 0.66, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#4a2c14";
        ctx.beginPath();
        ctx.moveTo(L * 0.55, 0);
        ctx.quadraticCurveTo(L * 0.25, -B * 0.62, -L * 0.45, -B * 0.5);
        ctx.lineTo(-L * 0.5, B * 0.5);
        ctx.quadraticCurveTo(L * 0.25, B * 0.62, L * 0.55, 0);
        ctx.fill();
        ctx.fillStyle = texture(ctx, "wood", { tint: "#e0a860", scale: 0.3 });
        ctx.beginPath();
        ctx.moveTo(L * 0.45, 0);
        ctx.quadraticCurveTo(L * 0.2, -B * 0.45, -L * 0.4, -B * 0.36);
        ctx.lineTo(-L * 0.42, B * 0.36);
        ctx.quadraticCurveTo(L * 0.2, B * 0.45, L * 0.45, 0);
        ctx.fill();
        const deck = ctx.createLinearGradient(0, -B * 0.4, 0, B * 0.4);
        deck.addColorStop(0, "rgba(255, 230, 180, 0.25)"); deck.addColorStop(1, "rgba(40, 20, 0, 0.35)");
        ctx.fillStyle = deck; ctx.fill();
        // Deck planks running fore and aft
        ctx.strokeStyle = "rgba(70, 40, 15, 0.45)";
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        for (const f of [-0.24, -0.08, 0.08, 0.24]) { ctx.moveTo(-L * 0.38, B * f); ctx.lineTo(L * 0.36, B * f * 0.7); }
        ctx.stroke();
        // Gunports along each side
        ctx.fillStyle = "#1a0e06";
        for (let gx = -L * 0.3; gx < L * 0.3; gx += Math.max(5, L / 8)) { ctx.fillRect(gx, -B * 0.5, 2.5, 1.6); ctx.fillRect(gx, B * 0.5 - 1.6, 2.5, 1.6); }
        // Masts and sails
        const masts = len > 45 ? 3 : len > 34 ? 2 : 1;
        for (let m = 0; m < masts; m++) {
            const mx = masts === 1 ? 0 : (m / (masts - 1) - 0.5) * L * 0.5;
            const w = B * (0.45 + sailLevel * 0.27);
            if (sailLevel > 0) {
                const sg = ctx.createLinearGradient(mx - 6, 0, mx + 5 + sailLevel * 2, 0);
                sg.addColorStop(0, shadeColor(sailColor, -30)); sg.addColorStop(0.6, sailColor); sg.addColorStop(1, shadeColor(sailColor, 12));
                ctx.fillStyle = "rgba(0, 10, 30, 0.2)";
                ctx.beginPath(); ctx.moveTo(mx, -w + 4); ctx.quadraticCurveTo(mx + 8 + sailLevel * 2, 4, mx, w + 4); ctx.lineTo(mx - 3, w + 4); ctx.lineTo(mx - 3, -w + 4); ctx.closePath(); ctx.fill();
                ctx.fillStyle = sg;
                ctx.beginPath();
                ctx.moveTo(mx - 3, -w);
                ctx.quadraticCurveTo(mx + 5 + sailLevel * 2, 0, mx - 3, w);
                ctx.lineTo(mx - 6, w);
                ctx.lineTo(mx - 6, -w);
                ctx.closePath();
                ctx.fill();
                ctx.strokeStyle = "rgba(0,0,0,0.25)";
                ctx.stroke();
            } else {
                ctx.fillStyle = sailColor;
                ctx.fillRect(mx - 3, -B * 0.45, 3, B * 0.9);
            }
            ctx.fillStyle = "#3f2a14";
            ctx.beginPath();
            ctx.arc(mx, 0, 2.5, 0, Math.PI * 2);
            ctx.fill();
        }
        // Flag at the stern
        ctx.fillStyle = flag;
        ctx.fillRect(-L * 0.5 - 7, -3, 7, 6);
        ctx.restore();
        if (hpFrac < 1 && !sink) {
            ctx.fillStyle = "rgba(10, 8, 23, 0.7)";
            ctx.fillRect(x - 16, y - len * 0.5 - 10, 32, 4);
            ctx.fillStyle = hpFrac > 0.5 ? "#4ade80" : hpFrac > 0.25 ? "#facc15" : "#ef4444";
            ctx.fillRect(x - 16, y - len * 0.5 - 10, 32 * Math.max(0, hpFrac), 4);
        }
    }

    function render(): void {
        const cam = camera();
        ctx.drawImage(world, cam.x, cam.y, W, H, 0, 0, W, H);
        // Moving wave glints
        ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let i = 0; i < 70; i++) {
            const wx = ((i * 373 + frame * 0.4) % (W + 100)) - 50, wy = (i * 211) % H;
            const px = wx - (cam.x % 400) * 0.2, py = wy;
            if (isLand(px + cam.x, py + cam.y)) continue;
            ctx.moveTo(px, py);
            ctx.quadraticCurveTo(px + 6, py - 3, px + 12, py);
        }
        ctx.stroke();
        ctx.save();
        ctx.translate(-cam.x, -cam.y);
        for (const f of fx) if (f.kind === "wake") {
            ctx.fillStyle = `rgba(255, 255, 255, ${0.3 * (1 - f.t / 90)})`;
            ctx.beginPath();
            ctx.arc(f.x, f.y, 3 + f.t * 0.12, 0, Math.PI * 2);
            ctx.fill();
        }
        // Port markers
        for (const p of g.ports) {
            ctx.strokeStyle = "rgba(253, 224, 71, 0.5)";
            ctx.setLineDash([5, 6]);
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 34, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.font = canvasFont(12, 800);
            ctx.textAlign = "center";
            ctx.lineWidth = 3;
            ctx.strokeStyle = "rgba(10, 8, 23, 0.7)";
            ctx.strokeText(p.name, p.ix, p.iy - 24);
            ctx.fillStyle = "#fde68a";
            ctx.fillText(p.name, p.ix, p.iy - 24);
            ctx.textAlign = "left";
        }
        for (const l of loot) {
            const bob = Math.sin(frame * 0.08 + l.x) * 2;
            ctx.fillStyle = l.gold >= 2000 ? "#facc15" : "#92400e";
            ctx.beginPath();
            ctx.roundRect(l.x - 7, l.y - 6 + bob, 14, 12, 3);
            ctx.fill();
            ctx.strokeStyle = "#fde047";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(l.x - 7, l.y - 1 + bob);
            ctx.lineTo(l.x + 7, l.y - 1 + bob);
            ctx.stroke();
        }
        for (const e of enemies) {
            const d = ENEMY[e.kind];
            drawShip(e.x, e.y, e.ang, d.len, 2, d.sail, d.flag, e.sink, e.hp / e.maxHp);
            if (e.kind === "boss" && !e.sink) {
                ctx.font = canvasFont(11, 800);
                ctx.textAlign = "center";
                ctx.fillStyle = "#fca5a5";
                ctx.fillText("Dread Galleon", e.x, e.y - d.len * 0.5 - 16);
                ctx.textAlign = "left";
            }
        }
        if (g.ports.length) drawShip(g.ship.x, g.ship.y, g.ship.ang, cls().len, g.ship.sail, "#f5f5f4", "#111827");
        for (const b of balls) {
            ctx.fillStyle = "#111827";
            ctx.beginPath();
            ctx.arc(b.x, b.y, 2.6, 0, Math.PI * 2);
            ctx.fill();
        }
        for (const f of fx) {
            const k = f.t / 30;
            if (f.kind === "smoke") { ctx.fillStyle = `rgba(226, 232, 240, ${0.7 * (1 - k)})`; ctx.beginPath(); ctx.arc(f.x, f.y, 4 + k * 10, 0, Math.PI * 2); ctx.fill(); }
            else if (f.kind === "splash") { ctx.strokeStyle = `rgba(255, 255, 255, ${0.8 * (1 - k)})`; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(f.x, f.y, 2 + k * 9, 0, Math.PI * 2); ctx.stroke(); }
            else if (f.kind === "boom") { ctx.fillStyle = `rgba(251, 146, 60, ${0.85 * (1 - k)})`; ctx.beginPath(); ctx.arc(f.x, f.y, 4 + k * 14, 0, Math.PI * 2); ctx.fill(); }
        }
        ctx.restore();
        if (!g.ports.length) return;
        drawHud(cam);
    }

    function drawHud(cam: { x: number; y: number }): void {
        const s = g.ship;
        ctx.fillStyle = "rgba(10, 8, 23, 0.72)";
        ctx.beginPath();
        ctx.roundRect(8, 8, 300, 50, 8);
        ctx.fill();
        ctx.font = canvasFont(13, 800);
        ctx.fillStyle = "#fde047";
        ctx.fillText(`💰 ${g.gold}`, 18, 27);
        ctx.fillStyle = "#fca5a5";
        ctx.fillText(`☠ ${g.infamy}/${BOSS_AT}`, 100, 27);
        ctx.fillStyle = "#e2e8f0";
        ctx.fillText(`📦 ${cargoUsed()}/${cls().cargo}`, 180, 27);
        ctx.font = canvasFont(10, 700);
        ctx.fillStyle = "#cbd5e1";
        ctx.fillText(cls().name, 248, 27);
        // Hull bar and reloads
        const fr = Math.max(0, Math.min(1, s.hp / maxHp()));
        ctx.fillStyle = "rgba(255,255,255,0.15)";
        ctx.fillRect(18, 36, 150, 8);
        ctx.fillStyle = fr > 0.5 ? "#4ade80" : fr > 0.25 ? "#facc15" : "#ef4444";
        ctx.fillRect(18, 36, 150 * fr, 8);
        const rl = Math.round(100 * reloadMul);
        ctx.fillStyle = s.reloadL ? "#64748b" : "#fb923c";
        ctx.fillRect(178, 36, 55 * (1 - s.reloadL / rl), 8);
        ctx.fillStyle = s.reloadR ? "#64748b" : "#fb923c";
        ctx.fillRect(243, 36, 55 * (1 - s.reloadR / rl), 8);
        ctx.font = canvasFont(9, 800);
        ctx.fillStyle = "#ffffff";
        ctx.fillText("PORT", 186, 52);
        ctx.fillText("STARBOARD", 243, 52);
        ctx.fillText("HULL", 18, 52);
        // Wind compass + sail level
        const wx = 340, wy = 34;
        ctx.fillStyle = "rgba(10, 8, 23, 0.72)";
        ctx.beginPath();
        ctx.arc(wx, wy, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#7dd3fc";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(wx - Math.cos(g.windA) * 14, wy - Math.sin(g.windA) * 14);
        ctx.lineTo(wx + Math.cos(g.windA) * 14, wy + Math.sin(g.windA) * 14);
        ctx.stroke();
        ctx.fillStyle = "#7dd3fc";
        ctx.beginPath();
        ctx.moveTo(wx + Math.cos(g.windA) * 18, wy + Math.sin(g.windA) * 18);
        ctx.lineTo(wx + Math.cos(g.windA + 2.5) * 9, wy + Math.sin(g.windA + 2.5) * 9);
        ctx.lineTo(wx + Math.cos(g.windA - 2.5) * 9, wy + Math.sin(g.windA - 2.5) * 9);
        ctx.fill();
        ctx.font = canvasFont(9, 800);
        ctx.fillStyle = "#e0f2fe";
        ctx.textAlign = "center";
        ctx.fillText("WIND", wx, wy + 36);
        ctx.fillText(["SAILS DOWN", "HALF SAIL", "FULL SAIL"][s.sail], wx, wy + 47);
        ctx.fillStyle = windEff(s.ang) > 0.7 ? "#86efac" : windEff(s.ang) > 0.4 ? "#fde047" : "#fca5a5";
        ctx.fillText(`${Math.round(windEff(s.ang) * 100)}% wind`, wx, wy + 58);
        ctx.textAlign = "left";
        // Minimap
        const mw = 150, mh = 100, mx = W - mw - 52, my = 8;
        ctx.globalAlpha = 0.85;
        ctx.drawImage(world, 0, 0, WW, WH, mx, my, mw, mh);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = "rgba(255,255,255,0.6)";
        ctx.lineWidth = 1;
        ctx.strokeRect(mx, my, mw, mh);
        ctx.strokeStyle = "rgba(253, 224, 71, 0.8)";
        ctx.strokeRect(mx + (cam.x / WW) * mw, my + (cam.y / WH) * mh, (W / WW) * mw, (H / WH) * mh);
        for (const p of g.ports) { ctx.fillStyle = "#facc15"; ctx.fillRect(mx + (p.x / WW) * mw - 2, my + (p.y / WH) * mh - 2, 4, 4); }
        for (const e of enemies) {
            if (e.sink) continue;
            ctx.fillStyle = ENEMY[e.kind].flag;
            ctx.beginPath();
            ctx.arc(mx + (e.x / WW) * mw, my + (e.y / WH) * mh, e.kind === "boss" ? 3.5 : 2, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(mx + (s.x / WW) * mw, my + (s.y / WH) * mh, 2.5, 0, Math.PI * 2);
        ctx.fill();
        // Notes
        notes.forEach((n, i) => {
            ctx.globalAlpha = Math.min(1, (300 - n.t) / 40);
            ctx.font = canvasFont(13, 800);
            ctx.textAlign = "center";
            ctx.lineWidth = 3;
            ctx.strokeStyle = "rgba(10, 8, 23, 0.8)";
            ctx.strokeText(n.text, W / 2, H - 80 - i * 20);
            ctx.fillStyle = n.color;
            ctx.fillText(n.text, W / 2, H - 80 - i * 20);
            ctx.textAlign = "left";
            ctx.globalAlpha = 1;
        });
        if (nearPort() && !docked) {
            ctx.font = canvasFont(14, 800);
            ctx.textAlign = "center";
            ctx.fillStyle = "#fde68a";
            ctx.fillText(`Press F (or ⚓) to dock at ${nearPort()!.name}`, W / 2, H - 40);
            ctx.textAlign = "left";
        }
    }

    if (new URLSearchParams(location.search).has("demo")) {
        (window as unknown as { __ct: unknown }).__ct = {
            state: () => ({ gold: g.gold, infamy: g.infamy, hp: g.ship.hp, cls: g.cls, x: g.ship.x, y: g.ship.y, ang: g.ship.ang, v: g.ship.v, running, docked: !!docked, enemies: enemies.map((e) => ({ kind: e.kind, x: e.x, y: e.y, hp: e.hp, sink: e.sink, ang: e.ang, v: e.v })), ports: g.ports.map((p) => ({ name: p.name, x: p.x, y: p.y })), wind: g.windA, boss: g.bossSpawned }),
            fire: playerFire,
            steer: (a: number) => { g.ship.ang = a; },
            teleport: (x: number, y: number) => { g.ship.x = x; g.ship.y = y; },
            pose: (x: number, y: number, ang: number, v: number) => Object.assign(g.ship, { x, y, ang, v }),
            set: (patch: Partial<State>) => Object.assign(g, patch),
            spawn: (k: EKind) => spawnEnemy(k),
            nearShip: (k: EKind, d: number) => { spawnEnemy(k); const e = enemies[enemies.length - 1]; if (e) { e.x = g.ship.x + d; e.y = g.ship.y; e.ang = Math.PI / 2; } },
            dock,
            hp: (n: number) => { g.ship.hp = n; },
        };
    }

    generate(11, false); // menu backdrop
    showMenu("The sea is yours to take.", "", "Set sail");
    rafId = requestAnimationFrame(loop);

    return () => {
        if (running) saveGame(GAME_ID, g);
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
