// Realistic-looking surfaces for canvas games, with no image files: each
// texture is painted once from seamless (tileable) noise into an offscreen
// canvas, then reused as a CanvasPattern. Plus a few lighting helpers (soft
// drop shadows, top-left key light, vignette) so objects sit on the ground
// instead of floating flat on it.
//
// Usage:
//   ctx.fillStyle = texture(ctx, "grass"); ctx.fill();
//   softShadow(ctx, () => drawCar(), { blur: 8, dx: 4, dy: 6 });

export type TextureKind =
    | "grass" | "turf" | "sand" | "water" | "waves" | "caustics" | "concrete" | "asphalt"
    | "wood" | "dirt" | "rock" | "snow" | "felt" | "metal" | "foam";

const SIZE = 256; // texture tile size in texture pixels
const SCALE = 0.5; // drawn at half size, so a tile covers 128 canvas units and stays crisp on 2x screens

// --- Seamless value noise ----------------------------------------------------

function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** A noise field that wraps every `period` lattice cells (or px × py), so a tile repeats with no seam. */
function lattice(period: number, seed: number, periodY = period): (x: number, y: number) => number {
    const r = rng(seed);
    const px = period, py = periodY;
    const grid = Array.from({ length: px * py }, r);
    const at = (i: number, j: number): number => grid[((j % py + py) % py) * px + ((i % px + px) % px)];
    const smooth = (t: number): number => t * t * (3 - 2 * t);
    return (x, y) => {
        const i = Math.floor(x), j = Math.floor(y);
        const fx = smooth(x - i), fy = smooth(y - j);
        const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
        return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    };
}

/** Fractal noise in 0..1 over a SIZE×SIZE tile. `base` = lattice cells across the tile at the first octave. */
function fbm(base: number, octaves: number, seed: number): (x: number, y: number) => number {
    const layers = Array.from({ length: octaves }, (_, o) => lattice(base << o, seed + o * 101));
    return (x, y) => {
        let sum = 0, amp = 1, norm = 0;
        for (let o = 0; o < octaves; o++) {
            const f = (base << o) / SIZE;
            sum += layers[o](x * f, y * f) * amp;
            norm += amp;
            amp *= 0.5;
        }
        return sum / norm;
    };
}

type RGBA = [number, number, number, number];
const mix = (a: number[], b: number[], t: number): number[] => a.map((v, i) => v + (b[i] - v) * t);
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

function paint(fn: (x: number, y: number) => RGBA, after?: (g: CanvasRenderingContext2D, r: () => number) => void, seed = 7): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = c.height = SIZE;
    const g = c.getContext("2d")!;
    const img = g.createImageData(SIZE, SIZE);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
        const [r, gg, b, a] = fn(x, y);
        const i = (y * SIZE + x) * 4;
        img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b; img.data[i + 3] = a;
    }
    g.putImageData(img, 0, 0);
    if (after) {
        // Extra detail (blades, cracks) drawn 3×3 so anything crossing an edge wraps round.
        for (let ox = -SIZE; ox <= SIZE; ox += SIZE) for (let oy = -SIZE; oy <= SIZE; oy += SIZE) {
            g.save(); g.translate(ox, oy);
            after(g, rng(seed)); // same strokes in each copy
            g.restore();
        }
    }
    return c;
}

const PAINTERS: Record<TextureKind, () => HTMLCanvasElement> = {
    grass: () => {
        const patch = fbm(4, 4, 11), fine = fbm(32, 2, 12);
        return paint((x, y) => {
            const p = patch(x, y), f = fine(x, y);
            const c = mix([58, 112, 44], [104, 160, 64], clamp01(p * 1.4 - 0.2));
            const k = 0.82 + f * 0.36;
            return [c[0] * k, c[1] * k, c[2] * k, 255];
        }, (g, r) => {
            for (let i = 0; i < 900; i++) {
                const x = r() * SIZE, y = r() * SIZE, l = 2 + r() * 4, a = -Math.PI / 2 + (r() - 0.5) * 0.9;
                g.strokeStyle = r() < 0.5 ? "rgba(30,70,20,0.35)" : "rgba(170,210,110,0.3)";
                g.lineWidth = 1;
                g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
            }
        });
    },
    turf: () => { // short, even pitch grass (stripes are drawn by the game)
        const patch = fbm(8, 3, 21), fine = fbm(64, 2, 22);
        return paint((x, y) => {
            const k = 0.9 + patch(x, y) * 0.12 + (fine(x, y) - 0.5) * 0.14;
            return [52 * k, 128 * k, 48 * k, 255];
        });
    },
    sand: () => {
        const dune = fbm(4, 3, 31), grain = fbm(64, 2, 32);
        return paint((x, y) => {
            const c = mix([214, 190, 140], [236, 218, 172], dune(x, y));
            const k = 0.9 + grain(x, y) * 0.2 + ((x * 7919 + y * 104729) % 13 === 0 ? -0.12 : 0);
            return [c[0] * k, c[1] * k, c[2] * k, 255];
        });
    },
    water: () => {
        // Open water: broad, soft colour swells plus fine wavelets stretched
        // across the tile (wind-blown chop), which catch the light.
        const deep = fbm(2, 4, 41);
        const chopA = lattice(16, 42, 64), chopB = lattice(32, 43, 128);
        return paint((x, y) => {
            const c = mix([22, 88, 146], [40, 128, 182], deep(x, y));
            const chop = chopA((x / SIZE) * 16, (y / SIZE) * 64) * 0.65 + chopB((x / SIZE) * 32, (y / SIZE) * 128) * 0.35;
            const k = 0.9 + chop * 0.14 + Math.max(0, chop - 0.72) * 0.9;
            return [c[0] * k, c[1] * k, c[2] * k, 255];
        });
    },
    waves: () => { // transparent glints on wave crests, to drift over water
        const a = lattice(12, 44, 48), b = lattice(24, 45, 96);
        return paint((x, y) => {
            const v = a((x / SIZE) * 12, (y / SIZE) * 48) * 0.6 + b((x / SIZE) * 24, (y / SIZE) * 96) * 0.4;
            return [255, 255, 255, clamp01((v - 0.68) * 5) * 150];
        });
    },
    caustics: () => { // transparent light ripples to layer over water (animate by moving it)
        const a = fbm(8, 3, 51), b = fbm(8, 3, 52);
        return paint((x, y) => {
            const v = (1 - Math.abs(a(x, y) - b(x, y)) * 6);
            return [255, 255, 255, clamp01(v) ** 3 * 120];
        });
    },
    foam: () => {
        const n = fbm(16, 3, 61);
        return paint((x, y) => [255, 255, 255, clamp01((n(x, y) - 0.45) * 3) * 230]);
    },
    concrete: () => {
        const stain = fbm(4, 4, 71), grit = fbm(64, 2, 72);
        return paint((x, y) => {
            const k = 0.86 + stain(x, y) * 0.16 + (grit(x, y) - 0.5) * 0.12;
            const seam = x % 128 < 1.2 || y % 128 < 1.2 ? 0.8 : 1;
            return [182 * k * seam, 182 * k * seam, 176 * k * seam, 255];
        });
    },
    asphalt: () => {
        const stain = fbm(4, 3, 81), grit = fbm(128, 1, 82);
        return paint((x, y) => {
            const k = 0.85 + stain(x, y) * 0.2 + (grit(x, y) - 0.5) * 0.35;
            return [62 * k, 64 * k, 68 * k, 255];
        });
    },
    wood: () => { // planks running left-right
        const grain = fbm(4, 4, 91);
        return paint((x, y) => {
            const plank = Math.floor(y / 32);
            const tone = [0.92, 1.04, 0.97, 1.08, 0.95, 1.0, 1.06, 0.9][plank % 8];
            const g = Math.sin((y + grain(x, y) * 40) * 0.9) * 0.5 + 0.5;
            const k = tone * (0.82 + g * 0.2);
            const edge = y % 32 < 1.5 ? 0.55 : 1;
            const butt = (x + plank * 97) % 256 < 1.5 ? 0.6 : 1;
            return [150 * k * edge * butt, 100 * k * edge * butt, 60 * k * edge * butt, 255];
        });
    },
    dirt: () => {
        const clump = fbm(8, 4, 101), grit = fbm(64, 2, 102);
        return paint((x, y) => {
            const c = mix([96, 70, 46], [140, 104, 70], clump(x, y));
            const k = 0.88 + grit(x, y) * 0.24;
            return [c[0] * k, c[1] * k, c[2] * k, 255];
        });
    },
    rock: () => {
        const big = fbm(4, 5, 111), crack = fbm(16, 2, 112);
        return paint((x, y) => {
            const c = mix([92, 92, 96], [150, 148, 144], big(x, y));
            const cr = 1 - Math.abs(crack(x, y) * 2 - 1);
            const k = cr > 0.94 ? 0.6 : 1;
            return [c[0] * k, c[1] * k, c[2] * k, 255];
        });
    },
    snow: () => {
        const drift = fbm(4, 4, 121), sparkle = fbm(128, 1, 122);
        return paint((x, y) => {
            const k = 0.93 + drift(x, y) * 0.07;
            const s = sparkle(x, y) > 0.93 ? 1.06 : 1;
            return [236 * k * s, 242 * k * s, 250 * k, 255];
        });
    },
    felt: () => {
        const n = fbm(8, 3, 131), fib = fbm(128, 1, 132);
        return paint((x, y) => {
            const k = 0.92 + n(x, y) * 0.1 + (fib(x, y) - 0.5) * 0.08;
            return [24 * k, 110 * k, 66 * k, 255];
        });
    },
    metal: () => {
        const brush = lattice(256, 141), n = fbm(4, 2, 142);
        return paint((x, y) => {
            const k = 0.85 + brush(x * 0.02, y) * 0.2 + n(x, y) * 0.08;
            return [168 * k, 172 * k, 178 * k, 255];
        });
    },
};

const sources = new Map<TextureKind, HTMLCanvasElement>();
const patterns = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern>>();

/**
 * A repeating texture for fillStyle/strokeStyle. `tint` multiplies the
 * texture (e.g. "#ff8080"); `scale` grows it (1 = a 128-unit tile).
 * Patterns are anchored to the canvas origin; pass an offset to move them
 * (for flowing water) or to pin them to a moving object.
 */
export function texture(ctx: CanvasRenderingContext2D, kind: TextureKind, opts: { scale?: number; tint?: string; dx?: number; dy?: number; rotate?: number } = {}): CanvasPattern {
    let src = sources.get(kind);
    if (!src) sources.set(kind, (src = PAINTERS[kind]()));
    const key = `${kind}|${opts.tint ?? ""}`;
    let map = patterns.get(ctx);
    if (!map) patterns.set(ctx, (map = new Map()));
    let pat = map.get(key);
    if (!pat) {
        let img: HTMLCanvasElement = src;
        if (opts.tint) {
            img = document.createElement("canvas");
            img.width = img.height = SIZE;
            const g = img.getContext("2d")!;
            g.drawImage(src, 0, 0);
            g.globalCompositeOperation = "multiply";
            g.fillStyle = opts.tint;
            g.fillRect(0, 0, SIZE, SIZE);
            g.globalCompositeOperation = "destination-in";
            g.drawImage(src, 0, 0);
        }
        pat = ctx.createPattern(img, "repeat")!;
        map.set(key, pat);
    }
    const s = SCALE * (opts.scale ?? 1);
    const m = new DOMMatrix().translate(opts.dx ?? 0, opts.dy ?? 0).rotate(((opts.rotate ?? 0) * 180) / Math.PI).scale(s, s);
    pat.setTransform(m);
    return pat;
}

// --- Lighting ------------------------------------------------------------------

/** Run `draw` with a soft drop shadow under whatever it paints. */
export function softShadow(ctx: CanvasRenderingContext2D, draw: () => void, o: { blur?: number; dx?: number; dy?: number; color?: string } = {}): void {
    ctx.save();
    ctx.shadowColor = o.color ?? "rgba(0,0,0,0.35)";
    ctx.shadowBlur = o.blur ?? 8;
    ctx.shadowOffsetX = o.dx ?? 3;
    ctx.shadowOffsetY = o.dy ?? 5;
    draw();
    ctx.restore();
}

/** Darken the edges of the frame, like a camera lens. */
export function vignette(ctx: CanvasRenderingContext2D, w: number, h: number, strength = 0.35): void {
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.6);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(0,0,0,${strength})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
}

/**
 * A sphere-like fill for a circle at (x, y) radius r: highlight up-left,
 * core colour, darker rim. Good for balls, bumpers, buoys.
 */
export function sphereGradient(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, opts: { light?: string; dark?: string } = {}): CanvasGradient {
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
    g.addColorStop(0, opts.light ?? "rgba(255,255,255,0.95)");
    g.addColorStop(0.25, color);
    g.addColorStop(1, opts.dark ?? shadeColor(color, -45));
    return g;
}

function parseColor(color: string): [number, number, number] {
    const m = color.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
    let hex = color.replace("#", "");
    if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
    const n = parseInt(hex.slice(0, 6), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Lighter (+) or darker (−) version of a colour (#rgb, #rrggbb or rgb()), by percent. */
export function shadeColor(color: string, percent: number): string {
    const f = (c: number): number => Math.max(0, Math.min(255, Math.round(c + (percent < 0 ? c : 255 - c) * (percent / 100))));
    const [r, g, b] = parseColor(color);
    return `rgb(${f(r)},${f(g)},${f(b)})`;
}

/** Top-left lit linear gradient across a box: light edge → colour → dark edge. */
export function litGradient(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, amount = 22): CanvasGradient {
    const g = ctx.createLinearGradient(x, y, x + w * 0.4, y + h);
    g.addColorStop(0, shadeColor(color, amount));
    g.addColorStop(0.5, color);
    g.addColorStop(1, shadeColor(color, -amount));
    return g;
}
