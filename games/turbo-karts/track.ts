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

/** A random closed circuit (star-shaped around the world center so it never crosses itself), smoothed and validated. */
export function generateTrack(): Sample[] {
    const cx = WORLD_W / 2, cy = WORLD_H / 2;
    const rx = WORLD_W / 2 - WORLD_MARGIN - 30;
    const ry = WORLD_H / 2 - WORLD_MARGIN - 30;
    for (let attempt = 0; attempt < 400; attempt++) {
        const n = 12 + Math.floor(Math.random() * 8);
        const pts: [number, number][] = [];
        for (let i = 0; i < n; i++) {
            const ang = ((i + (Math.random() - 0.5) * 0.5) / n) * Math.PI * 2;
            const r = 0.45 + Math.random() * 0.55;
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

