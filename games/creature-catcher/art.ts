// Drawing for Creature Catcher: creatures (built from a body plan plus
// parts), map tiles, buildings and people.

import { ELEM_COLOR, type Species } from "./data";
import { shadeColor, softShadow, sphereGradient, texture, type TextureKind } from "../../shared/realism";
import { T, type Area, type Biome, type Building, type Dir } from "./world";

const INK = "#1b1530";
type Ctx = CanvasRenderingContext2D;

// While a creature is being drawn: which way it faces, so every body part can
// be shaded as if lit from the top-left of the screen (null = no shading).
let lightFace: 1 | -1 | null = null;

function shape(ctx: Ctx, fill: string, draw: () => void, line = 4): void {
    ctx.beginPath();
    draw();
    ctx.fillStyle = fill;
    ctx.fill();
    if (lightFace !== null) {
        // Creature space: feet at (0, 0), about 100 units tall. Highlight up and
        // toward the light, shadow down and away, so parts read as rounded.
        const g = ctx.createRadialGradient(-28 * lightFace, -88, 4, -10 * lightFace, -50, 105);
        g.addColorStop(0, "rgba(255,255,255,0.32)");
        g.addColorStop(0.38, "rgba(255,255,255,0)");
        g.addColorStop(0.7, "rgba(0,0,0,0.08)");
        g.addColorStop(1, "rgba(20,10,40,0.34)");
        ctx.fillStyle = g;
        ctx.fill();
    }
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
    // Ground shadow: soft-edged, darkest under the middle.
    if (!shade) {
        const rx = plan === "serpent" || plan === "quad" ? 46 : 36;
        ctx.save();
        ctx.scale(1, 0.2);
        const sg = ctx.createRadialGradient(4, 4, 0, 4, 4, rx);
        sg.addColorStop(0, "rgba(0,0,0,0.38)");
        sg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(4, 4, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
    lightFace = shade ? null : face;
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
    lightFace = null; // eyes and mouth stay crisp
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

// Realistic surfaces per biome: which texture (and tint) the ground, paths
// and water use. Textures are anchored to the world, so tiles join seamlessly.
type Surface = { kind: TextureKind; tint?: string; scale?: number };
const SURF: Record<Biome, { ground: Surface; path: Surface; water: Surface; lava?: boolean }> = {
    meadow: { ground: { kind: "grass", scale: 0.8 }, path: { kind: "sand", tint: "#dcc29c", scale: 0.7 }, water: { kind: "water" } },
    cave: { ground: { kind: "rock", tint: "#9a8ab8", scale: 1.2 }, path: { kind: "sand", tint: "#9a8ca8", scale: 0.7 }, water: { kind: "water", tint: "#7090c0" } },
    beach: { ground: { kind: "sand", scale: 0.9 }, path: { kind: "sand", tint: "#fff4dc", scale: 0.6 }, water: { kind: "water", tint: "#a8f0ff" } },
    gold: { ground: { kind: "grass", tint: "#f2e290", scale: 0.8 }, path: { kind: "sand", tint: "#e8d0a4", scale: 0.7 }, water: { kind: "water" } },
    ash: { ground: { kind: "dirt", tint: "#a09694", scale: 1.1 }, path: { kind: "sand", tint: "#b8a090", scale: 0.7 }, water: { kind: "water", tint: "#ff8a3a" }, lava: true },
    snow: { ground: { kind: "snow", scale: 1.2 }, path: { kind: "snow", tint: "#c8d6e8" }, water: { kind: "water", tint: "#c8ecff" } },
    cliff: { ground: { kind: "grass", tint: "#e6ecb4", scale: 0.8 }, path: { kind: "sand", tint: "#dcc8a4", scale: 0.7 }, water: { kind: "water" } },
    gloom: { ground: { kind: "grass", tint: "#8a9c98", scale: 0.8 }, path: { kind: "sand", tint: "#a39a86", scale: 0.7 }, water: { kind: "water", tint: "#8090d0" } },
};
const surf = (ctx: Ctx, s: Surface): CanvasPattern => texture(ctx, s.kind, { tint: s.tint, scale: s.scale });

/** Battle-scene ground fill for a biome (the area's ground surface, or its path surface for the raised plates). */
export function battleGround(ctx: Ctx, b: Biome, top = false): CanvasPattern {
    const s = SURF[b];
    return surf(ctx, top ? (b === "beach" || b === "snow" ? s.ground : { ...s.ground, scale: (s.ground.scale ?? 1) * 0.7 }) : s.ground);
}

const hash = (x: number, y: number): number => ((x * 73856093) ^ (y * 19349663)) >>> 0;
const tileAt = (a: Area, x: number, y: number): number => (x < 0 || y < 0 || x >= a.w || y >= a.h ? -1 : a.t[y * a.w + x]);

/** Ground layer for one tile. */
export function drawFloor(ctx: Ctx, a: Area, x: number, y: number, time: number): void {
    const s = SURF[a.biome], p = PAL[a.biome], k = a.t[y * a.w + x], px = x * TS, py = y * TS, h = hash(x, y);
    ctx.fillStyle = surf(ctx, s.ground);
    ctx.fillRect(px, py, TS + 1, TS + 1);
    if (k === T.PATH) {
        ctx.fillStyle = surf(ctx, s.path);
        ctx.fillRect(px, py, TS + 1, TS + 1);
        // Soft worn edge where the path meets the ground.
        for (const [d, nx, ny] of [[0, 0, -1], [1, 1, 0], [2, 0, 1], [3, -1, 0]] as const) {
            if (tileAt(a, x + nx, y + ny) === T.PATH) continue;
            const g = d === 0 ? ctx.createLinearGradient(0, py, 0, py + 7) : d === 2 ? ctx.createLinearGradient(0, py + TS, 0, py + TS - 7) : d === 3 ? ctx.createLinearGradient(px, 0, px + 7, 0) : ctx.createLinearGradient(px + TS, 0, px + TS - 7, 0);
            g.addColorStop(0, "rgba(40,30,15,0.28)");
            g.addColorStop(1, "rgba(40,30,15,0)");
            ctx.fillStyle = g;
            ctx.fillRect(px, py, TS + 1, TS + 1);
        }
        if (h % 4 === 0) { // a pebble
            ctx.fillStyle = "rgba(90,80,70,0.55)";
            ctx.beginPath(); ctx.ellipse(px + 6 + (h % 26), py + 6 + ((h >> 5) % 26), 2.2, 1.6, 0, 0, Math.PI * 2); ctx.fill();
        }
    } else if (k === T.WATER) {
        ctx.fillStyle = texture(ctx, s.water.kind, { tint: s.water.tint, scale: 1.4, dx: time * 0.15, dy: time * 0.05 });
        ctx.fillRect(px, py, TS + 1, TS + 1);
        ctx.save();
        ctx.globalAlpha = s.lava ? 0.5 : 0.35;
        ctx.fillStyle = texture(ctx, s.lava ? "caustics" : "waves", { scale: 1, dx: time * 0.25, dy: time * 0.06 });
        ctx.fillRect(px, py, TS + 1, TS + 1);
        ctx.restore();
        if (s.lava) { // molten glow
            ctx.fillStyle = `rgba(255,200,60,${0.18 + Math.sin(time * 0.05 + h) * 0.08})`;
            ctx.fillRect(px, py, TS + 1, TS + 1);
        }
        // Foam / crust where the water meets land, and a dark lip under the bank.
        for (const [nx, ny] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
            const n = tileAt(a, x + nx, y + ny);
            if (n === T.WATER || n === -1) continue;
            const ex = nx > 0 ? px + TS - 5 : px, ey = ny > 0 ? py + TS - 5 : py;
            const ew = nx === 0 ? TS : 5, eh = ny === 0 ? TS : 5;
            ctx.fillStyle = ny < 0 || nx < 0 ? "rgba(0,0,0,0.25)" : s.lava ? "rgba(60,20,10,0.5)" : `rgba(235,250,255,${0.5 + Math.sin(time * 0.06 + h) * 0.15})`;
            ctx.fillRect(ex, ey, ew, eh);
        }
    } else if (k === T.FLOWER) {
        for (let i = 0; i < 4; i++) {
            const fx = px + 6 + ((h >> (i * 3)) % 28), fy = py + 6 + ((h >> (i * 4 + 2)) % 28), c = p.flower[(h + i) % 3];
            ctx.fillStyle = "rgba(0,0,0,0.18)";
            ctx.beginPath(); ctx.arc(fx + 1.5, fy + 2, 3.2, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = c;
            for (let q = 0; q < 5; q++) { const an = (q / 5) * Math.PI * 2; ctx.beginPath(); ctx.arc(fx + Math.cos(an) * 2.2, fy + Math.sin(an) * 2.2, 1.8, 0, Math.PI * 2); ctx.fill(); }
            ctx.fillStyle = "#facc15";
            ctx.beginPath(); ctx.arc(fx, fy, 1.3, 0, Math.PI * 2); ctx.fill();
        }
    }
}

/** A soft round shadow on the ground (lit from the top-left, so it falls down-right). */
function groundShadow(ctx: Ctx, x: number, y: number, rx: number, ry: number, a = 0.35): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, `rgba(0,0,0,${a})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}

/** Things that stick up, drawn in row order so people walk behind them. */
export function drawProp(ctx: Ctx, a: Area, x: number, y: number, time: number): void {
    const p = PAL[a.biome], k = a.t[y * a.w + x], px = x * TS, py = y * TS, h = hash(x, y);
    if (k === T.TALL) {
        const sway = Math.sin(time * 0.05 + x) * 2;
        groundShadow(ctx, px + 23, py + TS - 2, 22, 6, 0.25);
        for (let i = 0; i < 7; i++) {
            const bx = px + 1 + i * 5.5, tip = py + 4 + ((h >> i) % 3) * 4 + (i % 2) * 5;
            const g = ctx.createLinearGradient(0, py + TS, 0, tip);
            g.addColorStop(0, shadeColor(p.tall2, -35));
            g.addColorStop(0.6, i % 2 ? p.tall : p.tall2);
            g.addColorStop(1, shadeColor(p.tall, 30));
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.moveTo(bx, py + TS);
            ctx.quadraticCurveTo(bx + 2 + sway * 0.5, py + TS - 14, bx + 4 + sway, tip);
            ctx.quadraticCurveTo(bx + 5 + sway * 0.5, py + TS - 14, bx + 9, py + TS);
            ctx.fill();
        }
    } else if (k === T.TREE) {
        groundShadow(ctx, px + 26, py + 34, 24, 9, 0.4);
        const trunk = ctx.createLinearGradient(px + 15, 0, px + 25, 0);
        trunk.addColorStop(0, shadeColor(p.trunk, 25)); trunk.addColorStop(1, shadeColor(p.trunk, -35));
        ctx.fillStyle = trunk;
        ctx.fillRect(px + 15, py + 18, 10, 20);
        if (a.biome === "snow" || a.biome === "gloom") {
            // Conifer: stacked tiers, each shaded light-left to dark-right.
            for (let i = 0; i < 3; i++) {
                const g = ctx.createLinearGradient(px, 0, px + 40, 0);
                g.addColorStop(0, shadeColor(p.tree2, 20)); g.addColorStop(0.55, p.tree); g.addColorStop(1, shadeColor(p.tree, -40));
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.moveTo(px - 2 + i * 3, py + 28 - i * 12);
                ctx.lineTo(px + 20, py - 16 - i * 10 + 12);
                ctx.lineTo(px + 42 - i * 3, py + 28 - i * 12);
                ctx.closePath();
                ctx.fill();
                if (a.biome === "snow") { // snow resting on each tier
                    ctx.fillStyle = "rgba(250,252,255,0.92)";
                    ctx.beginPath();
                    ctx.moveTo(px + 20, py - 16 - i * 10 + 12);
                    ctx.lineTo(px + 8 + i * 3, py + 20 - i * 12);
                    ctx.quadraticCurveTo(px + 20, py + 14 - i * 12, px + 30 - i * 2, py + 18 - i * 12);
                    ctx.closePath();
                    ctx.fill();
                }
            }
        } else if (a.biome === "beach" && h % 3 === 0) {
            ctx.fillStyle = trunk;
            ctx.fillRect(px + 17, py - 2, 6, 24);
            for (const s of [-1, 1]) for (const lift of [0, 1]) {
                const g = ctx.createLinearGradient(px + 20, py - 6, px + 20 + s * 26, py);
                g.addColorStop(0, shadeColor(p.tree2, 15)); g.addColorStop(1, shadeColor(p.tree, -30));
                ctx.fillStyle = g;
                ctx.beginPath(); ctx.ellipse(px + 20 + s * 12, py - 2 - lift * 6, 16, 5, s * (0.4 + lift * 0.5), 0, Math.PI * 2); ctx.fill();
            }
        } else {
            // Broadleaf canopy: a shaded dome built from overlapping leaf clumps.
            const cx = px + 20, cy = py + 6;
            const clumps: [number, number, number][] = [[0, 4, 19], [-10, -2, 12], [10, -3, 12], [0, -10, 12], [-6, 8, 11], [9, 7, 11]];
            for (const [dx, dy, r] of clumps) {
                ctx.fillStyle = sphereGradient(ctx, cx + dx, cy + dy, r, p.tree, { light: shadeColor(p.tree2, 35), dark: shadeColor(p.tree, -45) });
                ctx.beginPath(); ctx.arc(cx + dx, cy + dy, r, 0, Math.PI * 2); ctx.fill();
            }
            ctx.fillStyle = "rgba(255,255,220,0.14)";
            for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(cx - 10 + ((h >> i) % 14), cy - 12 + ((h >> (i + 3)) % 12), 2.5, 0, Math.PI * 2); ctx.fill(); }
        }
    } else if (k === T.ROCK) {
        groundShadow(ctx, px + 24, py + TS - 2, 26, 8, 0.4);
        ctx.beginPath();
        ctx.roundRect(px - 1, py - 8, TS + 2, TS + 8, 10);
        ctx.fillStyle = texture(ctx, "rock", { tint: shadeColor(p.rock2, 40), scale: 0.6 });
        ctx.fill();
        const g = ctx.createLinearGradient(px, py - 8, px + TS * 0.6, py + TS);
        g.addColorStop(0, "rgba(255,255,255,0.28)");
        g.addColorStop(0.5, "rgba(0,0,0,0)");
        g.addColorStop(1, "rgba(0,0,0,0.4)");
        ctx.fillStyle = g;
        ctx.fill();
        if (a.biome === "snow") { ctx.fillStyle = "rgba(250,252,255,0.9)"; ctx.beginPath(); ctx.roundRect(px + 2, py - 8, TS - 4, 9, 6); ctx.fill(); }
    } else if (k === T.FENCE) {
        const wood = texture(ctx, "wood", { tint: "#e0b890", scale: 0.25, rotate: Math.PI / 2 });
        groundShadow(ctx, px + 22, py + 37, 22, 4, 0.3);
        ctx.fillStyle = wood;
        ctx.fillRect(px + 2, py + 10, 6, 26);
        ctx.fillRect(px + 32, py + 10, 6, 26);
        ctx.fillStyle = texture(ctx, "wood", { tint: "#e0b890", scale: 0.25 });
        ctx.fillRect(px, py + 16, TS, 6);
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        ctx.fillRect(px, py + 21, TS, 1.5);
    }
}

const ROOF: Record<Building["kind"], string> = { heal: "#c9504c", shop: "#3f72c8", hall: "#8b6fd6", home: "#9a6440" };
const SIGN: Record<Building["kind"], string> = { heal: "REST", shop: "SHOP", hall: "HALL", home: "" };

export function drawBuilding(ctx: Ctx, b: Building, hallColor?: string): void {
    const x = b.x * TS, y = b.y * TS, w = b.w * TS, h = b.h * TS, roof = b.kind === "hall" && hallColor ? hallColor : ROOF[b.kind];
    // Shadow cast down-right onto the ground.
    softShadow(ctx, () => { ctx.fillStyle = "#000"; ctx.fillRect(x + 4, y + h * 0.42, w - 8, h * 0.58); }, { blur: 14, dx: 8, dy: 8, color: "rgba(0,0,0,0.4)" });
    // Plaster walls, darker toward the ground and under the eaves.
    ctx.fillStyle = texture(ctx, "concrete", { tint: "#ffe6c4", scale: 1.2 });
    ctx.fillRect(x + 4, y + h * 0.42, w - 8, h * 0.58);
    const wall = ctx.createLinearGradient(0, y + h * 0.42, 0, y + h);
    wall.addColorStop(0, "rgba(0,0,0,0.25)"); wall.addColorStop(0.25, "rgba(0,0,0,0)"); wall.addColorStop(1, "rgba(60,40,20,0.15)");
    ctx.fillStyle = wall;
    ctx.fillRect(x + 4, y + h * 0.42, w - 8, h * 0.58);
    ctx.strokeStyle = "rgba(60,40,30,0.7)";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 4, y + h * 0.42, w - 8, h * 0.58);
    // Roof: rows of shingles, lit along the top.
    const roofPath = (): void => {
        ctx.beginPath();
        ctx.moveTo(x - 6, y + h * 0.48);
        ctx.lineTo(x + 14, y - 10);
        ctx.lineTo(x + w - 14, y - 10);
        ctx.lineTo(x + w + 6, y + h * 0.48);
        ctx.closePath();
    };
    softShadow(ctx, () => { roofPath(); ctx.fillStyle = roof; ctx.fill(); }, { blur: 8, dx: 3, dy: 5, color: "rgba(0,0,0,0.35)" });
    ctx.save();
    roofPath();
    ctx.clip();
    const top = y - 10, bottom = y + h * 0.48;
    for (let ry = top, row = 0; ry < bottom; ry += 7, row++) {
        const k = (ry - top) / (bottom - top);
        ctx.fillStyle = shadeColor(roof, 18 - k * 40);
        ctx.fillRect(x - 10, ry, w + 20, 7);
        ctx.fillStyle = "rgba(0,0,0,0.22)";
        ctx.fillRect(x - 10, ry + 6, w + 20, 1);
        for (let sx = x - 10 + (row % 2) * 6; sx < x + w + 10; sx += 12) ctx.fillRect(sx, ry, 1, 6);
    }
    ctx.restore();
    roofPath();
    ctx.strokeStyle = "rgba(30,20,20,0.6)"; ctx.lineWidth = 2; ctx.stroke();
    // Door: wooden planks, a brass knob, a step.
    const [dx, dy] = b.door;
    ctx.fillStyle = texture(ctx, "wood", { tint: "#c89870", scale: 0.2, rotate: Math.PI / 2 });
    ctx.fillRect(dx * TS + 8, dy * TS + 4, 24, 36);
    ctx.strokeStyle = "rgba(40,25,15,0.8)";
    ctx.strokeRect(dx * TS + 8, dy * TS + 4, 24, 36);
    ctx.fillStyle = sphereGradient(ctx, dx * TS + 27, dy * TS + 24, 2.5, "#e0a820");
    ctx.beginPath(); ctx.arc(dx * TS + 27, dy * TS + 24, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = texture(ctx, "concrete", { scale: 0.3 });
    ctx.fillRect(dx * TS + 5, dy * TS + 38, 30, 4);
    // Windows: glass with sky reflection, a frame and a sill.
    for (const wx of [x + 18, x + w - 42]) if (Math.abs(wx + 12 - (dx * TS + 20)) > 30) {
        const wy = y + h * 0.56;
        const glass = ctx.createLinearGradient(wx, wy, wx + 24, wy + 20);
        glass.addColorStop(0, "#d8f0ff"); glass.addColorStop(0.45, "#7fb8e0"); glass.addColorStop(1, "#3a6a98");
        ctx.fillStyle = glass;
        ctx.fillRect(wx, wy, 24, 20);
        ctx.fillStyle = "rgba(255,255,255,0.45)";
        ctx.beginPath(); ctx.moveTo(wx + 3, wy + 17); ctx.lineTo(wx + 12, wy + 3); ctx.lineTo(wx + 16, wy + 3); ctx.lineTo(wx + 7, wy + 17); ctx.fill();
        ctx.strokeStyle = "#f8f4ec"; ctx.lineWidth = 2.5;
        ctx.strokeRect(wx, wy, 24, 20);
        ctx.beginPath(); ctx.moveTo(wx + 12, wy); ctx.lineTo(wx + 12, wy + 20); ctx.stroke();
        ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.fillRect(wx - 2, wy + 21, 28, 3);
    }
    if (SIGN[b.kind]) {
        softShadow(ctx, () => {
            ctx.fillStyle = "#fbf7ee";
            ctx.beginPath(); ctx.roundRect(x + w / 2 - 34, y + h * 0.2, 68, 24, 6); ctx.fill();
        }, { blur: 4, dx: 2, dy: 3 });
        ctx.strokeStyle = "rgba(60,40,30,0.7)"; ctx.lineWidth = 2; ctx.stroke();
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
    groundShadow(ctx, px + 22, py + 37, 15, 4.5, 0.4);
    r(12, 26, 7, 10 + Math.min(0, leg), "#334155");
    r(21, 26, 7, 10 - Math.max(0, leg), "#334155");
    r(9, 13, 22, 15, INK);
    r(10, 14, 20, 13, shirt);
    // Cloth shading: lit from the left, folds darker on the right.
    const cloth = ctx.createLinearGradient(px + 10, 0, px + 30, 0);
    cloth.addColorStop(0, "rgba(255,255,255,0.22)"); cloth.addColorStop(0.5, "rgba(0,0,0,0)"); cloth.addColorStop(1, "rgba(0,0,0,0.28)");
    ctx.fillStyle = cloth; ctx.fillRect(Math.round(px + 10), Math.round(py + 14), 20, 13);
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
