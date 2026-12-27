// Turns the map data into something the game can use: positions on the
// map, the shape of every region, which regions are next to each other, and
// what's at any point (which region, or open water).
//
// The borders are real ones from Natural Earth, stored as a topology: each
// stretch of border ("arc") is kept once and the regions on either side
// refer to it. That makes borders, coasts and neighbours fall out for free.
// The map is a Miller projection cut through the Bering Strait.

export interface WorldData {
    q: number;
    countries: string[];
    regions: [number, string, number[][][], number[]][];
    seams: number[];
    arcs: string;
    cities: string;
}

export interface City {
    i: number;
    id: string;
    name: string;
    region: number;
    x: number;
    y: number;
    lon: number;
    lat: number;
    size: number;
}

export interface Region {
    i: number;
    id: string;
    name: string;
    country: string;
    cities: number[];
    /** Regions you can expand into from here. */
    next: number[];
    /** Polygons, each a list of rings, each a list of arc refs (~i means the arc reversed). */
    polys: number[][][];
    box: Box;
    /** The box of its biggest piece (Alaska without the far Aleutians), for sizing its name. */
    main: Box;
    /** Where its name goes. */
    lx: number;
    ly: number;
}

export interface Box { x0: number; y0: number; x1: number; y1: number }

export interface World {
    cities: City[];
    regions: Region[];
    /** Flat x,y lists. */
    arcs: Float64Array[];
    /** The regions using each arc: one for a coast, two for a border (the same one twice inside a region). */
    sides: number[][];
    seams: Set<number>;
    box: Box;
    city: Map<string, number>;
    region: Map<string, number>;
    /** For what's-here lookups: region edges sorted into horizontal bands. */
    bands: Float64Array[];
    bandY0: number;
}

const R_KM = 6371;
/** Scales the map so a unit is about a kilometre in the middle latitudes. */
const K = 0.8;
const LON0 = 11;
const BAND = 12;
const D2R = Math.PI / 180;

export const projX = (lon: number): number => (lon - LON0) * D2R * R_KM * K;
export const projY = (lat: number): number => -1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * lat * D2R)) * R_KM * K;

/** Once round the world, in map units. The map repeats after this far. */
export const WRAP = projX(360) - projX(0);
/** The short way from one x to another, going over the edge of the map if that's nearer. */
export const across = (from: number, to: number): number => to - from - WRAP * Math.round((to - from) / WRAP);

const ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function decodeArcs(s: string, q: number): Float64Array[] {
    const val = new Int8Array(128);
    for (let k = 0; k < ALPHA.length; k++) val[ALPHA.charCodeAt(k)] = k;
    let p = 0;
    const varint = (): number => {
        let v = 0, mul = 1, c: number;
        do { c = val[s.charCodeAt(p++)]; v += (c & 31) * mul; mul *= 32; } while (c & 32);
        return v;
    };
    const unzz = (v: number): number => (v % 2 ? -(v + 1) / 2 : v / 2);
    const out: Float64Array[] = [];
    while (p < s.length) {
        const n = varint();
        const a = new Float64Array(n * 2);
        let x = 0, y = 0;
        for (let k = 0; k < n; k++) {
            x += unzz(varint());
            y += unzz(varint());
            a[k * 2] = projX(x / q);
            a[k * 2 + 1] = projY(y / q);
        }
        out.push(a);
    }
    return out;
}

/** A ring as one flat x,y list, following its arcs. */
export function ringOf(arcs: Float64Array[], ring: number[]): number[] {
    const out: number[] = [];
    for (const r of ring) {
        const a = arcs[r < 0 ? ~r : r], n = a.length / 2;
        for (let k = out.length ? 1 : 0; k < n; k++) {
            const j = r < 0 ? n - 1 - k : k;
            out.push(a[j * 2], a[j * 2 + 1]);
        }
    }
    return out;
}

export function buildWorld(d: WorldData): World {
    const arcs = decodeArcs(d.arcs, d.q);
    const sides: number[][] = arcs.map(() => []);
    const box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const regions: Region[] = d.regions.map(([ci, name, polys, next], i) => {
        const country = d.countries[ci];
        const rb: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
        let main = rb, mainArea = -1;
        for (const poly of polys) {
            const pb: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
            for (const ring of poly) for (const r of ring) {
                const ai = r < 0 ? ~r : r, a = arcs[ai];
                sides[ai].push(i);
                for (let k = 0; k < a.length; k += 2) {
                    pb.x0 = Math.min(pb.x0, a[k]); pb.x1 = Math.max(pb.x1, a[k]);
                    pb.y0 = Math.min(pb.y0, a[k + 1]); pb.y1 = Math.max(pb.y1, a[k + 1]);
                }
            }
            rb.x0 = Math.min(rb.x0, pb.x0); rb.x1 = Math.max(rb.x1, pb.x1);
            rb.y0 = Math.min(rb.y0, pb.y0); rb.y1 = Math.max(rb.y1, pb.y1);
            const area = (pb.x1 - pb.x0) * (pb.y1 - pb.y0);
            if (area > mainArea) { mainArea = area; main = pb; }
        }
        box.x0 = Math.min(box.x0, rb.x0); box.x1 = Math.max(box.x1, rb.x1);
        box.y0 = Math.min(box.y0, rb.y0); box.y1 = Math.max(box.y1, rb.y1);
        return { i, id: name === country ? name : `${country}: ${name}`, name, country, cities: [], next, polys, box: rb, main, lx: 0, ly: 0 };
    });
    const cities: City[] = [];
    for (const line of d.cities.trim().split("\n")) {
        const [name, reg, lon, lat, size] = line.split("|");
        const c: City = { i: cities.length, id: name, name: name.replace(/ \d+$/, ""), region: +reg, lon: +lon, lat: +lat, x: projX(+lon), y: projY(+lat), size: +size };
        cities.push(c);
        regions[c.region].cities.push(c.i);
    }
    for (const r of regions) {
        // The name sits among the region's cities, pulled towards the biggest.
        // (Measured from the first one, as some regions lie on both edges of the map.)
        let sw = 0;
        const x0 = r.cities.length ? cities[r.cities[0]].x : 0;
        for (const c of r.cities) {
            const wgt = 1 + cities[c].size;
            r.lx += across(x0, cities[c].x) * wgt; r.ly += cities[c].y * wgt; sw += wgt;
        }
        r.lx = x0 + r.lx / sw; r.ly /= sw;
    }
    // Every region edge goes into the bands it spans, tagged with its region.
    const nb = Math.ceil((box.y1 - box.y0) / BAND) + 1;
    const lists: number[][] = Array.from({ length: nb }, () => []);
    for (const r of regions) {
        for (const poly of r.polys) for (const ring of poly) {
            const pts = ringOf(arcs, ring);
            for (let k = 0, m = pts.length - 2; k < pts.length; m = k, k += 2) {
                const x1 = pts[m], y1 = pts[m + 1], x2 = pts[k], y2 = pts[k + 1];
                if (y1 === y2) continue;
                const b0 = Math.floor((Math.min(y1, y2) - box.y0) / BAND), b1 = Math.floor((Math.max(y1, y2) - box.y0) / BAND);
                for (let b = b0; b <= b1; b++) lists[b].push(x1, y1, x2, y2, r.i);
            }
        }
    }
    return {
        cities,
        regions,
        arcs,
        sides,
        seams: new Set(d.seams),
        box,
        city: new Map(cities.map((c) => [c.id, c.i])),
        region: new Map(regions.map((r) => [r.id, r.i])),
        bands: lists.map((l) => Float64Array.from(l)),
        bandY0: box.y0,
    };
}

let parity = new Uint8Array(0);
const touched: number[] = [];

/** The region at a map point, or -1 for water. Any x will do: the map goes round and round. */
export function regionAt(w: World, x: number, y: number): number {
    const on = across(0, x), r = lookUp(w, on, y);
    // A few islands stick out just past the right-hand edge.
    return r < 0 && on + WRAP <= w.box.x1 ? lookUp(w, on + WRAP, y) : r;
}

/** Exact: a ray cast against the edges in its band. */
function lookUp(w: World, x: number, y: number): number {
    const b = Math.floor((y - w.bandY0) / BAND);
    if (b < 0 || b >= w.bands.length) return -1;
    if (parity.length < w.regions.length) parity = new Uint8Array(w.regions.length);
    const e = w.bands[b];
    for (let k = 0; k < e.length; k += 5) {
        const y1 = e[k + 1], y2 = e[k + 3];
        if (y1 > y === y2 > y) continue;
        const x1 = e[k], x2 = e[k + 2];
        if (x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) {
            const r = e[k + 4];
            if (!parity[r]) touched.push(r);
            parity[r] ^= 1;
        }
    }
    let found = -1;
    for (const r of touched) {
        if (parity[r] && found < 0) found = r;
        parity[r] = 0;
    }
    touched.length = 0;
    return found;
}

export function isLand(w: World, x: number, y: number): boolean {
    return regionAt(w, x, y) >= 0;
}

/** Great-circle distance between two cities in km. */
export function km(w: World, a: number, b: number): number {
    const ca = w.cities[a], cb = w.cities[b];
    const p1 = ca.lat * D2R, p2 = cb.lat * D2R, dl = (cb.lon - ca.lon) * D2R;
    const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A simpler copy of every arc for drawing zoomed out (ends kept, so neighbours still meet). */
export function simplifyArcs(arcs: Float64Array[], tol: number): Float64Array[] {
    if (tol <= 0) return arcs;
    const t2 = tol * tol;
    return arcs.map((a) => {
        const n = a.length / 2;
        if (n <= 2) return a;
        const keep = new Uint8Array(n);
        keep[0] = keep[n - 1] = 1;
        const stack: [number, number][] = [[0, n - 1]];
        while (stack.length) {
            const [i, j] = stack.pop()!;
            const ax = a[i * 2], ay = a[i * 2 + 1], bx = a[j * 2], by = a[j * 2 + 1];
            const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
            let best = -1, bd = t2;
            for (let k = i + 1; k < j; k++) {
                const px = a[k * 2] - ax, py = a[k * 2 + 1] - ay;
                let d: number;
                if (l2 === 0) d = px * px + py * py;
                else { const cr = px * dy - py * dx; d = (cr * cr) / l2; }
                if (d > bd) { bd = d; best = k; }
            }
            if (best >= 0) { keep[best] = 1; stack.push([i, best], [best, j]); }
        }
        // A closed island arc needs at least a triangle.
        if (a[0] === a[a.length - 2] && a[1] === a[a.length - 1]) {
            let cnt = 0;
            for (let k = 0; k < n; k++) cnt += keep[k];
            if (cnt < 4) { keep[Math.floor(n / 3)] = 1; keep[Math.floor((2 * n) / 3)] = 1; }
        }
        const out: number[] = [];
        for (let k = 0; k < n; k++) if (keep[k]) out.push(a[k * 2], a[k * 2 + 1]);
        return Float64Array.from(out);
    });
}
