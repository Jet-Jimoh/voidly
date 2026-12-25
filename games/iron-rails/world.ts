// Turns the map data into something the game can use: positions in
// kilometres, the shape of every region, which regions touch, and whether a
// point is land or water.
//
// Region shapes come from the cities: every bit of land belongs to whichever
// city is closest, and a region is all the land its cities own. That gives
// borders in roughly the right places without storing real outlines.

export type MapId = "na" | "eu";

export interface MapData {
    id: MapId;
    name: string;
    /** Centre of the projection and the latitude whose scale is kept true. */
    lonC: number;
    latC: number;
    latRef: number;
    /** Flat lon,lat lists. */
    land: number[][];
    water: number[][];
    /** One line per region: "Country|Region|City lon lat size, City lon lat size". */
    regions: string;
}

export interface City {
    i: number;
    id: string;
    name: string;
    map: MapId;
    region: number;
    x: number;
    y: number;
    size: number;
}

export interface Region {
    i: number;
    id: string;
    name: string;
    country: string;
    map: MapId;
    cities: number[];
    /** Regions you can expand into from here. */
    next: number[];
    /** Flat x,y polygons, one per city. */
    cells: number[][];
    /** Where its name goes. */
    lx: number;
    ly: number;
}

export interface WorldMap {
    id: MapId;
    name: string;
    land: number[][];
    water: number[][];
    regions: number[];
    cities: number[];
    box: { x0: number; y0: number; x1: number; y1: number };
    /** Border lines between regions (thin) and between countries (thick): flat x1,y1,x2,y2 lists. */
    borders: number[];
    countryBorders: number[];
}

export interface World {
    cities: City[];
    regions: Region[];
    maps: Record<MapId, WorldMap>;
    city: Map<string, number>;
    region: Map<string, number>;
}

const KM_PER_DEG = 111.2;

export function buildWorld(datas: MapData[]): World {
    const cities: City[] = [];
    const regions: Region[] = [];
    const maps = {} as Record<MapId, WorldMap>;
    for (const d of datas) {
        const kx = KM_PER_DEG * Math.cos((d.latRef * Math.PI) / 180);
        const px = (lon: number): number => (lon - d.lonC) * kx;
        const py = (lat: number): number => (d.latC - lat) * KM_PER_DEG;
        const proj = (flat: number[]): number[] => flat.map((v, k) => (k % 2 === 0 ? px(v) : py(v)));
        const map: WorldMap = { id: d.id, name: d.name, land: d.land.map(proj), water: d.water.map(proj), regions: [], cities: [], box: { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 }, borders: [], countryBorders: [] };
        for (const poly of map.land) {
            for (let k = 0; k < poly.length; k += 2) {
                map.box.x0 = Math.min(map.box.x0, poly[k]);
                map.box.x1 = Math.max(map.box.x1, poly[k]);
                map.box.y0 = Math.min(map.box.y0, poly[k + 1]);
                map.box.y1 = Math.max(map.box.y1, poly[k + 1]);
            }
        }
        for (const line of d.regions.trim().split("\n")) {
            const [country, name, list] = line.split("|");
            const r: Region = { i: regions.length, id: `${d.id}:${name}`, name, country, map: d.id, cities: [], next: [], cells: [], lx: 0, ly: 0 };
            for (const part of list.split(",")) {
                const m = part.trim().match(/^(.+) (-?[\d.]+) (-?[\d.]+) (\d)$/);
                if (!m) throw new Error(`Bad city: ${part}`);
                const c: City = { i: cities.length, id: `${d.id}:${m[1]}`, name: m[1], map: d.id, region: r.i, x: px(+m[2]), y: py(+m[3]), size: +m[4] };
                cities.push(c);
                r.cities.push(c.i);
                map.cities.push(c.i);
            }
            r.lx = r.cities.reduce((s, c) => s + cities[c].x, 0) / r.cities.length;
            r.ly = r.cities.reduce((s, c) => s + cities[c].y, 0) / r.cities.length;
            regions.push(r);
            map.regions.push(r.i);
        }
        // The coastline is rough, so a port can land just offshore: move it onto the nearest land.
        for (const i of map.cities) snapToLand(map, cities[i]);
        maps[d.id] = map;
        cutCells(map, cities, regions);
    }
    return {
        cities,
        regions,
        maps,
        city: new Map(cities.map((c) => [c.id, c.i])),
        region: new Map(regions.map((r) => [r.id, r.i])),
    };
}

/** Works out each city's patch of land and, from those, the borders and neighbours. */
function cutCells(map: WorldMap, cities: City[], regions: Region[]): void {
    const pad = 400;
    const { x0, y0, x1, y1 } = map.box;
    const ids = map.cities;
    const touching = new Map<string, boolean>(); // "r1:r2" -> shares a border on land
    for (const i of ids) {
        const a = cities[i];
        let xs = [x0 - pad, x1 + pad, x1 + pad, x0 - pad];
        let ys = [y0 - pad, y0 - pad, y1 + pad, y1 + pad];
        let labs = [-1, -1, -1, -1];
        const others = ids.filter((j) => j !== i).sort((p, q) => dist2(a, cities[p]) - dist2(a, cities[q]));
        for (const j of others) {
            const b = cities[j];
            let reach = 0;
            for (let k = 0; k < xs.length; k++) reach = Math.max(reach, (xs[k] - a.x) ** 2 + (ys[k] - a.y) ** 2);
            if (dist2(a, b) / 4 > reach) break;
            // Keep the side of the halfway line nearer to a.
            const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, nx = b.x - a.x, ny = b.y - a.y;
            const inside = (k: number): boolean => (xs[k] - mx) * nx + (ys[k] - my) * ny <= 0;
            const nxs: number[] = [], nys: number[] = [], nlabs: number[] = [];
            for (let k = 0; k < xs.length; k++) {
                const k2 = (k + 1) % xs.length;
                const pIn = inside(k), qIn = inside(k2);
                const cross = (): void => {
                    const dp = (xs[k] - mx) * nx + (ys[k] - my) * ny, dq = (xs[k2] - mx) * nx + (ys[k2] - my) * ny;
                    const t = dp / (dp - dq);
                    nxs.push(xs[k] + (xs[k2] - xs[k]) * t);
                    nys.push(ys[k] + (ys[k2] - ys[k]) * t);
                };
                if (pIn) {
                    nxs.push(xs[k]); nys.push(ys[k]); nlabs.push(labs[k]);
                    if (!qIn) { cross(); nlabs.push(j); }
                } else if (qIn) {
                    cross(); nlabs.push(labs[k]);
                }
            }
            xs = nxs; ys = nys; labs = nlabs;
            if (xs.length < 3) break;
        }
        const cell: number[] = [];
        for (let k = 0; k < xs.length; k++) cell.push(xs[k], ys[k]);
        regions[a.region].cells.push(cell);
        // Borders: each shared edge is seen from both sides; keep it once.
        for (let k = 0; k < xs.length; k++) {
            const j = labs[k];
            if (j < i) continue;
            const ra = regions[a.region], rb = regions[cities[j].region];
            if (ra === rb) continue;
            const k2 = (k + 1) % xs.length;
            const seg = [xs[k], ys[k], xs[k2], ys[k2]];
            (ra.country === rb.country ? map.borders : map.countryBorders).push(...seg);
            let onLand = false;
            for (let s = 0; s <= 6 && !onLand; s++) onLand = isLand(map, seg[0] + ((seg[2] - seg[0]) * s) / 6, seg[1] + ((seg[3] - seg[1]) * s) / 6);
            const key = ra.i < rb.i ? `${ra.i}:${rb.i}` : `${rb.i}:${ra.i}`;
            // Across the sea, only close neighbours count (Florida–Cuba, not Texas–Yucatán).
            const near = Math.sqrt(dist2(a, cities[j])) < 360;
            if (onLand || near) touching.set(key, true);
        }
    }
    for (const key of touching.keys()) {
        const [p, q] = key.split(":").map(Number);
        regions[p].next.push(q);
        regions[q].next.push(p);
    }
}

function snapToLand(map: WorldMap, c: City): void {
    if (isLand(map, c.x, c.y)) return;
    for (let r = 3; r <= 90; r += 3) {
        for (let k = 0; k < 24; k++) {
            const x = c.x + Math.cos((k / 24) * Math.PI * 2) * r, y = c.y + Math.sin((k / 24) * Math.PI * 2) * r;
            if (isLand(map, x, y)) { c.x = x; c.y = y; return; }
        }
    }
}

const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

function inPoly(poly: number[], x: number, y: number): boolean {
    let inside = false;
    for (let k = 0, m = poly.length - 2; k < poly.length; m = k, k += 2) {
        const xi = poly[k], yi = poly[k + 1], xj = poly[m], yj = poly[m + 1];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

export function isLand(map: WorldMap, x: number, y: number): boolean {
    return map.land.some((p) => inPoly(p, x, y)) && !map.water.some((p) => inPoly(p, x, y));
}

/** The city whose patch a point is in. */
export function nearestCity(world: World, map: WorldMap, x: number, y: number): number {
    let best = -1, bd = Infinity;
    for (const i of map.cities) {
        const c = world.cities[i];
        const d = (c.x - x) ** 2 + (c.y - y) ** 2;
        if (d < bd) { bd = d; best = i; }
    }
    return best;
}

export function regionAt(world: World, map: WorldMap, x: number, y: number): number {
    return world.cities[nearestCity(world, map, x, y)].region;
}

export function km(world: World, a: number, b: number): number {
    return Math.sqrt(dist2(world.cities[a], world.cities[b]));
}
