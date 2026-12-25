// A tiny "turtle" for drawing levels: every call carries on from where the
// last one stopped. Units are metres, y up.

export type Surface = "dirt" | "ice";
export type BoxKind = "crate" | "junk" | "tnt";

export interface Line { pts: [number, number][]; surface: Surface; cliffStart: boolean; cliffEnd: boolean }

export type Prop =
    | { t: "bridge"; x0: number; y0: number; x1: number; y1: number; n: number }
    | { t: "seesaw"; x: number; y: number; len: number }
    | { t: "box"; x: number; y: number; w: number; h: number; kind: BoxKind }
    | { t: "ball"; x: number; y: number; r: number; kind: "log" | "boulder"; trigger?: number }
    /** Waits at x,y until the car is on it, then travels by dx,dy in `time` seconds. */
    | { t: "platform"; x: number; y: number; w: number; dx: number; dy: number; time: number }
    | { t: "pendulum"; x: number; y: number; len: number; r: number; start: number }
    | { t: "spinner"; x: number; y: number; r: number; arms: number; speed: number }
    | { t: "crumble"; x: number; y: number; w: number }
    | { t: "pad"; x: number; y: number; len: number; power: number }
    | { t: "spring"; x: number; y: number; w: number; power: number }
    | { t: "loop"; x: number; y: number; r: number }
    /** Hinged at the far side, up in the air until you come near, then it swings down across the hole. */
    | { t: "drawbridge"; x0: number; y0: number; x1: number; y1: number; trigger: number }
    /** Fires the car off at (vx, vy) m/s when it rolls on. */
    | { t: "cannon"; x: number; y: number; w: number; vx: number; vy: number }
    /** Magnet crane: stop at x0 and it lifts you, carries you to x1 and puts you down. */
    | { t: "crane"; x0: number; y0: number; x1: number; y1: number; h: number }
    /** Big fan at the bottom of a pit, blowing straight up (h metres of wind). */
    | { t: "fan"; x: number; y: number; w: number; h: number; power: number };

/** How far behind the start line the road begins. */
export const TRACK_START = -14;

export class Track {
    x = TRACK_START;
    y = 0;
    lines: Line[] = [];
    props: Prop[] = [];
    coins: { x: number; y: number }[] = [];
    finishX = 0;
    private surface: Surface = "dirt";
    private cur: Line;

    constructor() {
        this.cur = this.open(false);
        this.flat(22);
    }

    private open(cliff: boolean): Line {
        const line: Line = { pts: [[this.x, this.y]], surface: this.surface, cliffStart: cliff, cliffEnd: false };
        this.lines.push(line);
        return line;
    }

    private to(x: number, y: number): void {
        this.x = x;
        this.y = y;
        this.cur.pts.push([x, y]);
    }

    private shape(dx: number, dy: number, f: (t: number) => number): this {
        const x0 = this.x, y0 = this.y, n = Math.max(4, Math.ceil(dx / 0.5));
        for (let i = 1; i <= n; i++) this.to(x0 + (dx * i) / n, y0 + dy * f(i / n));
        return this;
    }

    flat(dx: number): this { this.to(this.x + dx, this.y); return this; }
    line(dx: number, dy: number): this { this.to(this.x + dx, this.y + dy); return this; }
    /** Smooth S-shaped rise or drop. */
    curve(dx: number, dy: number): this { return this.shape(dx, dy, (t) => (1 - Math.cos(t * Math.PI)) / 2); }
    /** Ski-jump: starts level, gets steeper toward the lip. */
    kick(dx: number, dy: number): this { return this.shape(dx, dy, (t) => t * t); }
    /** Landing slope: starts steep, levels out. */
    land(dx: number, dy: number): this { return this.shape(dx, dy, (t) => 1 - (1 - t) * (1 - t)); }
    hills(n: number, len: number, amp: number): this { return this.shape(n * len, amp, (t) => (1 - Math.cos(t * n * Math.PI * 2)) / 2); }
    bumps(n: number, every: number, h: number): this {
        for (let i = 0; i < n; i++) this.flat(every - 1.8).shape(1.8, h, (t) => Math.sin(t * Math.PI));
        return this;
    }
    steps(n: number, run: number, rise: number): this {
        for (let i = 0; i < n; i++) this.flat(run - 0.35).line(0.35, rise);
        return this;
    }
    on(surface: Surface): this {
        this.surface = surface;
        this.cur = this.open(false);
        return this;
    }
    /** A hole in the ground, `dx` wide, with the far side `dy` higher. */
    gap(dx: number, dy = 0): this {
        this.cur.cliffEnd = true;
        this.x += dx;
        this.y += dy;
        this.cur = this.open(true);
        return this;
    }
    /** A hole with something in it: `fill` gets the hole's left edge. */
    over(dx: number, dy: number, fill: (x: number, y: number) => void): this {
        fill(this.x, this.y);
        return this.gap(dx, dy);
    }

    add(p: Prop): this { this.props.push(p); return this; }
    bridge(dx: number, dy = 0): this {
        return this.over(dx, dy, (x, y) => this.add({ t: "bridge", x0: x, y0: y, x1: x + dx, y1: y + dy, n: Math.round(dx / 0.95) }));
    }
    seesaw(len: number, dy = 0): this {
        return this.over(len + 1, dy, (x, y) => this.add({ t: "seesaw", x: x + (len + 1) / 2, y: y - 0.1, len }));
    }
    crumble(n: number, w = 1.6): this {
        return this.over(n * w, 0, (x, y) => { for (let i = 0; i < n; i++) this.add({ t: "crumble", x: x + (i + 0.5) * w, y, w }); });
    }
    boxes(cols: number, rows: number, kind: BoxKind = "crate", w = 0.8, h = 0.8, at = 2): this {
        for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) this.add({ t: "box", x: this.x + at + c * (w + 0.03), y: this.y + h / 2 + r * h, w, h, kind });
        return this;
    }
    /** A lift or ferry across a hole: `w` wide, carrying you to the far side. */
    lift(dx: number, dy: number, w: number, time = 2.6): this {
        return this.over(dx, dy, (x, y) => this.add({ t: "platform", x: x + w / 2 + 0.15, y, w, dx: dx - w - 0.3, dy, time }));
    }
    boost(len = 3, power = 34): this {
        this.add({ t: "pad", x: this.x, y: this.y, len, power });
        return this.flat(len);
    }
    spring(power: number, w = 2.4): this {
        this.add({ t: "spring", x: this.x + w / 2, y: this.y, w, power });
        return this.flat(w);
    }
    drawbridge(dx: number, dy = 0, warn = 16): this {
        return this.over(dx, dy, (x, y) => this.add({ t: "drawbridge", x0: x, y0: y, x1: x + dx, y1: y + dy, trigger: x - warn }));
    }
    cannon(vx: number, vy: number, w = 3): this {
        this.add({ t: "cannon", x: this.x + w / 2, y: this.y, w, vx, vy });
        return this.flat(w);
    }
    /** A hole the magnet crane carries you over. Stop on the X before it. */
    crane(dx: number, dy = 0, h = 6.5): this {
        return this.over(dx, dy, (x, y) => this.add({ t: "crane", x0: x - 4.4, y0: y, x1: x + dx + 2.8, y1: y + dy, h: h + Math.max(0, dy) }));
    }
    /** A pit full of fans: drive off the edge and float across on the wind. */
    fans(dx: number, dy = 0, n = 2): this {
        return this.over(dx, dy, (x, y) => {
            for (let i = 0; i < n; i++) this.add({ t: "fan", x: x + ((i + 0.5) * dx) / n, y: y - 4.5 + dy * ((i + 0.5) / n), w: dx / n, h: 11, power: 3 });
        });
    }
    loop(r: number): this {
        this.flat(r * 0.6);
        this.add({ t: "loop", x: this.x, y: this.y, r });
        return this.flat(r + 3);
    }
    /** Coins over a gap: an arc from here, `dx` long and `h` high. */
    arc(dx: number, h: number, n = 3, dy = 0): this {
        for (let i = 0; i < n; i++) {
            const t = (i + 1) / (n + 1);
            this.coins.push({ x: this.x + dx * t, y: this.y + dy * t + 1 + Math.sin(t * Math.PI) * h });
        }
        return this;
    }
    finish(): this {
        this.flat(6);
        this.finishX = this.x;
        this.flat(40);
        return this;
    }

    groundAt(x: number): number | null {
        for (const { pts } of this.lines) {
            if (x < pts[0][0] || x > pts[pts.length - 1][0]) continue;
            for (let i = 1; i < pts.length; i++) {
                const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
                if (x <= x1) return y0 + ((x - x0) / Math.max(1e-6, x1 - x0)) * (y1 - y0);
            }
        }
        return null;
    }

    /** Everyday coins along the road, wherever there is open ground. */
    sprinkle(every = 6): this {
        const busy = (x: number): boolean => this.props.some((p) => p.t !== "bridge" && p.t !== "pendulum" && p.t !== "spinner" && p.t !== "drawbridge" && (p.t === "crane" ? Math.abs(p.x0 - x) < 2.2 || Math.abs(p.x1 - x) < 2.2 : Math.abs(p.x - x) < 2.2));
        for (let x = 12; x < this.finishX - 3; x += every) {
            const g = this.groundAt(x);
            // Not just past a gap either: you'd always fly over it.
            const landing = this.lines.some((l) => l.cliffStart && x >= l.pts[0][0] && x < l.pts[0][0] + 3);
            if (g === null || landing || busy(x) || this.coins.some((c) => Math.abs(c.x - x) < 2)) continue;
            this.coins.push({ x, y: g + 0.95 });
        }
        return this;
    }
}
