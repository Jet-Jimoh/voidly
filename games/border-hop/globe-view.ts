// The spinnable globe for Border Hop: draws the countries in the colours the
// game asks for, the route so far, and name labels. Drag to spin, pinch or
// scroll to zoom.

import { setupResponsiveCanvas, CANVAS_FONT_FAMILY } from "../../shared/canvas-theme";
import { LANDS, type Land, type Vec } from "../globe-glow/globe-data";

export interface LandStyle { fill: string; bold?: boolean }
export interface Label { land: Land; text: string; color: string; /** Point at it from the edge when it's out of sight. */ arrow?: boolean }

export interface GlobeOptions {
    style: (land: Land) => LandStyle | null;
    route: () => Land[];
    labels: () => Label[];
    onTap: (land: Land | null) => void;
}

const MAX_ZOOM = 9;
const PLAIN = "#4b5563";

export class GlobeView {
    private yaw = -0.2;
    private pitch = 0.4;
    private zoom = 1;
    private goal: { yaw: number; pitch: number; zoom: number } | null = null;
    private idle = true;
    private dirty = true;
    private raf = 0;
    private last = performance.now();
    private paths = new Map<Land, Path2D>();
    private pointers = new Map<number, { x: number; y: number }>();
    private moved = 0;
    private pinch = { dist: 1, zoom: 1 };
    private view: ReturnType<typeof setupResponsiveCanvas>;

    constructor(private canvas: HTMLCanvasElement, private opts: GlobeOptions) {
        this.view = setupResponsiveCanvas(canvas, 600, 600, () => this.redraw());
        canvas.addEventListener("pointerdown", this.down);
        canvas.addEventListener("pointermove", this.move);
        canvas.addEventListener("pointerup", this.up);
        canvas.addEventListener("pointercancel", this.up);
        canvas.addEventListener("wheel", this.wheel, { passive: false });
        this.raf = requestAnimationFrame(this.frame);
    }

    redraw(): void {
        this.dirty = true;
    }

    destroy(): void {
        cancelAnimationFrame(this.raf);
        this.view.destroy();
    }

    /** Turn towards a country, zoomed so the ones in `around` fit (`most`: leave out the few furthest, so one giant doesn't shrink the rest). */
    aim(land: Land, around: Land[], most = false): void {
        const [x, y, z] = land.centre;
        let yaw = Math.atan2(x, z);
        while (yaw - this.yaw > Math.PI) yaw -= Math.PI * 2;
        while (yaw - this.yaw < -Math.PI) yaw += Math.PI * 2;
        const away = around.map((l) => Math.acos(Math.min(1, x * l.centre[0] + y * l.centre[1] + z * l.centre[2]))).sort((a, b) => a - b);
        const far = Math.max(0.1, away[most ? Math.floor((away.length - 1) * 0.7) : away.length - 1] ?? 0);
        this.goal = {
            yaw,
            pitch: Math.max(-1.2, Math.min(1.2, Math.asin(y))),
            zoom: Math.max(1, Math.min(6, 0.72 / Math.sin(Math.min(far, Math.PI / 2)))),
        };
        this.idle = false;
    }

    private rotate(v: Vec): Vec {
        const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
        const z1 = v[0] * sy + v[2] * cy;
        return [v[0] * cy - v[2] * sy, v[1] * cp - z1 * sp, v[1] * sp + z1 * cp];
    }

    private layout(): { cx: number; cy: number; r: number } {
        const w = this.canvas.width, h = this.canvas.height;
        return { cx: w / 2, cy: h / 2, r: Math.min(w, h) * 0.45 * this.zoom };
    }

    /** Outline of a country; points on the far side are pulled to the rim. */
    private landPath(land: Land, cx: number, cy: number, r: number): Path2D | null {
        const path = new Path2D();
        let any = false;
        for (const ring of land.rings) {
            const pts = ring.map((v) => this.rotate(v));
            if (!pts.some((p) => p[2] > 0)) continue;
            any = true;
            pts.forEach(([x, y, z], i) => {
                const k = z > 0 ? r : r / (Math.hypot(x, y) || 1);
                if (i) path.lineTo(cx + x * k, cy - y * k);
                else path.moveTo(cx + x * k, cy - y * k);
            });
            path.closePath();
        }
        return any ? path : null;
    }

    private draw(): void {
        const ctx = this.view.ctx, w = this.canvas.width, h = this.canvas.height, px = window.devicePixelRatio || 1;
        const { cx, cy, r } = this.layout();
        const disc = (radius: number, fill: string | CanvasGradient): void => {
            ctx.fillStyle = fill;
            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
            ctx.fill();
        };
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const halo = ctx.createRadialGradient(cx, cy, r * 0.96, cx, cy, r * 1.1);
        halo.addColorStop(0, "rgba(94, 234, 212, 0.4)");
        halo.addColorStop(1, "rgba(94, 234, 212, 0)");
        disc(r * 1.1, halo);
        const sea = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
        sea.addColorStop(0, "#17607a");
        sea.addColorStop(1, "#0a2438");
        disc(r, sea);

        this.paths = new Map();
        const bold: [Path2D, string][] = [];
        ctx.lineJoin = "round";
        for (const land of LANDS) {
            const p = this.landPath(land, cx, cy, r);
            if (!p) continue;
            this.paths.set(land, p);
            const s = this.opts.style(land);
            if (s?.bold) { bold.push([p, s.fill]); continue; }
            ctx.fillStyle = s?.fill ?? PLAIN;
            ctx.fill(p, "evenodd");
            ctx.strokeStyle = "rgba(10, 20, 35, 0.75)";
            ctx.lineWidth = px;
            ctx.stroke(p);
        }
        // Highlighted countries last, so their white edges aren't covered.
        for (const [p, fill] of bold) {
            ctx.fillStyle = fill;
            ctx.fill(p, "evenodd");
            ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
            ctx.lineWidth = 1.6 * px;
            ctx.stroke(p);
        }

        this.drawRoute(cx, cy, r, px);
        for (const l of this.opts.labels()) this.drawLabel(l, cx, cy, r, px, w, h);
    }

    private drawRoute(cx: number, cy: number, r: number, px: number): void {
        const ctx = this.view.ctx, route = this.opts.route();
        ctx.lineCap = "round";
        ctx.beginPath();
        for (let i = 1; i < route.length; i++) {
            const a = route[i - 1].centre, b = route[i].centre;
            let pen = false;
            for (let k = 0; k <= 12; k++) {
                const t = k / 12;
                const m: Vec = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
                const len = Math.hypot(...m) || 1;
                const [x, y, z] = this.rotate([m[0] / len, m[1] / len, m[2] / len]);
                if (z <= 0) { pen = false; continue; }
                if (pen) ctx.lineTo(cx + x * r, cy - y * r);
                else ctx.moveTo(cx + x * r, cy - y * r);
                pen = true;
            }
        }
        ctx.strokeStyle = "rgba(10, 20, 35, 0.8)";
        ctx.lineWidth = 6 * px;
        ctx.stroke();
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 2.6 * px;
        ctx.stroke();
        for (const land of route) {
            const [x, y, z] = this.rotate(land.centre);
            if (z <= 0) continue;
            ctx.beginPath();
            ctx.arc(cx + x * r, cy - y * r, 4 * px, 0, Math.PI * 2);
            ctx.fillStyle = "#fff";
            ctx.fill();
        }
    }

    private drawLabel(l: Label, cx: number, cy: number, r: number, px: number, w: number, h: number): void {
        const ctx = this.view.ctx;
        const [x, y, z] = this.rotate(l.land.centre);
        let sx = cx + x * r, sy = cy - y * r;
        const edge = 16 * px;
        const seen = z > 0.05 && sx > edge && sx < w - edge && sy > edge && sy < h - edge;
        if (!seen) {
            if (!l.arrow) return;
            // Point the way from the edge of the picture.
            const len = Math.hypot(x, y) || 1, dx = x / len, dy = -y / len;
            const reach = Math.min((w / 2 - edge) / Math.max(0.001, Math.abs(dx)), (h / 2 - edge) / Math.max(0.001, Math.abs(dy)));
            sx = w / 2 + dx * reach;
            sy = h / 2 + dy * reach;
            ctx.save();
            ctx.translate(sx, sy);
            ctx.rotate(Math.atan2(dy, dx));
            ctx.beginPath();
            ctx.moveTo(12 * px, 0);
            ctx.lineTo(-7 * px, -9 * px);
            ctx.lineTo(-7 * px, 9 * px);
            ctx.closePath();
            ctx.fillStyle = l.color;
            ctx.fill();
            ctx.strokeStyle = "rgba(10, 20, 35, 0.85)";
            ctx.lineWidth = 2 * px;
            ctx.stroke();
            ctx.restore();
        }
        ctx.font = `700 ${Math.round(14 * px)}px ${CANVAS_FONT_FAMILY}`;
        const pad = 8 * px, bw = ctx.measureText(l.text).width + pad * 2, bh = 25 * px;
        const bx = Math.max(6 * px, Math.min(w - bw - 6 * px, sx - bw / 2));
        const above = sy - bh - 14 * px;
        const by = above < 6 * px ? sy + 16 * px : above;
        ctx.fillStyle = "rgba(10, 20, 35, 0.9)";
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 8 * px);
        ctx.fill();
        ctx.strokeStyle = l.color;
        ctx.lineWidth = 2 * px;
        ctx.stroke();
        ctx.fillStyle = "#f8fafc";
        ctx.textBaseline = "middle";
        ctx.fillText(l.text, bx + pad, by + bh / 2 + px);
    }

    private frame = (now: number): void => {
        const dt = Math.min(0.05, (now - this.last) / 1000);
        this.last = now;
        if (this.goal) {
            const k = 1 - Math.pow(0.002, dt), g = this.goal;
            this.yaw += (g.yaw - this.yaw) * k;
            this.pitch += (g.pitch - this.pitch) * k;
            this.zoom += (g.zoom - this.zoom) * k;
            if (Math.abs(g.yaw - this.yaw) < 0.002 && Math.abs(g.pitch - this.pitch) < 0.002 && Math.abs(g.zoom - this.zoom) < 0.01) this.goal = null;
            this.dirty = true;
        } else if (this.idle) {
            this.yaw -= dt * 0.15;
            this.dirty = true;
        }
        if (this.dirty && !document.hidden) {
            this.dirty = false;
            this.draw();
        }
        this.raf = requestAnimationFrame(this.frame);
    };

    private pinchDist(): number {
        const [a, b] = [...this.pointers.values()];
        return Math.hypot(a.x - b.x, a.y - b.y) || 1;
    }

    private down = (e: PointerEvent): void => {
        this.canvas.setPointerCapture(e.pointerId);
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.pointers.size === 1) this.moved = 0;
        this.idle = false;
        this.goal = null;
        if (this.pointers.size === 2) this.pinch = { dist: this.pinchDist(), zoom: this.zoom };
    };

    private move = (e: PointerEvent): void => {
        const p = this.pointers.get(e.pointerId);
        if (!p) return;
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        p.x = e.clientX;
        p.y = e.clientY;
        if (this.pointers.size === 2) {
            this.zoom = Math.max(1, Math.min(MAX_ZOOM, this.pinch.zoom * (this.pinchDist() / this.pinch.dist)));
            this.moved += 10;
        } else {
            const per = 1 / (this.canvas.getBoundingClientRect().height * 0.45 * this.zoom);
            this.yaw -= dx * per / Math.max(0.35, Math.cos(this.pitch));
            this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch + dy * per));
            this.moved += Math.abs(dx) + Math.abs(dy);
        }
        this.redraw();
    };

    private up = (e: PointerEvent): void => {
        if (!this.pointers.delete(e.pointerId) || this.pointers.size || this.moved >= 6 || e.type === "pointercancel") return;
        const box = this.canvas.getBoundingClientRect();
        const x = ((e.clientX - box.left) / box.width) * this.canvas.width, y = ((e.clientY - box.top) / box.height) * this.canvas.height;
        this.view.ctx.setTransform(1, 0, 0, 1, 0, 0);
        let hit: Land | null = null;
        for (const [land, path] of this.paths) if (this.view.ctx.isPointInPath(path, x, y, "evenodd")) { hit = land; break; }
        this.opts.onTap(hit);
        this.redraw();
    };

    private wheel = (e: WheelEvent): void => {
        e.preventDefault();
        this.zoom = Math.max(1, Math.min(MAX_ZOOM, this.zoom * Math.exp(-e.deltaY * 0.0015)));
        this.idle = false;
        this.goal = null;
        this.redraw();
    };
}
