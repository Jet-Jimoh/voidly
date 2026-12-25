// The railway: what's built, what it carries and what it earns. Plain data
// and functions, no drawing, so it can be tested on its own.
//
// Every pair of connected cities wants to send passengers to each other:
// more between big cities, fewer the longer the trip takes. They travel the
// fastest way through your lines. Each line can only carry so much; when
// too many want to use it, the trains are full and the rest stay home, so
// busy lines need upgrading. Well-served cities grow, which means more
// passengers, which means more upgrades: the railway is never quite done.

import { type World, type MapId, type WorldMap, isLand, regionAt, km as cityKm } from "./world";

export interface Line {
    a: string;
    b: string;
    lvl: number;
}

export interface Save {
    v: 1;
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
    europe: boolean;
    view: MapId;
}

export const LEVELS = [
    { name: "", cap: 0, speed: 0, perKm: 0, regions: 0 },
    { name: "Single track", cap: 6, speed: 90, perKm: 250, regions: 0 },
    { name: "Double track", cap: 16, speed: 120, perKm: 900, regions: 1 },
    { name: "Electric", cap: 40, speed: 180, perKm: 2600, regions: 15 },
    { name: "High-speed", cap: 100, speed: 300, perKm: 8000, regions: 40 },
];
/** Bridges and tunnels cost this many times more per km. */
const WATER_COST = 5;
const MAX_LAND_KM = 750;
const MAX_WATER_KM = 260;
const SIZE_WEIGHT = [0, 1, 1.8, 3.2, 5.5, 9];
const PAIRS_PER_CITY = 10;
const DEMAND = 0.22;
const MAX_GROW = 3;
export const START_CASH = 250_000;
export const EUROPE_NEEDS = 30;
export const EUROPE_COST = 40_000_000;
/** Money made while the game is closed: this share of the usual rate, for up to this long. */
export const AWAY_SHARE = 0.35;
export const AWAY_MAX_S = 8 * 3600;

export function newSave(): Save {
    return { v: 1, cash: START_CASH, earned: 0, played: 0, last: Date.now(), rate: 0, open: [], lines: [], grow: {}, goals: [], europe: false, view: "na" };
}

interface Edge {
    a: number;
    b: number;
    lvl: number;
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
            const c = this.check(a, b, true);
            const e: Edge = { a, b, lvl: line.lvl, km: c.km, water: c.water, line, load: 0 };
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
                let bi = 0;
                for (let k = 1; k < queue.length; k++) if (queue[k][0] < queue[bi][0]) bi = k;
                const [t, c] = queue[bi];
                queue[bi] = queue[queue.length - 1];
                queue.pop();
                if (t > time[c]) continue;
                reached.push(c);
                for (const ei of this.at[c]) {
                    const e = this.edges[ei];
                    const o = e.a === c ? e.b : e.a;
                    const nt = t + e.km / LEVELS[e.lvl].speed + 0.15; // a stop at every station
                    if (nt < time[o]) { time[o] = nt; via[o] = ei; queue.push([nt, o]); }
                }
            }
            const options = reached.filter((c) => c !== s).map((c) => ({ c, base: 1 / (1 + time[c] / 3), score: SIZE_WEIGHT[w.cities[c].size] / (1 + time[c] / 3) }));
            options.sort((p, q) => q.score - p.score);
            for (const o of options.slice(0, PAIRS_PER_CITY)) {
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
                served = Math.min(served, LEVELS[e.lvl].cap / Math.max(e.load, 1e-9));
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
        if (ca.map !== cb.map) return fail("Those are on different maps.");
        const map: WorldMap = w.maps[ca.map];
        const dist = cityKm(w, a, b);
        const steps = Math.max(2, Math.ceil(dist / 8));
        let water = 0, blocked = -1;
        for (let k = 1; k < steps; k++) {
            const x = ca.x + ((cb.x - ca.x) * k) / steps, y = ca.y + ((cb.y - ca.y) * k) / steps;
            if (!isLand(map, x, y)) water += dist / steps;
            const r = regionAt(w, map, x, y);
            if (!this.open.has(r) && blocked < 0) blocked = r;
        }
        water = Math.round(water);
        const cost = Math.round(LEVELS[1].perKm * ((dist - water) + water * WATER_COST));
        if (existing) return { ok: true, why: "", km: dist, water, cost };
        if (!this.open.has(ca.region) || !this.open.has(cb.region)) return fail(`Unlock ${w.regions[this.open.has(ca.region) ? cb.region : ca.region].name} first.`, dist, water);
        if (this.lineBetween(a, b) >= 0) return fail("There's already a line here.", dist, water);
        if (blocked >= 0) return fail(`It would cross ${w.regions[blocked].name}. Unlock it first.`, dist, water);
        if (dist - water > MAX_LAND_KM) return fail("Too far for one line. Go through a city on the way.", dist, water);
        if (water > MAX_WATER_KM) return fail("Too much open sea for a bridge.", dist, water);
        return { ok: true, why: "", km: dist, water, cost };
    }

    lineBetween(a: number, b: number): number {
        for (const ei of this.at[a] ?? []) {
            const e = this.edges[ei];
            if ((e.a === a && e.b === b) || (e.a === b && e.b === a)) return ei;
        }
        return -1;
    }

    build(a: number, b: number): boolean {
        const c = this.check(a, b);
        if (!c.ok || this.save.cash < c.cost) return false;
        this.save.cash -= c.cost;
        this.save.lines.push({ a: this.world.cities[a].id, b: this.world.cities[b].id, lvl: 1 });
        this.rebuild();
        return true;
    }

    upgradeCost(ei: number): number {
        const e = this.edges[ei];
        const next = LEVELS[e.lvl + 1];
        if (!next) return Infinity;
        return Math.round(next.perKm * ((e.km - e.water) + e.water * WATER_COST));
    }

    /** Regions you need before a level can be built. */
    levelLocked(lvl: number): boolean {
        return this.save.open.length < (LEVELS[lvl]?.regions ?? Infinity);
    }

    upgrade(ei: number): boolean {
        const e = this.edges[ei], cost = this.upgradeCost(ei);
        if (!LEVELS[e.lvl + 1] || this.levelLocked(e.lvl + 1) || this.save.cash < cost) return false;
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

    /** How many regions are open on the whole board (sets the price of the next one). */
    unlockCost(r: number): number {
        const w = this.world, reg = w.regions[r];
        const n = this.save.open.length;
        if (!this.save.open.some((id) => w.regions[w.region.get(id)!].map === reg.map)) return 0;
        const newCountry = !this.save.open.some((id) => w.regions[w.region.get(id)!].country === reg.country);
        const size = reg.cities.reduce((s, c) => s + SIZE_WEIGHT[w.cities[c].size], 0);
        return Math.round((10_000 * Math.pow(n, 2) * Math.sqrt(size / 8) * (newCountry ? 2.5 : 1)) / 1000) * 1000;
    }

    canUnlock(r: number): boolean {
        if (this.open.has(r)) return false;
        const reg = this.world.regions[r];
        const anyHere = this.save.open.some((id) => this.world.regions[this.world.region.get(id)!].map === reg.map);
        if (!anyHere) return reg.map === "na" || this.save.europe;
        return reg.next.some((q) => this.open.has(q));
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
