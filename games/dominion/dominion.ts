import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { texture, type TextureKind } from "../../shared/realism";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";
import { markComplete } from "../../src/completion";

// Real-time territory conquest on a generated world. Pick a starting spot;
// your troops grow with your land. Set an attack strength and click along
// your border to push your front into neutral land or a rival nation —
// forests and mountains cost more, and taking enemy land wears their army
// down. Gold builds Cities (more troops, faster growth) and Forts (nearby
// land is much harder to take). Hold 80% of the land, or be the last nation
// standing.

const W = 800;
const H = 480;
// Map size (cells) is chosen per game.
let GW = 320;
let GH = 192;
let CELL = W / GW; // px per cell at 1× zoom
const MAX_ZOOM = 6;
const MIN_ZOOM = 0.5;

type MapSize = "small" | "medium" | "large";
const MAP_SIZES: Record<MapSize, { gw: number; gh: number; bots: number; label: string }> = {
    small: { gw: 220, gh: 132, bots: 10, label: "Small · 10 rivals" },
    medium: { gw: 320, gh: 192, bots: 20, label: "Medium · 20 rivals" },
    large: { gw: 440, gh: 264, bots: 30, label: "Large · 30 rivals" },
};
type Diff = "easy" | "normal" | "hard";
// How strong the bots are: growth, income, how often they act, how readily they attack.
const DIFFS: Record<Diff, { growth: number; gold: number; think: number; aggression: number; label: string }> = {
    easy: { growth: 0.75, gold: 0.7, think: 18, aggression: 1.45, label: "Easy" },
    normal: { growth: 1, gold: 1, think: 10, aggression: 1.1, label: "Normal" },
    hard: { growth: 1.3, gold: 1.4, think: 6, aggression: 0.85, label: "Hard" },
};
const STEP_MS = 100; // simulation ticks per second: 10
const WIN_SHARE = 0.8;
const BEST_KEY = "dominion:wins";

// Terrain: 0 sea, 1 plains, 2 forest, 3 mountain, 4 river
const RIVER = 4;
const TERRAIN_COST = [Infinity, 1.4, 2.4, 3.8, Infinity];
const isLand = (t: number): boolean => t >= 1 && t <= 3;
const isWater = (t: number): boolean => t === 0 || t === RIVER;
const NEUTRAL = -1;
const FORT_RADIUS = 7;
const MISSILE_COST = 350;
const MISSILE_RADIUS = 7;
const SILO_RELOAD = 200; // ticks (20 s)
const BOAT_SPEED = 2.5; // cells per tick
const MAX_BOATS = 3;

type BKind = "city" | "fort" | "mine" | "port" | "silo";
const BUILD: Record<BKind, { name: string; icon: string; cost: number; growth: number; desc: string }> = {
    city: { name: "City", icon: "🏙", cost: 400, growth: 1.5, desc: "+1.5k troop cap, faster growth" },
    fort: { name: "Fort", icon: "🛡", cost: 250, growth: 1.5, desc: "Nearby land costs 2.5× to take" },
    mine: { name: "Gold Mine", icon: "⛏", cost: 220, growth: 1.4, desc: "+2 gold/s (+3 on mountains)" },
    port: { name: "Port", icon: "⚓", cost: 300, growth: 1.4, desc: "On a coast or river: send troop boats" },
    silo: { name: "Missile Silo", icon: "🚀", cost: 900, growth: 1.6, desc: "Launch missiles anywhere" },
};
const BKINDS: BKind[] = ["city", "fort", "mine", "port", "silo"];

interface Nation {
    id: number;
    name: string;
    rgb: [number, number, number];
    troops: number;
    gold: number;
    cells: number;
    alive: boolean;
    bot: boolean;
    cx: number; // label position (cells)
    cy: number;
    nextThink: number;
}
interface Attack { attacker: number; target: number; troops: number; fx: number; fy: number }
interface Building { kind: BKind; owner: number; x: number; y: number; cd: number }
interface Boat { owner: number; troops: number; path: number[]; i: number; land: number; fx: number; fy: number }
interface Missile { owner: number; sx: number; sy: number; tx: number; ty: number; t: number; dur: number }

const BOT_NAMES = [
    "Emberlund", "Verdance", "Azuria", "Korvath", "Mistral", "Solace", "Drakmoor", "Halcyra", "Ostrava", "Pellucid",
    "Quarrow", "Rimeholt", "Sundara", "Tessaly", "Umbrel", "Valdris", "Wexford Isles", "Yarrowmark", "Zephyrine", "Cobaltia",
    "Aurelon", "Briarwick", "Cindral", "Duskmere", "Elmshade", "Frostvale", "Glimmerholt", "Hollowmark", "Ironreach", "Juniper Bay",
];
function hsl(h: number, s2: number, l: number): [number, number, number] {
    const a = s2 * Math.min(l, 1 - l);
    const f = (n: number): number => {
        const k = (n + h / 30) % 12;
        return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    };
    return [f(0), f(8), f(4)];
}
// You (blue) plus the rival nations, spread around the colour wheel.
function nationList(bots: number): { name: string; rgb: [number, number, number] }[] {
    return [
        { name: "You", rgb: [59, 130, 246] },
        ...BOT_NAMES.slice(0, bots).map((name, i) => ({ name, rgb: hsl((i * 137.5 + 10) % 360, 0.72, i % 3 === 0 ? 0.5 : i % 3 === 1 ? 0.58 : 0.44) })),
    ];
}

// --- World generation ---------------------------------------------------------

function mulberry(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Fractal value noise → terrain. Edges are always ocean. */
export function generateTerrain(seed: number): Uint8Array {
    const rand = mulberry(seed);
    const layers = [10, 20, 40, 80].map((size) => {
        const gw = Math.ceil(GW / size) + 2, gh = Math.ceil(GH / size) + 2;
        return { size, gw, v: Array.from({ length: gw * gh }, () => rand()) };
    });
    const smooth = (t: number): number => t * t * (3 - 2 * t);
    const sample = (l: (typeof layers)[number], x: number, y: number): number => {
        const fx = x / l.size, fy = y / l.size;
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const tx = smooth(fx - x0), ty = smooth(fy - y0);
        const g = (i: number, j: number): number => l.v[j * l.gw + i];
        const a = g(x0, y0) + (g(x0 + 1, y0) - g(x0, y0)) * tx;
        const b = g(x0, y0 + 1) + (g(x0 + 1, y0 + 1) - g(x0, y0 + 1)) * tx;
        return a + (b - a) * ty;
    };
    const t = new Uint8Array(GW * GH);
    const hgt = new Float32Array(GW * GH);
    for (let y = 0; y < GH; y++) {
        for (let x = 0; x < GW; x++) {
            const e = sample(layers[3], x, y) * 0.5 + sample(layers[2], x, y) * 0.28 + sample(layers[1], x, y) * 0.14 + sample(layers[0], x, y) * 0.08;
            // Fade to ocean at the edges
            const dx = Math.min(x, GW - 1 - x) / (GW * 0.07), dy = Math.min(y, GH - 1 - y) / (GH * 0.095);
            const edge = Math.min(1, Math.min(dx, dy));
            const h = e * (0.55 + 0.45 * edge) + (edge < 1 ? -0.12 * (1 - edge) : 0);
            hgt[y * GW + x] = h;
            t[y * GW + x] = h < 0.42 ? 0 : h < 0.58 ? 1 : h < 0.68 ? 2 : 3;
        }
    }
    // Rivers: from the hills, run downhill (with a little wander) to the sea.
    const want = 6 + Math.floor(rand() * 4);
    let made = 0;
    for (let attempt = 0; attempt < want * 12 && made < want; attempt++) {
        const k0 = Math.floor(rand() * GW * GH);
        if (t[k0] < 2) continue;
        const path: number[] = [];
        const seen = new Set<number>();
        let k = k0, reached = false;
        for (let st = 0; st < 600; st++) {
            path.push(k);
            seen.add(k);
            let best = -1, bh = Infinity;
            for (const n of [k - 1, k + 1, k - GW, k + GW]) {
                if (n < 0 || n >= GW * GH || seen.has(n)) continue;
                const hh = hgt[n] + rand() * 0.006;
                if (hh < bh) { bh = hh; best = n; }
            }
            if (best < 0) break;
            if (t[best] === 0 || t[best] === RIVER) { reached = true; break; }
            k = best;
        }
        if (reached && path.length >= 18) {
            for (const c of path) t[c] = RIVER;
            made++;
        }
    }
    return t;
}

const TEMPLATE = `
<div class="page-shell dominion">
    <h1>Domination Front</h1>
    <p id="hint">Click along your border to attack · with a Port, click any shore to invade by boat · drag to move the map, scroll or pinch to zoom · take 80% of the land to win.</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Conquer the world.</p>
                <p id="best" class="high-score"></p>
                <div class="setup-label">Difficulty</div>
                <div class="popup-buttons setup-row" id="diffRow"></div>
                <div class="setup-label">Map size</div>
                <div class="popup-buttons setup-row" id="sizeRow"></div>
                <button id="actionBtn" class="btn-danger">New World</button>
            </div>
        </div>
    <div class="dom-controls">
        <label class="ratio"><span class="rl">Attack strength</span> <input id="ratio" type="range" min="10" max="100" step="5" value="40"> <b id="ratioLabel">40%</b></label>
        <span class="build-bar" id="buildBar"><button id="missileBtn" class="missile-btn">🎯 Missile · ${MISSILE_COST}g</button></span>
        <span id="modeLabel" class="mode-label"></span>
    </div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render());
    const wrap = $<HTMLDivElement>(shadow, ".canvas-wrap");
    const pause = createPause(shadow, wrap, { isActive: () => phase === "play" });
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const bestEl = $<HTMLParagraphElement>(shadow, "#best");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const ratioEl = $<HTMLInputElement>(shadow, "#ratio");
    const ratioLabel = $<HTMLElement>(shadow, "#ratioLabel");
    const buildBar = $<HTMLSpanElement>(shadow, "#buildBar");
    const missileBtn = $<HTMLButtonElement>(shadow, "#missileBtn");
    const buildBtns = new Map<BKind, HTMLButtonElement>();
    for (const kind of BKINDS) {
        const b = document.createElement("button");
        b.title = BUILD[kind].desc;
        b.addEventListener("click", () => { buildMode = buildMode === kind ? null : kind; updateControls(); });
        buildBar.insertBefore(b, missileBtn); // missile button stays last
        buildBtns.set(kind, b);
    }
    const modeLabel = $<HTMLSpanElement>(shadow, "#modeLabel");

    let terrain = generateTerrain(1);
    let terrainSeed = 1; // the world is rebuilt from this after a reload
    let owner = new Int8Array(GW * GH).fill(NEUTRAL);
    let nations: Nation[] = [];
    let attacks: Attack[] = [];
    let buildings: Building[] = [];
    let landTotal = 1;
    let phase: "menu" | "spawn" | "play" | "over" = "menu";
    let buildMode: BKind | "missile" | null = null;
    let diff: Diff = "normal";
    let size: MapSize = "medium";
    const loadPref = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
    const savePref = (key: string, v: string): void => { try { localStorage.setItem(key, v); } catch { /* ignore */ } };
    diff = (loadPref("voidly-progress:domination-front-diff") as Diff) in DIFFS ? (loadPref("voidly-progress:domination-front-diff") as Diff) : "normal";
    size = (loadPref("voidly-progress:domination-front-size") as MapSize) in MAP_SIZES ? (loadPref("voidly-progress:domination-front-size") as MapSize) : "medium";
    let boats: Boat[] = [];
    let missiles: Missile[] = [];
    let blasts: { x: number; y: number; t: number }[] = [];
    let tick = 0;
    let toast: { text: string; t: number } | null = null;
    let fortMap = new Uint8Array(GW * GH); // >0: protected by a fort of owner (value-1)
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    const off = document.createElement("canvas");
    off.width = GW;
    off.height = GH;
    const offCtx = off.getContext("2d")!;
    let img = offCtx.createImageData(GW, GH);

    /** Switch the map dimensions (cells) for the next world. */
    function setMapSize(sz: MapSize): void {
        GW = MAP_SIZES[sz].gw;
        GH = MAP_SIZES[sz].gh;
        CELL = W / GW;
        off.width = GW;
        off.height = GH;
        img = offCtx.createImageData(GW, GH);
    }
    let dirty = true;

    const idx = (x: number, y: number): number => y * GW + x;
    const player = (): Nation => nations[0];
    const cap = (n: Nation): number => 600 + n.cells * 14 + buildings.filter((b) => b.owner === n.id && b.kind === "city").length * 1500;
    const countOf = (id: number, kind: BKind): number => buildings.filter((b) => b.owner === id && b.kind === kind).length;
    const costOf = (id: number, kind: BKind): number => Math.round(BUILD[kind].cost * Math.pow(BUILD[kind].growth, countOf(id, kind)));
    /** Land next to the sea or a river. */
    const coastal = (k: number): boolean => isLand(terrain[k]) && (isWater(terrain[k - 1]) || isWater(terrain[k + 1]) || isWater(terrain[k - GW]) || isWater(terrain[k + GW]));
    /** Land neighbours, looking across a narrow river (armies can ford them). */
    const nbOut: number[] = [0, 0, 0, 0];
    function landNeighbours(k: number): number {
        let c = 0;
        for (const d of [-1, 1, -GW, GW]) {
            let n = k + d, steps = 0;
            while (n >= 0 && n < GW * GH && terrain[n] === RIVER && steps < 2) { n += d; steps++; }
            if (n >= 0 && n < GW * GH && isLand(terrain[n])) nbOut[c++] = n;
        }
        return c;
    }
    const ratio = (): number => Number(ratioEl.value) / 100;
    const fmt = (n: number): string => (n >= 10000 ? `${(n / 1000).toFixed(0)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.floor(n)));

    // --- Setup -----------------------------------------------------------------

    function newWorld(): void {
        setMapSize(size);
        const seed = Math.floor(Math.random() * 1e9);
        // Re-roll until there's a good amount of land.
        for (let k = 0; k < 20; k++) {
            terrain = generateTerrain(seed + k);
            terrainSeed = seed + k;
            const land = terrain.reduce((a, t) => a + (isLand(t) ? 1 : 0), 0);
            if (land > GW * GH * 0.42 && land < GW * GH * 0.7) break;
        }
        landTotal = terrain.reduce((a, t) => a + (isLand(t) ? 1 : 0), 0);
        owner = new Int8Array(GW * GH).fill(NEUTRAL);
        nations = nationList(MAP_SIZES[size].bots).map((n, i) => ({ id: i, name: n.name, rgb: n.rgb, troops: 500, gold: 200, cells: 0, alive: true, bot: i > 0, cx: 0, cy: 0, nextThink: 20 + i * 5 }));
        attacks = [];
        buildings = [];
        boats = [];
        missiles = [];
        blasts = [];
        fortMap = new Uint8Array(GW * GH);
        tick = 0;
        buildMode = null;
        phase = "spawn";
        cam.x = 0; cam.y = 0; cam.z = 1;
        popupEl.classList.add("hidden");
        toast = { text: "Click on land to choose your starting spot", t: 0 };
        dirty = true;
        updateControls();
        run();
    }

    function claimAround(n: Nation, x: number, y: number, r: number): void {
        for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
            const xx = x + i, yy = y + j;
            if (xx < 0 || yy < 0 || xx >= GW || yy >= GH || i * i + j * j > r * r) continue;
            const k = idx(xx, yy);
            if (isLand(terrain[k]) && owner[k] === NEUTRAL) owner[k] = n.id;
        }
    }

    function spawnAll(px: number, py: number): void {
        claimAround(nations[0], px, py, 3);
        const spots: [number, number][] = [[px, py]];
        for (const n of nations.slice(1)) {
            for (let tries = 0; tries < 2000; tries++) {
                const x = 6 + Math.floor(Math.random() * (GW - 12)), y = 6 + Math.floor(Math.random() * (GH - 12));
                if (!isLand(terrain[idx(x, y)]) || owner[idx(x, y)] !== NEUTRAL) continue;
                if (spots.some(([sx, sy]) => Math.hypot(sx - x, sy - y) < GW * 0.075) && tries < 1800) continue;
                spots.push([x, y]);
                claimAround(n, x, y, 3);
                break;
            }
        }
        recount();
        phase = "play";
        toast = { text: "Expand! Click neutral land along your border", t: 0 };
        playSuccess();
    }

    function recount(): void {
        const cnt = nations.map(() => 0), sx = nations.map(() => 0), sy = nations.map(() => 0);
        for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
            const o = owner[idx(x, y)];
            if (o >= 0) { cnt[o]++; sx[o] += x; sy[o] += y; }
        }
        for (const n of nations) {
            n.cells = cnt[n.id];
            if (n.cells > 0) {
                // Label at the owned cell nearest the centroid.
                let cx = sx[n.id] / n.cells, cy = sy[n.id] / n.cells;
                if (owner[idx(Math.round(cx), Math.round(cy))] !== n.id) {
                    let best = Infinity;
                    for (let y = 0; y < GH; y += 2) for (let x = 0; x < GW; x += 2) if (owner[idx(x, y)] === n.id) {
                        const d = (x - cx) ** 2 + (y - cy) ** 2;
                        if (d < best) { best = d; n.cx = x; n.cy = y; }
                    }
                    cx = n.cx; cy = n.cy;
                }
                n.cx = cx;
                n.cy = cy;
            }
            if (n.alive && n.cells === 0 && phase === "play") {
                n.alive = false;
                attacks = attacks.filter((a) => a.attacker !== n.id);
                boats = boats.filter((b) => b.owner !== n.id);
                buildings = buildings.filter((b) => b.owner !== n.id);
                rebuildForts();
                if (n.id !== 0) toast = { text: `${n.name} has fallen!`, t: 0 };
            }
        }
    }

    /**
     * Land changed hands: buildings go with it — cities, mines, ports and silos
     * are captured by whoever took the land; forts are torn down.
     */
    function syncBuildings(): void {
        let fortsChanged = false;
        buildings = buildings.filter((b) => {
            const o = owner[idx(b.x, b.y)];
            if (o === b.owner) return true;
            if (b.kind === "fort") { fortsChanged = true; return false; }
            if (o < 0) return false;
            if (o === 0) toast = { text: `Captured ${b.kind === "mine" ? "a Gold Mine" : `a ${BUILD[b.kind].name}`} from ${nations[b.owner].name}!`, t: 0 };
            else if (b.owner === 0) toast = { text: `${nations[o].name} captured your ${BUILD[b.kind].name}!`, t: 0 };
            b.owner = o;
            b.cd = Math.max(b.cd, b.kind === "silo" ? SILO_RELOAD / 2 : 0);
            return true;
        });
        if (fortsChanged) rebuildForts();
    }

    function rebuildForts(): void {
        fortMap = new Uint8Array(GW * GH);
        for (const b of buildings) {
            if (b.kind !== "fort") continue;
            for (let j = -FORT_RADIUS; j <= FORT_RADIUS; j++) for (let i = -FORT_RADIUS; i <= FORT_RADIUS; i++) {
                const x = b.x + i, y = b.y + j;
                if (x < 0 || y < 0 || x >= GW || y >= GH || i * i + j * j > FORT_RADIUS * FORT_RADIUS) continue;
                fortMap[idx(x, y)] = b.owner + 1;
            }
        }
    }

    // --- Attacks ------------------------------------------------------------------

    /** Does `a` share a land border with `target` (a nation, or neutral land)? */
    function borders(a: number, target: number): boolean {
        for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) {
            const k = idx(x, y);
            if (owner[k] !== a) continue;
            const c = landNeighbours(k);
            for (let i = 0; i < c; i++) if (owner[nbOut[i]] === target) return true;
        }
        return false;
    }

    /** Is the patch of wilderness at k joined (over land, fording rivers) to `attacker`'s territory? */
    function wildConnected(attacker: number, k0: number): boolean {
        const seen = new Uint8Array(GW * GH);
        const stack = [k0];
        seen[k0] = 1;
        while (stack.length) {
            const k = stack.pop()!;
            const c = landNeighbours(k);
            for (let i = 0; i < c; i++) {
                const n = nbOut[i];
                if (owner[n] === attacker) return true;
                if (!seen[n] && owner[n] === NEUTRAL) { seen[n] = 1; stack.push(n); }
            }
        }
        return false;
    }

    function launch(attacker: number, target: number, troops: number, fx: number, fy: number): boolean {
        const n = nations[attacker];
        if (target === attacker || troops < 10 || n.troops < troops) return false;
        if (!borders(attacker, target)) return false;
        n.troops -= troops;
        const existing = attacks.find((a) => a.attacker === attacker && a.target === target);
        if (existing) {
            existing.troops += troops;
            existing.fx = fx;
            existing.fy = fy;
        } else attacks.push({ attacker, target, troops, fx, fy });
        return true;
    }

    function stepAttacks(): void {
        let changed = false;
        // One pass over the map finds every front at once: target cells
        // that touch their attacker.
        const byKey = new Map<number, { a: Attack; cand: { k: number; d: number }[] }>();
        for (const a of attacks) if (a.troops > 0) byKey.set(a.attacker * 1000 + (a.target + 1), { a, cand: [] });
        if (byKey.size) {
            const seenOwner: number[] = [];
            for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) {
                const k = idx(x, y);
                if (!isLand(terrain[k])) continue;
                const o = owner[k];
                seenOwner.length = 0;
                const c = landNeighbours(k);
                for (let i = 0; i < c; i++) {
                    const on = owner[nbOut[i]];
                    if (on === o || on < 0 || seenOwner.includes(on)) continue;
                    seenOwner.push(on);
                    const e = byKey.get(on * 1000 + (o + 1));
                    if (e) e.cand.push({ k, d: Math.hypot(x - e.a.fx, y - e.a.fy) + Math.random() * 8 });
                }
            }
        }
        for (const { a, cand } of byKey.values()) {
            const def = a.target >= 0 ? nations[a.target] : null;
            if (!cand.length) { a.troops = 0; continue; }
            cand.sort((p2, q) => p2.d - q.d);
            // A wider push with a bigger army, focused toward where you clicked.
            const take = Math.min(cand.length, 3 + Math.floor(Math.sqrt(a.troops) * 0.6));
            const density = def ? def.troops / Math.max(1, def.cells) : 0;
            for (let i = 0; i < take; i++) {
                const k = cand[i].k;
                if (owner[k] !== a.target) continue; // taken by someone else this tick
                let cost = TERRAIN_COST[terrain[k]] * (def ? 1.5 : 1) + density * 0.8;
                if (fortMap[k] && fortMap[k] - 1 === a.target) cost *= 2.5;
                if (a.troops < cost) { a.troops = 0; break; }
                a.troops -= cost;
                if (def) def.troops = Math.max(0, def.troops - density * 0.4);
                owner[k] = a.attacker;
                changed = true;
            }
        }
        attacks = attacks.filter((a) => a.troops > 0);
        if (changed) {
            dirty = true;
            syncBuildings();
        }
    }

    // --- Bots ---------------------------------------------------------------------

    function botThink(n: Nation): void {
        n.nextThink = tick + DIFFS[diff].think + Math.floor(Math.random() * DIFFS[diff].think * 1.5);
        const full = n.troops / cap(n);
        // Spend gold now and then: mines early, then cities, a port, forts, and later a silo.
        // Try wishes in order until one gets built.
        const wishes: BKind[] = [];
        if (countOf(n.id, "mine") < 1) wishes.push("mine");
        if (countOf(n.id, "port") === 0) wishes.push("port");
        if (Math.random() < 0.5) wishes.push("city");
        if (countOf(n.id, "mine") < 3 && Math.random() < 0.4) wishes.push("mine");
        if (Math.random() < 0.2) wishes.push("fort");
        if (countOf(n.id, "silo") === 0 && n.cells > landTotal * 0.06 && Math.random() < 0.3) wishes.push("silo");
        for (const w of wishes) if (n.gold >= costOf(n.id, w) && tryBuild(n, w, 0, 0, true)) break;
        // Missiles at the biggest rival now and then.
        if (n.gold >= MISSILE_COST + 150 && Math.random() < 0.2) {
            const leader = nations.filter((o) => o.alive && o.id !== n.id).sort((a, b) => b.cells - a.cells)[0];
            if (leader && leader.cells > n.cells * 0.8) fireMissile(n, Math.round(leader.cx + (Math.random() - 0.5) * 10), Math.round(leader.cy + (Math.random() - 0.5) * 10));
        }
        if (full < 0.2) return;
        // Expand into empty land first; then pick on a weaker neighbour.
        const neighbours = new Map<number, { cells: number; x: number; y: number }>();
        for (let y = 1; y < GH - 1; y += 1) for (let x = 1; x < GW - 1; x += 1) {
            const k = idx(x, y);
            if (owner[k] !== n.id) continue;
            const c = landNeighbours(k);
            for (let i = 0; i < c; i++) {
                const m = nbOut[i];
                if (owner[m] === n.id) continue;
                const e = neighbours.get(owner[m]) ?? { cells: 0, x: m % GW, y: Math.floor(m / GW) };
                e.cells++;
                if (Math.random() < 0.05) { e.x = m % GW; e.y = Math.floor(m / GW); }
                neighbours.set(owner[m], e);
            }
        }
        const neutral = neighbours.get(NEUTRAL);
        if (neutral && (Math.random() < 0.7 || neighbours.size === 1)) {
            launch(n.id, NEUTRAL, n.troops * (0.3 + Math.random() * 0.25), neutral.x, neutral.y);
            return;
        }
        // Boxed in? Sail somewhere: an empty island, or a weaker coast.
        if (countOf(n.id, "port") > 0 && boats.filter((b) => b.owner === n.id).length < 2 && full > 0.45 && Math.random() < (neutral ? 0.08 : 0.3)) {
            const targets = nations.filter((o) => o.alive && o.id !== n.id && o.troops / Math.max(1, o.cells) < n.troops / Math.max(1, n.cells) * 1.2);
            const tgt = Math.random() < 0.5 || !targets.length ? NEUTRAL : targets[Math.floor(Math.random() * targets.length)].id;
            for (let tries = 0; tries < 1500; tries++) {
                const k = Math.floor(Math.random() * GW * GH);
                if (owner[k] === tgt && coastal(k)) {
                    if (sendBoat(n.id, k % GW, Math.floor(k / GW), n.troops * (0.3 + Math.random() * 0.2))) return;
                    break;
                }
            }
        }
        let best: { id: number; x: number; y: number; score: number } | null = null;
        for (const [id, e] of neighbours) {
            if (id === NEUTRAL) continue;
            const t = nations[id];
            const myDensity = n.troops / Math.max(1, n.cells), theirDensity = t.troops / Math.max(1, t.cells);
            const score = myDensity / Math.max(0.5, theirDensity) + (id === 0 ? 0.15 : 0) + Math.random() * 0.4;
            if (score > DIFFS[diff].aggression && (!best || score > best.score)) best = { id, x: e.x, y: e.y, score };
        }
        if (best && full > 0.5) launch(n.id, best.id, n.troops * (0.35 + Math.random() * 0.25), best.x, best.y);
    }

    // --- Buildings ----------------------------------------------------------------

    function tryBuild(n: Nation, kind: BKind, x: number, y: number, auto = false): boolean {
        const cost = costOf(n.id, kind);
        if (n.gold < cost) { if (!auto) toast = { text: `Need ${cost} gold`, t: 0 }; return false; }
        let bx = Math.round(x), by = Math.round(y);
        if (auto) {
            // Bots: a random owned spot (on the coast for a port), not crowding other buildings.
            const spots: number[] = [];
            for (let k = 0; k < GW * GH; k++) if (owner[k] === n.id && (kind !== "port" || coastal(k))) spots.push(k);
            let found = false;
            for (let t = 0; t < 40 && spots.length && !found; t++) {
                const k = spots[Math.floor(Math.random() * spots.length)];
                const xx = k % GW, yy = Math.floor(k / GW);
                if (buildings.some((b) => Math.hypot(b.x - xx, b.y - yy) < 6)) continue;
                bx = xx; by = yy; found = true;
            }
            if (!found) return false;
        }
        if (bx < 0 || by < 0 || bx >= GW || by >= GH || owner[idx(bx, by)] !== n.id) { if (!auto) toast = { text: "Build inside your own land", t: 0 }; return false; }
        if (kind === "port" && !coastal(idx(bx, by))) { if (!auto) toast = { text: "Ports go on a coastline or riverbank", t: 0 }; return false; }
        if (buildings.some((b) => Math.hypot(b.x - bx, b.y - by) < 6)) { if (!auto) toast = { text: "Too close to another building", t: 0 }; return false; }
        n.gold -= cost;
        buildings.push({ kind, owner: n.id, x: bx, y: by, cd: 0 });
        if (kind === "fort") rebuildForts();
        if (!auto) {
            playPop();
            toast = { text: `${BUILD[kind].name} built: ${BUILD[kind].desc}`, t: 0 };
        }
        return true;
    }

    /**
     * Sends a troop boat from one of `attacker`'s ports to the shore nearest
     * (x, y), by sea or river. On landing it grabs a beachhead and invades.
     */
    function sendBoat(attacker: number, x: number, y: number, troops: number): boolean {
        const n = nations[attacker];
        const ports = buildings.filter((b) => b.owner === attacker && b.kind === "port");
        if (!ports.length || troops < 20 || n.troops < troops) return false;
        if (boats.filter((b) => b.owner === attacker).length >= MAX_BOATS) return false;
        const N = GW * GH;
        const dist = new Int32Array(N).fill(-1), parent = new Int32Array(N).fill(-1);
        const queue: number[] = [];
        for (const pt of ports) {
            const k = idx(pt.x, pt.y);
            for (const w of [k - 1, k + 1, k - GW, k + GW]) if (isWater(terrain[w]) && dist[w] < 0) { dist[w] = 0; queue.push(w); }
        }
        for (let qi = 0; qi < queue.length; qi++) {
            const k = queue[qi];
            for (const w of [k - 1, k + 1, k - GW, k + GW]) {
                if (w < 0 || w >= N || dist[w] >= 0 || !isWater(terrain[w])) continue;
                dist[w] = dist[k] + 1;
                parent[w] = k;
                queue.push(w);
            }
        }
        const tgt = owner[idx(x, y)];
        // Best landing: target-owned shore near the click that a boat can reach.
        let best: { land: number; water: number; score: number } | null = null;
        for (const R of [16, 400]) {
            for (let yy = Math.max(1, y - R); yy <= Math.min(GH - 2, y + R); yy++) for (let xx = Math.max(1, x - R); xx <= Math.min(GW - 2, x + R); xx++) {
                const k = idx(xx, yy);
                if (owner[k] !== tgt || !isLand(terrain[k])) continue;
                for (const w of [k - 1, k + 1, k - GW, k + GW]) {
                    if (dist[w] < 0) continue;
                    const score = Math.hypot(xx - x, yy - y) + dist[w] * 0.03;
                    if (!best || score < best.score) best = { land: k, water: w, score };
                }
            }
            if (best) break;
        }
        const found = best as { land: number; water: number; score: number } | null;
        if (!found) return false;
        const path: number[] = [];
        for (let k = found.water; k >= 0; k = parent[k]) path.push(k);
        path.reverse();
        n.troops -= troops;
        boats.push({ owner: attacker, troops, path, i: 0, land: found.land, fx: x, fy: y });
        return true;
    }

    function stepBoats(): void {
        for (const b of boats) {
            b.i += BOAT_SPEED;
            if (b.i < b.path.length - 1) continue;
            b.i = -1; // done
            const n = nations[b.owner];
            const o = owner[b.land];
            if (!n.alive) continue;
            if (o === b.owner) { n.troops += b.troops; continue; }
            const def = o >= 0 ? nations[o] : null;
            const density = def ? def.troops / Math.max(1, def.cells) : 0;
            const cost = TERRAIN_COST[terrain[b.land]] * (def ? 1.5 : 1) + density * 0.8;
            if (b.troops <= cost) continue; // repelled on the beach
            owner[b.land] = b.owner;
            dirty = true;
            syncBuildings();
            const left = b.troops - cost;
            const existing = attacks.find((a) => a.attacker === b.owner && a.target === o);
            if (existing) { existing.troops += left; existing.fx = b.fx; existing.fy = b.fy; }
            else attacks.push({ attacker: b.owner, target: o, troops: left, fx: b.fx, fy: b.fy });
            if (b.owner === 0) toast = { text: `Landed! Invading ${o === NEUTRAL ? "the wilds" : nations[o].name}`, t: 0 };
        }
        boats = boats.filter((b) => b.i >= 0);
    }

    function fireMissile(n: Nation, tx: number, ty: number): boolean {
        const silo = buildings.filter((b) => b.owner === n.id && b.kind === "silo" && b.cd === 0).sort((a, b) => Math.hypot(a.x - tx, a.y - ty) - Math.hypot(b.x - tx, b.y - ty))[0];
        if (!silo || n.gold < MISSILE_COST) return false;
        n.gold -= MISSILE_COST;
        silo.cd = SILO_RELOAD;
        const d = Math.hypot(silo.x - tx, silo.y - ty);
        missiles.push({ owner: n.id, sx: silo.x, sy: silo.y, tx, ty, t: 0, dur: 14 + Math.round(d / 9) });
        return true;
    }

    function stepMissiles(): void {
        for (const b of buildings) if (b.cd > 0) b.cd--;
        for (const m of missiles) {
            if (++m.t < m.dur) continue;
            // Impact: every building in the blast is destroyed, and each nation
            // caught in it loses a share of its army (more if hit at the centre).
            const hit = new Set<number>();
            for (let j = -MISSILE_RADIUS; j <= MISSILE_RADIUS; j++) for (let i = -MISSILE_RADIUS; i <= MISSILE_RADIUS; i++) {
                const x = m.tx + i, y = m.ty + j;
                if (x < 0 || y < 0 || x >= GW || y >= GH || i * i + j * j > MISSILE_RADIUS * MISSILE_RADIUS) continue;
                const o = owner[idx(x, y)];
                if (o >= 0) hit.add(o);
            }
            const centre = owner[idx(Math.max(0, Math.min(GW - 1, m.tx)), Math.max(0, Math.min(GH - 1, m.ty)))];
            const wrecked = buildings.filter((b) => Math.hypot(b.x - m.tx, b.y - m.ty) <= MISSILE_RADIUS);
            for (const o of hit) {
                const t = nations[o];
                const loss = Math.round(t.troops * (o === centre ? 0.2 : 0.15) + 40);
                t.troops = Math.max(0, t.troops - loss);
                const lostB = wrecked.filter((b) => b.owner === o).length;
                if (o === 0 && m.owner !== 0) toast = { text: `${nations[m.owner].name} hit you with a missile! −${fmt(loss)} troops${lostB ? `, ${lostB} building${lostB > 1 ? "s" : ""} destroyed` : ""}`, t: 0 };
                else if (m.owner === 0 && o !== 0) toast = { text: `Direct hit on ${t.name}! −${fmt(loss)} troops${lostB ? `, ${lostB} building${lostB > 1 ? "s" : ""} destroyed` : ""}`, t: 0 };
            }
            buildings = buildings.filter((b) => !wrecked.includes(b));
            rebuildForts();
            blasts.push({ x: m.tx, y: m.ty, t: 0 });
            dirty = true;
            if (m.owner === 0 || hit.has(0)) playFail();
            m.t = -1;
        }
        missiles = missiles.filter((m) => m.t >= 0);
        for (const b of blasts) b.t++;
        blasts = blasts.filter((b) => b.t < 14);
    }

    // --- Simulation -------------------------------------------------------------------

    function step(): void {
        tick++;
        if (toast && ++toast.t > 40) toast = null;
        if (phase !== "play") return;
        for (const n of nations) {
            if (!n.alive) continue;
            const c = cap(n);
            const cities = countOf(n.id, "city");
            const growth = (8 + n.cells * 0.14 + cities * 8) * Math.max(0, 1 - n.troops / c) * 1.6 * (n.bot ? DIFFS[diff].growth : 1);
            n.troops = Math.min(c, n.troops + growth / 10); // 10 ticks a second
            const mines = buildings.filter((b) => b.owner === n.id && b.kind === "mine").reduce((a, b) => a + (terrain[idx(b.x, b.y)] === 3 ? 3 : 2), 0);
            n.gold += ((0.6 + n.cells * 0.012 + mines) / 10) * (n.bot ? DIFFS[diff].gold : 1);
            if (n.bot && tick >= n.nextThink) botThink(n);
        }
        stepAttacks();
        stepBoats();
        stepMissiles();
        if (tick % 5 === 0) recount();
        const p = player();
        if (!p.alive && phase === "play") return endGame(false);
        const others = nations.filter((n) => n.alive && n.id !== 0);
        if (p.cells >= landTotal * WIN_SHARE || others.length === 0) endGame(true);
        updateControls();
    }

    function endGame(won: boolean): void {
        phase = "over";
        const wins = (getHighScore(BEST_KEY) ?? 0) + (won ? 1 : 0);
        if (won) updateHighScore(BEST_KEY, wins, "max");
        // One sitting: every win counts, timed by the match clock (10 ticks a second).
        if (won) markComplete({ seconds: tick / 10 });
        bestEl.textContent = `Worlds conquered: ${wins}`;
        popupMessageEl.textContent = won ? `Victory! You rule ${Math.round((player().cells / landTotal) * 100)}% of the world in ${Math.floor(tick / 600)}m ${Math.floor((tick / 10) % 60)}s.` : "Your nation has fallen.";
        actionBtn.textContent = "New World";
        popupEl.classList.remove("hidden");
        if (won) playSuccess();
        else playFail();
    }

    function updateControls(): void {
        const p = player();
        if (!p) return;
        ratioLabel.textContent = `${ratioEl.value}% · ${fmt(p.troops * ratio())} troops`;
        for (const kind of BKINDS) {
            const b = buildBtns.get(kind)!;
            const cost = costOf(0, kind);
            b.innerHTML = `${BUILD[kind].icon}<span class="bn"> ${BUILD[kind].name}</span> ${cost}g`;
            b.disabled = phase !== "play" || p.gold < cost;
            b.classList.toggle("active", buildMode === kind);
        }
        const silos = buildings.filter((b) => b.owner === 0 && b.kind === "silo");
        const ready = silos.some((b) => b.cd === 0);
        missileBtn.hidden = silos.length === 0;
        missileBtn.disabled = phase !== "play" || !ready || p.gold < MISSILE_COST;
        missileBtn.textContent = ready || !silos.length ? `🎯 Missile · ${MISSILE_COST}g` : `🎯 Reloading ${Math.ceil(Math.min(...silos.map((b) => b.cd)) / 10)}s`;
        missileBtn.classList.toggle("active", buildMode === "missile");
        modeLabel.textContent = buildMode === "missile" ? "Click anywhere to launch a missile (Esc to cancel)" : buildMode ? `Click your land to place a ${BUILD[buildMode].name}${buildMode === "port" ? " on the coast or a riverbank" : ""} (Esc to cancel)` : "";
    }

    function run(): void {
        lastTime = 0;
        accumulator = 0;
        if (rafId === null) rafId = requestAnimationFrame(frame);
    }

    function frame(time: number): void {
        rafId = requestAnimationFrame(frame);
        if (pause.paused) { lastTime = 0; render(); return; }
        if (lastTime === 0) lastTime = time;
        accumulator += Math.min(time - lastTime, 300);
        lastTime = time;
        while (accumulator >= STEP_MS) {
            step();
            accumulator -= STEP_MS;
        }
        render();
    }

    // --- Rendering --------------------------------------------------------------------

    // --- Satellite-style relief, built once per world -------------------------------
    // Terrain is painted at RS× the canvas size with real textures, ocean depth,
    // hill shading and forest canopy; nations are a translucent layer on top.
    const RS = 2;
    const relief = document.createElement("canvas");
    let reliefFor: Uint8Array | null = null;

    function cellImage(fn: (k: number, x: number, y: number) => [number, number, number, number]): HTMLCanvasElement {
        const c = document.createElement("canvas");
        c.width = GW; c.height = GH;
        const cx = c.getContext("2d")!;
        const im = cx.createImageData(GW, GH);
        for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
            const k = y * GW + x, v = fn(k, x, y);
            im.data[k * 4] = v[0]; im.data[k * 4 + 1] = v[1]; im.data[k * 4 + 2] = v[2]; im.data[k * 4 + 3] = v[3];
        }
        cx.putImageData(im, 0, 0);
        return c;
    }

    function buildRelief(): void {
        reliefFor = terrain;
        const RW = W * RS, RH = H * RS;
        relief.width = RW; relief.height = RH;
        const r = relief.getContext("2d")!;
        r.imageSmoothingEnabled = true;
        r.imageSmoothingQuality = "high";
        const N = GW * GH;
        // Distance to the coast (both ways) by BFS, for ocean depth and elevation
        const dist = new Int16Array(N).fill(-1);
        const q: number[] = [];
        for (let k = 0; k < N; k++) {
            const x = k % GW, land = isLand(terrain[k]);
            const nb = [x > 0 ? k - 1 : -1, x < GW - 1 ? k + 1 : -1, k - GW, k + GW];
            if (nb.some((n) => n >= 0 && n < N && isLand(terrain[n]) !== land)) { dist[k] = 0; q.push(k); }
        }
        for (let h = 0; h < q.length; h++) {
            const k = q[h], x = k % GW;
            for (const n of [x > 0 ? k - 1 : -1, x < GW - 1 ? k + 1 : -1, k - GW, k + GW]) {
                if (n < 0 || n >= N || dist[n] >= 0) continue;
                dist[n] = dist[k] + 1;
                q.push(n);
            }
        }
        // Elevation: rises inland; mountains get ridged value noise so peaks and
        // valleys alternate. Blurred a little so the shading is smooth.
        const hv = (x: number, y: number): number => (((Math.imul(x, 374761393) + Math.imul(y, 668265263)) ^ 0x5bd1e995) >>> 0) % 1000 / 1000;
        const vnoise = (x: number, y: number, f: number): number => {
            const fx = x / f, fy = y / f, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
            const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
            const a = hv(x0, y0) + (hv(x0 + 1, y0) - hv(x0, y0)) * sx, b = hv(x0, y0 + 1) + (hv(x0 + 1, y0 + 1) - hv(x0, y0 + 1)) * sx;
            return a + (b - a) * sy;
        };
        const ridge = (x: number, y: number): number => { const n = 1 - Math.abs(vnoise(x, y, 7) * 2 - 1); return n * n * 0.7 + vnoise(x + 99, y, 3) * 0.3; };
        let hgt = new Float32Array(N);
        for (let k = 0; k < N; k++) {
            const t = terrain[k];
            hgt[k] = t === 0 ? -Math.min(12, dist[k]) * 0.08 : t === RIVER ? -0.05 : Math.min(8, dist[k]) * 0.03 + (t === 3 ? 0.3 + Math.min(1, dist[k] / 6) * ridge(k % GW, Math.floor(k / GW)) * 1.2 : t === 2 ? 0.12 : 0);
        }
        for (let pass = 0; pass < 2; pass++) {
            const nh = new Float32Array(N);
            for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
                let s = 0, c = 0;
                for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                    const xx = x + dx, yy = y + dy;
                    if (xx < 0 || yy < 0 || xx >= GW || yy >= GH) continue;
                    s += hgt[yy * GW + xx]; c++;
                }
                nh[y * GW + x] = s / c;
            }
            hgt = nh;
        }
        const H0 = (x: number, y: number): number => hgt[Math.max(0, Math.min(GH - 1, y)) * GW + Math.max(0, Math.min(GW - 1, x))];
        // 1. Base colours, smoothly interpolated between cells
        const base = cellImage((k) => {
            const t = terrain[k];
            if (t === 0) { const d = Math.min(1, dist[k] / 10); return [Math.round(70 - d * 50), Math.round(170 - d * 110), Math.round(200 - d * 60), 255]; }
            if (t === RIVER) return [70, 150, 190, 255];
            if (t === 2) return [70, 120, 62, 255];
            if (t === 3) { const s = Math.min(1, Math.max(0, (hgt[k] - 0.4) * 1.2)); return [Math.round(128 - s * 20), Math.round(118 - s * 18), Math.round(100 - s * 10), 255]; }
            const c = Math.min(1, dist[k] / 3); // sandy near the shore, greener inland
            return [Math.round(196 - c * 70), Math.round(186 - c * 20), Math.round(132 - c * 40), 255];
        });
        r.drawImage(base, 0, 0, RW, RH);
        // 2. Real material textures, each masked to its terrain
        const layer = (kind: TextureKind, mask: HTMLCanvasElement, alpha: number, mode: GlobalCompositeOperation, opts: { tint?: string; scale?: number } = {}): void => {
            const t = document.createElement("canvas");
            t.width = RW; t.height = RH;
            const tc = t.getContext("2d")!;
            tc.fillStyle = texture(tc, kind, { tint: opts.tint, scale: opts.scale ?? 1 });
            tc.fillRect(0, 0, RW, RH);
            tc.globalCompositeOperation = "destination-in";
            tc.imageSmoothingEnabled = true;
            tc.drawImage(mask, 0, 0, RW, RH);
            r.save();
            r.globalAlpha = alpha;
            r.globalCompositeOperation = mode;
            r.drawImage(t, 0, 0);
            r.restore();
        };
        const maskOf = (test: (t: number) => boolean): HTMLCanvasElement => cellImage((k) => [0, 0, 0, test(terrain[k]) ? 255 : 0]);
        layer("grass", maskOf((t) => t === 1 || t === 2), 0.55, "multiply", { tint: "#f0ffe0", scale: 0.8 });
        layer("rock", maskOf((t) => t === 3), 0.6, "multiply", { scale: 0.7 });
        layer("water", maskOf(isWater), 0.5, "multiply", { tint: "#d8f4ff", scale: 1.4 });
        layer("waves", maskOf((t) => t === 0), 0.35, "source-over", { scale: 1.2 });
        // 3. Forest canopy: clumps of lit tree crowns
        const cw = (W / GW) * RS;
        for (let k = 0; k < N; k++) {
            if (terrain[k] !== 2) continue;
            const x = (k % GW + 0.5) * cw, y = (Math.floor(k / GW) + 0.5) * cw, hsh = (k * 2654435761) >>> 0;
            for (let j = 0; j < 2; j++) {
                const tx = x + (((hsh >>> (j * 8)) & 255) / 255 - 0.5) * cw, ty = y + (((hsh >>> (j * 8 + 4)) & 255) / 255 - 0.5) * cw, tr = cw * (0.35 + ((hsh >>> (j * 3)) & 3) * 0.08);
                r.fillStyle = "rgba(10, 30, 10, 0.35)";
                r.beginPath(); r.arc(tx + tr * 0.4, ty + tr * 0.4, tr, 0, Math.PI * 2); r.fill();
                r.fillStyle = j ? "#3f7a3a" : "#4a8a44";
                r.beginPath(); r.arc(tx, ty, tr, 0, Math.PI * 2); r.fill();
                r.fillStyle = "rgba(180, 230, 140, 0.35)";
                r.beginPath(); r.arc(tx - tr * 0.3, ty - tr * 0.3, tr * 0.45, 0, Math.PI * 2); r.fill();
            }
        }
        // 4. Hill shading from the blurred elevation (light from the north-west)
        const shade = cellImage((k, x, y) => {
            if (!isLand(terrain[k])) return [0, 0, 0, 0];
            const s = (H0(x - 1, y - 1) - H0(x + 1, y + 1)) * 2.6;
            return s > 0 ? [255, 250, 230, Math.min(150, s * 255)] : [20, 15, 30, Math.min(170, -s * 255)];
        });
        r.drawImage(shade, 0, 0, RW, RH);
        // 5. Snow on the highest peaks
        r.drawImage(cellImage((k) => (terrain[k] === 3 && hgt[k] > 1.05 ? [250, 252, 255, Math.min(220, (hgt[k] - 1.05) * 700)] : [0, 0, 0, 0])), 0, 0, RW, RH);
        // 6. Surf: a soft bright line where the sea meets the land
        r.drawImage(cellImage((k) => (terrain[k] === 0 && dist[k] === 0 ? [235, 250, 255, 150] : [0, 0, 0, 0])), 0, 0, RW, RH);
    }

    function paintMap(): void {
        // Only the nations: a see-through wash with a solid border, over the relief.
        const d = img.data;
        for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
            const k = idx(x, y), p = k * 4;
            const o = owner[k];
            if (o < 0) { d[p + 3] = 0; continue; }
            const c = nations[o].rgb;
            const edge = (x > 0 && owner[k - 1] !== o) || (x < GW - 1 && owner[k + 1] !== o) || (y > 0 && owner[k - GW] !== o) || (y < GH - 1 && owner[k + GW] !== o);
            const fort = fortMap[k] && fortMap[k] - 1 === o && (x + y) % 3 === 0;
            const m = edge ? 0.72 : fort ? 0.85 : 1;
            d[p] = c[0] * m; d[p + 1] = c[1] * m; d[p + 2] = c[2] * m;
            d[p + 3] = edge ? 240 : fort ? 150 : 110;
        }
        offCtx.putImageData(img, 0, 0);
        dirty = false;
    }

    // Camera over the map (in 1×-zoom canvas pixels).
    const cam = { x: 0, y: 0, z: 1 };
    const sxOf = (cellX: number): number => ((cellX + 0.5) * CELL - cam.x) * cam.z;
    const syOf = (cellY: number): number => ((cellY + 0.5) * CELL - cam.y) * cam.z;
    function clampCam(): void {
        // Free to drag past the edges, as long as a good piece of the map stays on screen.
        cam.z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.z));
        const vw = W / cam.z, vh = H / cam.z;
        cam.x = Math.max(-vw * 0.75, Math.min(W - vw * 0.25, cam.x));
        cam.y = Math.max(-vh * 0.75, Math.min(H - vh * 0.25, cam.y));
    }
    function zoomAt(factor: number, screenX = W / 2, screenY = H / 2): void {
        const wx = cam.x + screenX / cam.z, wy = cam.y + screenY / cam.z;
        cam.z *= factor;
        clampCam();
        cam.x = wx - screenX / cam.z;
        cam.y = wy - screenY / cam.z;
        clampCam();
    }

    function render(): void {
        if (dirty) paintMap();
        // Beyond the map edge: dark backdrop
        ctx.fillStyle = "#111827";
        ctx.fillRect(0, 0, W, H);
        if (reliefFor !== terrain || relief.width !== W * RS) buildRelief();
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(relief, -cam.x * cam.z, -cam.y * cam.z, W * cam.z, H * cam.z);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(off, -cam.x * cam.z, -cam.y * cam.z, W * cam.z, H * cam.z);
        ctx.imageSmoothingEnabled = true;
        // Buildings: a badge in the owner's colour with a white symbol
        for (const b of buildings) {
            const x = sxOf(b.x), y = syOf(b.y);
            if (x < -14 || y < -14 || x > W + 14 || y > H + 14) continue;
            drawBuilding(b, x, y, Math.max(6.5, Math.min(13, 5 + cam.z * 1.6)));
        }
        // Boats under way
        for (const bt of boats) {
            const i0 = Math.floor(bt.i), f = bt.i - i0;
            const a = bt.path[Math.min(i0, bt.path.length - 1)], c = bt.path[Math.min(i0 + 1, bt.path.length - 1)];
            const ax = a % GW, ay = Math.floor(a / GW), cx2 = c % GW, cy2 = Math.floor(c / GW);
            const x = sxOf(ax + (cx2 - ax) * f), y = syOf(ay + (cy2 - ay) * f);
            const dir = cx2 >= ax ? 1 : -1;
            const sz = Math.max(5, Math.min(10, 3 + cam.z * 1.4));
            ctx.fillStyle = `rgb(${nations[bt.owner].rgb.join(",")})`;
            ctx.strokeStyle = "#0a0817";
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(x - sz, y);
            ctx.lineTo(x + sz, y);
            ctx.lineTo(x + sz * 0.6, y + sz * 0.6);
            ctx.lineTo(x - sz * 0.6, y + sz * 0.6);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#f8fafc";
            ctx.beginPath();
            ctx.moveTo(x - dir * sz * 0.1, y - 1);
            ctx.lineTo(x - dir * sz * 0.1, y - sz * 1.3);
            ctx.lineTo(x + dir * sz * 0.8, y - 1);
            ctx.closePath();
            ctx.fill();
            if (cam.z >= 1.5 || bt.owner === 0) {
                ctx.font = canvasFont(9, 800);
                ctx.textAlign = "center";
                ctx.lineWidth = 2.5;
                ctx.strokeText(fmt(bt.troops), x, y - sz * 1.5);
                ctx.fillText(fmt(bt.troops), x, y - sz * 1.5);
            }
        }
        // Missiles in flight (high arc) and blasts
        for (const m of missiles) {
            const f = m.t / m.dur;
            const x = sxOf(m.sx + (m.tx - m.sx) * f), y = syOf(m.sy + (m.ty - m.sy) * f) - Math.sin(f * Math.PI) * 60;
            ctx.fillStyle = "#fde047";
            ctx.shadowColor = "#f97316";
            ctx.shadowBlur = 10;
            ctx.beginPath();
            ctx.arc(x, y, 3.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.shadowBlur = 0;
            // Target warning
            ctx.strokeStyle = `rgba(239, 68, 68, ${0.5 + 0.4 * Math.sin(tick)})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(sxOf(m.tx), syOf(m.ty), MISSILE_RADIUS * CELL * cam.z, 0, Math.PI * 2);
            ctx.stroke();
        }
        for (const bl of blasts) {
            const r = MISSILE_RADIUS * CELL * cam.z * (0.4 + bl.t / 14);
            const g = ctx.createRadialGradient(sxOf(bl.x), syOf(bl.y), 1, sxOf(bl.x), syOf(bl.y), r);
            g.addColorStop(0, `rgba(255, 251, 235, ${1 - bl.t / 14})`);
            g.addColorStop(0.5, `rgba(249, 115, 22, ${0.8 - bl.t / 18})`);
            g.addColorStop(1, "rgba(239, 68, 68, 0)");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(sxOf(bl.x), syOf(bl.y), r, 0, Math.PI * 2);
            ctx.fill();
        }
        // Nation labels: name and troops
        if (phase === "play" || phase === "over") {
            for (const n of nations) {
                if (!n.alive) continue;
                const size = Math.max(8, Math.min(22, Math.sqrt(n.cells) * 0.55 * cam.z));
                if (size < 9 && n.id !== 0) continue; // too small to read at this zoom
                const x = sxOf(n.cx), y = syOf(n.cy);
                if (x < -40 || y < -20 || x > W + 40 || y > H + 20) continue;
                ctx.textAlign = "center";
                ctx.font = canvasFont(size, 800);
                ctx.lineWidth = 3;
                ctx.strokeStyle = "rgba(10, 8, 23, 0.7)";
                ctx.fillStyle = "#ffffff";
                ctx.strokeText(n.name, x, y);
                ctx.fillText(n.name, x, y);
                ctx.font = canvasFont(size * 0.75, 700);
                ctx.strokeText(fmt(n.troops), x, y + size * 0.9);
                ctx.fillText(fmt(n.troops), x, y + size * 0.9);
            }
        }
        ctx.textAlign = "left";
        // Your stats + leaderboard
        const p = player();
        if (p && phase !== "menu") {
            ctx.fillStyle = "rgba(10, 8, 23, 0.7)";
            ctx.beginPath();
            ctx.roundRect(8, 8, 220, 58, 8);
            ctx.fill();
            ctx.fillStyle = CANVAS_COLORS.textPrimary;
            ctx.font = canvasFont(13, 800);
            ctx.fillText(`⚔ ${fmt(p.troops)} / ${fmt(cap(p))}`, 16, 28);
            ctx.fillText(`Gold ${Math.floor(p.gold)}  ·  Land ${((p.cells / landTotal) * 100).toFixed(1)}%`, 16, 48);
            ctx.fillStyle = "rgba(255, 255, 255, 0.15)";
            ctx.fillRect(16, 56, 200, 4);
            ctx.fillStyle = "#60a5fa";
            ctx.fillRect(16, 56, 200 * Math.min(1, p.cells / landTotal / WIN_SHARE), 4);
            // Leaderboard: top 8 (and you, wherever you are)
            const ranked = nations.filter((n) => n.alive).sort((a, b) => b.cells - a.cells);
            const myRank = ranked.findIndex((n) => n.id === 0);
            const rows: { n: Nation; rank: number }[] = ranked.slice(0, 8).map((n, i) => ({ n, rank: i + 1 }));
            if (myRank >= 8) rows.push({ n: ranked[myRank], rank: myRank + 1 });
            const LB = 226;
            ctx.fillStyle = "rgba(10, 8, 23, 0.7)";
            ctx.beginPath();
            ctx.roundRect(W - LB - 8, 52, LB, 30 + rows.length * 16, 8);
            ctx.fill();
            ctx.fillStyle = "rgba(242, 240, 251, 0.7)";
            ctx.font = canvasFont(10, 700);
            ctx.fillText(`${ranked.length} nations left`, W - LB, 66);
            ctx.textAlign = "right";
            ctx.fillText("land", W - 62, 66);
            ctx.fillText("gold", W - 16, 66);
            ctx.textAlign = "left";
            rows.forEach(({ n, rank }, i) => {
                const ry = 82 + i * 16;
                ctx.fillStyle = `rgb(${n.rgb.join(",")})`;
                ctx.fillRect(W - LB, ry - 9, 9, 9);
                ctx.fillStyle = n.id === 0 ? "#fde047" : CANVAS_COLORS.textPrimary;
                ctx.font = canvasFont(11, 700);
                const name = n.name.length > 13 ? `${n.name.slice(0, 12)}…` : n.name;
                ctx.fillText(`${rank}. ${name}`, W - LB + 14, ry);
                ctx.textAlign = "right";
                ctx.fillText(`${((n.cells / landTotal) * 100).toFixed(1)}%`, W - 62, ry);
                ctx.fillStyle = "#fde68a";
                ctx.fillText(fmt(n.gold), W - 16, ry);
                ctx.textAlign = "left";
            });
            // Your attacks in progress
            const mine = attacks.filter((a) => a.attacker === 0).slice(0, 6);
            mine.forEach((a, i) => {
                ctx.fillStyle = "rgba(10, 8, 23, 0.7)";
                ctx.fillRect(8, 72 + i * 18, 200, 16);
                ctx.fillStyle = "#fca5a5";
                ctx.font = canvasFont(11, 700);
                ctx.fillText(`→ ${a.target === NEUTRAL ? "Wilderness" : nations[a.target].name}: ${fmt(a.troops)}`, 14, 84 + i * 18);
            });
        }
        if (toast) {
            ctx.globalAlpha = Math.min(1, (40 - toast.t) / 10);
            ctx.font = canvasFont(16, 800);
            ctx.textAlign = "center";
            const w = ctx.measureText(toast.text).width + 30;
            ctx.fillStyle = "rgba(10, 8, 23, 0.8)";
            ctx.beginPath();
            ctx.roundRect(W / 2 - w / 2, H - 46, w, 32, 16);
            ctx.fill();
            ctx.fillStyle = "#fde68a";
            ctx.fillText(toast.text, W / 2, H - 24);
            ctx.textAlign = "left";
            ctx.globalAlpha = 1;
        }
        if (phase === "spawn") toast = toast ?? { text: "Click on land to choose your starting spot", t: 0 };
    }

    /** Clear building icons: owner-coloured badge, white symbol drawn as shapes. */
    function drawBuilding(b: Building, x: number, y: number, r: number): void {
        const col = nations[b.owner].rgb;
        ctx.save();
        ctx.translate(x, y);
        ctx.fillStyle = "rgba(10, 8, 23, 0.55)";
        ctx.beginPath();
        ctx.arc(1, 1.5, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgb(${col.map((v) => Math.round(v * 0.7)).join(",")})`;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = Math.max(1.2, r * 0.16);
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        const s2 = r * 0.6;
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = Math.max(1, r * 0.16);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        if (b.kind === "city") {
            // House: roof + body
            ctx.moveTo(-s2, -s2 * 0.05);
            ctx.lineTo(0, -s2 * 0.95);
            ctx.lineTo(s2, -s2 * 0.05);
            ctx.closePath();
            ctx.fill();
            ctx.fillRect(-s2 * 0.7, -s2 * 0.1, s2 * 1.4, s2 * 0.95);
            ctx.fillStyle = `rgb(${col.map((v) => Math.round(v * 0.7)).join(",")})`;
            ctx.fillRect(-s2 * 0.18, s2 * 0.3, s2 * 0.36, s2 * 0.55);
        } else if (b.kind === "fort") {
            // Shield
            ctx.moveTo(0, -s2);
            ctx.lineTo(s2 * 0.85, -s2 * 0.6);
            ctx.quadraticCurveTo(s2 * 0.8, s2 * 0.5, 0, s2);
            ctx.quadraticCurveTo(-s2 * 0.8, s2 * 0.5, -s2 * 0.85, -s2 * 0.6);
            ctx.closePath();
            ctx.fill();
        } else if (b.kind === "port") {
            // Anchor
            ctx.arc(0, -s2 * 0.62, s2 * 0.25, 0, Math.PI * 2);
            ctx.moveTo(0, -s2 * 0.37);
            ctx.lineTo(0, s2 * 0.85);
            ctx.moveTo(-s2 * 0.45, -s2 * 0.15);
            ctx.lineTo(s2 * 0.45, -s2 * 0.15);
            ctx.moveTo(-s2 * 0.8, s2 * 0.2);
            ctx.quadraticCurveTo(-s2 * 0.6, s2 * 0.95, 0, s2 * 0.85);
            ctx.quadraticCurveTo(s2 * 0.6, s2 * 0.95, s2 * 0.8, s2 * 0.2);
            ctx.stroke();
        } else if (b.kind === "mine") {
            // Pickaxe
            ctx.moveTo(-s2 * 0.7, s2 * 0.8);
            ctx.lineTo(s2 * 0.35, -s2 * 0.25);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-s2 * 0.35, -s2 * 0.75);
            ctx.quadraticCurveTo(s2 * 0.55, -s2 * 0.75, s2 * 0.8, s2 * 0.3);
            ctx.stroke();
            ctx.fillStyle = "#fde047";
            ctx.beginPath();
            ctx.arc(-s2 * 0.55, -s2 * 0.25, s2 * 0.18, 0, Math.PI * 2);
            ctx.fill();
        } else {
            // Rocket
            ctx.moveTo(0, -s2);
            ctx.quadraticCurveTo(s2 * 0.45, -s2 * 0.4, s2 * 0.32, s2 * 0.45);
            ctx.lineTo(-s2 * 0.32, s2 * 0.45);
            ctx.quadraticCurveTo(-s2 * 0.45, -s2 * 0.4, 0, -s2);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(-s2 * 0.32, s2 * 0.1);
            ctx.lineTo(-s2 * 0.7, s2 * 0.75);
            ctx.lineTo(-s2 * 0.3, s2 * 0.45);
            ctx.moveTo(s2 * 0.32, s2 * 0.1);
            ctx.lineTo(s2 * 0.7, s2 * 0.75);
            ctx.lineTo(s2 * 0.3, s2 * 0.45);
            ctx.fill();
            if (b.cd > 0) {
                // Reload ring
                ctx.strokeStyle = "#fde047";
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(0, 0, r + 2.5, -Math.PI / 2, -Math.PI / 2 + (1 - b.cd / SILO_RELOAD) * Math.PI * 2);
                ctx.stroke();
            }
        }
        ctx.restore();
    }

    // --- Input ------------------------------------------------------------------------

    function toCanvas(e: { clientX: number; clientY: number }): { x: number; y: number } {
        const rect = canvas.getBoundingClientRect();
        return { x: ((e.clientX - rect.left) / rect.width) * W, y: ((e.clientY - rect.top) / rect.height) * H };
    }
    function cellAt(e: PointerEvent): { x: number; y: number } {
        const s2 = toCanvas(e);
        return { x: Math.floor((cam.x + s2.x / cam.z) / CELL), y: Math.floor((cam.y + s2.y / cam.z) / CELL) };
    }

    // Press and release without moving = a click (attack / build / spawn); drag = move the map.
    let press: { x: number; y: number; camX: number; camY: number; moved: boolean } | null = null;
    // Two fingers = pinch to zoom.
    const touches = new Map<number, { x: number; y: number }>();
    let pinchDist = 0;
    canvas.addEventListener("pointerdown", (e) => {
        canvas.setPointerCapture(e.pointerId);
        const s2 = toCanvas(e);
        touches.set(e.pointerId, s2);
        if (touches.size === 2) {
            const [a, b2] = [...touches.values()];
            pinchDist = Math.hypot(a.x - b2.x, a.y - b2.y);
            if (press) press.moved = true; // a pinch is never a click
            return;
        }
        press = { x: s2.x, y: s2.y, camX: cam.x, camY: cam.y, moved: false };
    });
    canvas.addEventListener("pointermove", (e) => {
        if (touches.has(e.pointerId)) touches.set(e.pointerId, toCanvas(e));
        if (touches.size === 2) {
            const [a, b2] = [...touches.values()];
            const d = Math.hypot(a.x - b2.x, a.y - b2.y);
            if (pinchDist > 0 && d > 0) zoomAt(d / pinchDist, (a.x + b2.x) / 2, (a.y + b2.y) / 2);
            pinchDist = d;
            return;
        }
        if (!press) return;
        const s2 = toCanvas(e);
        if (Math.hypot(s2.x - press.x, s2.y - press.y) > 6) press.moved = true;
        if (press.moved) {
            cam.x = press.camX - (s2.x - press.x) / cam.z;
            cam.y = press.camY - (s2.y - press.y) / cam.z;
            clampCam();
        }
    });
    canvas.addEventListener("pointercancel", (e) => { press = null; touches.delete(e.pointerId); });
    canvas.addEventListener("wheel", (e) => {
        e.preventDefault();
        const s2 = toCanvas(e);
        zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, s2.x, s2.y);
    }, { passive: false });
    canvas.addEventListener("pointerup", (e) => {
        touches.delete(e.pointerId);
        if (touches.size > 0) { if (press) press.moved = true; return; }
        const wasDrag = press?.moved;
        press = null;
        if (wasDrag) return;
        handleClick(e);
    });

    function handleClick(e: PointerEvent): void {
        const { x, y } = cellAt(e);
        if (x < 0 || y < 0 || x >= GW || y >= GH) return;
        const k = idx(x, y);
        if (phase === "spawn") {
            if (!isLand(terrain[k])) { toast = { text: "That's water — pick land", t: 0 }; return; }
            spawnAll(x, y);
            dirty = true;
            return;
        }
        if (phase !== "play" || pause.paused) return;
        const p = player();
        if (buildMode === "missile") {
            if (fireMissile(p, x, y)) { buildMode = null; toast = { text: "Missile away!", t: 0 }; playPop(); }
            else toast = { text: "No silo ready (or not enough gold)", t: 0 };
            updateControls();
            return;
        }
        if (buildMode) {
            if (tryBuild(p, buildMode, x, y)) buildMode = null;
            updateControls();
            return;
        }
        if (!isLand(terrain[k])) { toast = { text: countOf(0, "port") ? "Click the land you want to invade, not the water" : "Can't attack across water — build a Port", t: 0 }; return; }
        const target = owner[k];
        if (target === 0) { toast = { text: "That's your land — click beyond your border", t: 0 }; return; }
        const troops = Math.floor(p.troops * ratio());
        if (troops < 10) { toast = { text: "Not enough troops yet", t: 0 }; return; }
        // Wilderness that isn't joined to our land (an island) is only reachable by boat.
        const overland = target !== NEUTRAL || wildConnected(0, k);
        if (!overland || !launch(0, target, troops, x, y)) {
            // Not on our border: go by boat if we have a port.
            if (countOf(0, "port") > 0) {
                if (boats.filter((b) => b.owner === 0).length >= MAX_BOATS) { toast = { text: `All ${MAX_BOATS} boats are at sea`, t: 0 }; return; }
                if (sendBoat(0, x, y, troops)) { toast = { text: `Boat away with ${fmt(troops)} troops!`, t: 0 }; playPop(); updateControls(); }
                else toast = { text: "No water route from your ports to that shore", t: 0 };
                return;
            }
            toast = { text: `${target === NEUTRAL ? "That land isn't joined to yours" : `${nations[target].name} doesn't border you`} — build a Port to get there by boat`, t: 0 };
            return;
        }
        playPop();
        updateControls();
    }

    // Difficulty and map size choices on the start screen
    const diffRow = $<HTMLDivElement>(shadow, "#diffRow");
    const sizeRow = $<HTMLDivElement>(shadow, "#sizeRow");
    function renderSetup(): void {
        diffRow.innerHTML = (Object.keys(DIFFS) as Diff[]).map((d) => `<button data-diff="${d}" class="setup-btn${d === diff ? " active" : ""}">${DIFFS[d].label}</button>`).join("");
        sizeRow.innerHTML = (Object.keys(MAP_SIZES) as MapSize[]).map((z) => `<button data-size="${z}" class="setup-btn${z === size ? " active" : ""}">${MAP_SIZES[z].label}</button>`).join("");
    }
    diffRow.addEventListener("click", (e) => {
        const b2 = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-diff]");
        if (!b2) return;
        diff = b2.dataset.diff as Diff;
        savePref("voidly-progress:domination-front-diff", diff);
        renderSetup();
    });
    sizeRow.addEventListener("click", (e) => {
        const b2 = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-size]");
        if (!b2) return;
        size = b2.dataset.size as MapSize;
        savePref("voidly-progress:domination-front-size", size);
        renderSetup();
    });
    renderSetup();

    ratioEl.addEventListener("input", updateControls);
    missileBtn.addEventListener("click", () => { buildMode = buildMode === "missile" ? null : "missile"; updateControls(); });
    const onKey = (e: KeyboardEvent): void => {
        if (e.code === "Escape" && buildMode) { buildMode = null; updateControls(); }
        if (phase !== "play") return;
        const step = e.code === "BracketRight" || e.code === "Equal" ? 10 : e.code === "BracketLeft" || e.code === "Minus" ? -10 : 0;
        if (step) { ratioEl.value = String(Math.max(10, Math.min(100, Number(ratioEl.value) + step))); updateControls(); }
    };
    document.addEventListener("keydown", onKey);
    actionBtn.addEventListener("click", newWorld);

    // ?demo: test hook for automated checks.
    if (new URLSearchParams(location.search).has("demo")) {
        (window as unknown as { __df: unknown }).__df = {
            state: () => ({ phase, nations: nations.map((n) => ({ name: n.name, cells: n.cells, troops: Math.round(n.troops), gold: Math.round(n.gold), alive: n.alive })), boats: boats.length, missiles: missiles.length, buildings: buildings.map((b) => ({ kind: b.kind, owner: b.owner, x: b.x, y: b.y })), rivers: terrain.reduce((a2, t) => a2 + (t === RIVER ? 1 : 0), 0) }),
            gold: (g: number) => { nations[0].gold += g; },
            boat: (x: number, y: number) => sendBoat(0, x, y, Math.floor(nations[0].troops * 0.5)),
            islandSpot: () => { for (let k = GW; k < GW * (GH - 1); k += 3) if (owner[k] === NEUTRAL && coastal(k) && !wildConnected(0, k)) return [k % GW, Math.floor(k / GW)]; return null; },
            missileTest: () => {
                // Give us a ready silo and fire at a bot's building; report before/after.
                const me = nations[0];
                const mine = (() => { for (let k = 0; k < GW * GH; k++) if (owner[k] === 0) return k; return -1; })();
                buildings.push({ kind: "silo", owner: 0, x: mine % GW, y: Math.floor(mine / GW), cd: 0 });
                me.gold += MISSILE_COST;
                const target = buildings.find((b) => b.owner > 0);
                if (!target) return null;
                const victim = nations[target.owner];
                const before = Math.round(victim.troops);
                fireMissile(me, target.x, target.y);
                return { victim: victim.id, before, tx: target.x, ty: target.y, kind: target.kind, ref: buildings.indexOf(target) };
            },
            troopsOf: (i: number) => Math.round(nations[i].troops),
            buildingAt: (x: number, y: number) => buildings.some((b) => b.x === x && b.y === y),
            giveMeBuildingOf: () => {
                // Hand us a bot's city/mine cell to check capture (sets ownership as if conquered).
                const b = buildings.find((x) => x.owner > 0 && x.kind !== "fort");
                if (!b) return null;
                const kind = b.kind, from = b.owner;
                owner[idx(b.x, b.y)] = 0;
                syncBuildings();
                return { kind, from, nowOwner: b.owner, stillThere: buildings.includes(b) };
            },
            troops: (t: number) => { nations[0].troops += t; },
            coastalOwned: () => { for (let k = 0; k < GW * GH; k++) if (owner[k] === 0 && coastal(k)) return [k % GW, Math.floor(k / GW)]; return null; },
            ownedCell: () => { for (let k = 0; k < GW * GH; k++) if (owner[k] === 0) return [k % GW, Math.floor(k / GW)]; return null; },
            farCoast: () => {
                // A rival's coastal cell that doesn't touch us
                for (let k = 0; k < GW * GH; k++) if (owner[k] > 0 && coastal(k) && !borders(0, owner[k])) return [k % GW, Math.floor(k / GW), owner[k]];
                return null;
            },
            landSpot: () => { for (let k = GW * 40; k < GW * GH; k += 37) if (isLand(terrain[k]) && coastal(k)) return [k % GW, Math.floor(k / GW)]; return null; },
        };
    }

    // Menu backdrop: a world to look at.
    setMapSize(size);
    terrain = generateTerrain(Math.floor(Math.random() * 1e9));
    owner = new Int8Array(GW * GH).fill(NEUTRAL);
    fortMap = new Uint8Array(GW * GH);
    nations = nationList(MAP_SIZES[size].bots).map((n, i) => ({ id: i, name: n.name, rgb: n.rgb, troops: 0, gold: 0, cells: 0, alive: true, bot: i > 0, cx: 0, cy: 0, nextThink: 0 }));
    bestEl.textContent = `Worlds conquered: ${getHighScore(BEST_KEY) ?? 0}`;
    updateControls();
    render();

    // Survive a reload: the whole war. Terrain is rebuilt from its seed; the owner map is
    // stored run-length encoded (territories are big blobs, so it stays small).
    const packOwner = (o: Int8Array): number[] => {
        const out: number[] = [];
        for (let k = 0; k < o.length;) { let n = 1; while (k + n < o.length && o[k + n] === o[k]) n++; out.push(o[k], n); k += n; }
        return out;
    };
    const unpackOwner = (runs: number[], len: number) => {
        const o = new Int8Array(len).fill(NEUTRAL);
        let k = 0;
        for (let i = 0; i + 1 < runs.length && k < len; i += 2) { o.fill(runs[i], k, Math.min(len, k + runs[i + 1])); k += runs[i + 1]; }
        return o;
    };
    interface Saved {
        size: MapSize; diff: Diff; seed: number; owner: number[]; nations: Nation[]; attacks: Attack[]; buildings: Building[];
        boats: Boat[]; missiles: Missile[]; tick: number; cam: { x: number; y: number; z: number };
    }
    const saved = loadGame<Saved>("domination-front");
    if (saved && saved.size in MAP_SIZES && Array.isArray(saved.nations) && Array.isArray(saved.owner)) {
        size = saved.size;
        diff = saved.diff in DIFFS ? saved.diff : diff;
        setMapSize(size);
        terrainSeed = saved.seed;
        terrain = generateTerrain(terrainSeed);
        landTotal = terrain.reduce((a, t) => a + (isLand(t) ? 1 : 0), 0);
        owner = unpackOwner(saved.owner, GW * GH);
        ({ nations, attacks, buildings, boats, missiles, tick } = saved);
        Object.assign(cam, saved.cam);
        rebuildForts();
        blasts = [];
        buildMode = null;
        phase = "play";
        popupEl.classList.add("hidden");
        dirty = true;
        recount();
        updateControls();
        run();
        pause.pause();
    }
    const keeper = autoSave<Saved>("domination-front", () => (phase === "play"
        ? { size, diff, seed: terrainSeed, owner: packOwner(owner), nations, attacks, buildings, boats, missiles, tick, cam: { ...cam } }
        : phase === "spawn" ? undefined : null), 4000);

    return () => {
        keeper.stop();
        if (rafId !== null) cancelAnimationFrame(rafId);
        pause.destroy();
        document.removeEventListener("keydown", onKey);
        destroyCanvas();
    };
}
