// The railway: what's built, what it carries and what it earns. Plain data
// and functions, no drawing, so it can be tested on its own.
//
// Every pair of connected cities wants to send passengers to each other:
// more between big cities, fewer the longer the trip takes. They travel the
// fastest way through your lines. Each line can only carry so much; when
// too many want to use it, the trains are full and the rest stay home, so
// busy lines need upgrading. Well-served cities grow, which means more
// passengers, which means more upgrades: the railway is never quite done.

import { across, type World, regionAt, km as cityKm } from "./world";

export interface Line {
    a: string;
    b: string;
    lvl: number;
    /** A ship across the sea instead of track. */
    ferry?: boolean;
}

export interface Save {
    v: 2;
    cash: number;
    earned: number;
    /** Seconds played. */
    played: number;
    /** Date.now() when saved, and the income then, for money made while away. */
    last: number;
    rate: number;
    open: string[];
    lines: Line[];
    grow: Record<string, number>;
    goals: string[];
}

export const LEVELS = [
    { name: "", cap: 0, speed: 0, perKm: 0, regions: 0 },
    { name: "Single track", cap: 6, speed: 90, perKm: 250, regions: 0 },
    { name: "Double track", cap: 16, speed: 120, perKm: 900, regions: 1 },
    { name: "Electric", cap: 40, speed: 180, perKm: 2600, regions: 15 },
    { name: "High-speed", cap: 100, speed: 300, perKm: 8000, regions: 40 },
    { name: "Maglev", cap: 260, speed: 500, perKm: 26000, regions: 80 },
    { name: "Vacuum train", cap: 650, speed: 1000, perKm: 80000, regions: 140 },
];
/** Ferries: cheap over water and able to go far, but slow and small. */
export const FERRIES = [
    { name: "", cap: 0, speed: 0, perKm: 0, regions: 0 },
    { name: "Ferry", cap: 5, speed: 40, perKm: 150, regions: 0 },
    { name: "Big ferry", cap: 14, speed: 50, perKm: 500, regions: 3 },
    { name: "Fast ferry", cap: 35, speed: 80, perKm: 1500, regions: 20 },
    { name: "Hydrofoil", cap: 90, speed: 130, perKm: 5000, regions: 60 },
];
const FERRY_PORTS = 30_000;
/** Reaches even the loneliest islands (Hawaii is 4,000 km out). */
const MAX_FERRY_KM = 4300;
/** How far a city can be from the water and still have a port. */
const PORT_KM = 90;
/** Hours lost getting on and off: at a station, and at a port. */
const STOP_H = 0.15, PORT_H = 0.8;
/** Bridges and tunnels cost this many times more per km. */
const WATER_COST = 5;
const MAX_LAND_KM = 750;
const MAX_WATER_KM = 260;
const SIZE_WEIGHT = [0, 1, 1.8, 3.2, 5.5, 9];
const PAIRS_PER_CITY = 10;
const DEMAND = 0.22;
const MAX_GROW = 3;
export const START_CASH = 250_000;
/** Money made while the game is closed: this share of the usual rate, for up to this long. */
export const AWAY_SHARE = 0.35;
export const AWAY_MAX_S = 8 * 3600;

export function newSave(): Save {
    return { v: 2, cash: START_CASH, earned: 0, played: 0, last: Date.now(), rate: 0, open: [], lines: [], grow: {}, goals: [] };
}

/** What a line is now. */
export const spec = (e: { lvl: number; ferry?: boolean }): (typeof LEVELS)[number] => (e.ferry ? FERRIES : LEVELS)[e.lvl];
/** What it can be upgraded to, if anything. */
export const nextSpec = (e: { lvl: number; ferry?: boolean }): (typeof LEVELS)[number] | undefined => (e.ferry ? FERRIES : LEVELS)[e.lvl + 1];

interface Edge {
    a: number;
    b: number;
    lvl: number;
    ferry: boolean;
    km: number;
    water: number;
    line: Line;
    load: number;
}

interface Pair {
    a: number;
    b: number;
    base: number;
    fare: number;
    edges: number[];
    d: number;
    served: number;
}

export interface Check {
    ok: boolean;
    why: string;
    km: number;
    water: number;
    cost: number;
}

// A small heap: the soonest arrival is always on top.
function pushTrip(q: [number, number][], v: [number, number]): void {
    let k = q.length;
    q.push(v);
    while (k > 0) {
        const up = (k - 1) >> 1;
        if (q[up][0] <= v[0]) break;
        q[k] = q[up];
        k = up;
    }
    q[k] = v;
}
function popSoonest(q: [number, number][]): [number, number] {
    const top = q[0], v = q.pop()!;
    if (!q.length) return top;
    let k = 0;
    for (;;) {
        let kid = k * 2 + 1;
        if (kid >= q.length) break;
        if (kid + 1 < q.length && q[kid + 1][0] < q[kid][0]) kid++;
        if (q[kid][0] >= v[0]) break;
        q[k] = q[kid];
        k = kid;
    }
    q[k] = v;
    return top;
}

export class Railway {
    edges: Edge[] = [];
    pairs: Pair[] = [];
    open = new Set<number>();
    /** Lines at each city. */
    at: number[][] = [];
    /** Share of each city's passengers who got a seat. */
    cityServed: number[] = [];
    income = 0;
    private regrow = 0;
    /** Length and water of lines already measured (they never change). */
    private sizes = new Map<number, Check>();

    constructor(readonly world: World, readonly save: Save) {
        this.rebuild();
    }

    rebuild(): void {
        const w = this.world;
        this.open = new Set(this.save.open.map((id) => w.region.get(id)).filter((r): r is number => r !== undefined));
        this.at = w.cities.map(() => []);
        this.edges = [];
        for (const line of this.save.lines) {
            const a = w.city.get(line.a), b = w.city.get(line.b);
            if (a === undefined || b === undefined) continue;
            const key = a * w.cities.length + b;
            const c = this.sizes.get(key) ?? this.check(a, b, true);
            this.sizes.set(key, c);
            const e: Edge = { a, b, lvl: line.lvl, ferry: !!line.ferry, km: c.km, water: c.water, line, load: 0 };
            this.at[a].push(this.edges.length);
            this.at[b].push(this.edges.length);
            this.edges.push(e);
        }
        this.route();
        this.flow();
    }

    /** Fastest trips from every city, and the busiest pairs worth tracking. */
    private route(): void {
        const w = this.world, n = w.cities.length;
        const pairs: Pair[] = [];
        const seen = new Set<number>();
        const time = new Float64Array(n), via = new Int32Array(n);
        for (let s = 0; s < n; s++) {
            if (!this.at[s].length) continue;
            time.fill(Infinity);
            via.fill(-1);
            time[s] = 0;
            const reached: number[] = [];
            const queue: [number, number][] = [[0, s]];
            while (queue.length) {
                const [t, c] = popSoonest(queue);
                if (t > time[c]) continue;
                reached.push(c);
                for (const ei of this.at[c]) {
                    const e = this.edges[ei];
                    const o = e.a === c ? e.b : e.a;
                    const nt = t + e.km / spec(e).speed + (e.ferry ? PORT_H : STOP_H);
                    if (nt < time[o]) { time[o] = nt; via[o] = ei; pushTrip(queue, [nt, o]); }
                }
            }
            // The best few places to go from here, best first.
            const options: { c: number; base: number; score: number }[] = [];
            for (const c of reached) {
                if (c === s) continue;
                const base = 1 / (1 + time[c] / 3), score = SIZE_WEIGHT[w.cities[c].size] * base;
                if (options.length === PAIRS_PER_CITY && score <= options[PAIRS_PER_CITY - 1].score) continue;
                let k = options.length;
                while (k > 0 && options[k - 1].score < score) k--;
                options.splice(k, 0, { c, base, score });
                if (options.length > PAIRS_PER_CITY) options.pop();
            }
            for (const o of options) {
                const key = Math.min(s, o.c) * n + Math.max(s, o.c);
                if (seen.has(key)) continue;
                seen.add(key);
                const edges: number[] = [];
                for (let c = o.c; c !== s; ) {
                    const e = this.edges[via[c]];
                    edges.push(via[c]);
                    c = e.a === c ? e.b : e.a;
                }
                pairs.push({ a: s, b: o.c, base: o.base, fare: 7 + cityKm(w, s, o.c) * 0.22, edges, d: 0, served: 1 });
            }
        }
        this.pairs = pairs;
    }

    private weight(c: number): number {
        return SIZE_WEIGHT[this.world.cities[c].size] * (this.save.grow[this.world.cities[c].id] ?? 1);
    }

    /** Who rides where, how full each line is, and what it all earns per second. */
    flow(): void {
        for (const e of this.edges) e.load = 0;
        for (const p of this.pairs) {
            p.d = DEMAND * this.weight(p.a) * this.weight(p.b) * p.base;
            for (const ei of p.edges) this.edges[ei].load += p.d;
        }
        let income = 0;
        const got = new Float64Array(this.world.cities.length), want = new Float64Array(this.world.cities.length);
        for (const p of this.pairs) {
            let served = 1;
            for (const ei of p.edges) {
                const e = this.edges[ei];
                served = Math.min(served, spec(e).cap / Math.max(e.load, 1e-9));
            }
            p.served = Math.min(1, served);
            income += p.d * p.served * p.fare;
            got[p.a] += p.d * p.served; got[p.b] += p.d * p.served;
            want[p.a] += p.d; want[p.b] += p.d;
        }
        this.cityServed = Array.from(want, (wv, i) => (wv > 0 ? got[i] / wv : 0));
        this.income = income;
    }

    /** Advances time: money comes in, well-served cities grow, crowded ones shrink back. */
    step(dt: number): void {
        const s = this.save;
        s.cash += this.income * dt;
        s.earned += this.income * dt;
        s.played += dt;
        this.regrow += dt;
        if (this.regrow >= 2) {
            const span = this.regrow;
            this.regrow = 0;
            for (const c of this.world.cities) {
                if (!this.at[c.i].length) continue;
                const g = s.grow[c.id] ?? 1, sv = this.cityServed[c.i];
                // About +10% every 10 minutes while nearly everyone gets a seat.
                const ng = sv > 0.85 ? Math.min(MAX_GROW, g + span / 6000) : sv < 0.5 ? Math.max(1, g - span / 12000) : g;
                if (ng !== g) s.grow[c.id] = Math.round(ng * 10000) / 10000;
            }
            this.flow();
        }
    }

    /** Can a line go from a to b, and what would it cost? */
    check(a: number, b: number, existing = false): Check {
        const w = this.world, ca = w.cities[a], cb = w.cities[b];
        const fail = (why: string, k = 0, wt = 0): Check => ({ ok: false, why, km: k, water: wt, cost: 0 });
        if (a === b) return fail("Pick a different city.");
        const dist = cityKm(w, a, b), dx = across(ca.x, cb.x);
        const steps = Math.max(2, Math.ceil(Math.hypot(dx, cb.y - ca.y) / 6));
        let water = 0, blocked = -1;
        for (let k = 1; k < steps; k++) {
            const x = ca.x + (dx * k) / steps, y = ca.y + ((cb.y - ca.y) * k) / steps;
            const r = regionAt(w, x, y);
            if (r < 0) water += dist / steps;
            else if (!this.open.has(r) && blocked < 0) blocked = r;
        }
        water = Math.round(water);
        const cost = Math.round(LEVELS[1].perKm * ((dist - water) + water * WATER_COST));
        if (existing) return { ok: true, why: "", km: dist, water, cost };
        if (!this.open.has(ca.region) || !this.open.has(cb.region)) return fail(`Unlock ${w.regions[this.open.has(ca.region) ? cb.region : ca.region].name} first.`, dist, water);
        // A bridge can take over from a ferry.
        const had = this.lineBetween(a, b);
        if (had >= 0 && !this.edges[had].ferry) return fail("There's already a line here.", dist, water);
        if (blocked >= 0) return fail(`It would cross ${w.regions[blocked].name}. Unlock it first.`, dist, water);
        if (dist - water > MAX_LAND_KM) return fail("Too far for one line. Go through a city on the way.", dist, water);
        if (water > MAX_WATER_KM) return fail("Too much open sea for a bridge. Try a ferry between two ports.", dist, water);
        return { ok: true, why: "", km: dist, water, cost };
    }

    /** Can a ferry sail from a to b? Both need the sea close by, in each other's direction; ships go round any islands between. */
    checkFerry(a: number, b: number): Check {
        const w = this.world, ca = w.cities[a], cb = w.cities[b], dist = cityKm(w, a, b), dx = across(ca.x, cb.x);
        const fail = (why: string): Check => ({ ok: false, why, km: dist, water: 0, cost: 0 });
        if (a === b) return fail("Pick a different city.");
        const steps = Math.max(4, Math.ceil(Math.hypot(dx, cb.y - ca.y) / 3));
        let wet = 0, first = -1, last = -1;
        for (let k = 0; k <= steps; k++) {
            if (regionAt(w, ca.x + (dx * k) / steps, ca.y + ((cb.y - ca.y) * k) / steps) >= 0) continue;
            wet++;
            if (first < 0) first = k;
            last = k;
        }
        const kmPer = dist / steps, water = Math.round(Math.min(dist, wet * kmPer));
        if (first < 0 || first * kmPer > PORT_KM || (steps - last) * kmPer > PORT_KM || wet < steps * 0.4) return fail("Ferries need open water between two cities by the sea.");
        if (!this.open.has(ca.region) || !this.open.has(cb.region)) return fail(`Unlock ${w.regions[this.open.has(ca.region) ? cb.region : ca.region].name} first.`);
        if (this.lineBetween(a, b) >= 0) return fail("There's already a line here.");
        if (dist > MAX_FERRY_KM) return fail("Too far for a ferry.");
        return { ok: true, why: "", km: dist, water, cost: Math.round(FERRY_PORTS + FERRIES[1].perKm * dist) };
    }

    lineBetween(a: number, b: number): number {
        for (const ei of this.at[a] ?? []) {
            const e = this.edges[ei];
            if ((e.a === a && e.b === b) || (e.a === b && e.b === a)) return ei;
        }
        return -1;
    }

    build(a: number, b: number, ferry = false): boolean {
        const c = ferry ? this.checkFerry(a, b) : this.check(a, b);
        if (!c.ok || this.save.cash < c.cost) return false;
        this.save.cash -= c.cost;
        const had = this.lineBetween(a, b); // a ferry the new bridge replaces
        if (had >= 0) this.save.lines = this.save.lines.filter((l) => l !== this.edges[had].line);
        this.save.lines.push({ a: this.world.cities[a].id, b: this.world.cities[b].id, lvl: 1, ...(ferry ? { ferry: true } : {}) });
        this.rebuild();
        return true;
    }

    upgradeCost(ei: number): number {
        const e = this.edges[ei];
        const next = nextSpec(e);
        if (!next) return Infinity;
        if (e.ferry) return Math.round(FERRY_PORTS + next.perKm * e.km);
        return Math.round(next.perKm * ((e.km - e.water) + e.water * WATER_COST));
    }

    /** Are there too few regions open for a line's next upgrade? */
    nextLocked(ei: number): boolean {
        return this.save.open.length < (nextSpec(this.edges[ei])?.regions ?? Infinity);
    }

    upgrade(ei: number): boolean {
        const e = this.edges[ei], cost = this.upgradeCost(ei);
        if (!nextSpec(e) || this.nextLocked(ei) || this.save.cash < cost) return false;
        this.save.cash -= cost;
        e.line.lvl++;
        this.rebuild();
        return true;
    }

    remove(ei: number): void {
        const line = this.edges[ei].line;
        this.save.lines = this.save.lines.filter((l) => l !== line);
        this.rebuild();
    }

    /** The next region costs more the more you have, and extra in a new country. */
    unlockCost(r: number): number {
        const w = this.world, reg = w.regions[r];
        const n = this.save.open.length;
        if (!n) return 0;
        const newCountry = !this.save.open.some((id) => w.regions[w.region.get(id)!].country === reg.country);
        const size = reg.cities.reduce((s, c) => s + SIZE_WEIGHT[w.cities[c].size], 0);
        // Squared at first, then gentler, or the far side of the world would never be affordable.
        const grow = n <= 50 ? n * n : 2500 * Math.pow(n / 50, 1.3);
        return Math.round((10_000 * grow * Math.sqrt(size / 8) * (newCountry ? 1.8 : 1)) / 1000) * 1000;
    }

    canUnlock(r: number): boolean {
        if (this.open.has(r)) return false;
        if (!this.open.size) return true;
        return this.world.regions[r].next.some((q) => this.open.has(q));
    }

    unlock(r: number): boolean {
        const cost = this.unlockCost(r);
        if (!this.canUnlock(r) || this.save.cash < cost) return false;
        this.save.cash -= cost;
        this.save.open.push(this.world.regions[r].id);
        this.rebuild();
        return true;
    }

    /** True when every city in the region has a line. */
    complete(r: number): boolean {
        return this.open.has(r) && this.world.regions[r].cities.every((c) => this.at[c].length > 0);
    }

    /** Cities a network reaches from a city. */
    reach(a: number): Set<number> {
        const seen = new Set([a]), todo = [a];
        while (todo.length) {
            const c = todo.pop()!;
            for (const ei of this.at[c]) {
                const e = this.edges[ei], o = e.a === c ? e.b : e.a;
                if (!seen.has(o)) { seen.add(o); todo.push(o); }
            }
        }
        return seen;
    }

    linked(a: string, b: string): boolean {
        const ia = this.world.city.get(a), ib = this.world.city.get(b);
        return ia !== undefined && ib !== undefined && this.reach(ia).has(ib);
    }

    connectedCities(): number {
        return this.at.filter((l) => l.length).length;
    }
}

export const money = (v: number): string => {
    const a = Math.abs(v);
    const s = a >= 1e9 ? `${(a / 1e9).toFixed(a >= 1e10 ? 1 : 2)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M` : a >= 1e4 ? `${Math.round(a / 1000)}k` : a >= 1000 ? `${(a / 1000).toFixed(1)}k` : `${Math.round(a)}`;
    return `${v < 0 ? "-" : ""}$${s}`;
};
