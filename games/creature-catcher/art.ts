// Drawing for Creature Catcher: creatures (built from a body plan plus
// parts), map tiles, buildings and people.

import { ELEM_COLOR, type Species } from "./data";
import { T, type Area, type Biome, type Building, type Dir } from "./world";

const INK = "#1b1530";
type Ctx = CanvasRenderingContext2D;

function shape(ctx: Ctx, fill: string, draw: () => void, line = 4): void {
    ctx.beginPath();
    draw();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = line;
    ctx.strokeStyle = INK;
    ctx.stroke();
}
const oval = (ctx: Ctx, x: number, y: number, rx: number, ry: number, rot = 0): void => { ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); };

/**
 * Draws a creature standing on (x, y), about `size` pixels tall, facing right
 * (or left with face = -1). `shade` draws a dark silhouette for unknown ones.
 */
export function drawCreature(ctx: Ctx, sp: Species, x: number, y: number, size: number, face: 1 | -1, t = 0, shade = false): void {
    const { plan, f } = sp.look;
    let [main, belly, accent] = sp.look.c;
    if (shade) main = belly = accent = "#2a2440";
    const big = f.includes("big");
    const bob = Math.sin(t * 0.07) * 2.2;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale((face * size) / 100, size / 100);
    ctx.lineJoin = ctx.lineCap = "round";
    // Ground shadow
    if (!shade) {
        ctx.fillStyle = "rgba(0,0,0,0.22)";
        ctx.beginPath();
        oval(ctx, 0, 0, plan === "serpent" || plan === "quad" ? 42 : 32, 7);
        ctx.fill();
    }
    const floaty = plan === "ghost" || plan === "fish" ? -14 + bob * 2 : bob;
    ctx.translate(0, floaty);
    let head: [number, number, number] = [0, -70, 20];
    const back: [number, number] = [-26, -54];

    const wings = (wx: number, wy: number, s = 1): void => {
        const flap = Math.sin(t * 0.25) * 8;
        shape(ctx, accent, () => { ctx.moveTo(wx, wy); ctx.quadraticCurveTo(wx - 34 * s, wy - 46 * s - flap, wx - 50 * s, wy - 20 * s - flap); ctx.quadraticCurveTo(wx - 30 * s, wy - 10 * s, wx, wy + 6); });
    };
    if (f.includes("wings") && plan !== "bird") wings(back[0] + 14, back[1] - 2, big ? 1.15 : 0.9);
    if (f.includes("mane")) {
        // drawn behind the head later
    }

    switch (plan) {
        case "quad": {
            for (const lx of [-24, -10, 12, 26]) shape(ctx, lx % 4 ? main : belly, () => { ctx.roundRect(lx - 6, -30, 12, 30, 5); });
            tail(ctx, -32, -42, f, main, accent, t);
            shape(ctx, main, () => oval(ctx, 0, -38, 38, 21));
            shape(ctx, belly, () => oval(ctx, 4, -30, 24, 10), 0);
            head = [30, -64, big ? 19 : 21];
            break;
        }
        case "biped": {
            for (const lx of [-12, 12]) shape(ctx, main, () => oval(ctx, lx, -5, 12, 7));
            tail(ctx, -22, -24, f, main, accent, t);
            shape(ctx, main, () => oval(ctx, 0, -36, 25, 31));
            shape(ctx, belly, () => oval(ctx, 2, -30, 16, 21), 0);
            shape(ctx, main, () => oval(ctx, 18, -42 + bob, 7, 12, -0.5));
            head = [4, -78, 22];
            break;
        }
        case "bird": {
            for (const lx of [-6, 8]) { ctx.strokeStyle = "#d97706"; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(lx, -20); ctx.lineTo(lx, 0); ctx.stroke(); }
            shape(ctx, main, () => { ctx.moveTo(-26, -40); ctx.lineTo(-52, -46); ctx.lineTo(-46, -30); ctx.closePath(); });
            shape(ctx, main, () => oval(ctx, 0, -40, 30, 24));
            shape(ctx, belly, () => oval(ctx, 8, -34, 18, 14), 0);
            wings(-2, -46, big ? 1 : 0.8);
            head = [22, -66, 17];
            break;
        }
        case "serpent": {
            const seg = [[-40, -10, 13], [-24, -16, 15], [-6, -18, 16], [10, -26, 15], [18, -42, 14], [16, -56, 13]];
            seg.forEach(([sx, sy, r], i) => shape(ctx, i % 2 ? main : accent === belly ? main : main, () => oval(ctx, sx, sy + Math.sin(t * 0.08 + i) * 2, r, r * 0.9)));
            shape(ctx, belly, () => oval(ctx, 8, -24, 9, 6), 0);
            head = [26, -72, 18];
            break;
        }
        case "fish": {
            shape(ctx, accent, () => { ctx.moveTo(-28, -45); ctx.lineTo(-54, -64 + bob); ctx.lineTo(-48, -45); ctx.lineTo(-54, -26 - bob); ctx.closePath(); });
            shape(ctx, main, () => oval(ctx, 0, -45, 38, 26));
            shape(ctx, belly, () => oval(ctx, 6, -36, 26, 12), 0);
            shape(ctx, accent, () => oval(ctx, -2, -40, 10, 6, 0.6));
            head = [22, -50, 0];
            break;
        }
        case "blob": {
            shape(ctx, main, () => { ctx.moveTo(-36, 0); ctx.bezierCurveTo(-40, -50, -24, -66 - bob, 0, -66 - bob); ctx.bezierCurveTo(24, -66 - bob, 40, -50, 36, 0); ctx.closePath(); });
            shape(ctx, belly, () => oval(ctx, 0, -14, 22, 10), 0);
            head = [6, -36, 0];
            break;
        }
        case "ghost": {
            shape(ctx, main, () => {
                ctx.moveTo(-28, -10);
                ctx.bezierCurveTo(-34, -60, -20, -88, 0, -88);
                ctx.bezierCurveTo(22, -88, 34, -60, 28, -10);
                for (let i = 0; i < 4; i++) ctx.quadraticCurveTo(21 - i * 14, -2 + (i % 2) * 10 + Math.sin(t * 0.1 + i) * 3, 14 - i * 14, -10);
                ctx.closePath();
            });
            shape(ctx, belly, () => oval(ctx, 2, -40, 14, 18), 0);
            for (const s of [-1, 1]) shape(ctx, main, () => oval(ctx, s * 28, -40 + Math.sin(t * 0.1 + s) * 4, 7, 12, s * 0.5));
            head = [4, -60, 0];
            break;
        }
        case "bug": {
            for (let i = 0; i < 3; i++) { ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-18 + i * 14, -14); ctx.lineTo(-22 + i * 14, 0); ctx.stroke(); }
            shape(ctx, main, () => oval(ctx, -26, -22, 15, 14));
            shape(ctx, belly, () => oval(ctx, -8, -26, 17, 17));
            shape(ctx, main, () => oval(ctx, 10, -30, 16, 17));
            head = [26, -44, 17];
            ctx.strokeStyle = INK;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(30, -58);
            ctx.quadraticCurveTo(34, -78, 44, -80 + bob);
            ctx.moveTo(22, -58);
            ctx.quadraticCurveTo(20, -76, 28, -84 + bob);
            ctx.stroke();
            break;
        }
        case "shell": {
            shape(ctx, belly, () => { ctx.moveTo(-40, 0); ctx.lineTo(36, 0); ctx.quadraticCurveTo(44, -10, 34, -22); ctx.lineTo(-38, -14); ctx.closePath(); });
            shape(ctx, main, () => oval(ctx, -8, -44, 32, 32));
            ctx.strokeStyle = accent;
            ctx.lineWidth = 5;
            ctx.beginPath();
            for (let a = 0; a < 12; a += 0.3) { const r = 26 - a * 2; ctx.lineTo(-8 + Math.cos(a) * r, -44 + Math.sin(a) * r); }
            ctx.stroke();
            head = [34, -34, 14];
            break;
        }
        case "golem": {
            for (const lx of [-14, 14]) shape(ctx, main, () => { ctx.roundRect(lx - 9, -22, 18, 22, 5); });
            shape(ctx, main, () => { ctx.roundRect(-30, -70, 60, 52, 14); });
            shape(ctx, belly, () => { ctx.roundRect(-18, -58, 36, 30, 9); }, 0);
            for (const s of [-1, 1]) shape(ctx, main, () => { ctx.roundRect(s * 30 - 9, -64 + (s > 0 ? bob : -bob), 18, 34, 8); });
            head = [4, -82, 18];
            break;
        }
    }
    // Back parts
    if (f.includes("spikes")) for (let i = 0; i < 3; i++) {
        const [sx, sy] = plan === "golem" ? [-22 + i * 14, -70] : plan === "shell" ? [-30 + i * 14, -72 + Math.abs(i - 1) * 4] : [back[0] + i * 12, back[1] - 2 + i * -2];
        shape(ctx, accent, () => { ctx.moveTo(sx - 6, sy + 4); ctx.lineTo(sx, sy - 14); ctx.lineTo(sx + 6, sy + 4); ctx.closePath(); }, 3);
    }
    if (f.includes("fin") && plan !== "fish") shape(ctx, accent, () => { ctx.moveTo(-14, plan === "serpent" ? -30 : -58); ctx.quadraticCurveTo(-8, plan === "serpent" ? -52 : -80, 6, plan === "serpent" ? -34 : -62); ctx.closePath(); }, 3);
    if (plan === "fish" && f.includes("fin")) shape(ctx, accent, () => { ctx.moveTo(-14, -68); ctx.quadraticCurveTo(-4, -92, 12, -70); ctx.closePath(); }, 3);
    if (f.includes("leaf") && plan === "shell") for (let i = 0; i < 3; i++) shape(ctx, "#4ade80", () => oval(ctx, -26 + i * 16, -78 - (i % 2) * 6, 7, 13, -0.4 + i * 0.4), 3);

    const [hx, hy, hr] = head;
    if (hr) {
        if (f.includes("mane")) shape(ctx, accent, () => { for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, r = hr + (i % 2 ? 6 : 12); ctx.lineTo(hx - 3 + Math.cos(a) * r, hy + Math.sin(a) * r); } ctx.closePath(); }, 3);
        ears(ctx, hx, hy, hr, f, main, accent);
        shape(ctx, main, () => oval(ctx, hx, hy, hr * 1.05, hr));
        if (plan === "bird") shape(ctx, "#f59e0b", () => { ctx.moveTo(hx + hr - 3, hy - 3); ctx.lineTo(hx + hr + 13, hy + 2); ctx.lineTo(hx + hr - 3, hy + 7); ctx.closePath(); }, 3);
        else if (plan === "quad" || plan === "serpent") shape(ctx, belly, () => oval(ctx, hx + hr * 0.6, hy + hr * 0.35, hr * 0.5, hr * 0.38), 3);
    }
    topper(ctx, hx, hr ? hy - hr : hy - 34, f, accent, main, t);
    if (!shade) face2(ctx, hx + (hr ? hr * 0.3 : 6), hy + (hr ? -2 : 0), hr || 22, f, big);
    ctx.restore();
}

function tail(ctx: Ctx, x: number, y: number, f: string[], main: string, accent: string, t: number): void {
    const sw = Math.sin(t * 0.12) * 6;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(x + 6, y);
    ctx.quadraticCurveTo(x - 14, y - 6, x - 18 + sw, y - 26);
    ctx.stroke();
    ctx.strokeStyle = main;
    ctx.lineWidth = 6;
    ctx.stroke();
    const tx = x - 18 + sw, ty = y - 28;
    if (f.includes("flame")) shape(ctx, "#fb923c", () => { ctx.moveTo(tx - 8, ty + 4); ctx.quadraticCurveTo(tx - 6, ty - 14, tx + Math.sin(t * 0.3) * 3, ty - 22); ctx.quadraticCurveTo(tx + 8, ty - 8, tx + 8, ty + 4); ctx.closePath(); }, 3);
    else if (f.includes("bolt")) shape(ctx, "#facc15", () => { ctx.moveTo(tx - 4, ty + 6); ctx.lineTo(tx - 10, ty - 6); ctx.lineTo(tx - 2, ty - 6); ctx.lineTo(tx - 8, ty - 20); ctx.lineTo(tx + 8, ty - 2); ctx.lineTo(tx, ty - 2); ctx.lineTo(tx + 4, ty + 6); ctx.closePath(); }, 3);
    else shape(ctx, accent, () => oval(ctx, tx, ty + 2, 6, 6), 3);
}

function ears(ctx: Ctx, hx: number, hy: number, hr: number, f: string[], main: string, accent: string): void {
    if (f.includes("ears")) for (const s of [-1, 1]) shape(ctx, main, () => oval(ctx, hx + s * hr * 0.55 - 3, hy - hr * 0.95, hr * 0.28, hr * 0.55, s * 0.35));
    if (f.includes("cat")) for (const s of [-1, 1]) shape(ctx, main, () => { ctx.moveTo(hx + s * hr * 0.2, hy - hr * 0.7); ctx.lineTo(hx + s * hr * 0.75, hy - hr * 1.45); ctx.lineTo(hx + s * hr * 0.95, hy - hr * 0.35); ctx.closePath(); }, 3);
    if (f.includes("antler")) {
        ctx.strokeStyle = "#8b5e34";
        ctx.lineWidth = 5;
        for (const s of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(hx + s * 8, hy - hr * 0.8);
            ctx.lineTo(hx + s * 14 - 4, hy - hr - 22);
            ctx.moveTo(hx + s * 11 - 3, hy - hr - 10);
            ctx.lineTo(hx + s * 24, hy - hr - 18);
            ctx.stroke();
        }
        ctx.fillStyle = accent === "#8b5e34" ? "#ef4444" : accent;
    }
}

function topper(ctx: Ctx, hx: number, top: number, f: string[], accent: string, main: string, t: number): void {
    if (f.includes("leaf")) shape(ctx, "#4ade80", () => { ctx.moveTo(hx, top + 4); ctx.quadraticCurveTo(hx - 16, top - 14, hx - 2, top - 24); ctx.quadraticCurveTo(hx + 10, top - 10, hx, top + 4); }, 3);
    if (f.includes("horn")) shape(ctx, accent, () => { ctx.moveTo(hx - 5, top + 5); ctx.lineTo(hx + 4, top - 18); ctx.lineTo(hx + 7, top + 5); ctx.closePath(); }, 3);
    if (f.includes("crest")) shape(ctx, accent, () => { ctx.moveTo(hx - 12, top + 6); ctx.lineTo(hx - 14, top - 12); ctx.lineTo(hx - 4, top - 2); ctx.lineTo(hx, top - 18); ctx.lineTo(hx + 6, top - 2); ctx.lineTo(hx + 14, top - 10); ctx.lineTo(hx + 12, top + 6); ctx.closePath(); }, 3);
    if (f.includes("cap")) {
        shape(ctx, accent, () => { ctx.moveTo(hx - 38, top + 22); ctx.bezierCurveTo(hx - 34, top - 18, hx + 34, top - 18, hx + 38, top + 22); ctx.closePath(); });
        ctx.fillStyle = "#fff";
        for (const [dx, dy] of [[-18, 4], [8, -2], [22, 12]]) { ctx.beginPath(); oval(ctx, hx + dx, top + dy, 5, 4); ctx.fill(); }
    }
    if (f.includes("halo")) {
        ctx.strokeStyle = "#fde68a";
        ctx.lineWidth = 4;
        ctx.beginPath();
        oval(ctx, hx, top - 12 + Math.sin(t * 0.08) * 2, 16, 5);
        ctx.stroke();
    }
    if (f.includes("flame") && !f.includes("cat")) shape(ctx, "#fb923c", () => { ctx.moveTo(hx - 12, top + 8); ctx.quadraticCurveTo(hx - 10, top - 16, hx + Math.sin(t * 0.3) * 4, top - 24); ctx.quadraticCurveTo(hx + 12, top - 10, hx + 12, top + 8); ctx.closePath(); }, 3);
    if (f.includes("bolt") && main) {
        // bolt lives on the tail
    }
}

function face2(ctx: Ctx, x: number, y: number, r: number, f: string[], big: boolean): void {
    const e = r * 0.26;
    for (const dx of [-r * 0.42, r * 0.32]) {
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        oval(ctx, x + dx, y - 2, e, e * 1.15);
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.fillStyle = INK;
        ctx.beginPath();
        oval(ctx, x + dx + e * 0.3, y - 1, e * 0.55, e * 0.7);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        oval(ctx, x + dx + e * 0.1, y - e * 0.5, e * 0.22, e * 0.22);
        ctx.fill();
        if (big) {
            ctx.strokeStyle = INK;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(x + dx - e, y - e * 1.6 + (dx < 0 ? -2 : 2));
            ctx.lineTo(x + dx + e, y - e * 1.6 + (dx < 0 ? 2 : -2));
            ctx.stroke();
        }
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y + e * 1.4, e * 0.6, 0.2, Math.PI - 0.2);
    ctx.stroke();
    if (f.includes("fang")) {
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.moveTo(x + e * 0.1, y + e * 1.8);
        ctx.lineTo(x + e * 0.4, y + e * 2.6);
        ctx.lineTo(x + e * 0.6, y + e * 1.8);
        ctx.fill();
    }
}

// --- Maps ------------------------------------------------------------------

export const TS = 40;

interface Pal { ground: string; ground2: string; path: string; tall: string; tall2: string; tree: string; tree2: string; trunk: string; rock: string; rock2: string; water: string; flower: string[] }
export const PAL: Record<Biome, Pal> = {
    meadow: { ground: "#7cc86a", ground2: "#72bd60", path: "#e2c58f", tall: "#3f9a4a", tall2: "#2f7d3b", tree: "#2f8a46", tree2: "#3faa58", trunk: "#7a4a2b", rock: "#8a8f9c", rock2: "#a5abb8", water: "#3fa3e0", flower: ["#fff", "#fbbf24", "#f472b6"] },
    cave: { ground: "#5b5068", ground2: "#544962", path: "#7d7088", tall: "#4c7d8a", tall2: "#3a6370", tree: "#3c3348", tree2: "#4a4058", trunk: "#2a2333", rock: "#3a3146", rock2: "#4c4259", water: "#2c6fa8", flower: ["#a5f3fc", "#c4b5fd", "#67e8f9"] },
    beach: { ground: "#f1dca2", ground2: "#ead294", path: "#fff1c9", tall: "#7bbf6a", tall2: "#5aa24c", tree: "#3fae6a", tree2: "#4cc47a", trunk: "#9c6b3c", rock: "#b5a58c", rock2: "#cbbda3", water: "#36b7e6", flower: ["#fff", "#fb7185", "#fde68a"] },
    gold: { ground: "#c9cf6d", ground2: "#bfc562", path: "#e6cf98", tall: "#d9a83a", tall2: "#b9862a", tree: "#6a9a3a", tree2: "#82b54a", trunk: "#7a4a2b", rock: "#9c927c", rock2: "#b4aa92", water: "#4aa8d8", flower: ["#fff", "#f97316", "#facc15"] },
    ash: { ground: "#77655f", ground2: "#6e5c56", path: "#a08c80", tall: "#a2563d", tall2: "#7d3e2c", tree: "#4a3a36", tree2: "#5c4842", trunk: "#2c2120", rock: "#4a3a38", rock2: "#5e4b48", water: "#e4572e", flower: ["#fdba74", "#fb923c", "#fde68a"] },
    snow: { ground: "#e8f1fb", ground2: "#dde8f6", path: "#c3d2e4", tall: "#9ec3dc", tall2: "#7aa6c4", tree: "#2f6b5a", tree2: "#3e8670", trunk: "#5b3a24", rock: "#8a98ab", rock2: "#a9b6c6", water: "#7cc4ec", flower: ["#fff", "#bfdbfe", "#c4b5fd"] },
    cliff: { ground: "#a3b86c", ground2: "#97ad61", path: "#d4c09a", tall: "#5e9a4c", tall2: "#4a8040", tree: "#4a8a50", tree2: "#5aa062", trunk: "#6b4a2b", rock: "#8c7f74", rock2: "#a69a8e", water: "#4aa8d8", flower: ["#fff", "#a78bfa", "#fbbf24"] },
    gloom: { ground: "#4d5b4a", ground2: "#465444", path: "#7a7466", tall: "#3d4a6b", tall2: "#2d3858", tree: "#28323a", tree2: "#36424c", trunk: "#1c1a22", rock: "#45434f", rock2: "#57556a", water: "#3b4a8a", flower: ["#c4b5fd", "#f0abfc", "#a5f3fc"] },
};

const hash = (x: number, y: number): number => ((x * 73856093) ^ (y * 19349663)) >>> 0;

/** Ground layer for one tile. */
export function drawFloor(ctx: Ctx, a: Area, x: number, y: number, time: number): void {
    const p = PAL[a.biome], k = a.t[y * a.w + x], px = x * TS, py = y * TS, h = hash(x, y);
    ctx.fillStyle = (x + y) % 2 ? p.ground : p.ground2;
    ctx.fillRect(px, py, TS, TS);
    if (k === T.PATH) {
        ctx.fillStyle = p.path;
        ctx.fillRect(px, py, TS, TS);
        ctx.fillStyle = "rgba(0,0,0,0.07)";
        ctx.fillRect(px + (h % 30), py + ((h >> 5) % 30), 5, 4);
    } else if (k === T.WATER) {
        ctx.fillStyle = p.water;
        ctx.fillRect(px, py, TS, TS);
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        const o = (time * 0.4 + h) % TS;
        ctx.fillRect(px + o * 0.6, py + 10 + (h % 14), 10, 3);
    } else if (k === T.FLOWER) {
        ctx.fillStyle = p.flower[h % 3];
        for (let i = 0; i < 3; i++) ctx.fillRect(px + 6 + ((h >> (i * 3)) % 26), py + 6 + ((h >> (i * 4 + 2)) % 26), 6, 6);
    } else if (k === T.GROUND && h % 5 === 0) {
        ctx.fillStyle = "rgba(0,0,0,0.08)";
        ctx.fillRect(px + (h % 28), py + ((h >> 4) % 28), 6, 3);
    }
}

/** Things that stick up, drawn in row order so people walk behind them. */
export function drawProp(ctx: Ctx, a: Area, x: number, y: number, time: number): void {
    const p = PAL[a.biome], k = a.t[y * a.w + x], px = x * TS, py = y * TS, h = hash(x, y);
    if (k === T.TALL) {
        const sway = Math.sin(time * 0.05 + x) * 2;
        for (let i = 0; i < 4; i++) {
            ctx.fillStyle = i % 2 ? p.tall : p.tall2;
            const bx = px + 2 + i * 10;
            ctx.beginPath();
            ctx.moveTo(bx, py + TS);
            ctx.lineTo(bx + 4 + sway, py + 6 + (i % 2) * 6);
            ctx.lineTo(bx + 10, py + TS);
            ctx.fill();
        }
    } else if (k === T.TREE) {
        ctx.fillStyle = p.trunk;
        ctx.fillRect(px + 15, py + 22, 10, 18);
        if (a.biome === "snow" || a.biome === "gloom") {
            for (let i = 0; i < 3; i++) {
                ctx.fillStyle = i % 2 ? p.tree2 : p.tree;
                ctx.beginPath();
                ctx.moveTo(px - 2 + i * 3, py + 28 - i * 12);
                ctx.lineTo(px + 20, py - 16 - i * 10 + 12);
                ctx.lineTo(px + 42 - i * 3, py + 28 - i * 12);
                ctx.fill();
            }
            if (a.biome === "snow") { ctx.fillStyle = "#fff"; ctx.fillRect(px + 14, py - 10, 12, 5); }
        } else if (a.biome === "beach" && h % 3 === 0) {
            ctx.fillStyle = p.trunk;
            ctx.fillRect(px + 17, py - 2, 6, 24);
            ctx.fillStyle = p.tree;
            for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(px + 20 + s * 12, py - 2, 16, 6, s * 0.4, 0, Math.PI * 2); ctx.fill(); }
        } else {
            ctx.fillStyle = p.tree;
            ctx.beginPath();
            ctx.arc(px + 20, py + 8, 21, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = p.tree2;
            ctx.beginPath();
            ctx.arc(px + 15, py + 2, 11, 0, Math.PI * 2);
            ctx.fill();
        }
    } else if (k === T.ROCK) {
        ctx.fillStyle = p.rock;
        ctx.beginPath();
        ctx.roundRect(px - 1, py - 8, TS + 2, TS + 8, 10);
        ctx.fill();
        ctx.fillStyle = p.rock2;
        ctx.beginPath();
        ctx.roundRect(px + 4, py - 6, TS - 12 - (h % 8), 14, 6);
        ctx.fill();
    } else if (k === T.FENCE) {
        ctx.fillStyle = "#8b5e34";
        ctx.fillRect(px + 2, py + 10, 6, 26);
        ctx.fillRect(px + 32, py + 10, 6, 26);
        ctx.fillRect(px, py + 16, TS, 6);
    }
}

const ROOF: Record<Building["kind"], string> = { heal: "#ef6f6c", shop: "#4f8ff7", hall: "#a78bfa", home: "#b7794c" };
const SIGN: Record<Building["kind"], string> = { heal: "REST", shop: "SHOP", hall: "HALL", home: "" };

export function drawBuilding(ctx: Ctx, b: Building, hallColor?: string): void {
    const x = b.x * TS, y = b.y * TS, w = b.w * TS, h = b.h * TS, roof = b.kind === "hall" && hallColor ? hallColor : ROOF[b.kind];
    ctx.fillStyle = "#f4ead8";
    ctx.fillRect(x + 4, y + h * 0.42, w - 8, h * 0.58);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 4, y + h * 0.42, w - 8, h * 0.58);
    ctx.fillStyle = roof;
    ctx.beginPath();
    ctx.moveTo(x - 6, y + h * 0.48);
    ctx.lineTo(x + 14, y - 10);
    ctx.lineTo(x + w - 14, y - 10);
    ctx.lineTo(x + w + 6, y + h * 0.48);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    for (let i = 0; i < 3; i++) ctx.fillRect(x + 10 + i * 4, y + 6 + i * 16, w - 20 - i * 8, 4);
    const [dx, dy] = b.door;
    ctx.fillStyle = "#7a4a2b";
    ctx.fillRect(dx * TS + 8, dy * TS + 4, 24, 36);
    ctx.strokeRect(dx * TS + 8, dy * TS + 4, 24, 36);
    ctx.fillStyle = "#fbbf24";
    ctx.fillRect(dx * TS + 25, dy * TS + 22, 4, 4);
    for (const wx of [x + 18, x + w - 42]) if (Math.abs(wx + 12 - (dx * TS + 20)) > 30) {
        ctx.fillStyle = "#9ad7ff";
        ctx.fillRect(wx, y + h * 0.56, 24, 20);
        ctx.strokeRect(wx, y + h * 0.56, 24, 20);
    }
    if (SIGN[b.kind]) {
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.roundRect(x + w / 2 - 34, y + h * 0.2, 68, 24, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = INK;
        ctx.font = "700 16px Fredoka, Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(SIGN[b.kind], x + w / 2, y + h * 0.2 + 18);
    }
}

// --- People ----------------------------------------------------------------

const SKIN = ["#f1c7a0", "#a8693f", "#e0a878", "#7a4a2b", "#f6d5b8", "#c68a5a", "#8d5a3a", "#f1c7a0"];
const HAIR = ["#3b2314", "#111827", "#b45309", "#fde68a", "#6b7280", "#7c2d12", "#e5e7eb", "#ec4899"];
const SHIRT = ["#3b82f6", "#ef4444", "#22c55e", "#f59e0b", "#8b5cf6", "#14b8a6", "#64748b", "#f43f5e"];

/** A chunky little person standing on tile (x, y) in pixels (top-left of the tile). */
export function drawPerson(ctx: Ctx, px: number, py: number, dir: Dir, look: number, step: number, hero = false): void {
    const skin = hero ? "#f1c7a0" : SKIN[look % 8], hair = hero ? "#3b2314" : HAIR[look % 8], shirt = hero ? "#ef4444" : SHIRT[look % 8];
    const r = (x: number, y: number, w: number, h: number, c: string): void => { ctx.fillStyle = c; ctx.fillRect(Math.round(px + x), Math.round(py + y), w, h); };
    const leg = step ? (step > 0 ? 3 : -3) : 0;
    r(8, 34, 24, 5, "rgba(0,0,0,0.22)");
    r(12, 26, 7, 10 + Math.min(0, leg), "#334155");
    r(21, 26, 7, 10 - Math.max(0, leg), "#334155");
    r(9, 13, 22, 15, INK);
    r(10, 14, 20, 13, shirt);
    if (hero) r(10, 14, 20, 3, "#fff");
    r(7, 15 + (leg >> 1), 3, 9, skin);
    r(30, 15 - (leg >> 1), 3, 9, skin);
    r(10, -1, 20, 16, INK);
    r(11, 0, 18, 14, skin);
    if (dir === 0) r(11, 0, 18, 12, hair);
    else {
        r(11, 0, 18, 5, hair);
        if (dir === 3) r(23, 0, 6, 10, hair);
        if (dir === 1) r(11, 0, 6, 10, hair);
        const ex = dir === 1 ? 4 : dir === 3 ? -4 : 0;
        if (dir === 2 || dir === 1) r(22 + ex, 6, 3, 4, INK);
        if (dir === 2 || dir === 3) r(15 + ex, 6, 3, 4, INK);
    }
    if (hero) { r(9, -3, 22, 5, "#ef4444"); r(dir === 3 ? 4 : dir === 1 ? 26 : 12, 1, dir % 2 ? 10 : 16, 3, "#ef4444"); }
}

export const elemColor = (e: string): string => ELEM_COLOR[e as keyof typeof ELEM_COLOR] ?? "#a8a29e";
