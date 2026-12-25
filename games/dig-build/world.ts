// Dig & Build's world: tiles, generation from a seed, light, and a compact
// save that stores only the tiles you've changed.

export const WW = 400; // world width in tiles
export const WH = 170; // world height in tiles
export const SURFACE = 48; // rough ground level

export const Tile = { AIR: 0, DIRT: 1, GRASS: 2, STONE: 3, SAND: 4, LOG: 5, LEAVES: 6, PLANKS: 7, COAL: 8, COPPER: 9, IRON: 10, GOLD: 11, CRYSTAL: 12, BEDROCK: 13, LAVA: 14, TORCH: 15, BENCH: 16, FURNACE: 17, ANVIL: 18, LADDER: 19, GLASS: 20, BRICK: 21, MUSHROOM: 22, HEART: 23 } as const;
export type Tile = (typeof Tile)[keyof typeof Tile];

export interface TileInfo {
    name: string;
    color: string;
    dots: string;
    solid: boolean;
    /** Seconds to dig with a speed-1 pickaxe; 0 can't be dug. */
    hard: number;
    /** Pickaxe tier needed. */
    tier: number;
    drop: string;
    light: number;
}

const t = (name: string, color: string, dots: string, solid: boolean, hard: number, tier: number, drop: string, light = 0): TileInfo => ({ name, color, dots, solid, hard, tier, drop, light });

export const TILES: TileInfo[] = [
    t("Air", "", "", false, 0, 0, ""),
    t("Dirt", "#8b5a35", "#9c6a42", true, 0.5, 0, "dirt"),
    t("Grass", "#8b5a35", "#5fbf4a", true, 0.6, 0, "dirt"),
    t("Stone", "#6f7380", "#858a97", true, 1.4, 1, "stone"),
    t("Sand", "#e5cf8a", "#d6bd73", true, 0.45, 0, "sand"),
    t("Log", "#7a4a28", "#5f3a1f", false, 1, 0, "wood"),
    t("Leaves", "#3f9a4a", "#55b45e", false, 0.2, 0, ""),
    t("Planks", "#b9874f", "#9c6f3c", true, 0.8, 0, "planks"),
    t("Coal", "#5f636e", "#1f2228", true, 1.6, 1, "coal"),
    t("Copper", "#6f7380", "#e08a4a", true, 1.8, 1, "copper"),
    t("Iron", "#6f7380", "#d8c7b8", true, 2.2, 2, "iron"),
    t("Gold", "#6f7380", "#facc15", true, 2.6, 3, "gold"),
    t("Crystal", "#4a3f6b", "#c084fc", true, 3, 4, "crystal", 6),
    t("Bedrock", "#22202a", "#33303d", true, 0, 9, ""),
    t("Lava", "#e4572e", "#fbbf24", false, 0, 9, "", 13),
    t("Torch", "", "#fbbf24", false, 0.1, 0, "torch", 14),
    t("Workbench", "", "#b9874f", false, 0.5, 0, "bench"),
    t("Furnace", "", "#9ca3af", false, 0.8, 0, "furnace", 6),
    t("Anvil", "", "#64748b", false, 0.8, 0, "anvil"),
    t("Ladder", "", "#b9874f", false, 0.3, 0, "ladder"),
    t("Glass", "#bfe6f5", "#e6f7ff", true, 0.3, 0, "glass"),
    t("Brick", "#8d8f9c", "#6b6d79", true, 1.6, 1, "brick"),
    t("Mushroom", "", "#f87171", false, 0.1, 0, "mushroom", 3),
    t("Life Heart", "", "#f43f5e", false, 0.6, 0, "heart", 8),
];

export const solidAt = (w: Uint8Array, x: number, y: number): boolean => x < 0 || x >= WW || y >= WH || (y >= 0 && TILES[w[y * WW + x]].solid);

function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let q = Math.imul(a ^ (a >>> 15), 1 | a);
        q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q;
        return ((q ^ (q >>> 14)) >>> 0) / 4294967296;
    };
}

/** Smooth 2D value noise in 0..1. */
function noise2(seed: number): (x: number, y: number) => number {
    const h = (x: number, y: number): number => {
        let n = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
        n = Math.imul(n ^ (n >>> 13), 1274126177);
        return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
    };
    return (x, y) => {
        const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
        const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
        const a = h(x0, y0) + (h(x0 + 1, y0) - h(x0, y0)) * sx, b = h(x0, y0 + 1) + (h(x0 + 1, y0 + 1) - h(x0, y0 + 1)) * sx;
        return a + (b - a) * sy;
    };
}

export interface World { t: Uint8Array; base: Uint8Array; top: Int16Array; seed: number; spawn: [number, number] }

export function generate(seed: number): World {
    const w = new Uint8Array(WW * WH), r = rng(seed), n = noise2(seed), cave = noise2(seed + 1), cave2 = noise2(seed + 2), ore = noise2(seed + 3);
    const ground = new Int16Array(WW);
    const desert0 = 30 + Math.floor(r() * 60), desert1 = desert0 + 55;
    for (let x = 0; x < WW; x++) {
        const hill = n(x / 40, 0.5) * 18 + n(x / 12, 3.5) * 5;
        ground[x] = Math.round(SURFACE - 8 + hill);
    }
    const set = (x: number, y: number, v: number): void => { if (x >= 0 && y >= 0 && x < WW && y < WH) w[y * WW + x] = v; };
    const get = (x: number, y: number): number => (x >= 0 && y >= 0 && x < WW && y < WH ? w[y * WW + x] : Tile.BEDROCK);
    for (let x = 0; x < WW; x++) {
        const g = ground[x], desert = x > desert0 && x < desert1;
        for (let y = g; y < WH; y++) {
            const d = y - g;
            let v: number = d === 0 ? (desert ? Tile.SAND : Tile.GRASS) : d < 5 + n(x / 9, 9) * 5 ? (desert ? Tile.SAND : Tile.DIRT) : Tile.STONE;
            if (v === Tile.STONE && n(x / 7, y / 7 + 40) > 0.72 && y < 100) v = Tile.DIRT;
            w[y * WW + x] = v;
        }
    }
    // Caves: winding tunnels where two noises agree, bigger deeper down.
    for (let y = 0; y < WH; y++) for (let x = 0; x < WW; x++) {
        const depth = y - ground[x];
        if (depth < 6) continue;
        const k = Math.min(1, depth / 60);
        const a = Math.abs(cave(x / 22, y / 13) - 0.5), b = cave2(x / 30, y / 30);
        if (a < 0.035 + 0.04 * k || b > 0.78 - k * 0.06) w[y * WW + x] = Tile.AIR;
    }
    // A few tunnels down from the surface so caves are easy to find.
    for (let i = 0; i < 7; i++) {
        let x = 20 + r() * (WW - 40), y = ground[Math.floor(x)];
        let dir = Math.PI / 2 + (r() - 0.5);
        for (let s = 0; s < 70 + r() * 60; s++) {
            for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a * a + b * b < 2.5) set(Math.round(x + a), Math.round(y + b), Tile.AIR);
            x += Math.cos(dir);
            y += Math.sin(dir) * 0.8;
            dir += (r() - 0.5) * 0.5;
            dir = Math.max(0.3, Math.min(Math.PI - 0.3, dir));
        }
    }
    // Ores in blobs, by depth.
    const veins: [number, number, number, number][] = [[Tile.COAL, 10, 170, 0.71], [Tile.COPPER, 14, 170, 0.72], [Tile.IRON, 45, 170, 0.74], [Tile.GOLD, 75, 170, 0.76], [Tile.CRYSTAL, 90, 170, 0.725]];
    veins.forEach(([tile, from, to, cut], k) => {
        for (let y = 0; y < WH; y++) for (let x = 0; x < WW; x++) {
            const depth = y - ground[x];
            if (depth < from || depth > to || w[y * WW + x] !== Tile.STONE) continue;
            if (ore(x / 3.2 + k * 50, y / 3.2) > cut + (1 - Math.min(1, (depth - from) / 40)) * 0.06) w[y * WW + x] = tile;
        }
    });
    // Lava lakes at the bottom of deep caves.
    for (let y = WH - 30; y < WH - 2; y++) for (let x = 0; x < WW; x++) if (w[y * WW + x] === Tile.AIR && solidAt(w, x, y + 1) && n(x / 15, 70) > 0.55) w[y * WW + x] = Tile.LAVA;
    for (let x = 0; x < WW; x++) { set(x, WH - 1, Tile.BEDROCK); set(x, WH - 2, Tile.BEDROCK); if (r() < 0.5) set(x, WH - 3, Tile.BEDROCK); }
    // Trees, mushrooms and life hearts.
    for (let x = 3; x < WW - 3; x++) {
        const g = ground[x];
        if (get(x, g) === Tile.GRASS && get(x, g - 1) === Tile.AIR && r() < 0.13 && get(x - 1, g - 1) !== Tile.LOG && get(x - 2, g - 1) !== Tile.LOG) {
            const h = 4 + Math.floor(r() * 4);
            for (let y = 1; y <= h; y++) set(x, g - y, Tile.LOG);
            for (let a = -2; a <= 2; a++) for (let b = -2; b <= 1; b++) if (Math.abs(a) + Math.abs(b) < 4 && get(x + a, g - h + b) === Tile.AIR) set(x + a, g - h + b, Tile.LEAVES);
        }
    }
    let hearts = 0;
    for (let i = 0; i < 6000 && hearts < 14; i++) {
        const x = 4 + Math.floor(r() * (WW - 8)), y = ground[x] + 25 + Math.floor(r() * (WH - ground[x] - 32));
        if (get(x, y) === Tile.AIR && solidAt(w, x, y + 1) && get(x, y - 1) === Tile.AIR) { set(x, y, Tile.HEART); hearts++; }
    }
    for (let i = 0; i < 30000; i++) {
        const x = Math.floor(r() * WW), y = Math.floor(r() * (WH - 3));
        if (get(x, y) === Tile.AIR && get(x, y + 1) !== Tile.AIR && TILES[get(x, y + 1)].solid && y > ground[x] + 3 && r() < 0.5) set(x, y, Tile.MUSHROOM);
    }
    // Spawn in the middle, on the ground, with a clear patch.
    const sx = WW >> 1;
    for (let y = ground[sx] - 6; y < ground[sx]; y++) for (let x = sx - 2; x <= sx + 2; x++) set(x, y, Tile.AIR);
    const top = new Int16Array(WW);
    for (let x = 0; x < WW; x++) top[x] = columnTop(w, x);
    return { t: w, base: w.slice(), top, seed, spawn: [sx, ground[sx] - 1] };
}

/** First tile in a column that blocks sunlight. */
export function columnTop(w: Uint8Array, x: number): number {
    for (let y = 0; y < WH; y++) { const v = w[y * WW + x]; if (TILES[v].solid || v === Tile.LEAVES) return y; }
    return WH;
}

// --- Saving changed tiles: "skip.values," runs in base 36 -------------------

export function diff(w: World): string {
    const out: string[] = [];
    let i = 0;
    const n = w.t.length;
    while (i < n) {
        let skip = 0;
        while (i < n && w.t[i] === w.base[i]) { skip++; i++; }
        if (i >= n) break;
        let vals = "";
        while (i < n && w.t[i] !== w.base[i]) { vals += w.t[i].toString(36); i++; }
        out.push(`${skip.toString(36)}.${vals}`);
    }
    return out.join(",");
}

export function applyDiff(w: World, s: string): void {
    if (!s) return;
    let i = 0;
    for (const part of s.split(",")) {
        const [skip, vals] = part.split(".");
        i += parseInt(skip, 36);
        for (const c of vals) { if (i < w.t.length) w.t[i] = parseInt(c, 36); i++; }
    }
    for (let x = 0; x < WW; x++) w.top[x] = columnTop(w.t, x);
}
