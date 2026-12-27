// Random closed-circuit generator for Turbo Karts (originally written for the
// retired Top-Down Racer). Tracks live in a 2200x1400 world; callers scale them.

export const WORLD_W = 2200;
export const WORLD_H = 1400;
const TRACK_HALF_WIDTH = 40;
const WORLD_MARGIN = 90; // keep the road (and its walls) this far inside the world edge
const SAMPLE_SPACING = 6;

export interface Sample { x: number; y: number; tx: number; ty: number }

// --- Track generation ------------------------------------------------------

function catmullRom(points: [number, number][]): { x: number; y: number }[] {
    const raw: { x: number; y: number }[] = [];
    const n = points.length;
    for (let i = 0; i < n; i++) {
        const p0 = points[(i - 1 + n) % n];
        const p1 = points[i];
        const p2 = points[(i + 1) % n];
        const p3 = points[(i + 2) % n];
        for (let k = 0; k < 40; k++) {
            const t = k / 40;
            const t2 = t * t, t3 = t2 * t;
            raw.push({
                x: 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
                y: 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
            });
        }
    }
    return raw;
}

function resample(raw: { x: number; y: number }[]): Sample[] {
    const total = raw.reduce((sum, p, i) => sum + Math.hypot(raw[(i + 1) % raw.length].x - p.x, raw[(i + 1) % raw.length].y - p.y), 0);
    const count = Math.round(total / SAMPLE_SPACING);
    const out: Sample[] = [];
    let seg = 0, segPos = 0;
    for (let k = 0; k < count; k++) {
        const target = (k / count) * total;
        for (;;) {
            const a = raw[seg], b = raw[(seg + 1) % raw.length];
            const len = Math.hypot(b.x - a.x, b.y - a.y);
            if (segPos + len >= target || seg >= raw.length - 1) {
                const f = len === 0 ? 0 : (target - segPos) / len;
                out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, tx: 0, ty: 0 });
                break;
            }
            segPos += len;
            seg++;
        }
    }
    for (let i = 0; i < out.length; i++) {
        const a = out[(i - 1 + out.length) % out.length], b = out[(i + 1) % out.length];
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        out[i].tx = (b.x - a.x) / len;
        out[i].ty = (b.y - a.y) / len;
    }
    return out;
}

/** Rejects layouts whose road would overlap itself, pinch in a tight corner, or leave the world. */
export function trackIsValid(t: Sample[]): boolean {
    const N = t.length;
    for (const p of t) {
        if (p.x < WORLD_MARGIN || p.x > WORLD_W - WORLD_MARGIN || p.y < WORLD_MARGIN || p.y > WORLD_H - WORLD_MARGIN) return false;
    }
    // Corner tightness: circumradius through points ±8 samples apart must
    // exceed the half-width (+ a little) or the inner wall folds over itself.
    for (let i = 0; i < N; i++) {
        const a = t[(i - 8 + N) % N], b = t[i], c = t[(i + 8) % N];
        const ab = Math.hypot(b.x - a.x, b.y - a.y), bc = Math.hypot(c.x - b.x, c.y - b.y), ca = Math.hypot(a.x - c.x, a.y - c.y);
        const area2 = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
        if (area2 > 0 && (ab * bc * ca) / (2 * area2) < TRACK_HALF_WIDTH + 10) return false;
    }
    // Separate stretches of road must not come within two road widths of each other.
    const minSep = TRACK_HALF_WIDTH * 2 + 40;
    const skip = Math.ceil((TRACK_HALF_WIDTH * 5) / SAMPLE_SPACING);
    for (let i = 0; i < N; i += 2) {
        for (let j = i + skip; j < N; j += 2) {
            if (N - (j - i) < skip) continue;
            if ((t[i].x - t[j].x) ** 2 + (t[i].y - t[j].y) ** 2 < minSep * minSep) return false;
        }
    }
    return true;
}

/**
 * A closed circuit (star-shaped around the world center so it never crosses itself), smoothed and
 * validated. Random by default; pass a seeded `rand` to get the same track every time.
 */
export function generateTrack(rand: () => number = Math.random): Sample[] {
    const cx = WORLD_W / 2, cy = WORLD_H / 2;
    const rx = WORLD_W / 2 - WORLD_MARGIN - 30;
    const ry = WORLD_H / 2 - WORLD_MARGIN - 30;
    for (let attempt = 0; attempt < 400; attempt++) {
        const n = 12 + Math.floor(rand() * 8);
        const pts: [number, number][] = [];
        for (let i = 0; i < n; i++) {
            const ang = ((i + (rand() - 0.5) * 0.5) / n) * Math.PI * 2;
            const r = 0.45 + rand() * 0.55;
            pts.push([cx + Math.cos(ang) * rx * r, cy + Math.sin(ang) * ry * r]);
        }
        let t = resample(catmullRom(pts));
        if (!trackIsValid(t)) continue;
        // Put the start/finish line on the straightest stretch.
        let bestI = 0, bestTurn = Infinity;
        for (let i = 0; i < t.length; i++) {
            const a = t[(i - 15 + t.length) % t.length], b = t[(i + 15) % t.length];
            const turn = 1 - (a.tx * b.tx + a.ty * b.ty);
            if (turn < bestTurn) { bestTurn = turn; bestI = i; }
        }
        t = [...t.slice(bestI), ...t.slice(0, bestI)];
        return t;
    }
    // Practically unreachable; fall back to a plain oval.
    const oval: [number, number][] = Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        return [cx + Math.cos(a) * rx * 0.9, cy + Math.sin(a) * ry * 0.9];
    });
    return resample(catmullRom(oval));
}


// --- The named tracks --------------------------------------------------------

/** How a track's surroundings look. */
export interface Scenery {
    ground: "grass" | "sand" | "snow" | "rock" | "dirt";
    tint: string;
    runoff: string;
    /** Treetop colours, light to dark. */
    tree: [string, string, string];
    kerb: string;
    road: string;
    /** Darkness laid over everything outside your headlights (0 = daytime). */
    night?: number;
}

export interface TrackDef {
    id: string;
    name: string;
    icon: string;
    seed: number;
    scenery: Scenery;
    /** Time trial medals, in seconds for all three laps. */
    medals: { gold: number; silver: number; bronze: number };
}

export const SCENERY = {
    meadow: { ground: "grass", tint: "#9fd28f", runoff: "#e8d6b0", tree: ["#7cc35e", "#3f8a36", "#1d4f1f"], kerb: "#dc2626", road: "#b8bec8" },
    beach: { ground: "sand", tint: "#ffe9b8", runoff: "#fff2cf", tree: ["#a7e07a", "#4fa85a", "#1f6b45"], kerb: "#0891b2", road: "#c9c4bb" },
    desert: { ground: "dirt", tint: "#ffbf85", runoff: "#e8a56a", tree: ["#a3b86c", "#6f8a45", "#3d5228"], kerb: "#b45309", road: "#c4ab98" },
    autumn: { ground: "grass", tint: "#d9b872", runoff: "#c9a874", tree: ["#fdba4d", "#d9601c", "#7c2d12"], kerb: "#dc2626", road: "#b3afb0" },
    snow: { ground: "snow", tint: "#eaf4ff", runoff: "#cfe0f0", tree: ["#f1f9ff", "#7fa99b", "#2f5d56"], kerb: "#2563eb", road: "#a9b7c9" },
    neon: { ground: "grass", tint: "#5b6fa8", runoff: "#8a86b8", tree: ["#c084fc", "#6d3fc4", "#2e1a66"], kerb: "#ec4899", road: "#9aa0c8", night: 0.55 },
    ember: { ground: "rock", tint: "#8a6a64", runoff: "#5a3f3a", tree: ["#fb923c", "#a33a1c", "#3b1410"], kerb: "#f97316", road: "#9a9090" },
    summit: { ground: "rock", tint: "#a9a2e6", runoff: "#c9c4ff", tree: ["#a5f3fc", "#4f8fd6", "#27407f"], kerb: "#8b5cf6", road: "#b4b0d8" },
} satisfies Record<string, Scenery>;

/** Turbo Cup: the first four. Storm Cup: the last four. */
export const TRACKS: TrackDef[] = [
    { id: "sunny-speedway", name: "Sunny Speedway", icon: "🌻", seed: 41, scenery: SCENERY.meadow, medals: { gold: 49, silver: 53, bronze: 60 } },
    { id: "heartbeat-beach", name: "Heartbeat Beach", icon: "🏖️", seed: 35, scenery: SCENERY.beach, medals: { gold: 53, silver: 57, bronze: 64 } },
    { id: "dusty-canyon", name: "Dusty Canyon", icon: "🌵", seed: 52, scenery: SCENERY.desert, medals: { gold: 50, silver: 55, bronze: 62 } },
    { id: "maple-loop", name: "Maple Loop", icon: "🍁", seed: 22, scenery: SCENERY.autumn, medals: { gold: 48, silver: 52, bronze: 59 } },
    { id: "frostbite-pass", name: "Frostbite Pass", icon: "❄️", seed: 15, scenery: SCENERY.snow, medals: { gold: 53, silver: 57, bronze: 65 } },
    { id: "neon-nights", name: "Neon Nights", icon: "🌃", seed: 53, scenery: SCENERY.neon, medals: { gold: 60, silver: 65, bronze: 73 } },
    { id: "ember-crater", name: "Ember Crater", icon: "🌋", seed: 28, scenery: SCENERY.ember, medals: { gold: 55, silver: 59, bronze: 67 } },
    { id: "star-summit", name: "Star Summit", icon: "🌟", seed: 21, scenery: SCENERY.summit, medals: { gold: 61, silver: 66, bronze: 75 } },
];

/** Small seeded random numbers, so a named track is the same every time (don't change: best times depend on it). */
export function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export type Medal = "gold" | "silver" | "bronze";
export const MEDAL_ICON: Record<Medal, string> = { gold: "🥇", silver: "🥈", bronze: "🥉" };

export function medalFor(def: TrackDef, secs: number | null): Medal | null {
    if (secs === null) return null;
    return secs <= def.medals.gold ? "gold" : secs <= def.medals.silver ? "silver" : secs <= def.medals.bronze ? "bronze" : null;
}

/** Where a track's best time trial time is kept (also its leaderboard). */
export const trialKey = (def: TrackDef): string => `turbo-karts:best-time-sec:${def.id}`;
