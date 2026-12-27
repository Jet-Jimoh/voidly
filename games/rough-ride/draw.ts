// Everything you see. World drawing happens in metres with y up; the camera
// transform at the top of drawScene takes care of the conversion.

import type { CarDef, CarId } from "./cars";
import type { WorldId } from "./levels";
import { CRUSHED, junkOutline, type Sim } from "./sim";
import type { Line } from "./track";
import { lessMotion } from "../../shared/motion";

type Ctx = CanvasRenderingContext2D;
type Pt = [number, number];

export interface Camera { x: number; y: number; zoom: number; shake: number }

interface Theme { sky: [string, string]; sun: string; far: string; near: string; soil: [string, string]; top: string; edge: string; decor: string; decor2: string }

const THEMES: Record<WorldId, Theme> = {
    meadow: { sky: ["#3b82f6", "#bfe3ff"], sun: "#fff6c9", far: "#8cc7e8", near: "#5fae7c", soil: ["#8a5a3a", "#4a2c1e"], top: "#5ec24a", edge: "#3d8f31", decor: "#3f9a3a", decor2: "#7a4b2a" },
    canyon: { sky: ["#f97345", "#ffd9a0"], sun: "#fff0c2", far: "#d9794f", near: "#b4502f", soil: ["#c1653a", "#5e2417"], top: "#eda25a", edge: "#b96a33", decor: "#4d8a4a", decor2: "#3a6b3a" },
    frost: { sky: ["#4f74c9", "#d6ecff"], sun: "#ffffff", far: "#a9c4e8", near: "#7f9fcf", soil: ["#6f84a8", "#34435f"], top: "#f4faff", edge: "#b7cfe8", decor: "#2f6b62", decor2: "#59432f" },
    works: { sky: ["#2b2f45", "#8a6a5c"], sun: "#ffb26b", far: "#4a4658", near: "#35334a", soil: ["#555a6e", "#262a38"], top: "#f0b429", edge: "#3b3f50", decor: "#6b7188", decor2: "#f0b429" },
    jungle: { sky: ["#1f9e7a", "#d9f7a8"], sun: "#fff7c2", far: "#3f8f5a", near: "#2b6b40", soil: ["#7a4e2d", "#3b2414"], top: "#4ade80", edge: "#15803d", decor: "#16a34a", decor2: "#7c4a1e" },
    void: { sky: ["#0b0724", "#4c1d95"], sun: "#f0abfc", far: "#2a1663", near: "#1d0f4a", soil: ["#34206e", "#120a30"], top: "#22d3ee", edge: "#8b5cf6", decor: "#ec4899", decor2: "#22d3ee" },
};

const INK = "#1b1530";

function poly(ctx: Ctx, pts: Pt[]): void {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
}

function ink(ctx: Ctx, fill: string, width = 0.07): void {
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.stroke();
}

function disc(ctx: Ctx, x: number, y: number, r: number, fill: string, width = 0.07): void {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ink(ctx, fill, width);
}

function block(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, r: number, fill: string, width = 0.07): void {
    ctx.beginPath();
    ctx.roundRect(x0, y0, x1 - x0, y1 - y0, r);
    ink(ctx, fill, width);
}

// --- Cars --------------------------------------------------------------------

const PAINT: Record<CarId, string> = { pickup: "#ef4444", bike: "#22c55e", hauler: "#3b82f6", monster: "#a855f7", rocket: "#f59e0b", hotrod: "#0ea5e9", bus: "#facc15", tank: "#65a30d", limo: "#111827", house: "#fde68a", cart: "#cbd5e1", trike: "#e11d48", couch: "#7c3aed", moon: "#e5e7eb", unicycle: "#f43f5e" };

function drawWheel(ctx: Ctx, r: number, chunky: boolean): void {
    if (chunky) {
        ctx.fillStyle = INK;
        for (let i = 0; i < 12; i++) {
            ctx.save();
            ctx.rotate((i / 12) * Math.PI * 2);
            ctx.fillRect(r - 0.12, -0.1, 0.18, 0.2);
            ctx.restore();
        }
    }
    disc(ctx, 0, 0, r - 0.03, "#2d2940", 0.06);
    disc(ctx, 0, 0, r * 0.55, "#d7dbe8", 0.05);
    ctx.fillStyle = "#6b7188";
    for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * 0.32, Math.sin(a) * r * 0.32, r * 0.1, 0, Math.PI * 2);
        ctx.fill();
    }
    disc(ctx, 0, 0, r * 0.13, "#8b91a8", 0.03);
}

function drawHead(ctx: Ctx, r: number): void {
    disc(ctx, 0, 0, r, "#fbbf24", 0.06);
    // Visor
    ctx.beginPath();
    ctx.roundRect(r * 0.05, -r * 0.35, r * 0.95, r * 0.6, r * 0.2);
    ink(ctx, "#1e293b", 0.04);
    ctx.fillStyle = "#7dd3fc";
    ctx.fillRect(r * 0.4, -0.01, r * 0.4, r * 0.14);
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(-r * 0.75, r * 0.5, r * 1.3, r * 0.16);
}

function drawHull(ctx: Ctx, id: CarId): void {
    const paint = PAINT[id], glass = "#a5e3ff";
    switch (id) {
        case "pickup":
            poly(ctx, [[-0.55, 0.28], [0.85, 0.28], [0.48, 0.88], [-0.42, 0.88]]);
            ink(ctx, paint);
            poly(ctx, [[0.1, 0.34], [0.68, 0.34], [0.4, 0.76], [0.1, 0.76]]);
            ink(ctx, glass, 0.04);
            poly(ctx, [[-0.42, 0.34], [0, 0.34], [0, 0.76], [-0.32, 0.76]]);
            ink(ctx, glass, 0.04);
            block(ctx, -1.62, -0.22, 1.62, 0.34, 0.14, paint);
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(-1.5, 0.02, 3, 0.1);
            block(ctx, -1.68, 0.3, -0.62, 0.42, 0.04, "#b91c1c", 0.05);
            block(ctx, 1.46, 0.02, 1.68, 0.24, 0.06, "#fef08a", 0.04);
            block(ctx, -1.74, -0.26, -1.48, -0.1, 0.04, "#cbd5e1", 0.04);
            block(ctx, 1.48, -0.26, 1.76, -0.1, 0.04, "#cbd5e1", 0.04);
            break;
        case "bike":
            ctx.strokeStyle = INK;
            ctx.lineWidth = 0.14;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(-0.8, -0.42); ctx.lineTo(-0.1, -0.1); ctx.lineTo(0.5, 0.3);
            ctx.moveTo(0.8, -0.42); ctx.lineTo(0.48, 0.55); ctx.lineTo(0.32, 0.62);
            ctx.stroke();
            poly(ctx, [[-0.85, 0.22], [-0.3, 0.12], [0.1, 0.1], [0.55, 0.32], [0.35, 0.42], [-0.35, 0.3]]);
            ink(ctx, paint);
            block(ctx, -0.35, -0.36, 0.3, 0.06, 0.1, "#8b91a8");
            // Rider
            poly(ctx, [[-0.38, 0.28], [-0.05, 0.24], [0.28, 0.78], [0.02, 0.88]]);
            ink(ctx, "#2563eb", 0.06);
            ctx.strokeStyle = "#1d4ed8";
            ctx.lineWidth = 0.13;
            ctx.beginPath();
            ctx.moveTo(0.14, 0.74); ctx.lineTo(0.34, 0.58);
            ctx.moveTo(-0.2, 0.28); ctx.lineTo(0.16, 0.12); ctx.lineTo(0.02, -0.22);
            ctx.stroke();
            break;
        case "hauler":
            poly(ctx, [[1, 0.15], [2.3, 0.15], [2.2, 0.7], [1.72, 1.18], [1, 1.18]]);
            ink(ctx, paint);
            poly(ctx, [[1.45, 0.66], [2.02, 0.66], [1.68, 1.04], [1.45, 1.04]]);
            ink(ctx, glass, 0.04);
            block(ctx, -2.44, 0.1, -2.26, 0.78, 0.04, "#475569", 0.05);
            block(ctx, -2.44, -0.2, 2.34, 0.2, 0.08, "#64748b");
            ctx.fillStyle = "#fbbf24";
            for (let x = -2.2; x < 0.9; x += 0.6) ctx.fillRect(x, -0.04, 0.3, 0.09);
            block(ctx, 2.16, 0.22, 2.38, 0.42, 0.05, "#fef08a", 0.04);
            break;
        case "monster":
            ctx.strokeStyle = "#8b91a8";
            ctx.lineWidth = 0.12;
            ctx.beginPath();
            ctx.moveTo(-1.3, -0.75); ctx.lineTo(-0.5, 0.05); ctx.moveTo(1.3, -0.75); ctx.lineTo(0.5, 0.05);
            ctx.moveTo(-1.3, -0.75); ctx.lineTo(1.3, -0.75);
            ctx.stroke();
            poly(ctx, [[-0.78, 0.48], [0.8, 0.48], [0.42, 1.08], [-0.62, 1.08]]);
            ink(ctx, paint);
            poly(ctx, [[0.05, 0.54], [0.6, 0.54], [0.34, 0.96], [0.05, 0.96]]);
            ink(ctx, glass, 0.04);
            poly(ctx, [[-1.75, 0.02], [1.6, 0.02], [1.8, 0.26], [1.6, 0.54], [-1.75, 0.54]]);
            ink(ctx, paint);
            poly(ctx, [[-1.5, 0.1], [-0.9, 0.42], [-0.6, 0.12], [-0.1, 0.42], [0.2, 0.12], [0.8, 0.42], [0.2, 0.28], [-0.1, 0.48], [-0.6, 0.26], [-0.9, 0.5]]);
            ctx.fillStyle = "#fde047";
            ctx.fill();
            break;
        case "hotrod":
            for (const x of [0.2, 0.5, 0.8]) block(ctx, x, 0.1, x + 0.16, 0.5, 0.05, "#cbd5e1", 0.04);
            poly(ctx, [[-1.35, 0.25], [-0.1, 0.2], [-0.32, 0.76], [-1.18, 0.76]]);
            ink(ctx, paint);
            poly(ctx, [[-0.75, 0.32], [-0.24, 0.3], [-0.4, 0.64], [-0.75, 0.64]]);
            ink(ctx, glass, 0.04);
            poly(ctx, [[-1.55, -0.3], [1.5, -0.4], [1.8, -0.1], [1.65, 0.18], [-1.55, 0.32]]);
            ink(ctx, paint);
            poly(ctx, [[1.6, -0.32], [1.45, 0.14], [0.75, 0.1], [1.15, -0.02], [0.45, -0.06], [1.0, -0.14], [0.3, -0.24]]);
            ctx.fillStyle = "#f97316";
            ctx.fill();
            break;
        case "bus":
            poly(ctx, [[-2.7, -0.3], [2.65, -0.3], [2.65, 0.3], [2.38, 1.42], [-2.68, 1.42]]);
            ink(ctx, paint);
            for (let x = -2.4; x < 1.2; x += 0.72) block(ctx, x, 0.55, x + 0.54, 1.15, 0.06, glass, 0.05);
            poly(ctx, [[1.55, 0.42], [2.44, 0.42], [2.24, 1.2], [1.55, 1.2]]);
            ink(ctx, glass, 0.05);
            ctx.fillStyle = INK;
            ctx.fillRect(-2.66, 0.22, 4.1, 0.09);
            ctx.fillRect(-2.66, 0, 5.25, 0.06);
            block(ctx, 2.48, -0.05, 2.7, 0.16, 0.05, "#fff7ed", 0.04);
            break;
        case "rocket":
            poly(ctx, [[-2.15, -0.12], [-1.85, -0.18], [-1.85, 0.34], [-2.15, 0.28]]);
            ink(ctx, "#64748b");
            poly(ctx, [[-1.9, 0.3], [-1.3, 0.3], [-1.75, 0.85], [-2.0, 0.85]]);
            ink(ctx, "#dc2626");
            poly(ctx, [[-0.75, 0.3], [0.55, 0.3], [0.22, 0.64], [-0.48, 0.66]]);
            ink(ctx, glass);
            poly(ctx, [[-1.9, -0.2], [1.5, -0.2], [2.15, -0.05], [1.2, 0.32], [-1.9, 0.4]]);
            ink(ctx, paint);
            poly(ctx, [[-1.8, 0.02], [1.8, 0], [1.5, 0.1], [-1.8, 0.16]]);
            ctx.fillStyle = "#ffffff";
            ctx.fill();
            break;
        case "tank":
            // Tracks round the road wheels, then the body and turret.
            ctx.beginPath();
            ctx.roundRect(-1.85, -0.82, 3.7, 0.76, 0.38);
            ink(ctx, "#3f3f46", 0.07);
            block(ctx, -1.9, -0.26, 1.9, 0.32, 0.1, paint);
            poly(ctx, [[-0.9, 0.3], [0.7, 0.3], [0.5, 0.76], [-0.75, 0.76]]);
            ink(ctx, "#4d7c0f");
            block(ctx, 0.55, 0.46, 2.3, 0.6, 0.04, "#4d7c0f", 0.05);
            ctx.fillStyle = "#365314";
            for (const [x, y] of [[-1.3, 0], [-0.2, 0.08], [0.9, -0.05]]) { ctx.beginPath(); ctx.arc(x, y, 0.14, 0, 7); ctx.fill(); }
            break;
        case "limo":
            poly(ctx, [[-2.6, 0.24], [2.2, 0.24], [1.9, 0.74], [-2.4, 0.74]]);
            ink(ctx, paint);
            for (let x = -2.3; x < 1.1; x += 0.7) block(ctx, x, 0.32, x + 0.55, 0.64, 0.05, "#64748b", 0.04);
            poly(ctx, [[1.2, 0.32], [1.95, 0.32], [1.75, 0.64], [1.2, 0.64]]);
            ink(ctx, glass, 0.04);
            block(ctx, -3.62, -0.22, 3.62, 0.28, 0.14, paint);
            ctx.fillStyle = "#e5e7eb";
            ctx.fillRect(-3.5, 0.02, 7, 0.06);
            block(ctx, 3.4, 0.02, 3.66, 0.2, 0.05, "#fef08a", 0.04);
            break;
        case "house":
            block(ctx, -1.72, -0.32, 1.72, 1.52, 0.04, paint);
            poly(ctx, [[-1.95, 1.48], [1.95, 1.48], [0, 2.62]]);
            ink(ctx, "#b91c1c");
            block(ctx, 0.95, 1.95, 1.25, 2.55, 0.02, "#7f1d1d", 0.05);
            block(ctx, -1.35, 0.4, -0.55, 1.1, 0.04, glass, 0.05);
            ctx.fillStyle = INK; ctx.fillRect(-0.97, 0.4, 0.05, 0.7); ctx.fillRect(-1.35, 0.73, 0.8, 0.05);
            block(ctx, 0.2, -0.32, 0.9, 1.0, 0.04, "#92400e", 0.05);
            disc(ctx, 0.78, 0.3, 0.05, "#fbbf24", 0.02);
            block(ctx, 0.55, 1.75, 1.15, 2.2, 0.04, glass, 0.04);
            break;
        case "cart":
            ctx.strokeStyle = "#64748b";
            ctx.lineWidth = 0.07;
            poly(ctx, [[-1.05, -0.3], [0.95, -0.3], [1.25, 0.6], [-1.15, 0.6]]);
            ctx.fillStyle = "rgba(203,213,225,0.35)";
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            for (let x = -0.85; x < 1.1; x += 0.3) { ctx.moveTo(x, -0.3); ctx.lineTo(x + 0.12, 0.6); }
            for (const y of [0, 0.3]) { ctx.moveTo(-1.1, y); ctx.lineTo(1.15, y); }
            ctx.moveTo(-1.15, 0.6); ctx.lineTo(-1.5, 0.85);
            ctx.moveTo(-0.85, -0.3); ctx.lineTo(-0.85, -0.55); ctx.moveTo(0.85, -0.3); ctx.lineTo(0.85, -0.55);
            ctx.stroke();
            block(ctx, -1.6, 0.8, -1.4, 0.95, 0.05, "#ef4444", 0.04);
            break;
        case "trike":
            ctx.strokeStyle = INK;
            ctx.lineWidth = 0.13;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(-1.4, -0.9); ctx.lineTo(0.85, 0.05);
            ctx.moveTo(0.85, 0.05); ctx.lineTo(0.3, 0.6); ctx.lineTo(0.55, 0.65);
            ctx.stroke();
            poly(ctx, [[-0.75, -0.45], [-0.3, -0.35], [-0.2, 0.55], [-0.6, 0.55]]);
            ink(ctx, paint, 0.06);
            block(ctx, -0.9, -0.55, -0.05, -0.38, 0.05, "#1f2937", 0.04);
            break;
        case "couch":
            block(ctx, -1.58, -0.32, 1.58, 0.28, 0.12, paint);
            block(ctx, -1.58, 0.2, -1.08, 1.08, 0.14, paint);
            block(ctx, 1.12, 0.2, 1.58, 0.62, 0.12, paint);
            block(ctx, -1.05, 0.22, 1.08, 0.44, 0.1, "#a78bfa", 0.05);
            ctx.fillStyle = "#5b21b6";
            for (const x of [-0.4, 0.4]) ctx.fillRect(x, 0.24, 0.04, 0.18);
            break;
        case "unicycle":
            // Seat post and the rider, arms out for balance.
            ctx.strokeStyle = INK;
            ctx.lineCap = "round";
            ctx.lineWidth = 0.09;
            ctx.beginPath();
            ctx.moveTo(0, -1.0); ctx.lineTo(0, -0.42);
            ctx.stroke();
            ctx.strokeStyle = "#1e3a8a";
            ctx.lineWidth = 0.13;
            ctx.beginPath();
            ctx.moveTo(0.04, -0.4); ctx.lineTo(0.22, -0.72); ctx.lineTo(0.12, -1.02);
            ctx.moveTo(-0.04, -0.4); ctx.lineTo(-0.2, -0.78); ctx.lineTo(-0.1, -1.0);
            ctx.stroke();
            block(ctx, -0.24, -0.5, 0.24, -0.36, 0.06, "#1f2937", 0.04);
            block(ctx, -0.2, -0.38, 0.2, 0.74, 0.14, paint);
            ctx.fillStyle = "#fff7ed";
            ctx.fillRect(-0.2, 0.1, 0.4, 0.1);
            ctx.strokeStyle = paint;
            ctx.lineWidth = 0.12;
            ctx.beginPath();
            ctx.moveTo(0.1, 0.58); ctx.lineTo(0.42, 0.62); ctx.lineTo(0.72, 0.78);
            ctx.moveTo(-0.1, 0.58); ctx.lineTo(-0.42, 0.5); ctx.lineTo(-0.7, 0.36);
            ctx.stroke();
            disc(ctx, 0.74, 0.8, 0.07, "#fcd9b6", 0.03);
            disc(ctx, -0.72, 0.34, 0.07, "#fcd9b6", 0.03);
            break;
        case "moon":
            ctx.strokeStyle = "#94a3b8";
            ctx.lineWidth = 0.09;
            ctx.beginPath();
            ctx.moveTo(-1.3, -0.55); ctx.lineTo(-1, -0.1); ctx.moveTo(0, -0.55); ctx.lineTo(0, -0.1); ctx.moveTo(1.3, -0.55); ctx.lineTo(1, -0.1);
            ctx.moveTo(1.2, 0.15); ctx.lineTo(1.4, 1.1);
            ctx.stroke();
            disc(ctx, 1.4, 1.15, 0.12, "#f59e0b", 0.04);
            block(ctx, -1.62, -0.22, 1.62, 0.17, 0.08, paint);
            block(ctx, -1.5, 0.15, -0.75, 0.5, 0.06, "#fbbf24", 0.05);
            ctx.fillStyle = "#38bdf8";
            ctx.fillRect(0.4, 0.17, 0.6, 0.1);
            break;
    }
}

/** A parked car for the level menu. */
export function drawCarIcon(ctx: Ctx, car: CarDef, w: number, h: number): void {
    const k = Math.min(w / 5.6, h / 3.2);
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.translate(w / 2, h * 0.5);
    ctx.scale(k, -k);
    const riderOnTop = car.id === "bike" || car.id === "unicycle";
    if (!riderOnTop) { ctx.save(); ctx.translate(car.head.x, car.head.y); drawHead(ctx, car.head.r); ctx.restore(); }
    drawHull(ctx, car.id);
    if (riderOnTop) { ctx.save(); ctx.translate(car.head.x, car.head.y); drawHead(ctx, car.head.r); ctx.restore(); }
    for (const wh of car.wheels) { ctx.save(); ctx.translate(wh.x, wh.y); drawWheel(ctx, wh.r, car.id === "monster"); ctx.restore(); }
    ctx.restore();
}

function drawCar(ctx: Ctx, sim: Sim): void {
    const id = sim.car.id, whole = !sim.helmet;
    const at = sim.chassis.getPosition();
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.rotate(sim.chassis.getAngle());
    if (sim.boosting) {
        const f = 1.1 + Math.random() * 0.9;
        poly(ctx, [[-2.1, -0.08], [-2.1 - f, 0.08], [-2.1, 0.26]]);
        ctx.fillStyle = "#f97316";
        ctx.fill();
        poly(ctx, [[-2.1, 0], [-2.1 - f * 0.55, 0.08], [-2.1, 0.18]]);
        ctx.fillStyle = "#fef08a";
        ctx.fill();
    }
    const head = (): void => {
        if (!whole) return;
        ctx.save();
        ctx.translate(sim.car.head.x, sim.car.head.y);
        drawHead(ctx, sim.car.head.r);
        ctx.restore();
    };
    const riderOnTop = id === "bike" || id === "unicycle";
    if (!riderOnTop) head();
    drawHull(ctx, id);
    if (riderOnTop) head();
    ctx.restore();
    sim.wheels.forEach((w, i) => {
        const p = w.getPosition();
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(w.getAngle());
        drawWheel(ctx, sim.car.wheels[i].r, id === "monster");
        ctx.restore();
    });
    if (sim.helmet) {
        const p = sim.helmet.getPosition();
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(sim.helmet.getAngle());
        drawHead(ctx, sim.car.head.r);
        ctx.restore();
    }
}

// --- Scenery -----------------------------------------------------------------

/** Same "random" number for the same spot every time. */
const hash = (n: number): number => {
    const s = Math.sin(n * 127.1) * 43758.5453;
    return s - Math.floor(s);
};

function drawDecor(ctx: Ctx, world: WorldId, th: Theme, x: number, y: number, seed: number): void {
    const s = 0.8 + hash(seed + 0.5) * 0.7;
    ctx.save();
    ctx.translate(x, y - 0.05);
    ctx.scale(s, s);
    ctx.globalAlpha = 0.95;
    switch (world) {
        case "meadow":
            if (hash(seed + 3) > 0.45) {
                ctx.fillStyle = th.decor2;
                ctx.fillRect(-0.14, 0, 0.28, 1.6);
                for (const [cx, cy, r] of [[0, 2.5, 1], [-0.7, 2, 0.75], [0.7, 2.05, 0.75]]) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fillStyle = th.decor; ctx.fill(); }
                ctx.beginPath(); ctx.arc(-0.25, 2.7, 0.5, 0, 7); ctx.fillStyle = "#5fbf55"; ctx.fill();
            } else {
                for (const [cx, r] of [[-0.5, 0.45], [0, 0.6], [0.55, 0.42]]) { ctx.beginPath(); ctx.arc(cx, 0.25, r, 0, 7); ctx.fillStyle = th.decor; ctx.fill(); }
            }
            break;
        case "canyon":
            ctx.strokeStyle = th.decor;
            ctx.lineWidth = 0.42;
            ctx.lineCap = ctx.lineJoin = "round";
            ctx.beginPath();
            ctx.moveTo(0, 0); ctx.lineTo(0, 2.3);
            ctx.moveTo(0, 0.9); ctx.lineTo(-0.7, 0.9); ctx.lineTo(-0.7, 1.6);
            ctx.moveTo(0, 1.2); ctx.lineTo(0.65, 1.2); ctx.lineTo(0.65, 1.9);
            ctx.stroke();
            break;
        case "frost":
            ctx.fillStyle = th.decor2;
            ctx.fillRect(-0.12, 0, 0.24, 0.7);
            for (let i = 0; i < 3; i++) {
                poly(ctx, [[-1 + i * 0.22, 0.6 + i * 0.75], [1 - i * 0.22, 0.6 + i * 0.75], [0, 1.9 + i * 0.75]]);
                ctx.fillStyle = th.decor;
                ctx.fill();
                poly(ctx, [[-0.38 + i * 0.05, 1.4 + i * 0.75], [0.38 - i * 0.05, 1.4 + i * 0.75], [0, 1.9 + i * 0.75]]);
                ctx.fillStyle = "#f4faff";
                ctx.fill();
            }
            break;
        case "works":
            ctx.fillStyle = th.decor;
            ctx.fillRect(-0.08, 0, 0.16, 2.6);
            ctx.fillRect(-0.08, 2.5, 0.8, 0.12);
            ctx.beginPath(); ctx.arc(0.65, 2.4, 0.2, 0, 7); ctx.fillStyle = "#fff3c4"; ctx.fill();
            ctx.globalAlpha = 0.14;
            poly(ctx, [[0.5, 2.4], [0.8, 2.4], [1.7, 0], [-0.4, 0]]);
            ctx.fill();
            break;
        case "jungle":
            if (hash(seed + 3) > 0.4) {
                // Palm: a leaning trunk and a crown of fronds.
                ctx.strokeStyle = th.decor2;
                ctx.lineWidth = 0.26;
                ctx.lineCap = "round";
                ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(0.15, 1.4, 0.45, 2.6); ctx.stroke();
                ctx.fillStyle = th.decor;
                for (let k = 0; k < 5; k++) {
                    const a = -0.4 + k * 0.85;
                    ctx.beginPath();
                    ctx.ellipse(0.45 + Math.cos(a) * 0.6, 2.6 + Math.sin(a) * 0.25 - 0.1, 0.75, 0.2, a * 0.6, 0, 7);
                    ctx.fill();
                }
            } else {
                // Big leafy fern.
                for (const [a, c] of [[-0.9, "#15803d"], [-0.3, th.decor], [0.3, "#22c55e"], [0.9, th.decor]] as [number, string][]) {
                    ctx.save(); ctx.rotate(a); ctx.beginPath(); ctx.ellipse(0, 0.6, 0.22, 0.7, 0, 0, 7); ctx.fillStyle = c; ctx.fill(); ctx.restore();
                }
            }
            break;
        case "void":
            ctx.globalAlpha = 0.8;
            poly(ctx, [[-0.3, 0], [0.3, 0], [0.4, 1.1], [0, 1.7], [-0.4, 1.1]]);
            ctx.fillStyle = hash(seed + 7) > 0.5 ? th.decor : th.decor2;
            ctx.fill();
            poly(ctx, [[0, 0], [0.3, 0], [0.4, 1.1], [0, 1.7]]);
            ctx.fillStyle = "rgba(255,255,255,0.25)";
            ctx.fill();
            break;
    }
    ctx.restore();
}

function drawGround(ctx: Ctx, world: WorldId, th: Theme, line: Line, left: number, right: number): void {
    const { pts } = line, x0 = pts[0][0], x1 = pts[pts.length - 1][0];
    if (x1 < left - 2 || x0 > right + 2) return;
    const ice = line.surface === "ice";
    if (!ice) {
        for (let k = Math.ceil(Math.max(x0 + 1.5, left - 4) / 5); k * 5 < Math.min(x1 - 1.5, right + 4); k++) {
            const x = k * 5 + hash(k) * 3;
            if (hash(k + 0.3) < 0.45 || x > x1 - 1.2) continue;
            let i = 1;
            while (i < pts.length - 1 && pts[i][0] < x) i++;
            const t = (x - pts[i - 1][0]) / Math.max(0.01, pts[i][0] - pts[i - 1][0]);
            drawDecor(ctx, world, th, x, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t, k);
        }
    }
    const top = Math.max(...pts.map((p) => p[1])), bottom = Math.min(...pts.map((p) => p[1]));
    const under = (): void => {
        ctx.beginPath();
        ctx.moveTo(x0, bottom - 40);
        for (const [x, y] of pts) ctx.lineTo(x, y);
        ctx.lineTo(x1, bottom - 40);
        ctx.closePath();
    };
    under();
    const g = ctx.createLinearGradient(0, top, 0, bottom - 12);
    g.addColorStop(0, ice ? "#8fc7ee" : th.soil[0]);
    g.addColorStop(1, ice ? "#34598a" : th.soil[1]);
    ctx.fillStyle = g;
    ctx.fill();
    // Buried stones
    ctx.save();
    ctx.clip();
    ctx.fillStyle = ice ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.13)";
    for (let k = Math.floor(Math.max(x0, left) / 2); k * 2 < Math.min(x1, right); k++) {
        const r = 0.16 + hash(k + 9) * 0.3;
        ctx.beginPath();
        ctx.ellipse(k * 2 + hash(k + 1) * 2, bottom + (top - bottom) * 0.3 - 1.2 - hash(k + 2) * 7, r * 1.5, r, hash(k) * 3, 0, 7);
        ctx.fill();
    }
    ctx.restore();
    // Road surface
    const road = (dy: number, width: number, color: string): void => {
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y - dy) : ctx.moveTo(x, y - dy)));
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineJoin = "round";
        ctx.lineCap = "butt";
        ctx.stroke();
    };
    road(0.22, 0.44, ice ? "#5fa8dc" : th.edge);
    road(0.12, 0.24, ice ? "#dff5ff" : th.top);
}

function drawProps(ctx: Ctx, sim: Sim, t: number, left: number, right: number): void {
    for (const p of sim.track.props) {
        if (p.t === "pad") {
            ctx.fillStyle = "#312e81";
            ctx.fillRect(p.x, p.y - 0.1, p.len, 0.16);
            for (let i = 0; i < p.len; i++) {
                const on = (Math.floor(t * 10) - i) % 3 === 0;
                ctx.fillStyle = on ? "#fef08a" : "#f59e0b";
                poly(ctx, [[p.x + i + 0.15, p.y + 0.04], [p.x + i + 0.5, p.y + 0.04], [p.x + i + 0.85, p.y + 0.24], [p.x + i + 0.5, p.y + 0.44], [p.x + i + 0.15, p.y + 0.44], [p.x + i + 0.5, p.y + 0.24]]);
                ctx.fill();
            }
        } else if (p.t === "spring") {
            block(ctx, p.x - p.w / 2, p.y + 0.04, p.x + p.w / 2, p.y + 0.18, 0.06, "#f472b6", 0.05);
            ctx.strokeStyle = "#e2e8f0";
            ctx.lineWidth = 0.07;
            ctx.beginPath();
            for (let x = p.x - p.w / 2 + 0.2; x < p.x + p.w / 2 - 0.2; x += 0.3) { ctx.moveTo(x, p.y - 0.3); ctx.lineTo(x + 0.15, p.y + 0.04); ctx.lineTo(x + 0.3, p.y - 0.3); }
            ctx.stroke();
        } else if (p.t === "pendulum") {
            ctx.fillStyle = "#3b3f50";
            ctx.fillRect(p.x - 1.2, p.y, 2.4, 0.35);
            ctx.fillRect(p.x - 0.15, p.y + 0.3, 0.3, 30);
        } else if (p.t === "seesaw") {
            poly(ctx, [[p.x - 0.8, p.y - 1.9], [p.x + 0.8, p.y - 1.9], [p.x, p.y + 0.05]]);
            ink(ctx, "#8b91a8");
            ctx.fillStyle = "#5b6178";
            ctx.fillRect(p.x - 0.35, p.y - 30, 0.7, 28.1);
        } else if (p.t === "spinner") {
            ctx.fillStyle = "#3b3f50";
            ctx.fillRect(p.x - 0.18, p.y - 5, 0.36, 5);
        } else if (p.t === "cannon") {
            // A big barrel under the launch plate, pointing where you'll fly.
            const a = Math.atan2(p.vy, p.vx);
            ctx.save();
            ctx.translate(p.x - 0.4, p.y - 0.9);
            ctx.rotate(a);
            block(ctx, -1.6, -0.55, 1.9, 0.55, 0.25, "#334155", 0.08);
            block(ctx, 1.6, -0.68, 2.15, 0.68, 0.1, "#1e293b", 0.07);
            ctx.fillStyle = "#fbbf24";
            ctx.fillRect(-1.2, -0.55, 0.22, 1.1);
            ctx.restore();
            disc(ctx, p.x - 0.4, p.y - 1.2, 0.55, "#78350f", 0.07);
            block(ctx, p.x - p.w / 2, p.y - 0.04, p.x + p.w / 2, p.y + 0.16, 0.06, "#ef4444", 0.05);
            ctx.fillStyle = "#fff7ed";
            for (let x = p.x - p.w / 2 + 0.3; x < p.x + p.w / 2 - 0.2; x += 0.6) { poly(ctx, [[x, p.y + 0.02], [x + 0.3, p.y + 0.06], [x, p.y + 0.12]]); ctx.fill(); }
        } else if (p.t === "crane") {
            // Gantry: a tower each side of the hole and a beam across the top.
            const top = p.y0 + p.h + 1.2;
            for (const [x, y] of [[p.x0 - 1.8, p.y0], [p.x1 + 1.8, p.y1]]) {
                block(ctx, x - 0.3, y - 0.1, x + 0.3, top, 0.06, "#facc15", 0.07);
                ctx.strokeStyle = INK;
                ctx.lineWidth = 0.05;
                ctx.beginPath();
                for (let yy = y + 0.6; yy < top - 0.4; yy += 0.9) { ctx.moveTo(x - 0.3, yy); ctx.lineTo(x + 0.3, yy + 0.45); ctx.lineTo(x - 0.3, yy + 0.9); }
                ctx.stroke();
            }
            block(ctx, p.x0 - 2.2, top - 0.1, p.x1 + 2.2, top + 0.45, 0.08, "#facc15", 0.08);
            ctx.fillStyle = INK;
            for (let x = p.x0 - 2; x < p.x1 + 2; x += 0.8) { poly(ctx, [[x, top - 0.08], [x + 0.3, top - 0.08], [x + 0.6, top + 0.43], [x + 0.3, top + 0.43]]); ctx.fill(); }
            // The X to stop on
            ctx.strokeStyle = "#fde047";
            ctx.lineWidth = 0.16;
            ctx.beginPath();
            ctx.moveTo(p.x0 - 0.6, p.y0 + 0.08); ctx.lineTo(p.x0 + 0.6, p.y0 + 0.08);
            ctx.stroke();
            ctx.lineWidth = 0.1;
            ctx.beginPath();
            ctx.moveTo(p.x0 - 0.35, p.y0 + 0.5); ctx.lineTo(p.x0 + 0.35, p.y0 + 1.2); ctx.moveTo(p.x0 + 0.35, p.y0 + 0.5); ctx.lineTo(p.x0 - 0.35, p.y0 + 1.2);
            ctx.stroke();
        } else if (p.t === "fan") {
            // Wind streaks rising, then the fan itself at the bottom of the pit.
            ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
            ctx.lineWidth = 0.07;
            ctx.setLineDash([0.6, 1.1]);
            ctx.lineDashOffset = -t * 9;
            ctx.beginPath();
            for (let x = p.x - p.w / 2 + 0.5; x < p.x + p.w / 2 - 0.3; x += 1.1) { ctx.moveTo(x, p.y + 0.6); ctx.lineTo(x + Math.sin(x + t * 2) * 0.2, p.y + p.h * 0.8); }
            ctx.stroke();
            ctx.setLineDash([]);
            block(ctx, p.x - p.w / 2 + 0.2, p.y - 0.6, p.x + p.w / 2 - 0.2, p.y + 0.15, 0.1, "#64748b", 0.07);
            const spin = Math.cos(t * 25);
            for (const s of [spin, -spin]) {
                ctx.beginPath();
                ctx.ellipse(p.x + s * p.w * 0.18, p.y + 0.35, Math.max(0.05, Math.abs(s) * p.w * 0.2), 0.16, 0, 0, Math.PI * 2);
                ink(ctx, "#cbd5e1", 0.05);
            }
            disc(ctx, p.x, p.y + 0.35, 0.22, "#fbbf24", 0.05);
        } else if (p.t === "drawbridge") {
            // Stone gate post at the hinge (in the background), with the chain to the bridge end.
            ctx.save();
            ctx.globalAlpha = 0.5;
            block(ctx, p.x1 - 0.1, p.y1 - 0.3, p.x1 + 0.9, p.y1 + 6.5, 0.08, "#9ca3af", 0.08);
            poly(ctx, [[p.x1 - 0.2, p.y1 + 6.5], [p.x1 + 1, p.y1 + 6.5], [p.x1 + 0.4, p.y1 + 7.3]]);
            ink(ctx, "#ef4444");
            ctx.restore();
        }
    }
    for (const item of sim.items) {
        if (item.gone) continue;
        const at = item.body.getPosition(), p = item.prop;
        if (at.x < left - 8 || at.x > right + 8) continue;
        ctx.save();
        if (p.t === "crane") {
            // Cable down from the beam, then the magnet.
            ctx.strokeStyle = "#374151";
            ctx.lineWidth = 0.07;
            ctx.beginPath();
            ctx.moveTo(at.x, p.y0 + p.h + 1.1);
            ctx.lineTo(at.x, at.y + 0.2);
            ctx.stroke();
            block(ctx, at.x - 0.5, at.y - 0.25, at.x + 0.5, at.y + 0.25, 0.1, "#dc2626", 0.07);
            ctx.fillStyle = "#e2e8f0";
            ctx.fillRect(at.x - 0.5, at.y - 0.25, 0.22, 0.2);
            ctx.fillRect(at.x + 0.28, at.y - 0.25, 0.22, 0.2);
            if (item.cable) {
                const roof = sim.chassis.getWorldPoint({ x: 0, y: sim.roofY } as never);
                ctx.beginPath();
                ctx.moveTo(at.x, at.y - 0.25);
                ctx.lineTo(roof.x, roof.y);
                ctx.stroke();
            }
            ctx.restore();
            continue;
        }
        if (p.t === "pendulum") {
            ctx.strokeStyle = "#8b91a8";
            ctx.lineWidth = 0.12;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(at.x, at.y);
            ctx.stroke();
        }
        ctx.translate(at.x, at.y);
        ctx.rotate(item.body.getAngle());
        switch (p.t) {
            case "drawbridge": {
                const len = Math.hypot(p.x1 - p.x0, p.y1 - p.y0);
                block(ctx, -len, -0.3, 0, 0, 0.06, "#a16207", 0.07);
                ctx.strokeStyle = "rgba(27,21,48,0.45)";
                ctx.lineWidth = 0.05;
                ctx.beginPath();
                for (let x = -len + 0.9; x < -0.2; x += 0.9) { ctx.moveTo(x, -0.28); ctx.lineTo(x, -0.02); }
                ctx.stroke();
                ctx.restore();
                // Chain from the top of the post to the end of the bridge.
                const ang = item.body.getAngle(), tip = { x: at.x - Math.cos(ang) * len, y: at.y - Math.sin(ang) * len };
                ctx.save();
                ctx.strokeStyle = "#374151";
                ctx.lineWidth = 0.08;
                ctx.setLineDash([0.2, 0.12]);
                ctx.beginPath();
                ctx.moveTo(p.x1 + 0.4, p.y1 + 6.2);
                ctx.lineTo(tip.x, tip.y);
                ctx.stroke();
                ctx.setLineDash([]);
                break;
            }
            case "plank":
                block(ctx, -p.w / 2, -0.1, p.w / 2, 0.1, 0.05, "#b07a43", 0.05);
                break;
            case "seesaw":
                block(ctx, -p.len / 2, -0.12, p.len / 2, 0.12, 0.08, "#f59e0b", 0.06);
                ctx.fillStyle = "#1b1530";
                for (let x = -p.len / 2 + 0.5; x < p.len / 2 - 0.5; x += 1) { poly(ctx, [[x, -0.09], [x + 0.3, -0.09], [x + 0.5, 0.09], [x + 0.2, 0.09]]); ctx.fill(); }
                disc(ctx, 0, 0, 0.2, "#e2e8f0", 0.05);
                break;
            case "box":
                if (p.kind === "junk") {
                    const h = p.h * (item.crushed ? CRUSHED : 1), hue = ["#38bdf8", "#f472b6", "#a3e635", "#fb923c"][Math.floor(hash(p.x) * 4)];
                    poly(ctx, junkOutline(p.w, h));
                    ink(ctx, hue, 0.06);
                    poly(ctx, [[-p.w * 0.36, 0.04 * h], [p.w * 0.34, 0.04 * h], [p.w * 0.2, h * 0.4], [-p.w * 0.22, h * 0.4]]);
                    ink(ctx, item.crushed ? "#475569" : "#bae6fd", 0.04);
                    for (const x of [-0.8, 0.8]) disc(ctx, x, -h / 2 + 0.16, 0.2, "#2d2940", 0.04);
                } else {
                    const w = p.w / 2 - 0.02, tnt = p.kind === "tnt";
                    block(ctx, -w, -w, w, w, 0.05, tnt ? "#dc2626" : "#d19a54", 0.07);
                    if (tnt) {
                        ctx.fillStyle = "#fff7ed";
                        ctx.fillRect(-w, -0.17, w * 2, 0.34);
                        ctx.save();
                        ctx.scale(1, -1);
                        ctx.fillStyle = INK;
                        ctx.font = "700 0.32px sans-serif";
                        ctx.textAlign = "center";
                        ctx.textBaseline = "middle";
                        ctx.fillText("TNT", 0, 0.02);
                        ctx.restore();
                    } else {
                        ctx.strokeStyle = "#8a5a2b";
                        ctx.lineWidth = 0.08;
                        ctx.strokeRect(-w + 0.09, -w + 0.09, w * 2 - 0.18, w * 2 - 0.18);
                        ctx.beginPath();
                        ctx.moveTo(-w + 0.1, -w + 0.1);
                        ctx.lineTo(w - 0.1, w - 0.1);
                        ctx.stroke();
                    }
                }
                break;
            case "cargo":
                block(ctx, -p.w / 2, -p.h / 2, p.w / 2, p.h / 2, 0.05, "#e7b878", 0.06);
                ctx.fillStyle = "#ef4444";
                ctx.fillRect(-0.07, -p.h / 2 + 0.03, 0.14, p.h - 0.06);
                break;
            case "ball":
                if (p.kind === "log") {
                    disc(ctx, 0, 0, p.r - 0.02, "#9a6236", 0.07);
                    ctx.strokeStyle = "#e0b27e";
                    ctx.lineWidth = 0.06;
                    for (const r of [0.3, 0.16]) { ctx.beginPath(); ctx.arc(0.02, 0, r, 0, 7); ctx.stroke(); }
                } else {
                    disc(ctx, 0, 0, p.r, "#8d6e5c", 0.1);
                    ctx.fillStyle = "rgba(0,0,0,0.2)";
                    for (const [x, y, r] of [[0.7, 0.6, 0.4], [-0.8, 0.3, 0.5], [0.1, -0.9, 0.45]]) { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
                }
                break;
            case "platform":
                block(ctx, -p.w / 2, -0.4, p.w / 2, 0, 0.08, "#f0b429", 0.07);
                ctx.fillStyle = INK;
                for (let x = -p.w / 2 + 0.2; x < p.w / 2 - 0.7; x += 0.9) { poly(ctx, [[x, -0.36], [x + 0.35, -0.36], [x + 0.6, -0.06], [x + 0.25, -0.06]]); ctx.fill(); }
                break;
            case "pendulum":
                disc(ctx, 0, 0, p.r, "#4b5066", 0.1);
                ctx.beginPath(); ctx.arc(-0.3, 0.3, 0.24, 0, 7); ctx.fillStyle = "rgba(255,255,255,0.3)"; ctx.fill();
                break;
            case "spinner":
                for (let i = 0; i < p.arms; i++) {
                    ctx.save();
                    ctx.rotate((i * Math.PI) / p.arms);
                    block(ctx, -p.r, -0.14, p.r, 0.14, 0.08, "#ef4444", 0.06);
                    ctx.fillStyle = "#fff7ed";
                    for (const x of [-p.r + 0.4, p.r - 0.9]) ctx.fillRect(x, -0.1, 0.5, 0.2);
                    ctx.restore();
                }
                disc(ctx, 0, 0, 0.32, "#fbbf24", 0.07);
                break;
            case "crumble":
                block(ctx, -p.w / 2 + 0.02, -0.25, p.w / 2 - 0.02, 0.25, 0.06, item.timer !== undefined ? "#e08a5b" : "#c98f5e", 0.06);
                ctx.strokeStyle = "rgba(27,21,48,0.55)";
                ctx.lineWidth = 0.05;
                ctx.beginPath();
                ctx.moveTo(-0.3, 0.24); ctx.lineTo(-0.1, 0.02); ctx.lineTo(-0.25, -0.2); ctx.moveTo(-0.1, 0.02); ctx.lineTo(0.35, -0.08);
                ctx.stroke();
                break;
        }
        ctx.restore();
    }
}

function drawLoopHalf(ctx: Ctx, sim: Sim, side: "left" | "right"): void {
    for (const l of sim.loops) {
        const a0 = side === "right" ? -Math.PI / 2 : Math.PI / 2;
        const arc = (r: number, w: number, color: string): void => {
            ctx.beginPath();
            ctx.arc(l.x, l.y, r, a0, a0 + Math.PI);
            ctx.strokeStyle = color;
            ctx.lineWidth = w;
            ctx.lineCap = "butt";
            ctx.stroke();
        };
        arc(l.r + 0.2, 0.46, INK);
        arc(l.r + 0.2, 0.34, side === "right" ? "#b91c1c" : "#ef4444");
        arc(l.r + 0.07, 0.1, "#fff7ed");
    }
}

function drawFinish(ctx: Ctx, sim: Sim): void {
    const x = sim.track.finishX, y = sim.track.groundAt(x) ?? 0;
    for (const dx of [-0.1, 2.9]) block(ctx, x + dx, y, x + dx + 0.2, y + 4.6, 0.05, "#e2e8f0", 0.05);
    for (let c = 0; c < 8; c++) for (let r = 0; r < 2; r++) {
        ctx.fillStyle = (r + c) % 2 ? "#14102a" : "#ffffff";
        ctx.fillRect(x + c * 0.4 - 0.1, y + 3.7 + r * 0.4, 0.4, 0.4);
    }
}

// --- Particles -----------------------------------------------------------------

interface Bit { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; kind: "puff" | "chip" | "ring"; spin: number }

export class Particles {
    private bits: Bit[] = [];

    add(n: number, x: number, y: number, speed: number, colors: string[], kind: Bit["kind"] = "chip", size = 0.16, life = 45, up = 2): void {
        if (this.bits.length > 350) return;
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.7);
            const l = life * (0.6 + Math.random() * 0.6);
            this.bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v + up, life: l, max: l, size: size * (0.6 + Math.random() * 0.8), color: colors[Math.floor(Math.random() * colors.length)], kind, spin: Math.random() * 6 });
        }
    }

    ring(x: number, y: number, size: number): void {
        this.bits.push({ x, y, vx: 0, vy: 0, life: 18, max: 18, size, color: "#fff7c2", kind: "ring", spin: 0 });
    }

    clear(): void { this.bits = []; }

    step(): void {
        for (const b of this.bits) {
            b.life--;
            b.x += b.vx / 60;
            b.y += b.vy / 60;
            if (b.kind === "chip") b.vy -= 0.2;
            else { b.vx *= 0.95; b.vy *= 0.95; }
        }
        this.bits = this.bits.filter((b) => b.life > 0);
    }

    draw(ctx: Ctx): void {
        for (const b of this.bits) {
            const k = b.life / b.max;
            ctx.globalAlpha = b.kind === "puff" ? k * 0.6 : Math.min(1, k * 2);
            if (b.kind === "chip") {
                ctx.save();
                ctx.translate(b.x, b.y);
                ctx.rotate(b.spin + b.life * 0.15);
                ctx.fillStyle = b.color;
                ctx.fillRect(-b.size / 2, -b.size / 2, b.size, b.size * 0.7);
                ctx.restore();
            } else {
                ctx.beginPath();
                ctx.arc(b.x, b.y, b.kind === "ring" ? b.size * (1 - k) : b.size * (2 - k), 0, 7);
                if (b.kind === "ring") { ctx.strokeStyle = b.color; ctx.lineWidth = 0.5 * k; ctx.stroke(); }
                else { ctx.fillStyle = b.color; ctx.fill(); }
            }
        }
        ctx.globalAlpha = 1;
    }
}

// --- The whole picture -----------------------------------------------------------

function drawBackdrop(ctx: Ctx, w: number, h: number, world: WorldId, th: Theme, cam: Camera): void {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, th.sky[0]);
    sky.addColorStop(1, th.sky[1]);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    if (world === "void") {
        ctx.fillStyle = "#ffffff";
        for (let i = 0; i < 70; i++) {
            const x = (((hash(i) * w * 1.3 - cam.x * (1 + hash(i + 4) * 2)) % (w + 20)) + w + 20) % (w + 20);
            ctx.globalAlpha = 0.3 + hash(i + 2) * 0.6;
            ctx.fillRect(x, hash(i + 1) * h * 0.8, 1.6, 1.6);
        }
        ctx.globalAlpha = 1;
    }
    ctx.beginPath();
    ctx.arc(w * 0.9 - cam.x * 0.3, h * 0.27, 32, 0, 7);
    ctx.fillStyle = th.sun;
    ctx.globalAlpha = 0.9;
    ctx.fill();
    ctx.globalAlpha = 1;
    const ridge = (color: string, speed: number, base: number, amp: number, jag: boolean): void => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w + 12; x += 12) {
            const u = x + cam.x * speed;
            let y: number;
            if (world === "works") y = Math.floor(hash(Math.floor(u / 60)) * 4) * amp * 0.45;
            else if (jag) { const k = u / 90, i = Math.floor(k), f = k - i; y = (hash(i) * (1 - f) + hash(i + 1) * f) * amp * 1.7; }
            else y = (Math.sin(u * 0.008) + Math.sin(u * 0.019 + 2) * 0.5 + 1.2) * amp * 0.7;
            ctx.lineTo(x, base - y + cam.y * speed * 0.5);
        }
        ctx.lineTo(w + 12, h);
        ctx.fill();
    };
    const jag = world === "frost" || world === "void" || world === "canyon";
    ridge(th.far, 3, h * 0.72, 70, jag);
    ridge(th.near, 7, h * 0.86, 55, false);
}

export function drawScene(ctx: Ctx, w: number, h: number, sim: Sim, cam: Camera, particles: Particles): void {
    const world = sim.level.world, th = THEMES[world], t = sim.frames / 60;
    drawBackdrop(ctx, w, h, world, th, cam);
    ctx.save();
    const s = lessMotion() ? 0 : cam.shake;
    ctx.translate(w * 0.4 + (Math.random() - 0.5) * s, h * 0.6 + (Math.random() - 0.5) * s);
    ctx.scale(cam.zoom, -cam.zoom);
    ctx.translate(-cam.x, -cam.y);
    const left = cam.x - (w * 0.4) / cam.zoom, right = cam.x + (w * 0.6) / cam.zoom;

    drawLoopHalf(ctx, sim, "left");
    for (const l of sim.track.lines) drawGround(ctx, world, th, l, left, right);
    drawFinish(ctx, sim);
    drawProps(ctx, sim, t, left, right);
    for (const c of sim.coins) {
        if (c.taken || c.x < left - 1 || c.x > right + 1) continue;
        const squash = Math.max(0.25, Math.abs(Math.cos(t * 4 + c.x)));
        ctx.beginPath();
        ctx.ellipse(c.x, c.y + Math.sin(t * 3 + c.x) * 0.08, 0.3 * squash, 0.3, 0, 0, 7);
        ink(ctx, "#facc15", 0.07);
    }
    drawCar(ctx, sim);
    drawLoopHalf(ctx, sim, "right");
    particles.draw(ctx);
    ctx.restore();
}
