import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { shadeColor, texture } from "../../shared/realism";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";
import { createUpgradeShop, showWalletIn, loadProgress, saveProgress, levelOf, addCoins, type UpgradeDef } from "../../shared/upgrades";
import { markComplete } from "../../src/completion";

// Tower defense. Enemies march along the road from left to right; build and
// upgrade towers on the grass to stop them. Five towers (arrow, cannon,
// frost, tesla, sniper), each upgradable twice; flyers ignore the road and
// can't be hit by cannons; brutes have armour; splitters burst into runners;
// a boss arrives every 10 waves. Survive 25 waves to win the map. A meteor
// strike recharges between uses. Coins earned buy permanent research.

const W = 800;
const H = 480;
const TILE = 40;
const COLS = W / TILE; // 20
const ROWS = H / TILE; // 12
const STEP_MS = 1000 / 60;
const WIN_WAVE = 25;
const GAME_ID = "bastion-line";

const RESEARCH: UpgradeDef[] = [
    { id: "treasury", name: "Treasury", maxLevel: 6, baseCost: 20, growth: 1.5, describe: (l) => `Start with ${200 + l * 25} gold` },
    { id: "fortify", name: "Fortify", maxLevel: 5, baseCost: 25, growth: 1.5, describe: (l) => `${20 + l * 3} lives` },
    { id: "steel", name: "Sharp Steel", maxLevel: 8, baseCost: 30, growth: 1.45, describe: (l) => `Tower damage +${l * 8}%` },
    { id: "meteor", name: "Meteor Mastery", maxLevel: 5, baseCost: 30, growth: 1.5, describe: (l) => `Meteor damage +${l * 25}%, recharges ${l * 8}% faster` },
];

interface MapDef { name: string; path: [number, number][]; unlockAt: number }
const MAPS: MapDef[] = [
    { name: "Meadow Bend", path: [[-1, 2], [6, 2], [6, 8], [13, 8], [13, 3], [20, 3]], unlockAt: 0 },
    { name: "Twin Hills", path: [[-1, 9], [4, 9], [4, 2], [10, 2], [10, 9], [16, 9], [16, 5], [20, 5]], unlockAt: 15 },
    { name: "Serpent Pass", path: [[-1, 1], [17, 1], [17, 4], [2, 4], [2, 7], [17, 7], [17, 10], [20, 10]], unlockAt: 15 },
];

type TowerKind = "arrow" | "cannon" | "frost" | "tesla" | "sniper";
interface TowerDef { name: string; icon: string; cost: number; range: number[]; rate: number[]; dmg: number[]; air: boolean; splash?: number; slow?: number; chain?: number[]; color: string; desc: string }
const TOWERS: Record<TowerKind, TowerDef> = {
    arrow: { name: "Arrow", icon: "🏹", cost: 60, range: [120, 135, 150], rate: [28, 22, 16], dmg: [10, 17, 28], air: true, color: "#a16207", desc: "Fast shots, hits flyers" },
    cannon: { name: "Cannon", icon: "💣", cost: 90, range: [110, 120, 130], rate: [66, 58, 50], dmg: [30, 50, 80], air: false, splash: 45, color: "#475569", desc: "Splash damage, ground only" },
    frost: { name: "Frost", icon: "❄", cost: 80, range: [100, 110, 120], rate: [45, 40, 35], dmg: [5, 9, 14], air: true, splash: 30, slow: 0.5, color: "#0891b2", desc: "Slows everything it hits" },
    tesla: { name: "Tesla", icon: "⚡", cost: 140, range: [110, 120, 130], rate: [55, 50, 45], dmg: [24, 38, 58], air: true, chain: [3, 4, 5], color: "#7c3aed", desc: "Lightning chains between enemies" },
    sniper: { name: "Sniper", icon: "🎯", cost: 160, range: [260, 290, 320], rate: [90, 80, 70], dmg: [75, 125, 200], air: true, color: "#be123c", desc: "Huge range, big hits" },
};
const TKINDS: TowerKind[] = ["arrow", "cannon", "frost", "tesla", "sniper"];
const upgradeCost = (k: TowerKind, level: number): number => Math.round(TOWERS[k].cost * (level === 0 ? 0.8 : 1.4));

type EnemyKind = "runner" | "grunt" | "brute" | "flyer" | "splitter" | "boss";
const ENEMIES: Record<EnemyKind, { hp: number; speed: number; armor: number; reward: number; air?: boolean; size: number; color: string }> = {
    runner: { hp: 22, speed: 1.9, armor: 0, reward: 4, size: 9, color: "#facc15" },
    grunt: { hp: 45, speed: 1.1, armor: 0, reward: 6, size: 11, color: "#ef4444" },
    brute: { hp: 120, speed: 0.75, armor: 4, reward: 12, size: 14, color: "#78716c" },
    flyer: { hp: 35, speed: 1.3, armor: 0, reward: 8, air: true, size: 11, color: "#a78bfa" },
    splitter: { hp: 70, speed: 1.0, armor: 0, reward: 8, size: 12, color: "#22c55e" },
    boss: { hp: 900, speed: 0.55, armor: 6, reward: 120, size: 22, color: "#7f1d1d" },
};

interface Tower { kind: TowerKind; c: number; r: number; level: number; cd: number; aim: number; spent: number; flash: number }
interface Enemy { kind: EnemyKind; x: number; y: number; hp: number; maxHp: number; seg: number; slowT: number; dist: number; id: number }
interface Shot { kind: TowerKind; x: number; y: number; target: Enemy; dmg: number; speed: number; splash?: number; slow?: number }
interface Fx { kind: "boom" | "bolt" | "frost" | "meteor" | "text"; x: number; y: number; t: number; max: number; pts?: { x: number; y: number }[]; text?: string; color?: string; r?: number }

/** Spawn list for wave n: [kind, count, frames between]. */
export function waveGroups(n: number): [EnemyKind, number, number][] {
    const g: [EnemyKind, number, number][] = [];
    g.push(["grunt", 6 + Math.floor(n * 0.8), 40]);
    if (n >= 3) g.push(["runner", 4 + n, 22]);
    if (n >= 5) g.push(["brute", 1 + Math.floor((n - 3) / 2), 70]);
    if (n >= 6 && n % 3 === 0) g.push(["flyer", 4 + Math.floor(n / 2), 35]);
    if (n >= 8) g.push(["splitter", 2 + Math.floor((n - 6) / 2), 55]);
    if (n % 10 === 0) g.push(["boss", Math.floor(n / 10), 200]);
    return g;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Tower Defense</h1>
    <p id="hint">Pick a tower (hover for details), then click the grass to build · click a tower to upgrade or sell · survive ${WIN_WAVE} waves</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="td-bar">
            <span class="td-towers" id="towerBar"></span>
            <button id="meteorBtn" class="td-meteor">☄ Meteor</button>
            <button id="waveBtn" class="btn-danger">▶ Next wave</button>
            <button id="speedBtn">1×</button>
        </div>
        <div class="td-panel hidden" id="towerPanel"></div>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Hold the line.</p>
                <p id="popupSub" class="high-score"></p>
                <p id="walletLine" class="wallet-line"></p>
                <div class="map-row" id="mapRow"></div>
                <div class="popup-buttons">
                    <button id="actionBtn" class="btn-danger">Start</button>
                    <button id="shopBtn">🔬 Research</button>
                </div>
            </div>
        </div>
    </div>
</div>
`;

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
    const mapRowEl = $<HTMLDivElement>(shadow, "#mapRow");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const towerBar = $<HTMLSpanElement>(shadow, "#towerBar");
    const meteorBtn = $<HTMLButtonElement>(shadow, "#meteorBtn");
    const waveBtn = $<HTMLButtonElement>(shadow, "#waveBtn");
    const speedBtn = $<HTMLButtonElement>(shadow, "#speedBtn");
    const panelEl = $<HTMLDivElement>(shadow, "#towerPanel");
    const shop = createUpgradeShop(shadow, wrap, { game: GAME_ID, title: "Research", upgrades: RESEARCH, onBuy: () => showWalletIn(walletLineEl, GAME_ID) });

    let mapIndex = 0;
    let pathPts: { x: number; y: number }[] = [];
    let pathCells = new Set<number>();
    let decor: { c: number; r: number; kind: number }[] = [];
    const bg = document.createElement("canvas");
    bg.width = W;
    bg.height = H;
    const bgCtx = bg.getContext("2d")!;

    let towers: Tower[] = [];
    let enemies: Enemy[] = [];
    let shots: Shot[] = [];
    let fx: Fx[] = [];
    let gold = 200;
    let lives = 20;
    let wave = 0;
    let spawnQueue: { kind: EnemyKind; at: number }[] = [];
    let waveActive = false;
    let frame = 0;
    let running = false;
    let speed = 1;
    let placing: TowerKind | null = null;
    let selected: Tower | null = null;
    let hover: { c: number; r: number } | null = null;
    let meteorCd = 0;
    let aimingMeteor = false;
    let nextId = 1;
    let dmgMul = 1, meteorMul = 1, meteorCdMax = 1800;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;

    const best = (i: number): number => levelOf(loadProgress(GAME_ID), `best:${i}`);
    const unlocked = (i: number): boolean => i === 0 || best(i - 1) >= MAPS[i].unlockAt;

    // --- Map ---------------------------------------------------------------------

    function buildMap(i: number): void {
        mapIndex = i;
        const m = MAPS[i];
        pathPts = m.path.map(([c, r]) => ({ x: c * TILE + TILE / 2, y: r * TILE + TILE / 2 }));
        pathCells = new Set();
        for (let k = 0; k < m.path.length - 1; k++) {
            const [c0, r0] = m.path[k], [c1, r1] = m.path[k + 1];
            const steps = Math.max(Math.abs(c1 - c0), Math.abs(r1 - r0));
            for (let s = 0; s <= steps; s++) {
                const c = c0 + Math.sign(c1 - c0) * s, r = r0 + Math.sign(r1 - r0) * s;
                if (c >= 0 && c < COLS) pathCells.add(r * COLS + c);
            }
        }
        // Decorations (not buildable) sprinkled on the grass
        decor = [];
        let seed = (i + 1) * 9301;
        const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
        for (let k = 0; k < 14; k++) {
            const c = Math.floor(rnd() * COLS), r = Math.floor(rnd() * ROWS);
            if (pathCells.has(r * COLS + c) || decor.some((d) => d.c === c && d.r === r)) continue;
            decor.push({ c, r, kind: rnd() < 0.6 ? 0 : 1 });
        }
        paintBackground(rnd);
    }

    function paintBackground(rnd: () => number): void {
        const g = bgCtx;
        // Meadow: real grass with broad patches of lighter and darker growth
        g.fillStyle = texture(g, "grass", { tint: "#e0f8c8", scale: 0.8 });
        g.fillRect(0, 0, W, H);
        for (let k = 0; k < 10; k++) {
            const px = rnd() * W, py = rnd() * H, pr = 60 + rnd() * 120;
            const pg = g.createRadialGradient(px, py, 0, px, py, pr);
            pg.addColorStop(0, k % 2 ? "rgba(255, 255, 200, 0.12)" : "rgba(20, 60, 20, 0.14)");
            pg.addColorStop(1, "rgba(0,0,0,0)");
            g.fillStyle = pg;
            g.fillRect(px - pr, py - pr, pr * 2, pr * 2);
        }
        for (let k = 0; k < COLS * ROWS * 2; k++) { // tufts
            const tx = rnd() * W, ty = rnd() * H;
            g.strokeStyle = rnd() < 0.5 ? "rgba(30, 80, 30, 0.35)" : "rgba(190, 230, 140, 0.3)";
            g.lineWidth = 1;
            g.beginPath(); g.moveTo(tx, ty + 3); g.lineTo(tx - 1.5, ty - 2); g.moveTo(tx + 1.5, ty + 3); g.lineTo(tx + 2.5, ty - 1.5); g.stroke();
        }
        // Road: trampled verge, packed dirt, then two wheel ruts
        g.lineCap = "round";
        g.lineJoin = "round";
        const trace = (): void => { g.beginPath(); pathPts.forEach((p, k) => (k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); };
        const road = (w: number, style: string | CanvasPattern, alpha = 1): void => {
            g.save(); g.globalAlpha = alpha; g.strokeStyle = style; g.lineWidth = w; trace(); g.stroke(); g.restore();
        };
        road(TILE + 14, "rgba(60, 50, 20, 0.18)");
        road(TILE + 8, texture(g, "dirt", { tint: "#b89870", scale: 0.6 }), 0.6);
        road(TILE + 2, "rgba(70, 45, 20, 0.5)");
        road(TILE - 2, texture(g, "dirt", { tint: "#f0d0a0", scale: 0.6 }));
        road(TILE - 10, texture(g, "sand", { tint: "#f8e0b8", scale: 0.5 }), 0.45);
        g.save();
        g.setLineDash([]);
        for (const off of [-7, 7]) { // ruts follow the road, offset sideways
            g.strokeStyle = "rgba(80, 50, 20, 0.28)";
            g.lineWidth = 3;
            g.beginPath();
            pathPts.forEach((p, k) => {
                const a = pathPts[Math.max(0, k - 1)], b = pathPts[Math.min(pathPts.length - 1, k + 1)];
                const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
                const x = p.x + nx * off, y = p.y + ny * off;
                k ? g.lineTo(x, y) : g.moveTo(x, y);
            });
            g.stroke();
        }
        g.restore();
        for (let k = 0; k < pathPts.length * 6; k++) { // pebbles on the road
            const p = pathPts[Math.floor(rnd() * pathPts.length)], q = pathPts[Math.min(pathPts.length - 1, pathPts.indexOf(p) + 1)], f = rnd();
            const x = p.x + (q.x - p.x) * f + (rnd() - 0.5) * (TILE - 12), y = p.y + (q.y - p.y) * f + (rnd() - 0.5) * (TILE - 12);
            g.fillStyle = "rgba(60, 40, 20, 0.35)"; g.beginPath(); g.arc(x + 0.7, y + 0.7, 1.4, 0, Math.PI * 2); g.fill();
            g.fillStyle = "#c8b498"; g.beginPath(); g.arc(x, y, 1.3, 0, Math.PI * 2); g.fill();
        }
        for (const d of decor) {
            const x = d.c * TILE + TILE / 2, y = d.r * TILE + TILE / 2;
            if (d.kind === 0) {
                const sg = g.createRadialGradient(x + 5, y + 9, 1, x + 5, y + 9, 16);
                sg.addColorStop(0, "rgba(0,0,0,0.35)"); sg.addColorStop(1, "rgba(0,0,0,0)");
                g.fillStyle = sg;
                g.beginPath(); g.ellipse(x + 5, y + 9, 16, 8, 0, 0, Math.PI * 2); g.fill();
                for (const [dx, dy, r] of [[0, 0, 10], [-6, -4, 7], [6, -4, 7], [0, -8, 7], [-3, 3, 7]] as const) {
                    const cg = g.createRadialGradient(x + dx - r * 0.4, y - 2 + dy - r * 0.45, r * 0.1, x + dx, y - 2 + dy, r);
                    cg.addColorStop(0, "#6fcf6a"); cg.addColorStop(0.55, "#2f8a3e"); cg.addColorStop(1, "#14501f");
                    g.fillStyle = cg;
                    g.beginPath(); g.arc(x + dx, y - 2 + dy, r, 0, Math.PI * 2); g.fill();
                }
            } else {
                g.fillStyle = "rgba(0,0,0,0.3)";
                g.beginPath(); g.ellipse(x + 3, y + 8, 13, 6, 0, 0, Math.PI * 2); g.fill();
                g.fillStyle = "#9a9ca4";
                g.beginPath(); g.moveTo(x - 12, y + 7); g.lineTo(x - 10, y - 2); g.lineTo(x - 2, y - 7); g.lineTo(x + 8, y - 5); g.lineTo(x + 12, y + 3); g.lineTo(x + 8, y + 9); g.lineTo(x - 6, y + 10); g.closePath(); g.fill();
                g.save(); g.clip();
                g.globalAlpha = 0.5; g.fillStyle = texture(g, "rock", { scale: 0.4 }); g.fillRect(x - 14, y - 10, 28, 22); g.globalAlpha = 1;
                const rg = g.createLinearGradient(x - 12, y - 7, x + 12, y + 10);
                rg.addColorStop(0, "rgba(255,255,255,0.4)"); rg.addColorStop(0.5, "rgba(0,0,0,0)"); rg.addColorStop(1, "rgba(0,0,0,0.4)");
                g.fillStyle = rg; g.fillRect(x - 14, y - 10, 28, 22);
                g.restore();
            }
        }
        // Gate at the exit: stone gatehouse
        const end = pathPts[pathPts.length - 1];
        g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(W - 18, end.y - 26, 4, 60);
        g.fillStyle = texture(g, "rock", { tint: "#c8c0b8", scale: 0.4 });
        g.fillRect(W - 14, end.y - 30, 14, 60);
        g.fillStyle = "rgba(0,0,0,0.3)"; for (let yy = end.y - 30; yy < end.y + 30; yy += 7) g.fillRect(W - 14, yy, 14, 1);
        g.fillStyle = "#e0d8cc";
        g.fillRect(W - 12, end.y - 28, 10, 8);
        g.fillRect(W - 12, end.y + 20, 10, 8);
    }

    const buildable = (c: number, r: number): boolean => c >= 0 && r >= 0 && c < COLS && r < ROWS && !pathCells.has(r * COLS + c) && !decor.some((d) => d.c === c && d.r === r) && !towers.some((t) => t.c === c && t.r === r);

    // --- Flow ------------------------------------------------------------------------

    function renderMaps(): void {
        mapRowEl.innerHTML = MAPS.map((m, i) => {
            const open = unlocked(i);
            const b = best(i);
            return `<button class="map-btn${i === mapIndex ? " active" : ""}" data-map="${i}" ${open ? "" : "disabled"}>${m.name}<small>${open ? (b ? `best wave ${b}${b >= WIN_WAVE ? " ★" : ""}` : "new") : `🔒 reach wave ${m.unlockAt} on ${MAPS[i - 1].name}`}</small></button>`;
        }).join("");
    }

    function showMenu(message: string, sub: string, label: string): void {
        running = false;
        popupMessageEl.textContent = message;
        popupSubEl.textContent = sub;
        actionBtn.textContent = label;
        showWalletIn(walletLineEl, GAME_ID);
        renderMaps();
        popupEl.classList.remove("hidden");
        panelEl.classList.add("hidden");
    }

    function newGame(): void {
        shop.close();
        const p = loadProgress(GAME_ID);
        gold = 200 + levelOf(p, "treasury") * 25;
        lives = 20 + levelOf(p, "fortify") * 3;
        dmgMul = 1 + levelOf(p, "steel") * 0.08;
        meteorMul = 1 + levelOf(p, "meteor") * 0.25;
        meteorCdMax = Math.round(1800 * (1 - levelOf(p, "meteor") * 0.08));
        buildMap(mapIndex);
        towers = [];
        enemies = [];
        shots = [];
        fx = [];
        wave = 0;
        spawnQueue = [];
        waveActive = false;
        frame = 0;
        meteorCd = 0;
        placing = null;
        selected = null;
        popupEl.classList.add("hidden");
        running = true;
        lastTime = 0;
        accumulator = 0;
        updateBar();
    }

    function startWave(): void {
        if (!running) return;
        // Calling a wave early pays a bonus.
        if (waveActive) gold += 10 + wave;
        wave++;
        let t = frame + 20;
        for (const [kind, count, gap] of waveGroups(wave)) {
            for (let i = 0; i < count; i++) { spawnQueue.push({ kind, at: t }); t += gap; }
            t += 60;
        }
        spawnQueue.sort((a, b) => a.at - b.at);
        waveActive = true;
        fx.push({ kind: "text", x: W / 2, y: 70, t: 0, max: 90, text: wave % 10 === 0 ? `Wave ${wave} — BOSS!` : `Wave ${wave}`, color: wave % 10 === 0 ? "#f87171" : "#fde68a" });
        playPop();
        updateBar();
    }

    function endGame(won: boolean): void {
        const p = loadProgress(GAME_ID);
        const reached = won ? WIN_WAVE : Math.max(0, wave - 1);
        if (reached > levelOf(p, `best:${mapIndex}`)) {
            p.levels[`best:${mapIndex}`] = reached;
            saveProgress(GAME_ID, p);
        }
        // Every map held: the campaign is done.
        if (won && MAPS.every((_, i) => levelOf(loadProgress(GAME_ID), `best:${i}`) >= WIN_WAVE)) markComplete();
        const coins = reached * 2 + (won ? 30 : 0);
        addCoins(GAME_ID, coins);
        if (won) playSuccess();
        else playFail();
        showMenu(won ? `Victory! ${MAPS[mapIndex].name} held for ${WIN_WAVE} waves.` : `The line broke on wave ${wave}.`, `+${coins} coins for research`, "Play Again");
    }

    // --- Simulation -------------------------------------------------------------------

    function spawn(kind: EnemyKind, at?: { x: number; y: number; seg: number; dist: number }): void {
        const d = ENEMIES[kind];
        const hp = Math.round(d.hp * Math.pow(1 + wave * 0.13, 1.75));
        const start = at ?? { x: pathPts[0].x, y: pathPts[0].y, seg: 0, dist: 0 };
        enemies.push({ kind, x: start.x, y: start.y, hp, maxHp: hp, seg: start.seg, slowT: 0, dist: start.dist, id: nextId++ });
    }

    function moveEnemy(e: Enemy): boolean {
        const d = ENEMIES[e.kind];
        let sp = d.speed * (e.slowT > 0 ? 0.5 : 1);
        if (e.slowT > 0) e.slowT--;
        e.dist += sp;
        if (d.air) {
            // Flyers go straight for the exit.
            const end = pathPts[pathPts.length - 1];
            const dx = end.x - e.x, dy = end.y - e.y, len = Math.hypot(dx, dy);
            if (len < sp) return true;
            e.x += (dx / len) * sp;
            e.y += (dy / len) * sp;
            return false;
        }
        while (sp > 0) {
            const tgt = pathPts[e.seg + 1];
            if (!tgt) return true;
            const dx = tgt.x - e.x, dy = tgt.y - e.y, len = Math.hypot(dx, dy);
            if (len <= sp) { e.x = tgt.x; e.y = tgt.y; e.seg++; sp -= len; }
            else { e.x += (dx / len) * sp; e.y += (dy / len) * sp; sp = 0; }
        }
        return false;
    }

    function damage(e: Enemy, amount: number): void {
        if (e.hp <= 0) return;
        const real = Math.max(1, amount * dmgMul - ENEMIES[e.kind].armor);
        e.hp -= real;
        if (e.hp <= 0) {
            gold += ENEMIES[e.kind].reward;
            fx.push({ kind: "boom", x: e.x, y: e.y, t: 0, max: 18, color: ENEMIES[e.kind].color, r: ENEMIES[e.kind].size });
            if (e.kind === "splitter") for (let i = 0; i < 2; i++) spawn("runner", { x: e.x + (i ? 6 : -6), y: e.y, seg: e.seg, dist: e.dist });
            if (e.kind === "boss") playSuccess();
        }
    }

    function towerTarget(t: Tower): Enemy | null {
        const def = TOWERS[t.kind];
        const tx = t.c * TILE + TILE / 2, ty = t.r * TILE + TILE / 2;
        let best2: Enemy | null = null;
        for (const e of enemies) {
            if (e.hp <= 0) continue;
            if (ENEMIES[e.kind].air && !def.air) continue;
            if (Math.hypot(e.x - tx, e.y - ty) > def.range[t.level]) continue;
            // Furthest along the road first (or the toughest, for the sniper).
            if (!best2 || (t.kind === "sniper" ? e.hp > best2.hp : e.dist > best2.dist)) best2 = e;
        }
        return best2;
    }

    function step(): void {
        frame++;
        if (meteorCd > 0) meteorCd--;
        while (spawnQueue.length && spawnQueue[0].at <= frame) spawn(spawnQueue.shift()!.kind);
        for (const e of enemies) {
            if (e.hp <= 0) continue;
            if (moveEnemy(e)) {
                e.hp = 0;
                lives -= e.kind === "boss" ? 10 : 1;
                fx.push({ kind: "text", x: W - 40, y: e.y, t: 0, max: 50, text: e.kind === "boss" ? "−10" : "−1", color: "#f87171" });
                playFail();
            }
        }
        enemies = enemies.filter((e) => e.hp > 0);
        // Towers
        for (const t of towers) {
            if (t.flash > 0) t.flash--;
            if (t.cd > 0) { t.cd--; continue; }
            const target = towerTarget(t);
            if (!target) continue;
            const def = TOWERS[t.kind];
            const tx = t.c * TILE + TILE / 2, ty = t.r * TILE + TILE / 2;
            t.aim = Math.atan2(target.y - ty, target.x - tx);
            t.cd = def.rate[t.level];
            t.flash = 6;
            const dmg = def.dmg[t.level];
            if (t.kind === "tesla") {
                // Instant chain lightning
                const hit: Enemy[] = [target];
                let last = target;
                for (let k = 1; k < def.chain![t.level]; k++) {
                    const next = enemies.filter((e) => e.hp > 0 && !hit.includes(e) && Math.hypot(e.x - last.x, e.y - last.y) < 80).sort((a, b) => Math.hypot(a.x - last.x, a.y - last.y) - Math.hypot(b.x - last.x, b.y - last.y))[0];
                    if (!next) break;
                    hit.push(next);
                    last = next;
                }
                fx.push({ kind: "bolt", x: tx, y: ty, t: 0, max: 10, pts: [{ x: tx, y: ty - 14 }, ...hit.map((e) => ({ x: e.x, y: e.y }))] });
                hit.forEach((e, i) => damage(e, dmg * (i === 0 ? 1 : 0.75)));
            } else {
                shots.push({ kind: t.kind, x: tx, y: ty, target, dmg, speed: t.kind === "sniper" ? 16 : t.kind === "cannon" ? 6 : 9, splash: def.splash, slow: def.slow });
            }
        }
        // Projectiles
        for (const s of shots) {
            const dx = s.target.x - s.x, dy = s.target.y - s.y, len = Math.hypot(dx, dy);
            if (len <= s.speed || s.target.hp <= 0) {
                const hx = s.target.x, hy = s.target.y;
                if (s.splash) {
                    for (const e of enemies) {
                        if (s.kind === "cannon" && ENEMIES[e.kind].air) continue;
                        if (Math.hypot(e.x - hx, e.y - hy) <= s.splash) {
                            damage(e, s.dmg);
                            if (s.slow) e.slowT = 90;
                        }
                    }
                    fx.push({ kind: s.kind === "frost" ? "frost" : "boom", x: hx, y: hy, t: 0, max: 16, r: s.splash, color: s.kind === "frost" ? "#a5f3fc" : "#fb923c" });
                } else damage(s.target, s.dmg);
                s.speed = -1;
                continue;
            }
            s.x += (dx / len) * s.speed;
            s.y += (dy / len) * s.speed;
        }
        shots = shots.filter((s) => s.speed > 0);
        enemies = enemies.filter((e) => e.hp > 0);
        for (const f of fx) f.t++;
        fx = fx.filter((f) => f.t < f.max);
        // Wave over?
        if (waveActive && !spawnQueue.length && !enemies.length) {
            waveActive = false;
            gold += 25 + wave * 3;
            fx.push({ kind: "text", x: W / 2, y: 70, t: 0, max: 80, text: `Wave cleared · +${25 + wave * 3} gold`, color: "#4ade80" });
            if (wave >= WIN_WAVE) return endGame(true);
        }
        if (lives <= 0) return endGame(false);
        if (frame % 10 === 0) updateBar();
    }

    function meteor(x: number, y: number): void {
        meteorCd = meteorCdMax;
        aimingMeteor = false;
        fx.push({ kind: "meteor", x, y, t: 0, max: 30, r: 70 });
        // Damage lands when the rock does (a short delay looks nicer, but keep it simple: now).
        for (const e of enemies) if (Math.hypot(e.x - x, e.y - y) <= 70) damage(e, 120 * meteorMul);
        playSuccess();
        updateBar();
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

    // --- UI ------------------------------------------------------------------------------

    function updateBar(): void {
        for (const k of TKINDS) {
            const b = towerBar.querySelector<HTMLButtonElement>(`[data-tower="${k}"]`);
            if (!b) continue;
            b.disabled = gold < TOWERS[k].cost;
            b.classList.toggle("active", placing === k);
        }
        meteorBtn.disabled = meteorCd > 0;
        meteorBtn.textContent = meteorCd > 0 ? `☄ ${Math.ceil(meteorCd / 60)}s` : "☄ Meteor";
        meteorBtn.classList.toggle("active", aimingMeteor);
        waveBtn.textContent = waveActive ? `⏩ Wave ${wave + 1} early` : `▶ Wave ${wave + 1}`;
        if (selected) renderPanel();
    }

    towerBar.innerHTML = TKINDS.map((k) => `<button data-tower="${k}" title="${TOWERS[k].name} (${TOWERS[k].cost} gold): ${TOWERS[k].desc}">${TOWERS[k].icon} ${TOWERS[k].cost}</button>`).join("");
    towerBar.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-tower]");
        if (!b || b.disabled) return;
        const k = b.dataset.tower as TowerKind;
        placing = placing === k ? null : k;
        selected = null;
        aimingMeteor = false;
        panelEl.classList.add("hidden");
        updateBar();
    });

    function renderPanel(): void {
        const t = selected;
        if (!t) { panelEl.classList.add("hidden"); return; }
        const def = TOWERS[t.kind];
        const maxed = t.level >= 2;
        const up = maxed ? 0 : upgradeCost(t.kind, t.level);
        const sell = Math.round(t.spent * 0.7);
        const nl = Math.min(2, t.level + 1);
        panelEl.innerHTML = `<b>${def.icon} ${def.name} · level ${t.level + 1}</b>
            <small>Damage ${def.dmg[t.level]}${maxed ? "" : ` → ${def.dmg[nl]}`} · Range ${def.range[t.level]}${maxed ? "" : ` → ${def.range[nl]}`}${def.chain ? ` · Chains ${def.chain[t.level]}` : ""}</small>
            <div class="row">${maxed ? `<button disabled>Max level</button>` : `<button data-act="up" ${gold < up ? "disabled" : ""}>Upgrade · ${up}</button>`}<button data-act="sell" class="btn-danger">Sell · ${sell}</button></div>`;
        panelEl.classList.remove("hidden");
    }
    panelEl.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-act]");
        if (!b || b.disabled || !selected) return;
        if (b.dataset.act === "up") {
            const cost = upgradeCost(selected.kind, selected.level);
            if (gold < cost || selected.level >= 2) return;
            gold -= cost;
            selected.spent += cost;
            selected.level++;
            playSuccess();
        } else {
            gold += Math.round(selected.spent * 0.7);
            towers = towers.filter((t) => t !== selected);
            selected = null;
            playPop();
        }
        updateBar();
        renderPanel();
    });

    function toCell(e: PointerEvent): { x: number; y: number; c: number; r: number } {
        const rect = canvas.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * W, y = ((e.clientY - rect.top) / rect.height) * H;
        return { x, y, c: Math.floor(x / TILE), r: Math.floor(y / TILE) };
    }
    canvas.addEventListener("pointermove", (e) => { const p = toCell(e); hover = { c: p.c, r: p.r }; });
    canvas.addEventListener("pointerleave", () => { hover = null; });
    canvas.addEventListener("pointerdown", (e) => {
        if (!running || pause.paused || e.button !== 0) return;
        const p = toCell(e);
        if (aimingMeteor) { meteor(p.x, p.y); return; }
        if (placing) {
            const def = TOWERS[placing];
            if (!buildable(p.c, p.r)) return;
            if (gold < def.cost) { placing = null; updateBar(); return; }
            gold -= def.cost;
            towers.push({ kind: placing, c: p.c, r: p.r, level: 0, cd: 0, aim: 0, spent: def.cost, flash: 0 });
            playPop();
            if (gold < def.cost) placing = null; // keep placing while you can afford more
            updateBar();
            return;
        }
        selected = towers.find((t) => t.c === p.c && t.r === p.r) ?? null;
        renderPanel();
    });
    meteorBtn.addEventListener("click", () => { if (meteorCd === 0) { aimingMeteor = !aimingMeteor; placing = null; updateBar(); } });
    waveBtn.addEventListener("click", startWave);
    speedBtn.addEventListener("click", () => { speed = speed === 1 ? 2 : 1; speedBtn.textContent = `${speed}×`; });
    mapRowEl.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-map]");
        if (!b || b.disabled) return;
        mapIndex = Number(b.dataset.map);
        buildMap(mapIndex);
        renderMaps();
        render();
    });
    const onKey = (e: KeyboardEvent): void => {
        const n = Number(e.key);
        if (running && n >= 1 && n <= 5) { const k = TKINDS[n - 1]; if (gold >= TOWERS[k].cost) { placing = k; selected = null; updateBar(); } }
        if (running && e.code === "Space") { e.preventDefault(); startWave(); }
    };
    document.addEventListener("keydown", onKey);
    // Esc cancels building/aiming/selection first; only with nothing to cancel
    // does it reach the pause screen (whose listener runs on document capture).
    const cancelAction = (): boolean => {
        if (!placing && !aimingMeteor && !selected) return false;
        placing = null;
        aimingMeteor = false;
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
    actionBtn.addEventListener("click", newGame);
    $<HTMLButtonElement>(shadow, "#shopBtn").addEventListener("click", () => shop.open());

    // --- Rendering ------------------------------------------------------------------------

    function drawTower(t: Tower): void {
        const def = TOWERS[t.kind];
        const x = t.c * TILE + TILE / 2, y = t.r * TILE + TILE / 2;
        // Stone base, bigger with level
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        ctx.beginPath();
        ctx.ellipse(x + 2, y + 13, 15, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        // Dressed-stone keep: shaded side wall, textured top with battlements
        ctx.fillStyle = "#57534e";
        ctx.beginPath();
        ctx.roundRect(x - 15, y - 9, 30, 24, 4);
        ctx.fill();
        ctx.fillStyle = texture(ctx, "rock", { tint: "#9a948c", scale: 0.35 });
        ctx.fill();
        ctx.fillStyle = "rgba(0,0,0,0.3)";
        for (const yy of [y + 2, y + 8]) ctx.fillRect(x - 15, yy, 30, 0.8);
        ctx.fillStyle = texture(ctx, "rock", { tint: "#e0d8cc", scale: 0.35 });
        ctx.beginPath();
        ctx.roundRect(x - 13, y - 11, 26, 20, 3);
        ctx.fill();
        const tl = ctx.createLinearGradient(x - 13, y - 11, x + 13, y + 9);
        tl.addColorStop(0, "rgba(255,255,255,0.3)"); tl.addColorStop(1, "rgba(0,0,0,0.25)");
        ctx.fillStyle = tl; ctx.fill();
        ctx.fillStyle = "#c8c0b4";
        for (const [bx, by] of [[-13, -11], [-3, -11], [7, -11], [-13, 3], [7, 3]] as const) {
            ctx.fillRect(x + bx, y + by - 2, 6, 4);
            ctx.fillStyle = "rgba(0,0,0,0.3)"; ctx.fillRect(x + bx, y + by + 2, 6, 1); ctx.fillStyle = "#c8c0b4";
        }
        // Level pips
        for (let i = 0; i <= t.level; i++) {
            ctx.fillStyle = "#fde047";
            ctx.beginPath();
            ctx.arc(x - 8 + i * 8, y + 11, 2.2, 0, Math.PI * 2);
            ctx.fill();
        }
        // Turret
        ctx.save();
        ctx.translate(x, y - 3);
        ctx.rotate(t.aim);
        {
            const mg = ctx.createLinearGradient(0, -8, 0, 8);
            mg.addColorStop(0, shadeColor(def.color, 40)); mg.addColorStop(0.5, def.color); mg.addColorStop(1, shadeColor(def.color, -45));
            ctx.fillStyle = mg;
            ctx.shadowColor = "rgba(0,0,0,0.4)"; ctx.shadowBlur = 4; ctx.shadowOffsetX = 2; ctx.shadowOffsetY = 3;
        }
        if (t.kind === "tesla") {
            ctx.restore();
            ctx.fillStyle = def.color;
            ctx.fillRect(x - 3, y - 22, 6, 16);
            ctx.fillStyle = t.flash ? "#f5f3ff" : "#c4b5fd";
            ctx.beginPath();
            ctx.arc(x, y - 24, 6, 0, Math.PI * 2);
            ctx.fill();
            return;
        }
        if (t.kind === "frost") {
            ctx.beginPath();
            for (let k = 0; k < 6; k++) {
                const a = (k * Math.PI) / 3;
                ctx.lineTo(Math.cos(a) * 9, Math.sin(a) * 9);
                ctx.lineTo(Math.cos(a + Math.PI / 6) * 4, Math.sin(a + Math.PI / 6) * 4);
            }
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#e0f2fe";
            ctx.beginPath();
            ctx.arc(0, 0, 3, 0, Math.PI * 2);
            ctx.fill();
        } else if (t.kind === "cannon") {
            ctx.fillRect(0, -4, 16, 8);
            ctx.beginPath();
            ctx.arc(0, 0, 8, 0, Math.PI * 2);
            ctx.fill();
        } else if (t.kind === "sniper") {
            ctx.fillRect(0, -2, 20, 4);
            ctx.beginPath();
            ctx.arc(0, 0, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#fecdd3";
            ctx.fillRect(6, -4, 4, 2);
        } else {
            // Crossbow
            ctx.fillRect(-2, -2, 14, 4);
            ctx.strokeStyle = def.color;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(8, 0, 8, -Math.PI / 2, Math.PI / 2);
            ctx.stroke();
        }
        ctx.restore();
        ctx.shadowColor = "transparent";
    }

    function drawEnemy(e: Enemy): void {
        const d = ENEMIES[e.kind];
        const s = d.size;
        const bob = Math.sin(frame * 0.3 + e.id) * (d.air ? 3 : 1);
        if (!d.air) {
            ctx.fillStyle = "rgba(0,0,0,0.25)";
            ctx.beginPath();
            ctx.ellipse(e.x, e.y + s * 0.7, s * 0.9, s * 0.35, 0, 0, Math.PI * 2);
            ctx.fill();
        } else {
            ctx.fillStyle = "rgba(0,0,0,0.15)";
            ctx.beginPath();
            ctx.ellipse(e.x, e.y + 18, s * 0.7, s * 0.25, 0, 0, Math.PI * 2);
            ctx.fill();
        }
        const y = e.y + bob - (d.air ? 6 : 0);
        if (d.air) {
            // Wings
            ctx.fillStyle = "#ddd6fe";
            const flap = Math.sin(frame * 0.5 + e.id) * 4;
            ctx.beginPath();
            ctx.ellipse(e.x - s, y - flap * 0.5, s * 0.8, 4, -0.4, 0, Math.PI * 2);
            ctx.ellipse(e.x + s, y - flap * 0.5, s * 0.8, 4, 0.4, 0, Math.PI * 2);
            ctx.fill();
        }
        const g = ctx.createRadialGradient(e.x - s * 0.3, y - s * 0.3, 1, e.x, y, s);
        g.addColorStop(0, "#ffffff");
        g.addColorStop(0.25, d.color);
        g.addColorStop(1, "#1f1f1f");
        ctx.fillStyle = e.slowT > 0 ? "#67e8f9" : g;
        ctx.beginPath();
        if (e.kind === "brute" || e.kind === "boss") ctx.roundRect(e.x - s, y - s, s * 2, s * 2, s * 0.4);
        else ctx.arc(e.x, y, s, 0, Math.PI * 2);
        ctx.fill();
        if (e.kind === "boss") {
            ctx.fillStyle = "#facc15";
            ctx.beginPath();
            ctx.moveTo(e.x - 10, y - s);
            ctx.lineTo(e.x - 6, y - s - 9);
            ctx.lineTo(e.x, y - s - 3);
            ctx.lineTo(e.x + 6, y - s - 9);
            ctx.lineTo(e.x + 10, y - s);
            ctx.fill();
        }
        // Eyes
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(e.x + s * 0.3, y - s * 0.2, s * 0.22, 0, Math.PI * 2);
        ctx.arc(e.x - s * 0.15, y - s * 0.2, s * 0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#111827";
        ctx.beginPath();
        ctx.arc(e.x + s * 0.38, y - s * 0.2, s * 0.1, 0, Math.PI * 2);
        ctx.arc(e.x - s * 0.07, y - s * 0.2, s * 0.1, 0, Math.PI * 2);
        ctx.fill();
        // Health bar
        if (e.hp < e.maxHp) {
            const fr = Math.max(0, e.hp / e.maxHp);
            ctx.fillStyle = "rgba(10, 8, 23, 0.7)";
            ctx.fillRect(e.x - s, y - s - 8, s * 2, 4);
            ctx.fillStyle = fr > 0.5 ? "#4ade80" : fr > 0.25 ? "#facc15" : "#ef4444";
            ctx.fillRect(e.x - s, y - s - 8, s * 2 * fr, 4);
        }
    }

    function render(): void {
        if (!pathPts.length) buildMap(mapIndex);
        ctx.drawImage(bg, 0, 0);
        // Placement preview
        if ((placing || aimingMeteor) && hover) {
            if (aimingMeteor) {
                ctx.strokeStyle = "rgba(251, 146, 60, 0.9)";
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(hover.c * TILE + TILE / 2, hover.r * TILE + TILE / 2, 70, 0, Math.PI * 2);
                ctx.stroke();
            } else if (placing) {
                const ok = buildable(hover.c, hover.r);
                ctx.fillStyle = ok ? "rgba(74, 222, 128, 0.3)" : "rgba(239, 68, 68, 0.35)";
                ctx.fillRect(hover.c * TILE, hover.r * TILE, TILE, TILE);
                ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
                ctx.beginPath();
                ctx.arc(hover.c * TILE + TILE / 2, hover.r * TILE + TILE / 2, TOWERS[placing].range[0], 0, Math.PI * 2);
                ctx.stroke();
            }
        }
        if (selected) {
            ctx.strokeStyle = "rgba(253, 224, 71, 0.8)";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(selected.c * TILE + TILE / 2, selected.r * TILE + TILE / 2, TOWERS[selected.kind].range[selected.level], 0, Math.PI * 2);
            ctx.stroke();
        }
        for (const e of [...enemies].sort((a, b) => a.y - b.y)) if (!ENEMIES[e.kind].air) drawEnemy(e);
        for (const t of [...towers].sort((a, b) => a.r - b.r)) drawTower(t);
        for (const e of enemies) if (ENEMIES[e.kind].air) drawEnemy(e);
        // Projectiles
        for (const s of shots) {
            ctx.fillStyle = s.kind === "cannon" ? "#1f2937" : s.kind === "frost" ? "#a5f3fc" : s.kind === "sniper" ? "#fecdd3" : "#78350f";
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.kind === "cannon" ? 5 : 3, 0, Math.PI * 2);
            ctx.fill();
        }
        // Effects
        for (const f of fx) {
            const k = f.t / f.max;
            if (f.kind === "boom" || f.kind === "frost") {
                ctx.fillStyle = f.kind === "frost" ? `rgba(165, 243, 252, ${0.5 * (1 - k)})` : `rgba(251, 146, 60, ${0.6 * (1 - k)})`;
                ctx.beginPath();
                ctx.arc(f.x, f.y, (f.r ?? 12) * (0.5 + k * 0.6), 0, Math.PI * 2);
                ctx.fill();
            } else if (f.kind === "bolt" && f.pts) {
                ctx.strokeStyle = `rgba(221, 214, 254, ${1 - k})`;
                ctx.lineWidth = 3;
                ctx.shadowColor = "#a78bfa";
                ctx.shadowBlur = 10;
                ctx.beginPath();
                f.pts.forEach((p, i) => {
                    if (i === 0) { ctx.moveTo(p.x, p.y); return; }
                    const prev = f.pts![i - 1];
                    const mx = (prev.x + p.x) / 2 + (Math.random() - 0.5) * 16, my = (prev.y + p.y) / 2 + (Math.random() - 0.5) * 16;
                    ctx.lineTo(mx, my);
                    ctx.lineTo(p.x, p.y);
                });
                ctx.stroke();
                ctx.shadowBlur = 0;
            } else if (f.kind === "meteor") {
                const g = ctx.createRadialGradient(f.x, f.y, 2, f.x, f.y, (f.r ?? 70) * (0.4 + k));
                g.addColorStop(0, `rgba(255, 251, 235, ${1 - k})`);
                g.addColorStop(0.5, `rgba(249, 115, 22, ${0.8 * (1 - k)})`);
                g.addColorStop(1, "rgba(127, 29, 29, 0)");
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(f.x, f.y, (f.r ?? 70) * (0.4 + k), 0, Math.PI * 2);
                ctx.fill();
            } else if (f.kind === "text") {
                ctx.globalAlpha = Math.min(1, (f.max - f.t) / 20);
                ctx.font = canvasFont(f.y < 100 ? 26 : 14, 800);
                ctx.textAlign = "center";
                ctx.lineWidth = 4;
                ctx.strokeStyle = "rgba(10, 8, 23, 0.8)";
                ctx.strokeText(f.text!, f.x, f.y - (f.y < 100 ? 0 : k * 20));
                ctx.fillStyle = f.color ?? "#ffffff";
                ctx.fillText(f.text!, f.x, f.y - (f.y < 100 ? 0 : k * 20));
                ctx.textAlign = "left";
                ctx.globalAlpha = 1;
            }
        }
        // HUD
        ctx.fillStyle = "rgba(10, 8, 23, 0.7)";
        ctx.beginPath();
        ctx.roundRect(8, 8, 250, 30, 8);
        ctx.fill();
        ctx.font = canvasFont(14, 800);
        ctx.fillStyle = "#fde68a";
        ctx.fillText(`💰 ${gold}`, 18, 28);
        ctx.fillStyle = "#fca5a5";
        ctx.fillText(`❤ ${lives}`, 100, 28);
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.fillText(`Wave ${wave}/${WIN_WAVE}`, 162, 28);
    }

    if (new URLSearchParams(location.search).has("demo")) {
        (window as unknown as { __td: unknown }).__td = {
            state: () => ({ gold, lives, wave, waveActive, running, towers: towers.length, enemies: enemies.length, queued: spawnQueue.length }),
            build: (kind: TowerKind, c: number, r: number): boolean => {
                if (!buildable(c, r) || gold < TOWERS[kind].cost) return false;
                gold -= TOWERS[kind].cost;
                towers.push({ kind, c, r, level: 0, cd: 0, aim: 0, spent: TOWERS[kind].cost, flash: 0 });
                return true;
            },
            upgrade: (i: number): boolean => {
                const t = towers[i];
                if (!t || t.level >= 2 || gold < upgradeCost(t.kind, t.level)) return false;
                gold -= upgradeCost(t.kind, t.level);
                t.spent += upgradeCost(t.kind, t.level);
                t.level++;
                return true;
            },
            wave: startWave,
            setSpeed: (n: number) => { speed = n; },
            map: (i: number) => { mapIndex = i; buildMap(i); render(); },
            meteor,
        };
    }

    showMenu("Hold the line.", `Survive ${WIN_WAVE} waves to win a map.`, "Start");
    rafId = requestAnimationFrame(loop);

    // Survive a reload: the same map, towers, gold, lives and wave (enemies included), paused.
    interface Saved { mapIndex: number; towers: Tower[]; enemies: Enemy[]; spawnQueue: { kind: EnemyKind; at: number }[]; gold: number; lives: number; wave: number; waveActive: boolean; frame: number; meteorCd: number; speed: number; nextId: number }
    const saved = loadGame<Saved>("bastion-line");
    if (saved && Array.isArray(saved.towers) && saved.lives > 0 && MAPS[saved.mapIndex]) {
        mapIndex = saved.mapIndex;
        newGame();
        ({ towers, enemies, spawnQueue, gold, lives, wave, waveActive, frame, meteorCd, speed, nextId } = saved);
        updateBar();
        pause.pause();
    }
    const keeper = autoSave<Saved>("bastion-line", () => (running && lives > 0
        ? { mapIndex, towers, enemies, spawnQueue, gold, lives, wave, waveActive, frame, meteorCd, speed, nextId } : null));

    return () => {
        keeper.stop();
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        pause.destroy();
        document.removeEventListener("keydown", onKey);
        window.removeEventListener("keydown", onEsc, true);
        destroyCanvas();
    };
}
