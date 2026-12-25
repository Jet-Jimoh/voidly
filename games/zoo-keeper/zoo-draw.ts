// Drawing for Zoo Keeper: the animals (little side-on critters), enclosure
// ground, stalls and decorations.

import type { Biome, DecoId, SpeciesId, StallId } from "./zoo-data";
import { STALLS } from "./zoo-data";
import { shadeColor, sphereGradient, texture, type TextureKind } from "../../shared/realism";

const K = "#2b2118";

function ell(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string, stroke = true): void {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) { ctx.strokeStyle = K; ctx.lineWidth = 1.2; ctx.stroke(); }
}
function line(ctx: CanvasRenderingContext2D, pts: number[], color: string, w: number): void {
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.lineCap = "round";
    ctx.stroke();
}
const eye = (ctx: CanvasRenderingContext2D, x: number, y: number, s = 1): void => ell(ctx, x, y, 1.1 * s, 1.1 * s, K, false);

/**
 * An animal at (x, y) = its feet, facing right when dir > 0. s scales it
 * (babies are smaller); t animates the legs while it walks.
 */
export function drawAnimal(ctx: CanvasRenderingContext2D, id: SpeciesId, x: number, y: number, dir: number, s: number, t: number, moving: boolean): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(dir < 0 ? -s : s, s);
    const step = moving ? Math.sin(t * 0.3) * 2 : 0;
    // A soft shadow
    ctx.fillStyle = "rgba(0,0,0,0.16)";
    ctx.beginPath(); ctx.ellipse(0, 0, 9, 2.6, 0, 0, Math.PI * 2); ctx.fill();
    switch (id) {
        case "penguin": {
            const bob = moving ? Math.abs(Math.sin(t * 0.3)) * 1.5 : 0;
            ell(ctx, 0, -9 - bob, 5.5, 9, "#1f2937");
            ell(ctx, 1.5, -8 - bob, 3.5, 6.5, "#f8fafc", false);
            ell(ctx, 1, -18 - bob, 4, 4, "#1f2937");
            ctx.fillStyle = "#f59e0b";
            ctx.beginPath(); ctx.moveTo(4, -18 - bob); ctx.lineTo(8, -17 - bob); ctx.lineTo(4, -16 - bob); ctx.fill();
            eye(ctx, 2.5, -19 - bob, 0.8);
            line(ctx, [-2, 0, -2, 0.5], "#f59e0b", 2); line(ctx, [2, 0, 3, 0.5], "#f59e0b", 2);
            break;
        }
        case "flamingo": {
            line(ctx, [0, 0, step * 0.5, -10], "#f472b6", 1.4); line(ctx, [1, 0, 1 - step * 0.5, -10], "#f472b6", 1.4);
            ell(ctx, 0, -13, 7, 4.5, "#f9a8d4");
            line(ctx, [5, -14, 7, -20, 4, -25, 6, -28], "#f9a8d4", 2.4);
            ell(ctx, 7, -28, 2.6, 2.4, "#f9a8d4");
            line(ctx, [9, -28, 11, -25], "#1f2937", 1.6);
            eye(ctx, 7.5, -28.6, 0.7);
            break;
        }
        case "monkey": {
            line(ctx, [-5, -6, -11, -8, -12, -14, -9, -15], "#8b5a2b", 1.8);
            line(ctx, [-2, 0, -2 + step * 0.5, -5], "#8b5a2b", 2.2); line(ctx, [3, 0, 3 - step * 0.5, -5], "#8b5a2b", 2.2);
            ell(ctx, 0, -9, 5, 6, "#8b5a2b");
            ell(ctx, 2, -17, 4.5, 4.3, "#8b5a2b");
            ell(ctx, 3.5, -16.5, 2.8, 2.5, "#e7c39a", false);
            ell(ctx, -2, -18, 1.6, 1.6, "#e7c39a");
            eye(ctx, 3.5, -18, 0.8);
            break;
        }
        case "kangaroo": {
            line(ctx, [-4, -3, -12, 0], "#c08a4f", 3);
            ell(ctx, 1, -2, 5, 2, "#c08a4f");
            ell(ctx, 0, -9, 5, 7, "#c08a4f");
            ell(ctx, 1.8, -8, 2.6, 4, "#e2b98a", false);
            ell(ctx, 3, -18, 3.2, 3, "#c08a4f");
            line(ctx, [2, -20, 1, -25], "#c08a4f", 1.8); line(ctx, [4, -20, 4, -25], "#c08a4f", 1.8);
            eye(ctx, 4, -18.5, 0.8);
            break;
        }
        default:
            quad(ctx, id, step, t);
    }
    ctx.restore();
}

function quad(ctx: CanvasRenderingContext2D, id: SpeciesId, step: number, t: number): void {
    type Q = { body: string; bw: number; bh: number; leg: number; head: number; neck?: number; dark?: string };
    const q: Record<string, Q> = {
        rabbit: { body: "#cdbba7", bw: 6, bh: 4.2, leg: 1.5, head: 3.4 },
        goat: { body: "#f1ede4", bw: 7, bh: 4.5, leg: 5, head: 3.4 },
        zebra: { body: "#f8fafc", bw: 8.5, bh: 5, leg: 6, head: 3.6, dark: "#1f2937" },
        lion: { body: "#d9a441", bw: 8.5, bh: 5, leg: 5, head: 4 },
        giraffe: { body: "#e8b34a", bw: 7.5, bh: 4.6, leg: 9, head: 3.2, neck: 14 },
        tiger: { body: "#f08a24", bw: 9, bh: 5, leg: 5, head: 4, dark: "#1f2937" },
        panda: { body: "#f8fafc", bw: 8, bh: 6, leg: 4, head: 4.6 },
        elephant: { body: "#9ca3af", bw: 11, bh: 8, leg: 7, head: 6 },
        polar: { body: "#f5f3ea", bw: 10, bh: 6.5, leg: 5, head: 4.4 },
    };
    const d = q[id];
    const top = -d.leg - d.bh;
    const legCol = id === "panda" ? "#1f2937" : d.body;
    // Legs (far pair darker)
    const legs: [number, number][] = [[-d.bw * 0.6, step], [d.bw * 0.55, -step], [-d.bw * 0.35, -step], [d.bw * 0.75, step]];
    legs.forEach(([lx, sw], i) => line(ctx, [lx, -d.leg - 1, lx + sw * 0.6, 0], i < 2 ? shadeOf(legCol) : legCol, id === "elephant" ? 4 : id === "rabbit" ? 2.4 : 2));
    // Tail
    if (id === "rabbit") ell(ctx, -d.bw, top + d.bh * 0.9, 2, 2, "#fff");
    else if (id === "elephant") line(ctx, [-d.bw, top + d.bh, -d.bw - 3, top + d.bh * 1.6], "#6b7280", 1.2);
    else line(ctx, [-d.bw + 1, top + d.bh * 0.7, -d.bw - 4, top + d.bh * 1.2 + Math.sin(t * 0.1) * 1.5], id === "lion" ? "#a0642d" : d.dark ?? shadeOf(d.body), 1.4);
    // Body
    ell(ctx, 0, top + d.bh, d.bw, d.bh, d.body);
    if (id === "zebra" || id === "tiger") for (let i = -2; i <= 2; i++) line(ctx, [i * 3, top + 1.5, i * 3 + 1, top + d.bh * 1.6], d.dark!, 1.3);
    if (id === "giraffe") for (const [sx, sy] of [[-3, 0.6], [2, 0.8], [-0.5, 1.4], [4.5, 1.3], [-5, 1.3]]) ell(ctx, sx, top + d.bh * sy, 1.3, 1.1, "#9a5b1e", false);
    if (id === "panda") ell(ctx, 1, top + d.bh * 0.8, d.bw * 0.55, d.bh * 0.55, "#1f2937", false);
    // Neck and head
    let hx = d.bw * 0.95, hy = top + d.bh * 0.5;
    if (d.neck) {
        line(ctx, [d.bw * 0.6, top + 2, d.bw * 0.95, top - d.neck], d.body, 3.6);
        line(ctx, [d.bw * 0.6, top + 2, d.bw * 0.95, top - d.neck], "#9a5b1e", 0.6);
        hx = d.bw * 1.05; hy = top - d.neck;
    }
    if (id === "lion") ell(ctx, hx, hy, d.head * 1.6, d.head * 1.6, "#a0642d");
    if (id === "elephant") ell(ctx, hx - 1, hy, d.head * 0.9, d.head * 1.1, "#8b929b");
    ell(ctx, hx, hy, d.head, d.head * 0.9, d.body);
    switch (id) {
        case "rabbit": line(ctx, [hx - 1, hy - 2, hx - 2, hy - 9], "#cdbba7", 2.2); line(ctx, [hx + 1, hy - 2, hx + 1.5, hy - 9], "#cdbba7", 2.2); break;
        case "goat": line(ctx, [hx - 1, hy - 2.5, hx - 3, hy - 5.5], "#8b7355", 1.3); line(ctx, [hx + 2, hy + 2.5, hx + 2, hy + 5], "#d6d0c4", 1.6); break;
        case "zebra": line(ctx, [d.bw * 0.4, top - 1, hx - 1, hy - d.head + 0.5], "#1f2937", 1.6); break;
        case "giraffe": line(ctx, [hx - 1, hy - 3, hx - 1.5, hy - 6], "#9a5b1e", 1.2); line(ctx, [hx + 1, hy - 3, hx + 1, hy - 6], "#9a5b1e", 1.2); break;
        case "panda": ell(ctx, hx - 2.5, hy - 3.6, 1.6, 1.6, "#1f2937"); ell(ctx, hx + 2.5, hy - 3.6, 1.6, 1.6, "#1f2937"); ell(ctx, hx + 1.4, hy - 0.4, 1.3, 1.1, "#1f2937", false); break;
        case "polar": case "tiger": case "lion": ell(ctx, hx - 2, hy - 3.3, 1.3, 1.3, d.body); break;
        case "elephant": line(ctx, [hx + d.head * 0.7, hy, hx + d.head + 2, hy + 4, hx + d.head + 1, hy + 8], d.body, 2.6); break;
    }
    eye(ctx, hx + d.head * 0.4, hy - d.head * 0.2, id === "elephant" ? 1 : 0.8);
}

function shadeOf(hex: string): string {
    const n = parseInt(hex.slice(1), 16);
    const f = (v: number): number => Math.round(v * 0.78);
    return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

const GROUND: Record<Biome, { kind: TextureKind; tint?: string }> = {
    grass: { kind: "grass", tint: "#e8ffd0" },
    savanna: { kind: "grass", tint: "#f8d890" },
    ice: { kind: "snow" },
    jungle: { kind: "grass", tint: "#a8d090" },
    pond: { kind: "grass", tint: "#e0ffc8" },
};

const shadowBlob = (ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, a = 0.28): void => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rx);
    g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
};

/** Grass ground for any plot (locked land, empty lots, gardens). */
export function drawGrass(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, wash = 0.22): void {
    ctx.fillStyle = texture(ctx, "grass", { scale: 0.7 });
    ctx.fillRect(x, y, w, h);
    if (wash > 0) { ctx.fillStyle = `rgba(235, 255, 200, ${wash})`; ctx.fillRect(x, y, w, h); }
}

/** Enclosure ground, scenery and fence for a plot. */
export function drawEnclosure(ctx: CanvasRenderingContext2D, biome: Biome, x: number, y: number, w: number, h: number, seed: number): void {
    const gr = GROUND[biome];
    ctx.fillStyle = texture(ctx, gr.kind, { tint: gr.tint, scale: 0.7 });
    ctx.fillRect(x, y, w, h);
    if (gr.kind === "grass") { ctx.fillStyle = "rgba(235, 255, 200, 0.2)"; ctx.fillRect(x, y, w, h); }
    const rnd = (k: number): number => ((Math.sin(seed * 91.7 + k * 12.9) * 43758.5) % 1 + 1) % 1;
    // Worn patches where animals walk
    ctx.save();
    ctx.globalAlpha = biome === "ice" ? 0.2 : 0.28;
    ctx.fillStyle = biome === "ice" ? texture(ctx, "snow", { tint: "#c8dcec", scale: 0.6 }) : texture(ctx, "dirt", { tint: biome === "savanna" ? "#f0c890" : "#d8b088", scale: 0.6 });
    ctx.beginPath();
    for (let k = 0; k < 6; k++) { const ex = x + rnd(k) * w, ey = y + rnd(k + 20) * h, rx = 8 + rnd(k + 40) * 12; ctx.moveTo(ex + rx, ey); ctx.ellipse(ex, ey, rx, rx * 0.5, 0, 0, Math.PI * 2); }
    ctx.fill();
    ctx.restore();
    if (biome === "pond" || biome === "ice") {
        const px = x + w * 0.68, py = y + h * 0.36, rx = w * 0.24, ry = h * 0.2;
        // Stone or snow bank, then the water with depth and ripples
        ctx.fillStyle = biome === "pond" ? texture(ctx, "rock", { tint: "#d8d4cc", scale: 0.4 }) : "#f4faff";
        ctx.beginPath(); ctx.ellipse(px, py, rx + 4, ry + 4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.save();
        ctx.beginPath(); ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2); ctx.clip();
        ctx.fillStyle = texture(ctx, "water", { tint: biome === "pond" ? "#c0f0d8" : "#e0f8ff", scale: 1.2 });
        ctx.fillRect(px - rx, py - ry, rx * 2, ry * 2);
        const depth = ctx.createRadialGradient(px, py, 0, px, py, rx);
        depth.addColorStop(0, "rgba(10, 50, 90, 0.35)"); depth.addColorStop(1, "rgba(10, 50, 90, 0)");
        ctx.fillStyle = depth; ctx.fillRect(px - rx, py - ry, rx * 2, ry * 2);
        ctx.fillStyle = "rgba(0,0,0,0.25)"; // shade cast by the bank
        ctx.beginPath(); ctx.ellipse(px + 2, py + 3, rx, ry, 0, Math.PI * 1.05, Math.PI * 1.95); ctx.ellipse(px, py - 1, rx, ry, 0, Math.PI * 1.95, Math.PI * 1.05, true); ctx.fill();
        ctx.restore();
        if (biome === "ice") { // ice floes
            ctx.fillStyle = "rgba(255,255,255,0.85)";
            ctx.beginPath(); ctx.ellipse(px - rx * 0.3, py + ry * 0.2, rx * 0.22, ry * 0.25, 0.4, 0, Math.PI * 2); ctx.fill();
        }
    }
    if (biome === "savanna") drawTree(ctx, x + w * 0.2, y + h * 0.3, "#5f8f2f", true);
    if (biome === "jungle") { drawTree(ctx, x + w * 0.15, y + h * 0.28, "#2f6f2b"); drawTree(ctx, x + w * 0.85, y + h * 0.25, "#2f6f2b"); }
    if (biome === "ice") { // a little iceberg with a lit face and a shaded face
        ctx.fillStyle = "rgba(60, 100, 140, 0.25)";
        ctx.beginPath(); ctx.ellipse(x + 26, y + h * 0.4 + 2, 18, 4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath(); ctx.moveTo(x + 8, y + h * 0.4); ctx.lineTo(x + 22, y + 12); ctx.lineTo(x + 26, y + h * 0.4); ctx.fill();
        ctx.fillStyle = "#b8daf0";
        ctx.beginPath(); ctx.moveTo(x + 22, y + 12); ctx.lineTo(x + 38, y + h * 0.4); ctx.lineTo(x + 26, y + h * 0.4); ctx.fill();
    }
    // Wooden fence: rails with posts, lit on top, shadow cast onto the ground inside
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.fillRect(x + 3, y + 3, w - 6, 3);
    ctx.fillRect(x + 3, y + 3, 3, h - 6);
    const wood = texture(ctx, "wood", { tint: "#c08858", scale: 0.35 });
    ctx.strokeStyle = wood;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
    ctx.strokeStyle = "rgba(255, 230, 190, 0.35)";
    ctx.lineWidth = 0.8;
    ctx.strokeRect(x + 0.8, y + 0.8, w - 1.6, h - 1.6);
    const post = (px: number, py: number): void => {
        ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.fillRect(px + 0.5, py + 1, 4, 4);
        ctx.fillStyle = "#6a4426"; ctx.fillRect(px - 1.5, py - 1.5, 4, 4);
        ctx.fillStyle = "#a87850"; ctx.fillRect(px - 1.5, py - 1.5, 4, 1.4);
    };
    for (let px = x + 1; px <= x + w; px += 12) { post(px, y + 1); post(px, y + h - 2); }
    for (let py = y + 13; py < y + h - 6; py += 12) { post(x + 1, py); post(x + w - 2, py); }
}

export function drawTree(ctx: CanvasRenderingContext2D, x: number, y: number, leaf: string, flat = false): void {
    shadowBlob(ctx, x + 5, y + 12, flat ? 15 : 11, flat ? 5 : 4, 0.3);
    const tg = ctx.createLinearGradient(x - 1.5, 0, x + 1.5, 0);
    tg.addColorStop(0, "#9a6a40"); tg.addColorStop(1, "#5a3820");
    ctx.fillStyle = tg;
    ctx.fillRect(x - 1.5, y, 3, 12);
    const clumps: [number, number, number][] = flat
        ? [[-7, 1, 6], [6, 1, 6], [0, -1, 7], [-2, 2, 6]]
        : [[0, 1, 8], [-5, -2, 5.5], [5, -2, 5.5], [0, -5, 6]];
    for (const [dx, dy, r] of clumps) {
        const g = ctx.createRadialGradient(x + dx - r * 0.4, y + dy - r * 0.45, r * 0.1, x + dx, y + dy, r);
        g.addColorStop(0, shadeColor(leaf, 35)); g.addColorStop(0.55, leaf); g.addColorStop(1, shadeColor(leaf, -35));
        ctx.fillStyle = g;
        ctx.beginPath();
        if (flat) ctx.ellipse(x + dx, y + dy, r * 1.3, r * 0.6, 0, 0, Math.PI * 2);
        else ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
        ctx.fill();
    }
}

export function drawStall(ctx: CanvasRenderingContext2D, id: StallId, x: number, y: number, w: number, h: number, level: number): void {
    ctx.fillStyle = texture(ctx, "concrete", { tint: "#f4e8d0", scale: 0.4 });
    ctx.fillRect(x, y, w, h);
    const bx = x + w / 2, by = y + h * 0.55;
    // Kiosk with a striped awning, shadow on the paving
    ctx.fillStyle = "rgba(60, 40, 20, 0.25)";
    ctx.beginPath(); ctx.moveTo(bx + 28, by - 14); ctx.lineTo(bx + 38, by - 4); ctx.lineTo(bx + 38, by + 24); ctx.lineTo(bx - 18, by + 24); ctx.lineTo(bx - 28, by + 16); ctx.closePath(); ctx.fill();
    ctx.fillStyle = texture(ctx, "wood", { tint: "#fff0dc", scale: 0.35 });
    ctx.fillRect(bx - 28, by - 14, 56, 30);
    const wl = ctx.createLinearGradient(bx - 28, 0, bx + 28, 0);
    wl.addColorStop(0, "rgba(255,255,255,0.15)"); wl.addColorStop(1, "rgba(0,0,0,0.18)");
    ctx.fillStyle = wl; ctx.fillRect(bx - 28, by - 14, 56, 30);
    ctx.fillStyle = "rgba(0,0,0,0.3)"; ctx.fillRect(bx - 28, by - 14, 56, 4); // under the awning
    ctx.strokeStyle = K; ctx.lineWidth = 1.2; ctx.strokeRect(bx - 28, by - 14, 56, 30);
    for (let i = 0; i < 6; i++) {
        ctx.fillStyle = i % 2 ? "#fff" : STALLS[id].color;
        ctx.beginPath(); ctx.moveTo(bx - 32 + i * 64 / 6, by - 14); ctx.lineTo(bx - 32 + (i + 1) * 64 / 6, by - 14); ctx.lineTo(bx - 32 + (i + 1) * 64 / 6, by - 24); ctx.lineTo(bx - 32 + i * 64 / 6, by - 24); ctx.fill();
        // scalloped hem
        ctx.beginPath(); ctx.arc(bx - 32 + (i + 0.5) * 64 / 6, by - 14, 64 / 12, 0, Math.PI); ctx.fill();
    }
    const aw = ctx.createLinearGradient(0, by - 24, 0, by - 12);
    aw.addColorStop(0, "rgba(255,255,255,0.3)"); aw.addColorStop(1, "rgba(0,0,0,0.22)");
    ctx.fillStyle = aw; ctx.fillRect(bx - 32, by - 24, 64, 10);
    ctx.strokeRect(bx - 32, by - 24, 64, 10);
    ctx.fillStyle = STALLS[id].color;
    if (id === "snack") { ell(ctx, bx, by + 3, 7, 5, "#f59e0b"); ell(ctx, bx, by, 6, 3, "#fde68a"); }
    else if (id === "drinks") { ctx.fillRect(bx - 4, by - 6, 8, 14); ctx.strokeRect(bx - 4, by - 6, 8, 14); line(ctx, [bx + 1, by - 6, bx + 3, by - 11], K, 1.2); ctx.fillStyle = "rgba(255,255,255,0.5)"; ctx.fillRect(bx - 3, by - 5, 2, 12); }
    else { ctx.fillRect(bx - 7, by - 5, 14, 11); ctx.strokeRect(bx - 7, by - 5, 14, 11); line(ctx, [bx, by - 5, bx, by + 6], "#fde047", 2); line(ctx, [bx - 7, by, bx + 7, by], "#fde047", 2); }
    ctx.fillStyle = K;
    ctx.font = "800 9px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("★".repeat(level), bx, y + h - 8);
}

export function drawDeco(ctx: CanvasRenderingContext2D, id: DecoId, x: number, y: number, w: number, h: number, t: number): void {
    drawGrass(ctx, x, y, w, h);
    const cx = x + w / 2, cy = y + h / 2;
    if (id === "garden") {
        const cols = ["#f43f5e", "#facc15", "#a855f7", "#fb923c", "#f472b6"];
        for (let i = 0; i < 18; i++) {
            const hx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1, hy = ((Math.sin(i * 78.233) * 12543.123) % 1 + 1) % 1;
            const fx = x + 10 + hx * (w - 20), fy = y + 10 + hy * (h - 20);
            ctx.fillStyle = "#3f8a35";
            ctx.beginPath(); ctx.ellipse(fx - 2, fy + 2, 2.5, 1.2, -0.5, 0, Math.PI * 2); ctx.ellipse(fx + 2, fy + 2, 2.5, 1.2, 0.5, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = sphereGradient(ctx, fx, fy, 3.2, cols[i % cols.length]);
            ctx.beginPath(); ctx.arc(fx, fy, 3, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#fef08a"; ctx.beginPath(); ctx.arc(fx, fy, 1, 0, Math.PI * 2); ctx.fill();
        }
        drawTree(ctx, x + 14, y + 16, "#3f9a3a");
    } else if (id === "fountain") {
        shadowBlob(ctx, cx + 4, cy + 10, 34, 18, 0.3);
        ctx.fillStyle = texture(ctx, "concrete", { tint: "#e8e4dc", scale: 0.4 });
        ctx.beginPath(); ctx.ellipse(cx, cy + 6, 30, 16, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "rgba(60,60,70,0.5)"; ctx.lineWidth = 1; ctx.stroke();
        ctx.save();
        ctx.beginPath(); ctx.ellipse(cx, cy + 6, 24, 12, 0, 0, Math.PI * 2); ctx.clip();
        ctx.fillStyle = texture(ctx, "water", { tint: "#c8f0ff", scale: 0.8, dx: t * 0.2 });
        ctx.fillRect(cx - 24, cy - 6, 48, 24);
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = texture(ctx, "caustics", { scale: 0.5, dx: -t * 0.3, dy: t * 0.1 });
        ctx.fillRect(cx - 24, cy - 6, 48, 24);
        ctx.globalAlpha = 1;
        ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.fillRect(cx - 24, cy - 6, 48, 4);
        ctx.restore();
        const pg = ctx.createLinearGradient(cx - 3, 0, cx + 3, 0);
        pg.addColorStop(0, "#d8dce4"); pg.addColorStop(1, "#7a8494");
        ctx.fillStyle = pg; ctx.fillRect(cx - 3, cy - 12, 6, 18);
        ctx.fillStyle = "#c8ccd4"; ctx.beginPath(); ctx.ellipse(cx, cy - 12, 6, 2.5, 0, 0, Math.PI * 2); ctx.fill();
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2 + t * 0.05;
            ctx.fillStyle = "rgba(235,248,255,0.85)";
            ctx.beginPath(); ctx.arc(cx + Math.cos(a) * 10, cy - 8 + Math.sin(a) * 4 + Math.sin(t * 0.2 + i) * 2, 1.6, 0, Math.PI * 2); ctx.fill();
        }
    } else {
        ctx.fillStyle = texture(ctx, "sand", { scale: 0.5 }); ctx.fillRect(x + 8, y + 8, w - 16, h - 16);
        ctx.strokeStyle = "#8a6a48"; ctx.lineWidth = 2; ctx.strokeRect(x + 8, y + 8, w - 16, h - 16);
        // Slide and swings, with shadows on the sand
        ctx.globalAlpha = 0.25;
        line(ctx, [cx - 26, cy + 22, cx - 26, cy - 14, cx - 2, cy + 22], "#000", 4);
        line(ctx, [cx + 12, cy - 12, cx + 44, cy - 12], "#000", 3);
        ctx.globalAlpha = 1;
        line(ctx, [cx - 30, cy + 18, cx - 30, cy - 18, cx - 6, cy + 18], "#ef4444", 4);
        line(ctx, [cx - 30, cy - 18, cx - 6, cy + 18], "rgba(255,255,255,0.4)", 1.2);
        line(ctx, [cx + 8, cy - 16, cx + 40, cy - 16], "#2563eb", 3);
        line(ctx, [cx + 12, cy - 16, cx + 12, cy + 16], "#2563eb", 3); line(ctx, [cx + 36, cy - 16, cx + 36, cy + 16], "#2563eb", 3);
        const sw = Math.sin(t * 0.08) * 4;
        line(ctx, [cx + 20, cy - 16, cx + 20 + sw, cy + 6], K, 1); line(ctx, [cx + 28, cy - 16, cx + 28 + sw, cy + 6], K, 1);
        ctx.fillStyle = "#facc15"; ctx.fillRect(cx + 18 + sw, cy + 5, 12, 3);
    }
}
