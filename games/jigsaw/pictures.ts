// The jigsaw's pictures: original scenes painted in code, so they're crisp at
// any size and cost nothing to download. Each one is drawn on a 1200×1200
// square from a fixed seed, so it looks the same every time.

type C = CanvasRenderingContext2D;
type R = () => number;

export const SIZE = 1200;
const S = SIZE;

export interface Picture {
    id: string;
    name: string;
    draw: (c: C, r: R) => void;
}

function rng(seed: number): R {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const between = (r: R, a: number, b: number): number => a + r() * (b - a);
const pick = <T,>(r: R, list: T[]): T => list[Math.floor(r() * list.length)];

function sky(c: C, y0: number, y1: number, stops: [number, string][]): void {
    const g = c.createLinearGradient(0, y0, 0, y1);
    for (const [at, col] of stops) g.addColorStop(at, col);
    c.fillStyle = g;
    c.fillRect(0, y0, S, y1 - y0);
}

/** A jagged skyline (midpoint displacement): y for each of 2^k+1 points across the width. */
function ridge(r: R, base: number, amp: number, rough = 0.55, k = 8): number[] {
    const n = (1 << k) + 1;
    const ys = new Array<number>(n).fill(base);
    ys[0] = base + between(r, -amp, amp) * 0.5;
    ys[n - 1] = base + between(r, -amp, amp) * 0.5;
    let step = n - 1, a = amp;
    while (step > 1) {
        const half = step / 2;
        for (let i = half; i < n; i += step) ys[i] = (ys[i - half] + ys[i + half]) / 2 + between(r, -a, a);
        step = half;
        a *= rough;
    }
    return ys;
}

function ridgePath(c: C, ys: number[], bottom = S): void {
    c.beginPath();
    c.moveTo(0, bottom);
    ys.forEach((y, i) => c.lineTo((i / (ys.length - 1)) * S, y));
    c.lineTo(S, bottom);
    c.closePath();
}

function fillRidge(c: C, ys: number[], fill: string | CanvasGradient, bottom = S): void {
    ridgePath(c, ys, bottom);
    c.fillStyle = fill;
    c.fill();
}

/** Rolling hills from a few sine waves. */
function hill(c: C, base: number, waves: [number, number, number][], fill: string | CanvasGradient, bottom = S): number[] {
    const ys: number[] = [];
    for (let i = 0; i <= 120; i++) {
        const x = (i / 120) * S;
        let y = base;
        for (const [amp, freq, phase] of waves) y += Math.sin((x / S) * Math.PI * 2 * freq + phase) * amp;
        ys.push(y);
    }
    fillRidge(c, ys, fill, bottom);
    return ys;
}

const at = (ys: number[], x: number): number => {
    const f = (x / S) * (ys.length - 1);
    const i = Math.max(0, Math.min(ys.length - 2, Math.floor(f)));
    return ys[i] + (ys[i + 1] - ys[i]) * (f - i);
};

function cloud(c: C, r: R, x: number, y: number, w: number, fill: string, shade?: string): void {
    const puffs = 5 + Math.floor(r() * 4);
    const pts: [number, number, number][] = [];
    for (let i = 0; i < puffs; i++) {
        const t = i / (puffs - 1);
        const rad = w * (0.13 + 0.12 * Math.sin(t * Math.PI)) * between(r, 0.8, 1.2);
        pts.push([x + (t - 0.5) * w * 0.8, y - rad * 0.4, rad]);
    }
    if (shade) {
        c.fillStyle = shade;
        for (const [px, py, pr] of pts) { c.beginPath(); c.arc(px, py + pr * 0.18, pr, 0, Math.PI * 2); c.fill(); }
    }
    c.fillStyle = fill;
    for (const [px, py, pr] of pts) { c.beginPath(); c.arc(px, py, pr, 0, Math.PI * 2); c.fill(); }
    c.fillRect(x - w * 0.42, y - w * 0.06, w * 0.84, w * 0.08);
}

function stars(c: C, r: R, n: number, maxY: number, size = 2.2, col = "#ffffff"): void {
    c.fillStyle = col;
    for (let i = 0; i < n; i++) {
        const x = r() * S, y = Math.pow(r(), 1.4) * maxY, s = Math.pow(r(), 3) * size + 0.5;
        c.globalAlpha = between(r, 0.35, 1);
        c.beginPath(); c.arc(x, y, s, 0, Math.PI * 2); c.fill();
    }
    c.globalAlpha = 1;
}

function pine(c: C, x: number, base: number, h: number, fill: string, snow?: string): void {
    const w = h * 0.42;
    c.fillStyle = fill;
    c.fillRect(x - h * 0.03, base - h * 0.15, h * 0.06, h * 0.16);
    for (let k = 0; k < 4; k++) {
        const top = base - h + k * h * 0.2, bot = base - h * 0.12 - (3 - k) * h * 0.16, ww = w * (0.45 + k * 0.2);
        c.beginPath(); c.moveTo(x, top); c.lineTo(x + ww, bot); c.lineTo(x - ww, bot); c.closePath(); c.fill();
        if (snow) {
            c.fillStyle = snow;
            c.beginPath(); c.moveTo(x, top); c.lineTo(x + ww * 0.45, top + (bot - top) * 0.45); c.lineTo(x - ww * 0.45, top + (bot - top) * 0.45); c.closePath(); c.fill();
            c.fillStyle = fill;
        }
    }
}

function roundTree(c: C, r: R, x: number, base: number, h: number, leaf: string[], trunk: string): void {
    c.fillStyle = trunk;
    c.fillRect(x - h * 0.05, base - h * 0.5, h * 0.1, h * 0.5);
    for (let i = 0; i < 7; i++) {
        c.fillStyle = pick(r, leaf);
        const a = between(r, 0, Math.PI * 2), d = between(r, 0, h * 0.2);
        c.beginPath(); c.arc(x + Math.cos(a) * d, base - h * 0.68 + Math.sin(a) * d * 0.8, h * between(r, 0.18, 0.28), 0, Math.PI * 2); c.fill();
    }
}

function glow(c: C, x: number, y: number, rad: number, col: string): void {
    const g = c.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, col);
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
}

function disc(c: C, x: number, y: number, rad: number, fill: string | CanvasGradient): void {
    c.fillStyle = fill;
    c.beginPath(); c.arc(x, y, rad, 0, Math.PI * 2); c.fill();
}

function ell(c: C, x: number, y: number, rx: number, ry: number, rot: number, fill: string): void {
    c.fillStyle = fill;
    c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); c.fill();
}

// ---------------------------------------------------------------------------

function mountainLake(c: C, r: R): void {
    const H = 700;
    sky(c, 0, H, [[0, "#22184f"], [0.45, "#7a3a7c"], [0.78, "#e2627a"], [1, "#ffb36b"]]);
    stars(c, r, 70, 260, 1.6);
    glow(c, 800, 600, 360, "rgba(255,190,120,0.55)");
    disc(c, 800, 600, 80, "#ffe1a8");
    c.globalAlpha = 0.55;
    for (let i = 0; i < 9; i++) {
        const y = between(r, 300, 560), x = r() * S, w = between(r, 200, 420);
        ell(c, x, y, w / 2, between(r, 6, 14), 0, pick(r, ["#ff9a8b", "#f7768e", "#ffc29a"]));
    }
    c.globalAlpha = 1;
    const far = ridge(r, 470, 140, 0.55);
    fillRidge(c, far, "#7d5a9c");
    c.save(); ridgePath(c, far); c.clip();
    const top = Math.min(...far);
    c.fillStyle = "#f3e3f4";
    c.beginPath(); c.moveTo(0, top + 80);
    far.forEach((y, i) => c.lineTo((i / (far.length - 1)) * S, Math.min(y + 34, top + 80 + Math.sin(i * 0.7) * 14)));
    c.lineTo(S, top + 80); c.lineTo(S, 0); c.lineTo(0, 0); c.closePath(); c.fill();
    c.restore();
    const mid = ridge(r, 590, 90, 0.5);
    fillRidge(c, mid, "#4d3672");
    const near = ridge(r, 660, 45, 0.5);
    fillRidge(c, near, "#2b2050");
    for (let x = -20; x < S + 20; x += between(r, 14, 30)) pine(c, x, at(near, x) + 40, between(r, 40, 95), "#1a1338");
    // lake
    sky(c, H, S, [[0, "#f39a7a"], [0.25, "#a24f80"], [1, "#1c1540"]]);
    c.save(); c.globalAlpha = 0.3; c.translate(0, H * 2); c.scale(1, -1); fillRidge(c, mid, "#3a2860", H); fillRidge(c, near, "#1e1640", H); c.restore();
    c.strokeStyle = "#ffd59c";
    for (let i = 0; i < 70; i++) {
        const y = between(r, H + 8, 1000), spread = (y - H) * 0.5 + 30;
        c.globalAlpha = between(r, 0.3, 0.9) * (1 - (y - H) / 400);
        c.lineWidth = between(r, 2, 5);
        const x = 800 + between(r, -spread, spread) * 0.5;
        c.beginPath(); c.moveTo(x - between(r, 10, 40), y); c.lineTo(x + between(r, 10, 40), y); c.stroke();
    }
    c.globalAlpha = 0.25; c.strokeStyle = "#ffffff"; c.lineWidth = 2;
    for (let i = 0; i < 40; i++) { const y = between(r, H + 20, S), x = r() * S; c.beginPath(); c.moveTo(x, y); c.lineTo(x + between(r, 30, 90), y); c.stroke(); }
    c.globalAlpha = 1;
    // shore and trees in front
    c.fillStyle = "#120c26";
    c.beginPath(); c.moveTo(0, 980); c.quadraticCurveTo(220, 940, 420, 1040); c.quadraticCurveTo(560, 1110, 640, S); c.lineTo(0, S); c.closePath(); c.fill();
    for (let x = 0; x < 380; x += between(r, 26, 50)) pine(c, x, 1010 + x * 0.12, between(r, 170, 300), "#0d0920");
    c.beginPath(); c.moveTo(S, 1020); c.quadraticCurveTo(1000, 1060, 900, S); c.lineTo(S, S); c.closePath(); c.fill();
    for (let x = 960; x < S + 30; x += between(r, 30, 55)) pine(c, x, 1080, between(r, 150, 260), "#0d0920");
    for (let i = 0; i < 6; i++) ell(c, between(r, 60, 520), between(r, 1080, 1180), between(r, 30, 70), between(r, 16, 30), 0, pick(r, ["#2a2045", "#221a3a"]));
}

function balloon(c: C, r: R, x: number, y: number, rad: number): void {
    const cols = pick(r, [["#ff5d5d", "#ffd23f"], ["#4cc9f0", "#f72585"], ["#7bd389", "#ffffff"], ["#ff9f1c", "#2ec4b6"], ["#9b5de5", "#fee440"], ["#ef476f", "#118ab2"], ["#ffffff", "#e63946"]]);
    // ropes and basket
    c.strokeStyle = "#5b4636"; c.lineWidth = Math.max(1, rad * 0.025);
    const by = y + rad * 1.65;
    c.beginPath(); c.moveTo(x - rad * 0.32, y + rad * 1.18); c.lineTo(x - rad * 0.16, by); c.moveTo(x + rad * 0.32, y + rad * 1.18); c.lineTo(x + rad * 0.16, by); c.stroke();
    c.fillStyle = "#8b5a2b"; c.fillRect(x - rad * 0.18, by, rad * 0.36, rad * 0.26);
    c.fillStyle = "#6b4220"; c.fillRect(x - rad * 0.18, by, rad * 0.36, rad * 0.06);
    // envelope
    c.save();
    c.beginPath();
    c.moveTo(x, y + rad * 1.2);
    c.bezierCurveTo(x - rad * 0.4, y + rad * 0.95, x - rad * 1.05, y + rad * 0.4, x - rad, y - rad * 0.1);
    c.arc(x, y - rad * 0.1, rad, Math.PI, 0);
    c.bezierCurveTo(x + rad * 1.05, y + rad * 0.4, x + rad * 0.4, y + rad * 0.95, x, y + rad * 1.2);
    c.closePath();
    c.fillStyle = cols[0]; c.fill();
    c.clip();
    c.fillStyle = cols[1];
    for (let k = -3; k <= 3; k += 2) {
        c.beginPath();
        c.moveTo(x, y + rad * 1.3);
        c.quadraticCurveTo(x + k * rad * 0.36, y, x + k * rad * 0.12, y - rad * 1.2);
        c.lineTo(x + (k + 1) * rad * 0.12, y - rad * 1.2);
        c.quadraticCurveTo(x + (k + 1) * rad * 0.36, y, x, y + rad * 1.3);
        c.fill();
    }
    c.fillStyle = "rgba(255,255,255,0.8)"; c.fillRect(x - rad * 1.2, y + rad * 0.55, rad * 2.4, rad * 0.08);
    const g = c.createRadialGradient(x - rad * 0.4, y - rad * 0.5, rad * 0.1, x, y, rad * 1.4);
    g.addColorStop(0, "rgba(255,255,255,0.35)"); g.addColorStop(0.5, "rgba(255,255,255,0)"); g.addColorStop(1, "rgba(0,0,40,0.35)");
    c.fillStyle = g; c.fillRect(x - rad * 1.3, y - rad * 1.3, rad * 2.6, rad * 2.7);
    c.restore();
}

function balloons(c: C, r: R): void {
    sky(c, 0, 820, [[0, "#3d9be9"], [0.6, "#8fd0ff"], [1, "#d9f1ff"]]);
    for (let i = 0; i < 7; i++) cloud(c, r, r() * S, between(r, 80, 650), between(r, 160, 340), "rgba(255,255,255,0.95)", "rgba(200,225,245,0.9)");
    hill(c, 720, [[30, 1.3, 1], [18, 3, 2]], "#9bd07a");
    hill(c, 800, [[40, 0.9, 3], [15, 2.6, 1]], "#6fb85a");
    for (let x = 30; x < S; x += between(r, 60, 140)) roundTree(c, r, x, 790 + Math.sin(x / 90) * 20, between(r, 40, 70), ["#3e8e41", "#4fa34f", "#2f7a35"], "#6b4a2c");
    // patchwork fields
    const fields = ["#b7d96a", "#e8d36a", "#8cc35a", "#d8b45a", "#a6d47a", "#6fae4a"];
    for (let row = 0; row < 5; row++) {
        const y0 = 860 + row * 70 + row * row * 6, y1 = y0 + 72 + row * 12;
        let x = -between(r, 0, 120);
        while (x < S) {
            const w = between(r, 140, 300) + row * 40;
            c.fillStyle = pick(r, fields);
            c.beginPath(); c.moveTo(x, y0); c.lineTo(x + w, y0 + 4); c.lineTo(x + w + 30, y1); c.lineTo(x + 30, y1); c.closePath(); c.fill();
            c.strokeStyle = "rgba(60,90,40,0.25)"; c.lineWidth = 2;
            for (let k = 1; k < 5; k++) { c.beginPath(); c.moveTo(x + 6, y0 + (k * (y1 - y0)) / 5); c.lineTo(x + w + 20, y0 + (k * (y1 - y0)) / 5); c.stroke(); }
            x += w;
        }
    }
    c.fillStyle = "#c33b2c"; c.fillRect(840, 880, 110, 70);
    c.fillStyle = "#7a2a20"; c.beginPath(); c.moveTo(830, 882); c.lineTo(895, 835); c.lineTo(960, 882); c.closePath(); c.fill();
    c.fillStyle = "#fff"; c.fillRect(880, 905, 30, 45);
    const spots: [number, number, number][] = [[260, 330, 120], [640, 210, 150], [960, 420, 105], [150, 620, 70], [480, 520, 60], [800, 650, 55], [1080, 170, 70], [380, 120, 45], [700, 470, 38], [1120, 600, 40], [560, 700, 28]];
    for (const [x, y, rad] of spots.sort((a, b) => a[2] - b[2])) balloon(c, r, x, y, rad);
    c.strokeStyle = "#2d3a4a"; c.lineWidth = 3;
    for (let i = 0; i < 6; i++) { const x = between(r, 200, 1100), y = between(r, 60, 300), w = between(r, 10, 18); c.beginPath(); c.moveTo(x - w, y - w * 0.4); c.quadraticCurveTo(x - w * 0.4, y - w * 0.6, x, y); c.quadraticCurveTo(x + w * 0.4, y - w * 0.6, x + w, y - w * 0.4); c.stroke(); }
}

function fish(c: C, r: R, x: number, y: number, len: number, dir: number): void {
    const kind = Math.floor(r() * 4);
    const body = ["#ff7b1c", "#3fa7ff", "#ffd23f", "#b06bff"][kind];
    c.save(); c.translate(x, y); c.scale(dir, 1);
    c.fillStyle = body;
    c.beginPath(); c.moveTo(-len * 0.45, 0); c.lineTo(-len * 0.75, -len * 0.25); c.lineTo(-len * 0.7, 0); c.lineTo(-len * 0.75, len * 0.25); c.closePath(); c.fill();
    ell(c, 0, 0, len * 0.5, len * 0.27, 0, body);
    c.save(); c.beginPath(); c.ellipse(0, 0, len * 0.5, len * 0.27, 0, 0, Math.PI * 2); c.clip();
    if (kind === 0) { c.fillStyle = "#ffffff"; c.fillRect(-len * 0.12, -len, len * 0.13, len * 2); c.fillRect(len * 0.22, -len, len * 0.1, len * 2); }
    else if (kind === 1) { c.fillStyle = "#1b3a8a"; c.fillRect(-len, -len * 0.06, len * 2, len * 0.12); }
    else if (kind === 2) { c.fillStyle = "#ff9f1c"; for (let k = -2; k <= 2; k++) { c.beginPath(); c.arc(k * len * 0.15, len * 0.08, len * 0.05, 0, Math.PI * 2); c.fill(); } }
    else { c.fillStyle = "#ffd23f"; c.fillRect(-len, len * 0.02, len * 2, len * 0.4); }
    c.restore();
    disc(c, len * 0.3, -len * 0.05, len * 0.07, "#fff");
    disc(c, len * 0.32, -len * 0.05, len * 0.04, "#111");
    c.restore();
}

function branchCoral(c: C, r: R, x: number, y: number, len: number, ang: number, w: number, col: string, depth: number): void {
    const x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len;
    c.strokeStyle = col; c.lineWidth = w; c.lineCap = "round";
    c.beginPath(); c.moveTo(x, y); c.lineTo(x2, y2); c.stroke();
    if (depth <= 0) { disc(c, x2, y2, w * 0.7, col); return; }
    branchCoral(c, r, x2, y2, len * between(r, 0.65, 0.85), ang - between(r, 0.25, 0.55), w * 0.75, col, depth - 1);
    branchCoral(c, r, x2, y2, len * between(r, 0.65, 0.85), ang + between(r, 0.25, 0.55), w * 0.75, col, depth - 1);
}

function reef(c: C, r: R): void {
    sky(c, 0, S, [[0, "#1aa3d9"], [0.45, "#0a6fa8"], [1, "#04304f"]]);
    c.save(); c.globalCompositeOperation = "lighter";
    for (let i = 0; i < 9; i++) {
        const x = between(r, -100, S), w = between(r, 30, 110);
        const g = c.createLinearGradient(0, 0, 0, 900); g.addColorStop(0, "rgba(255,255,255,0.18)"); g.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = g; c.beginPath(); c.moveTo(x, 0); c.lineTo(x + w, 0); c.lineTo(x + w + 260, 900); c.lineTo(x + 200, 900); c.closePath(); c.fill();
    }
    c.restore();
    // distant reef silhouettes
    fillRidge(c, ridge(r, 820, 70, 0.6), "rgba(10,70,110,0.8)");
    const floor = hill(c, 1010, [[20, 1.5, 0.5], [10, 4, 1]], "#e2c98f");
    c.fillStyle = "rgba(160,130,80,0.5)";
    for (let i = 0; i < 300; i++) { const x = r() * S; disc(c, x, between(r, at(floor, x) + 10, S), between(r, 1, 3.5), "rgba(150,120,70,0.5)"); }
    // seaweed
    for (let i = 0; i < 14; i++) {
        const x = r() * S, h = between(r, 200, 480), col = pick(r, ["#2f9e5b", "#3fb86b", "#1f7a46"]);
        c.strokeStyle = col; c.lineWidth = between(r, 8, 16); c.lineCap = "round";
        c.beginPath(); c.moveTo(x, at(floor, x) + 20);
        for (let t = 0; t <= 1; t += 0.1) c.lineTo(x + Math.sin(t * 9 + i) * 26 * t, at(floor, x) + 20 - h * t);
        c.stroke();
    }
    // corals
    const coralCols = ["#ff6f91", "#ff9671", "#c34a9f", "#ffc75f", "#f9f871", "#e05a7a"];
    for (let i = 0; i < 9; i++) {
        const x = between(r, 40, S - 40), y = at(floor, x) + 30;
        branchCoral(c, r, x, y, between(r, 60, 110), -Math.PI / 2 + between(r, -0.2, 0.2), between(r, 14, 22), pick(r, coralCols), 4);
    }
    for (let i = 0; i < 6; i++) {
        const x = between(r, 40, S - 40), y = at(floor, x) + 40, rad = between(r, 50, 90), col = pick(r, ["#d98e5a", "#b6c65a", "#c58ad8"]);
        c.fillStyle = col; c.beginPath(); c.arc(x, y, rad, Math.PI, 0); c.closePath(); c.fill();
        c.strokeStyle = "rgba(0,0,0,0.2)"; c.lineWidth = 4;
        for (let k = 1; k < 5; k++) { c.beginPath(); c.arc(x, y, rad * k / 5, Math.PI * 1.05, Math.PI * 1.95); c.stroke(); }
    }
    // sea fans
    for (let i = 0; i < 3; i++) {
        const x = between(r, 80, S - 80), y = at(floor, x) + 20;
        c.strokeStyle = pick(r, ["#a855f7", "#f472b6"]); c.lineWidth = 3;
        for (let k = 0; k < 18; k++) { const a = -Math.PI * (0.15 + 0.7 * k / 17); c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + Math.cos(a) * 80, y + Math.sin(a) * 110, x + Math.cos(a) * 140, y + Math.sin(a) * 190); c.stroke(); }
    }
    // starfish and shells
    for (let i = 0; i < 5; i++) {
        const x = r() * S, y = between(r, 1080, 1180), rad = between(r, 18, 30);
        c.fillStyle = pick(r, ["#ff6b35", "#ffb703", "#e63946"]);
        c.beginPath();
        for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2 - Math.PI / 2, rr = k % 2 ? rad * 0.42 : rad; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
        c.closePath(); c.fill();
    }
    // turtle
    c.save(); c.translate(820, 330); c.rotate(-0.15);
    ell(c, -95, -40, 55, 18, -0.6, "#6aa56a"); ell(c, -95, 45, 45, 16, 0.6, "#6aa56a");
    ell(c, 70, -50, 60, 20, 0.5, "#6aa56a"); ell(c, 60, 55, 50, 18, -0.5, "#6aa56a");
    ell(c, 135, 0, 34, 26, 0, "#7dbb7a"); disc(c, 152, -8, 5, "#111");
    ell(c, 0, 0, 115, 80, 0, "#7a5a2a");
    c.strokeStyle = "#5a3f18"; c.lineWidth = 5;
    for (const [hx, hy] of [[0, 0], [-60, -30], [60, -30], [-60, 30], [60, 30]]) {
        c.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; c.lineTo(hx + Math.cos(a) * 30, hy + Math.sin(a) * 26); } c.closePath(); c.stroke();
    }
    c.restore();
    for (let i = 0; i < 16; i++) fish(c, r, between(r, 40, S - 40), between(r, 120, 900), between(r, 34, 80), r() < 0.5 ? -1 : 1);
    c.strokeStyle = "rgba(255,255,255,0.6)"; c.lineWidth = 2;
    for (let i = 0; i < 40; i++) { c.beginPath(); c.arc(between(r, 0, S), between(r, 0, 1000), between(r, 3, 12), 0, Math.PI * 2); c.stroke(); }
}

function cityNight(c: C, r: R): void {
    const H = 800;
    sky(c, 0, H, [[0, "#070b26"], [0.6, "#1d1b52"], [1, "#4a2f6e"]]);
    stars(c, r, 260, 520, 2);
    glow(c, 960, 190, 220, "rgba(220,230,255,0.35)");
    disc(c, 960, 190, 70, "#f3f1e4");
    for (let i = 0; i < 7; i++) disc(c, 960 + between(r, -45, 45), 190 + between(r, -45, 45), between(r, 6, 14), "rgba(180,180,170,0.45)");
    const layer = (base: number, minH: number, maxH: number, col: string, lit: number, winCol: string): void => {
        let x = -20;
        while (x < S) {
            const w = between(r, 50, 130), h = between(r, minH, maxH), top = base - h;
            c.fillStyle = col; c.fillRect(x, top, w, h + 2);
            if (r() < 0.3) { c.fillRect(x + w * 0.4, top - 40, 4, 40); }
            if (r() < 0.25) { c.beginPath(); c.moveTo(x, top); c.lineTo(x + w / 2, top - w * 0.4); c.lineTo(x + w, top); c.fill(); }
            const cw = 9, ch = 12;
            for (let wy = top + 12; wy < base - 16; wy += 22) for (let wx = x + 8; wx < x + w - 12; wx += 18) {
                if (r() < lit) { c.fillStyle = r() < 0.15 ? "#9fd8ff" : winCol; c.fillRect(wx, wy, cw, ch); }
            }
            x += w + between(r, 0, 12);
        }
    };
    layer(H, 180, 420, "#26244e", 0.18, "rgba(255,214,140,0.45)");
    // tall tower
    c.fillStyle = "#1a1836"; c.fillRect(540, 180, 90, H - 180); c.fillRect(575, 90, 20, 100);
    c.beginPath(); c.moveTo(540, 180); c.lineTo(585, 120); c.lineTo(630, 180); c.fill();
    disc(c, 585, 88, 6, "#ff4d4d"); glow(c, 585, 88, 30, "rgba(255,80,80,0.5)");
    for (let wy = 200; wy < H - 20; wy += 20) for (let wx = 550; wx < 620; wx += 14) if (r() < 0.45) { c.fillStyle = "#ffd98a"; c.fillRect(wx, wy, 8, 10); }
    layer(H, 90, 260, "#141230", 0.35, "#ffd27a");
    // river
    sky(c, H, S, [[0, "#1b1a48"], [1, "#05061a"]]);
    c.save(); c.globalCompositeOperation = "lighter";
    for (let i = 0; i < 500; i++) {
        const x = r() * S, y = between(r, H + 4, S), len = between(r, 8, 40);
        c.strokeStyle = pick(r, ["rgba(255,210,120,0.35)", "rgba(160,200,255,0.25)", "rgba(255,120,160,0.2)"]);
        c.lineWidth = between(r, 1.5, 4); c.beginPath(); c.moveTo(x, y); c.lineTo(x + len, y); c.stroke();
    }
    c.restore();
    // bridge
    c.fillStyle = "#0b0a1e"; c.fillRect(0, 900, S, 22);
    for (let x = 60; x < S; x += 240) { c.beginPath(); c.moveTo(x - 110, 922); c.quadraticCurveTo(x, 860, x + 110, 922); c.lineTo(x + 110, 935); c.quadraticCurveTo(x, 880, x - 110, 935); c.closePath(); c.fill(); c.fillRect(x + 110, 922, 22, 150); }
    for (let x = 20; x < S; x += 60) { c.fillStyle = "#0b0a1e"; c.fillRect(x, 870, 3, 30); disc(c, x + 1.5, 868, 5, "#ffe7a3"); glow(c, x + 1.5, 868, 22, "rgba(255,220,140,0.45)"); }
    // boat
    c.fillStyle = "#0e0d24"; c.beginPath(); c.moveTo(250, 1040); c.lineTo(470, 1040); c.lineTo(440, 1075); c.lineTo(275, 1075); c.closePath(); c.fill();
    c.fillRect(300, 1010, 110, 30);
    for (let k = 0; k < 5; k++) { c.fillStyle = "#ffd27a"; c.fillRect(310 + k * 20, 1018, 10, 10); }
}

function space(c: C, r: R): void {
    c.fillStyle = "#06051a"; c.fillRect(0, 0, S, S);
    c.save(); c.globalCompositeOperation = "lighter";
    for (let i = 0; i < 14; i++) glow(c, between(r, 100, 1100), between(r, 100, 900), between(r, 150, 380), pick(r, ["rgba(140,60,200,0.35)", "rgba(220,70,140,0.28)", "rgba(40,160,200,0.3)", "rgba(80,90,220,0.3)"]));
    c.restore();
    stars(c, r, 900, S, 2.4);
    for (let i = 0; i < 14; i++) {
        const x = r() * S, y = r() * S, s = between(r, 6, 14);
        c.strokeStyle = "rgba(255,255,255,0.7)"; c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(x - s, y); c.lineTo(x + s, y); c.moveTo(x, y - s); c.lineTo(x, y + s); c.stroke();
        disc(c, x, y, 2.5, "#fff");
    }
    // comet
    const cg = c.createLinearGradient(160, 140, 480, 330); cg.addColorStop(0, "rgba(255,255,255,0)"); cg.addColorStop(1, "rgba(200,240,255,0.9)");
    c.strokeStyle = cg; c.lineWidth = 6; c.lineCap = "round"; c.beginPath(); c.moveTo(160, 140); c.lineTo(480, 330); c.stroke(); disc(c, 482, 331, 8, "#eaffff");
    // big banded planet
    c.save(); c.beginPath(); c.arc(240, 1060, 420, 0, Math.PI * 2); c.clip();
    const bands = ["#e8a15c", "#c9733f", "#f3c48a", "#a8552e", "#e8925a", "#f6d3a2", "#b86a3a"];
    for (let y = 600; y < S + 100; y += 0) { const h = between(r, 20, 60); c.fillStyle = pick(r, bands); c.beginPath(); c.moveTo(-200, y); for (let x = -200; x <= 700; x += 40) c.lineTo(x, y + Math.sin(x / 70 + y) * 8); c.lineTo(700, y + h + 10); c.lineTo(-200, y + h + 10); c.closePath(); c.fill(); y += h; }
    ell(c, 360, 900, 60, 32, -0.2, "#c0502a");
    const sh = c.createRadialGradient(80, 860, 50, 240, 1060, 430); sh.addColorStop(0, "rgba(255,255,255,0.15)"); sh.addColorStop(0.6, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(0,0,20,0.75)");
    c.fillStyle = sh; c.fillRect(-200, 600, 900, 900);
    c.restore();
    // ringed planet
    const px = 860, py = 330, pr = 120;
    c.save(); c.translate(px, py); c.rotate(-0.35);
    c.strokeStyle = "rgba(200,220,255,0.75)"; c.lineWidth = 16;
    c.beginPath(); c.ellipse(0, 0, pr * 2, pr * 0.5, 0, Math.PI, Math.PI * 2); c.stroke();
    c.restore();
    const pg = c.createRadialGradient(px - 40, py - 50, 10, px, py, pr); pg.addColorStop(0, "#9ee6ff"); pg.addColorStop(0.7, "#3a7bd5"); pg.addColorStop(1, "#1b2d6b");
    disc(c, px, py, pr, pg);
    c.save(); c.translate(px, py); c.rotate(-0.35);
    c.strokeStyle = "rgba(200,220,255,0.85)"; c.lineWidth = 16;
    c.beginPath(); c.ellipse(0, 0, pr * 2, pr * 0.5, 0, 0, Math.PI); c.stroke();
    c.strokeStyle = "rgba(255,200,240,0.6)"; c.lineWidth = 6;
    c.beginPath(); c.ellipse(0, 0, pr * 2.25, pr * 0.58, 0, 0, Math.PI); c.stroke();
    c.restore();
    // moon
    const mg = c.createRadialGradient(1000, 760, 5, 1010, 770, 60); mg.addColorStop(0, "#e9e6f2"); mg.addColorStop(1, "#77708f");
    disc(c, 1010, 770, 60, mg);
    for (let i = 0; i < 6; i++) disc(c, 1010 + between(r, -35, 35), 770 + between(r, -35, 35), between(r, 5, 12), "rgba(90,84,110,0.6)");
    // rocket
    c.save(); c.translate(690, 760); c.rotate(0.6);
    const fl = c.createLinearGradient(0, 60, 0, 220); fl.addColorStop(0, "#fff3a0"); fl.addColorStop(0.4, "#ff9f1c"); fl.addColorStop(1, "rgba(255,60,40,0)");
    c.fillStyle = fl; c.beginPath(); c.moveTo(-22, 60); c.quadraticCurveTo(0, 260, 22, 60); c.fill();
    c.fillStyle = "#e63946"; c.beginPath(); c.moveTo(-30, 20); c.lineTo(-62, 75); c.lineTo(-24, 62); c.fill(); c.beginPath(); c.moveTo(30, 20); c.lineTo(62, 75); c.lineTo(24, 62); c.fill();
    c.fillStyle = "#f1f1f6"; c.beginPath(); c.moveTo(0, -110); c.bezierCurveTo(40, -70, 36, 20, 28, 66); c.lineTo(-28, 66); c.bezierCurveTo(-36, 20, -40, -70, 0, -110); c.fill();
    c.fillStyle = "#e63946"; c.beginPath(); c.moveTo(0, -110); c.bezierCurveTo(18, -95, 26, -80, 30, -62); c.lineTo(-30, -62); c.bezierCurveTo(-26, -80, -18, -95, 0, -110); c.fill();
    disc(c, 0, -20, 18, "#2b3a67"); disc(c, 0, -20, 12, "#7fd1ff"); disc(c, -4, -24, 4, "#e6f7ff");
    c.restore();
}

function flower(c: C, r: R, x: number, y: number, s: number): void {
    const kind = Math.floor(r() * 4);
    c.strokeStyle = "#3d8b3d"; c.lineWidth = Math.max(1, s * 0.12);
    c.beginPath(); c.moveTo(x, y + s * 2.2); c.quadraticCurveTo(x + s * 0.3, y + s, x, y); c.stroke();
    if (kind === 0) {
        c.fillStyle = "#ffffff";
        for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; ell(c, x + Math.cos(a) * s * 0.55, y + Math.sin(a) * s * 0.55, s * 0.42, s * 0.18, a, "#ffffff"); }
        disc(c, x, y, s * 0.3, "#ffc93c");
    } else if (kind === 1) {
        const col = pick(r, ["#ff4d6d", "#ff8fab", "#ffb703", "#c77dff"]);
        c.fillStyle = col;
        c.beginPath(); c.moveTo(x - s * 0.5, y - s * 0.5); c.lineTo(x - s * 0.25, y - s * 0.1); c.lineTo(x, y - s * 0.6); c.lineTo(x + s * 0.25, y - s * 0.1); c.lineTo(x + s * 0.5, y - s * 0.5); c.quadraticCurveTo(x + s * 0.55, y + s * 0.4, x, y + s * 0.35); c.quadraticCurveTo(x - s * 0.55, y + s * 0.4, x - s * 0.5, y - s * 0.5); c.fill();
    } else if (kind === 2) {
        for (let k = 0; k < 5; k++) { const a = k * Math.PI * 0.4; disc(c, x + Math.cos(a) * s * 0.38, y + Math.sin(a) * s * 0.38, s * 0.42, "#e63946"); }
        disc(c, x, y, s * 0.22, "#1b1b1b");
    } else {
        for (let k = 0; k < 6; k++) ell(c, x, y - k * s * 0.32, s * 0.16, s * 0.2, 0, k % 2 ? "#9d7bd8" : "#b693f0");
    }
}

function meadow(c: C, r: R): void {
    sky(c, 0, 700, [[0, "#6cc6ff"], [1, "#e4f6ff"]]);
    glow(c, 1000, 160, 240, "rgba(255,250,200,0.7)");
    disc(c, 1000, 160, 70, "#fff6b0");
    for (let i = 0; i < 5; i++) cloud(c, r, r() * S, between(r, 80, 380), between(r, 160, 300), "#ffffff", "rgba(210,235,250,0.9)");
    const far = hill(c, 560, [[40, 1.2, 0.3], [20, 2.5, 1]], "#9fd5a1");
    for (let x = 10; x < S; x += between(r, 30, 70)) roundTree(c, r, x, at(far, x) + 15, between(r, 30, 55), ["#5aa469", "#4c9160", "#6cba78"], "#6b4a2c");
    hill(c, 640, [[30, 0.8, 2], [14, 3, 0.5]], "#7cc46a");
    const g = c.createLinearGradient(0, 700, 0, S); g.addColorStop(0, "#69b84f"); g.addColorStop(1, "#3f8f34");
    hill(c, 720, [[20, 1.1, 4]], g);
    c.strokeStyle = "rgba(40,110,40,0.6)"; c.lineWidth = 2;
    for (let i = 0; i < 700; i++) { const x = r() * S, y = between(r, 720, S), h = 6 + (y - 700) * 0.04; c.beginPath(); c.moveTo(x, y); c.lineTo(x + between(r, -3, 3), y - h); c.stroke(); }
    const list: [number, number][] = [];
    for (let i = 0; i < 420; i++) list.push([r() * S, between(r, 700, S + 20)]);
    list.sort((a, b) => a[1] - b[1]);
    for (const [x, y] of list) flower(c, r, x, y, 4 + (y - 690) * 0.055);
    for (let i = 0; i < 7; i++) {
        const x = between(r, 100, 1100), y = between(r, 420, 900), s = between(r, 16, 28), col = pick(r, ["#ff9f1c", "#4cc9f0", "#f72585", "#ffd23f"]);
        ell(c, x - s * 0.6, y - s * 0.3, s * 0.7, s * 0.5, -0.5, col); ell(c, x + s * 0.6, y - s * 0.3, s * 0.7, s * 0.5, 0.5, col);
        ell(c, x - s * 0.45, y + s * 0.4, s * 0.45, s * 0.32, 0.4, col); ell(c, x + s * 0.45, y + s * 0.4, s * 0.45, s * 0.32, -0.4, col);
        ell(c, x, y, s * 0.12, s * 0.6, 0, "#2b2b2b");
    }
}

function house(c: C, r: R, x: number, base: number, w: number, h: number): void {
    const wall = pick(r, ["#f4e3c1", "#e9c46a", "#a8dadc", "#f1a7a0", "#e5e5e5", "#c9b38a"]);
    const roof = pick(r, ["#8d2f23", "#5b3a29", "#3e4a5b", "#a0522d"]);
    c.fillStyle = wall; c.fillRect(x, base - h, w, h);
    c.fillStyle = "#6b4a33"; c.fillRect(x + w * 0.72, base - h - h * 0.75, w * 0.12, h * 0.5);
    c.fillStyle = roof; c.beginPath(); c.moveTo(x - w * 0.1, base - h); c.lineTo(x + w / 2, base - h - h * 0.7); c.lineTo(x + w * 1.1, base - h); c.closePath(); c.fill();
    c.fillStyle = "#5a3520"; c.fillRect(x + w * 0.4, base - h * 0.45, w * 0.2, h * 0.45);
    for (const wx of [0.12, 0.68]) { c.fillStyle = "#fff"; c.fillRect(x + w * wx - 3, base - h * 0.8 - 3, w * 0.2 + 6, h * 0.25 + 6); c.fillStyle = "#ffd27a"; c.fillRect(x + w * wx, base - h * 0.8, w * 0.2, h * 0.25); }
    c.fillStyle = "rgba(220,220,220,0.6)";
    for (let k = 0; k < 4; k++) disc(c, x + w * 0.78 + k * 12, base - h * 1.9 - k * 26, 10 + k * 4, "rgba(235,235,235,0.55)");
}

function autumn(c: C, r: R): void {
    sky(c, 0, 650, [[0, "#ffc58a"], [1, "#fff0d6"]]);
    for (let i = 0; i < 4; i++) cloud(c, r, r() * S, between(r, 80, 300), between(r, 180, 300), "rgba(255,255,255,0.9)", "rgba(255,220,190,0.9)");
    const far = hill(c, 520, [[40, 1, 1], [20, 2.3, 0]], "#d98b4a");
    for (let x = 0; x < S; x += between(r, 25, 50)) roundTree(c, r, x, at(far, x) + 20, between(r, 40, 70), ["#c8553d", "#e07a3f", "#f2a541", "#a63d2a"], "#5a3520");
    hill(c, 610, [[25, 0.9, 2]], "#b5a24a");
    // church
    c.fillStyle = "#e8dcc4"; c.fillRect(880, 360, 70, 230);
    c.fillStyle = "#5b3a29"; c.beginPath(); c.moveTo(870, 360); c.lineTo(915, 230); c.lineTo(960, 360); c.closePath(); c.fill();
    disc(c, 915, 410, 14, "#fff"); c.strokeStyle = "#333"; c.lineWidth = 2; c.beginPath(); c.moveTo(915, 410); c.lineTo(915, 400); c.moveTo(915, 410); c.lineTo(923, 410); c.stroke();
    const g = c.createLinearGradient(0, 640, 0, S); g.addColorStop(0, "#9aa84a"); g.addColorStop(1, "#6d7a2f");
    c.fillStyle = g; c.fillRect(0, 640, S, S - 640);
    const spots: [number, number, number][] = [[40, 120, 140], [220, 160, 170], [420, 110, 130], [600, 150, 160], [1000, 140, 150], [1150, 120, 120]];
    for (const [x, w, h] of spots) house(c, r, x, 700, w, h);
    // path
    c.fillStyle = "#c9a878";
    c.beginPath(); c.moveTo(520, 700); c.bezierCurveTo(560, 850, 360, 950, 380, S); c.lineTo(760, S); c.bezierCurveTo(700, 950, 700, 820, 600, 700); c.closePath(); c.fill();
    c.strokeStyle = "rgba(120,90,60,0.35)"; c.lineWidth = 2;
    for (let i = 0; i < 120; i++) { const y = between(r, 710, S), t = (y - 700) / 500, x = 560 - 160 * t + between(r, -40 - t * 120, 40 + t * 120); c.beginPath(); c.ellipse(x, y, 10 + t * 16, 5 + t * 8, 0, 0, Math.PI * 2); c.stroke(); }
    // fence
    c.fillStyle = "#f2e8d5";
    for (let x = 0; x < 470; x += 34) { c.fillRect(x, 760, 10, 60); c.beginPath(); c.moveTo(x, 760); c.lineTo(x + 5, 750); c.lineTo(x + 10, 760); c.fill(); }
    c.fillRect(0, 775, 470, 7); c.fillRect(0, 800, 470, 7);
    for (let x = 800; x < S; x += 34) { c.fillRect(x, 760, 10, 60); }
    c.fillRect(800, 775, 400, 7); c.fillRect(800, 800, 400, 7);
    // big trees in front
    roundTree(c, r, 140, 1080, 380, ["#d9481e", "#f08a24", "#c0392b", "#f6b93b"], "#4a2c1a");
    roundTree(c, r, 1060, 1100, 420, ["#f6b93b", "#e58e26", "#d35400", "#f8c471"], "#4a2c1a");
    // pumpkins
    for (const [x, y, s] of [[300, 900, 40], [350, 930, 30], [860, 950, 46], [920, 980, 32], [260, 1120, 60]] as [number, number, number][]) {
        for (const dx of [-0.45, 0.45, 0]) ell(c, x + dx * s, y, s * 0.55, s * 0.5, 0, dx ? "#e06d10" : "#f5862a");
        c.fillStyle = "#4d6b1f"; c.fillRect(x - 3, y - s * 0.65, 6, s * 0.25);
    }
    // falling leaves
    for (let i = 0; i < 70; i++) ell(c, r() * S, r() * S, between(r, 6, 12), between(r, 3, 6), r() * Math.PI, pick(r, ["#e74c3c", "#f39c12", "#d35400", "#f1c40f"]));
}

function aurora(c: C, r: R): void {
    sky(c, 0, S, [[0, "#020716"], [0.55, "#0a2236"], [1, "#12324a"]]);
    stars(c, r, 500, 800, 2.2);
    c.save(); c.globalCompositeOperation = "lighter";
    const ribbons: [number, number, number, string, string][] = [[300, 160, 1.3, "rgba(80,255,170,", "rgba(60,200,255,"], [430, 220, 0.9, "rgba(60,255,150,", "rgba(200,80,255,"], [220, 120, 2.1, "rgba(120,255,200,", "rgba(255,90,180,"]];
    for (const [base, height, freq, low, high] of ribbons) {
        for (let x = 0; x < S; x += 3) {
            const y = base + Math.sin((x / S) * Math.PI * 2 * freq + base) * 70 + Math.sin(x / 47) * 12;
            const h = height * (0.6 + 0.4 * Math.sin(x / 90 + base));
            const g = c.createLinearGradient(0, y, 0, y - h);
            g.addColorStop(0, low + "0.32)"); g.addColorStop(0.5, low + "0.12)"); g.addColorStop(1, high + "0)");
            c.fillStyle = g; c.fillRect(x, y - h, 3, h);
        }
    }
    c.restore();
    const mts = ridge(r, 720, 130, 0.55);
    fillRidge(c, mts, "#1d3550");
    c.save(); ridgePath(c, mts); c.clip();
    c.fillStyle = "rgba(220,235,255,0.75)";
    mts.forEach((y, i) => { if (i % 2 === 0) { const x = (i / (mts.length - 1)) * S; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 8, y + 40); c.lineTo(x - 8, y + 40); c.fill(); } });
    c.restore();
    // frozen lake
    sky(c, 800, 900, [[0, "#3c6e8a"], [1, "#24465e"]]);
    c.save(); c.globalAlpha = 0.25; c.globalCompositeOperation = "lighter"; c.fillStyle = "#4dffb0"; c.fillRect(0, 810, S, 30); c.restore();
    const snow = c.createLinearGradient(0, 860, 0, S); snow.addColorStop(0, "#d7e6f5"); snow.addColorStop(1, "#9db8d6");
    const ground = hill(c, 900, [[30, 0.8, 1], [12, 2.4, 2]], snow);
    for (let x = -10; x < S; x += between(r, 40, 90)) if (x < 330 || x > 760) pine(c, x, at(ground, x) + 20, between(r, 120, 260), "#0d2233", "#e8f1fb");
    // cabin
    const cx = 470, cy = at(ground, 540) + 10;
    glow(c, 545, cy - 60, 260, "rgba(255,190,90,0.35)");
    c.fillStyle = "#5a3522"; c.fillRect(cx, cy - 120, 150, 120);
    c.strokeStyle = "#3e2416"; c.lineWidth = 3; for (let y = cy - 110; y < cy; y += 18) { c.beginPath(); c.moveTo(cx, y); c.lineTo(cx + 150, y); c.stroke(); }
    c.fillStyle = "#f2f6fb"; c.beginPath(); c.moveTo(cx - 25, cy - 115); c.lineTo(cx + 75, cy - 200); c.lineTo(cx + 175, cy - 115); c.closePath(); c.fill();
    c.fillStyle = "#3e2416"; c.fillRect(cx + 110, cy - 210, 22, 60);
    c.fillStyle = "#ffcf6e"; c.fillRect(cx + 20, cy - 80, 34, 30); c.fillRect(cx + 96, cy - 80, 34, 30);
    c.fillStyle = "#3e2416"; c.fillRect(cx + 62, cy - 62, 26, 62);
    for (let k = 0; k < 5; k++) disc(c, cx + 125 + k * 14, cy - 225 - k * 30, 10 + k * 5, "rgba(200,215,235,0.35)");
}

function palm(c: C, r: R, x: number, base: number, h: number, lean: number): void {
    let px = x, py = base;
    const segs = 14;
    for (let i = 0; i < segs; i++) {
        const t = i / segs, nx = x + lean * h * t * t, ny = base - h * t - h / segs;
        c.strokeStyle = i % 2 ? "#8b5a2b" : "#a0703a"; c.lineWidth = 34 - t * 16; c.lineCap = "butt";
        c.beginPath(); c.moveTo(px, py); c.lineTo(nx, ny); c.stroke();
        px = nx; py = ny;
    }
    for (let k = 0; k < 8; k++) {
        const a = -Math.PI / 2 + (k - 3.5) * 0.42 + between(r, -0.08, 0.08), len = h * between(r, 0.42, 0.55);
        const ex = px + Math.cos(a) * len, ey = py + Math.sin(a) * len * 0.6 + len * 0.35;
        const mx = px + Math.cos(a) * len * 0.55, my = py + Math.sin(a) * len * 0.55 - 30;
        c.strokeStyle = "#2f8a3a"; c.lineWidth = 7;
        c.beginPath(); c.moveTo(px, py); c.quadraticCurveTo(mx, my, ex, ey); c.stroke();
        for (let j = 1; j < 12; j++) {
            const t = j / 12, qx = (1 - t) * (1 - t) * px + 2 * (1 - t) * t * mx + t * t * ex, qy = (1 - t) * (1 - t) * py + 2 * (1 - t) * t * my + t * t * ey;
            const l = 36 * Math.sin(t * Math.PI) + 8;
            c.strokeStyle = j % 2 ? "#3fa34d" : "#2f8a3a"; c.lineWidth = 5;
            c.beginPath(); c.moveTo(qx, qy); c.lineTo(qx + Math.cos(a + 1.2) * l, qy + Math.sin(a + 1.2) * l + 10); c.moveTo(qx, qy); c.lineTo(qx + Math.cos(a - 1.2) * l, qy + Math.sin(a - 1.2) * l + 10); c.stroke();
        }
    }
    for (let k = 0; k < 3; k++) disc(c, px + (k - 1) * 14, py + 12, 11, "#6b4a1f");
}

function beach(c: C, r: R): void {
    const H = 540;
    sky(c, 0, H, [[0, "#2fa6e8"], [1, "#b8ecff"]]);
    glow(c, 260, 140, 200, "rgba(255,255,220,0.8)"); disc(c, 260, 140, 60, "#fffbe0");
    for (let i = 0; i < 5; i++) cloud(c, r, r() * S, between(r, 90, 360), between(r, 140, 260), "#ffffff", "rgba(220,240,255,0.9)");
    // island
    c.fillStyle = "#3c8d5a"; c.beginPath(); c.ellipse(900, H + 4, 160, 40, 0, Math.PI, 0); c.fill();
    for (const x of [850, 900, 960]) { c.strokeStyle = "#5b3a1e"; c.lineWidth = 5; c.beginPath(); c.moveTo(x, H - 20); c.lineTo(x + 6, H - 70); c.stroke(); for (let k = 0; k < 5; k++) ell(c, x + 6 + Math.cos(k * 1.25) * 16, H - 72 + Math.sin(k * 1.25) * 6, 18, 5, k * 1.25, "#2f7a3e"); }
    sky(c, H, 900, [[0, "#0a7cc2"], [0.5, "#1ab0c9"], [1, "#6fe3d6"]]);
    c.strokeStyle = "rgba(255,255,255,0.5)"; c.lineWidth = 2;
    for (let i = 0; i < 90; i++) { const y = between(r, H + 6, 880), x = r() * S, w = 10 + (y - H) * 0.12; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + w / 2, y - 4, x + w, y); c.stroke(); }
    // boat
    c.fillStyle = "#ffffff"; c.beginPath(); c.moveTo(560, 640); c.lineTo(560, 470); c.lineTo(650, 630); c.closePath(); c.fill();
    c.fillStyle = "#ff6b6b"; c.beginPath(); c.moveTo(552, 640); c.lineTo(552, 500); c.lineTo(490, 630); c.closePath(); c.fill();
    c.fillStyle = "#7a4a2a"; c.beginPath(); c.moveTo(480, 645); c.lineTo(670, 645); c.lineTo(645, 670); c.lineTo(505, 670); c.closePath(); c.fill();
    // sand
    const sand = c.createLinearGradient(0, 820, 0, S); sand.addColorStop(0, "#f3d79b"); sand.addColorStop(1, "#e7c17a");
    c.fillStyle = "#d9b77a"; c.beginPath(); c.moveTo(0, 860); c.bezierCurveTo(300, 820, 700, 900, S, 800); c.lineTo(S, S); c.lineTo(0, S); c.closePath(); c.fill();
    c.fillStyle = sand; c.beginPath(); c.moveTo(0, 880); c.bezierCurveTo(300, 840, 700, 920, S, 820); c.lineTo(S, S); c.lineTo(0, S); c.closePath(); c.fill();
    c.strokeStyle = "rgba(255,255,255,0.9)"; c.lineWidth = 8; c.beginPath(); c.moveTo(0, 858); for (let x = 0; x <= S; x += 30) c.lineTo(x, 858 - (x / S) * 60 + Math.sin(x / 22) * 6 + Math.sin(x / 300) * 18); c.stroke();
    for (let i = 0; i < 260; i++) disc(c, r() * S, between(r, 880, S), between(r, 1, 3), "rgba(170,130,70,0.45)");
    // umbrella, towel, shells
    c.fillStyle = "#4cc9f0"; c.save(); c.translate(860, 1010); c.rotate(0.2); c.fillRect(-70, -30, 140, 70); c.fillStyle = "#ffffff"; for (let k = -60; k < 70; k += 30) c.fillRect(k, -30, 12, 70); c.restore();
    c.strokeStyle = "#555"; c.lineWidth = 6; c.beginPath(); c.moveTo(760, 1090); c.lineTo(800, 880); c.stroke();
    c.save(); c.translate(800, 880); c.rotate(0.18);
    const cols = ["#ff4d6d", "#ffffff", "#ffd23f", "#ffffff", "#ff4d6d", "#ffffff"];
    for (let k = 0; k < 6; k++) { c.fillStyle = cols[k]; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 150, Math.PI + (k * Math.PI) / 6, Math.PI + ((k + 1) * Math.PI) / 6); c.closePath(); c.fill(); }
    c.restore();
    for (let i = 0; i < 4; i++) { const x = between(r, 450, 1150), y = between(r, 1080, 1170), s = between(r, 14, 22); c.fillStyle = pick(r, ["#ffb4a2", "#f8edeb", "#e5989b"]); c.beginPath(); c.arc(x, y, s, Math.PI, 0); c.lineTo(x, y + s * 0.4); c.closePath(); c.fill(); }
    // crab
    ell(c, 620, 1120, 34, 22, 0, "#e63946"); disc(c, 610, 1094, 5, "#111"); disc(c, 630, 1094, 5, "#111");
    c.strokeStyle = "#e63946"; c.lineWidth = 5; for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { c.beginPath(); c.moveTo(620 + s * 26, 1122 + k * 6); c.lineTo(620 + s * 50, 1140 + k * 8); c.stroke(); }
    disc(c, 572, 1100, 12, "#e63946"); disc(c, 668, 1100, 12, "#e63946");
    palm(c, r, 150, 1140, 640, 0.35);
    palm(c, r, 330, 1180, 460, -0.25);
}

function stainedGlass(c: C, r: R): void {
    c.fillStyle = "#1a1a1a"; c.fillRect(0, 0, S, S);
    // background mosaic of triangles
    const n = 12, cell = S / n, pts: [number, number][][] = [];
    for (let i = 0; i <= n; i++) { pts.push([]); for (let j = 0; j <= n; j++) pts[i].push([j * cell + (j && j < n ? between(r, -cell * 0.3, cell * 0.3) : 0), i * cell + (i && i < n ? between(r, -cell * 0.3, cell * 0.3) : 0)]); }
    const hueAt = (x: number, y: number): number => (Math.atan2(y - S / 2, x - S / 2) / (Math.PI * 2)) * 360 + 200 + Math.hypot(x - S / 2, y - S / 2) * 0.15;
    const tri = (a: [number, number], b: [number, number], d: [number, number]): void => {
        const cx = (a[0] + b[0] + d[0]) / 3, cy = (a[1] + b[1] + d[1]) / 3;
        c.fillStyle = `hsl(${hueAt(cx, cy) + between(r, -18, 18)}, ${between(r, 55, 80)}%, ${between(r, 38, 58)}%)`;
        c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.lineTo(d[0], d[1]); c.closePath(); c.fill();
        c.strokeStyle = "#151515"; c.lineWidth = 6; c.stroke();
    };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = pts[i][j], b = pts[i][j + 1], d = pts[i + 1][j], e = pts[i + 1][j + 1]; if ((i + j) % 2) { tri(a, b, e); tri(a, e, d); } else { tri(a, b, d); tri(b, e, d); } }
    // rose window
    const cx = S / 2, cy = S / 2;
    disc(c, cx, cy, 470, "#151515");
    const rings: [number, number, number][] = [[460, 340, 24], [340, 230, 16], [230, 120, 12], [120, 50, 8]];
    rings.forEach(([outer, inner, k], ri) => {
        for (let s = 0; s < k; s++) {
            const a0 = (s / k) * Math.PI * 2 + ri * 0.2, a1 = ((s + 1) / k) * Math.PI * 2 + ri * 0.2;
            const hue = (s / k) * 360 + ri * 40;
            c.fillStyle = `hsl(${hue}, 75%, ${s % 2 ? 50 : 62}%)`;
            c.beginPath(); c.arc(cx, cy, outer - 6, a0, a1); c.arc(cx, cy, inner + 6, a1, a0, true); c.closePath(); c.fill();
            if (ri === 0) { const am = (a0 + a1) / 2; disc(c, cx + Math.cos(am) * (outer + inner) / 2, cy + Math.sin(am) * (outer + inner) / 2, 22, `hsl(${hue + 180}, 80%, 70%)`); }
        }
    });
    disc(c, cx, cy, 44, "#ffd23f");
    c.strokeStyle = "#151515"; c.lineWidth = 8;
    for (const [outer] of rings) { c.beginPath(); c.arc(cx, cy, outer, 0, Math.PI * 2); c.stroke(); }
    for (let s = 0; s < 24; s++) { const a = (s / 24) * Math.PI * 2; c.beginPath(); c.moveTo(cx + Math.cos(a) * 340, cy + Math.sin(a) * 340); c.lineTo(cx + Math.cos(a) * 460, cy + Math.sin(a) * 460); c.stroke(); }
    // light shimmer
    const g = c.createRadialGradient(cx - 200, cy - 260, 20, cx, cy, 800); g.addColorStop(0, "rgba(255,255,255,0.25)"); g.addColorStop(1, "rgba(0,0,0,0.25)");
    c.fillStyle = g; c.fillRect(0, 0, S, S);
}

function canyon(c: C, r: R): void {
    sky(c, 0, 760, [[0, "#3a4fa0"], [0.45, "#d77a8f"], [1, "#ffcf8a"]]);
    disc(c, 280, 200, 54, "#fff4dc"); glow(c, 280, 200, 150, "rgba(255,240,210,0.35)");
    stars(c, r, 40, 200, 1.5);
    const mesa = (x: number, w: number, top: number, base: number, cols: string[]): void => {
        c.save();
        c.beginPath(); c.moveTo(x - w * 0.62, base); c.lineTo(x - w * 0.5, top + 30); c.lineTo(x - w * 0.42, top); c.lineTo(x + w * 0.4, top); c.lineTo(x + w * 0.5, top + 40); c.lineTo(x + w * 0.65, base); c.closePath();
        c.clip();
        for (let y = top, k = 0; y < base; k++) { const h = between(r, 14, 40); c.fillStyle = cols[k % cols.length]; c.fillRect(x - w, y, w * 2, h + 1); y += h; }
        const sh = c.createLinearGradient(x - w * 0.6, 0, x + w * 0.65, 0); sh.addColorStop(0, "rgba(255,230,200,0.2)"); sh.addColorStop(0.6, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(60,10,30,0.45)");
        c.fillStyle = sh; c.fillRect(x - w, top, w * 2, base - top);
        c.restore();
    };
    mesa(950, 420, 420, 780, ["#c86b4a", "#d98a5f", "#b5573c", "#e0a070"]);
    mesa(300, 340, 500, 780, ["#b95c45", "#d47c56", "#a84a35", "#de9468"]);
    mesa(640, 200, 560, 790, ["#a84b3a", "#c46a4c", "#93402f"]);
    const dune = c.createLinearGradient(0, 740, 0, S); dune.addColorStop(0, "#e9a866"); dune.addColorStop(1, "#c77d43");
    const ground = hill(c, 790, [[18, 1.2, 1], [8, 3.5, 0]], dune);
    hill(c, 960, [[40, 0.7, 2.5], [10, 2.8, 1]], "#d88d4f");
    c.fillStyle = "rgba(120,60,30,0.35)";
    for (let i = 0; i < 200; i++) disc(c, r() * S, between(r, 800, S), between(r, 1, 3), "rgba(120,60,30,0.3)");
    const cactus = (x: number, base: number, h: number): void => {
        const w = h * 0.16;
        c.fillStyle = "#3f7d4a";
        const rr = (rx: number, ry: number, rw: number, rh: number): void => { c.beginPath(); c.roundRect(rx, ry, rw, rh, rw / 2); c.fill(); };
        rr(x - w / 2, base - h, w, h);
        rr(x - w * 2, base - h * 0.62, w * 0.8, h * 0.32); rr(x - w * 2, base - h * 0.36, w * 1.9, w * 0.8);
        rr(x + w * 1.2, base - h * 0.78, w * 0.8, h * 0.36); rr(x + w * 0.1, base - h * 0.48, w * 1.9, w * 0.8);
        c.strokeStyle = "rgba(20,60,30,0.5)"; c.lineWidth = 2;
        for (const dx of [-0.2, 0.2]) { c.beginPath(); c.moveTo(x + dx * w, base - h + 8); c.lineTo(x + dx * w, base - 4); c.stroke(); }
    };
    cactus(160, 1080, 360); cactus(1020, 1040, 300); cactus(620, at(ground, 620) + 20, 140); cactus(820, at(ground, 820) + 15, 100);
    for (let i = 0; i < 10; i++) { const x = r() * S, y = between(r, 990, 1180); ell(c, x, y, between(r, 20, 50), between(r, 12, 24), 0, pick(r, ["#9a5a38", "#86503a", "#b06a42"])); }
    for (let i = 0; i < 9; i++) { const x = r() * S, y = between(r, 880, 1160); c.strokeStyle = "#7a6a3a"; c.lineWidth = 3; for (let k = 0; k < 7; k++) { const a = -Math.PI * (0.1 + 0.8 * k / 6); c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * 26, y + Math.sin(a) * 22); c.stroke(); } }
    c.strokeStyle = "#2a1a2a"; c.lineWidth = 4;
    for (let i = 0; i < 3; i++) { const x = between(r, 500, 900), y = between(r, 120, 300), w = between(r, 16, 26); c.beginPath(); c.moveTo(x - w, y - w * 0.3); c.quadraticCurveTo(x - w * 0.4, y - w * 0.6, x, y); c.quadraticCurveTo(x + w * 0.4, y - w * 0.6, x + w, y - w * 0.3); c.stroke(); }
}

function lighthouse(c: C, r: R): void {
    const H = 640;
    sky(c, 0, H, [[0, "#172a5a"], [0.6, "#5d5a99"], [0.85, "#e98d7a"], [1, "#f6b26b"]]);
    stars(c, r, 120, 330, 1.8);
    for (let i = 0; i < 5; i++) { c.globalAlpha = 0.7; ell(c, r() * S, between(r, 380, 600), between(r, 120, 260), between(r, 8, 18), 0, pick(r, ["#f19c8a", "#c7779a", "#ffc89a"])); }
    c.globalAlpha = 1;
    // light beams
    c.save(); c.globalCompositeOperation = "lighter";
    for (const [a, len] of [[-2.75, 900], [-0.35, 700]] as [number, number][]) {
        const g = c.createRadialGradient(860, 300, 10, 860, 300, len); g.addColorStop(0, "rgba(255,240,180,0.55)"); g.addColorStop(1, "rgba(255,240,180,0)");
        c.fillStyle = g; c.beginPath(); c.moveTo(860, 300); c.lineTo(860 + Math.cos(a - 0.08) * len, 300 + Math.sin(a - 0.08) * len); c.lineTo(860 + Math.cos(a + 0.08) * len, 300 + Math.sin(a + 0.08) * len); c.closePath(); c.fill();
    }
    c.restore();
    sky(c, H, S, [[0, "#d38a7a"], [0.08, "#3d4f86"], [1, "#0f1d3d"]]);
    c.strokeStyle = "rgba(255,255,255,0.35)"; c.lineWidth = 3;
    for (let i = 0; i < 90; i++) { const y = between(r, H + 10, S), x = r() * S, w = 20 + (y - H) * 0.14; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + w / 2, y - 8, x + w, y); c.stroke(); }
    // far boat
    c.fillStyle = "#1a1f3a"; c.beginPath(); c.moveTo(200, 700); c.lineTo(330, 700); c.lineTo(310, 718); c.lineTo(220, 718); c.closePath(); c.fill(); c.fillRect(250, 680, 30, 20); disc(c, 265, 676, 4, "#ffe08a"); glow(c, 265, 676, 20, "rgba(255,220,140,0.5)");
    // cliff
    c.fillStyle = "#4a3d4c";
    c.beginPath(); c.moveTo(600, S); c.lineTo(640, 820); c.lineTo(700, 700); c.lineTo(760, 560); c.lineTo(S, 520); c.lineTo(S, S); c.closePath(); c.fill();
    c.fillStyle = "#5e4c5a"; c.beginPath(); c.moveTo(700, 700); c.lineTo(760, 560); c.lineTo(860, 560); c.lineTo(800, 760); c.lineTo(720, 1000); c.closePath(); c.fill();
    c.fillStyle = "#2f2836"; c.beginPath(); c.moveTo(900, 600); c.lineTo(1000, 580); c.lineTo(960, 900); c.lineTo(880, S); c.lineTo(820, S); c.closePath(); c.fill();
    c.fillStyle = "#4c7a3e"; c.beginPath(); c.moveTo(750, 570); c.quadraticCurveTo(900, 520, S, 510); c.lineTo(S, 545); c.quadraticCurveTo(900, 560, 760, 585); c.closePath(); c.fill();
    // rocks and foam
    for (let i = 0; i < 6; i++) ell(c, between(r, 520, 700), between(r, 1040, 1180), between(r, 30, 70), between(r, 20, 40), 0, "#2f2836");
    c.fillStyle = "rgba(255,255,255,0.85)";
    for (let i = 0; i < 60; i++) disc(c, between(r, 480, 760), between(r, 980, 1200), between(r, 4, 14), "rgba(255,255,255,0.8)");
    // keeper's house
    c.fillStyle = "#e9e2d0"; c.fillRect(940, 450, 150, 80);
    c.fillStyle = "#8d2f23"; c.beginPath(); c.moveTo(930, 452); c.lineTo(1015, 400); c.lineTo(1100, 452); c.closePath(); c.fill();
    c.fillStyle = "#ffd27a"; c.fillRect(960, 470, 30, 26); c.fillRect(1040, 470, 30, 26);
    // tower
    const tx = 860, top = 330, base = 545, wt = 46, wb = 74;
    c.save(); c.beginPath(); c.moveTo(tx - wt, top); c.lineTo(tx + wt, top); c.lineTo(tx + wb, base); c.lineTo(tx - wb, base); c.closePath(); c.clip();
    for (let k = 0; k < 5; k++) { c.fillStyle = k % 2 ? "#f4f1ea" : "#d63c34"; c.fillRect(tx - 100, top + (k * (base - top)) / 5, 200, (base - top) / 5 + 1); }
    const sh = c.createLinearGradient(tx - wb, 0, tx + wb, 0); sh.addColorStop(0, "rgba(255,255,255,0.15)"); sh.addColorStop(1, "rgba(0,0,30,0.4)"); c.fillStyle = sh; c.fillRect(tx - 100, top, 200, base - top);
    c.restore();
    c.fillStyle = "#2b2b3a"; c.fillRect(tx - 60, top - 10, 120, 14);
    c.fillStyle = "#ffe9a8"; c.fillRect(tx - 34, top - 70, 68, 60);
    glow(c, tx, top - 40, 110, "rgba(255,230,150,0.6)");
    c.strokeStyle = "#2b2b3a"; c.lineWidth = 5; for (const dx of [-34, -11, 11, 34]) { c.beginPath(); c.moveTo(tx + dx, top - 70); c.lineTo(tx + dx, top - 10); c.stroke(); }
    c.fillStyle = "#2b2b3a"; c.beginPath(); c.moveTo(tx - 44, top - 68); c.lineTo(tx, top - 110); c.lineTo(tx + 44, top - 68); c.closePath(); c.fill();
    c.fillStyle = "#3b2d22"; c.fillRect(tx - 14, base - 50, 28, 50);
    // gulls
    c.strokeStyle = "#f4f1ea"; c.lineWidth = 4;
    for (let i = 0; i < 6; i++) { const x = between(r, 100, 700), y = between(r, 200, 560), w = between(r, 14, 24); c.beginPath(); c.moveTo(x - w, y - w * 0.3); c.quadraticCurveTo(x - w * 0.4, y - w * 0.6, x, y); c.quadraticCurveTo(x + w * 0.4, y - w * 0.6, x + w, y - w * 0.3); c.stroke(); }
}

export const PICTURES: Picture[] = [
    { id: "lake", name: "Mountain Lake", draw: mountainLake },
    { id: "balloons", name: "Balloon Festival", draw: balloons },
    { id: "reef", name: "Coral Reef", draw: reef },
    { id: "city", name: "City Lights", draw: cityNight },
    { id: "space", name: "Outer Space", draw: space },
    { id: "meadow", name: "Flower Meadow", draw: meadow },
    { id: "autumn", name: "Autumn Village", draw: autumn },
    { id: "aurora", name: "Northern Lights", draw: aurora },
    { id: "beach", name: "Island Beach", draw: beach },
    { id: "glass", name: "Stained Glass", draw: stainedGlass },
    { id: "canyon", name: "Desert Canyon", draw: canyon },
    { id: "lighthouse", name: "Lighthouse", draw: lighthouse },
];

let grain: HTMLCanvasElement | null = null;

/** Paints a picture onto a new square canvas `px` wide. */
export function paintPicture(pic: Picture, px: number): HTMLCanvasElement {
    const cv = document.createElement("canvas");
    cv.width = cv.height = px;
    const c = cv.getContext("2d")!;
    c.save();
    c.scale(px / S, px / S);
    let seed = 7;
    for (const ch of pic.id) seed = Math.imul(seed ^ ch.charCodeAt(0), 2654435761);
    pic.draw(c, rng(seed));
    c.restore();
    // A little paper grain so flat areas still have something to match by.
    if (!grain) {
        grain = document.createElement("canvas");
        grain.width = grain.height = 96;
        const g = grain.getContext("2d")!, img = g.createImageData(96, 96), r = rng(99);
        for (let i = 0; i < img.data.length; i += 4) { const v = r() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
        g.putImageData(img, 0, 0);
    }
    if (px >= 400) {
        c.globalAlpha = 0.05;
        c.globalCompositeOperation = "overlay";
        c.fillStyle = c.createPattern(grain, "repeat")!;
        c.fillRect(0, 0, px, px);
        c.globalAlpha = 1;
        c.globalCompositeOperation = "source-over";
    }
    return cv;
}
