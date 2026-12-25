// Floppy stick archers for Arrow Brawl. Standing fighters follow a pose with
// springy wobble (hits shove the joints, which spring back); knocked-down or
// dead fighters are Verlet ragdolls that tumble, bounce off stone and lie
// in a heap. A knocked-down fighter can get back up: the ragdoll's joints
// become the wobble offsets, so they spring back into the standing pose.

export const W = 960;
export const H = 540;
export const GRAV = 0.25;

export const HEAD = 0, CHEST = 1, PELVIS = 2, BOW = 3, STRING = 4, LFOOT = 5, RFOOT = 6;
export const STICKS: [number, number][] = [[HEAD, CHEST], [CHEST, PELVIS], [CHEST, BOW], [CHEST, STRING], [PELVIS, LFOOT], [PELVIS, RFOOT]];
const REST: Record<string, number> = { "0-1": 16, "1-2": 20, "1-3": 22, "1-4": 16, "2-5": 25, "2-6": 25 };
export const HEAD_R = 9;
export const BONE_R = 6;

export interface Pt { x: number; y: number; px: number; py: number }
/** A floating island: solid from top to top + h, nothing underneath. */
export interface Platform { x: number; w: number; top: number; h: number }

export interface Fighter {
    footX: number;
    footY: number;
    vy: number;
    /** Sideways slide from being shoved while standing. */
    kvx: number;
    grounded: boolean;
    homeX: number;
    facing: 1 | -1;
    scale: number;
    pts: Pt[];
    wobble: { x: number; y: number; vx: number; vy: number }[];
    hp: number;
    maxHp: number;
    alive: boolean;
    aim: number;
    draw: number;
    color: string;
    light: string;
    /** Frames left lying down while alive (Infinity: until you get up yourself). */
    down: number;
    walk: number;
    walking: boolean;
    helmet: number;
    plate: boolean;
    armed: boolean;
    burn: number;
    poison: number;
    frozen: number;
    stun: number;
    float: number;
    boss: boolean;
    timer: number;
    fade: number;
}

const rest = (a: number, b: number, s: number): number => (REST[`${Math.min(a, b)}-${Math.max(a, b)}`] ?? 20) * s;

export function poseTargets(f: Fighter): { x: number; y: number }[] {
    const s = f.scale, dir = f.facing;
    const cx = f.footX, cy = f.footY;
    const chest = { x: cx, y: cy - 44 * s };
    const ax = Math.cos(f.aim), ay = Math.sin(f.aim);
    const step = f.walking ? Math.sin(f.walk) * 8 * s : 0;
    const arm = f.armed ? 22 : 14;
    return [
        { x: cx - dir * s, y: cy - 60 * s },
        chest,
        { x: cx, y: cy - 24 * s },
        { x: chest.x + ax * arm * s, y: chest.y + ay * arm * s },
        { x: chest.x - ax * (4 + f.draw * 12) * s, y: chest.y - ay * (4 + f.draw * 12) * s + (f.armed ? 0 : 10 * s) },
        { x: cx - 7 * s + step, y: cy - Math.max(0, -Math.cos(f.walk)) * (f.walking ? 5 : 0) },
        { x: cx + 7 * s - step, y: cy - Math.max(0, Math.cos(f.walk)) * (f.walking ? 5 : 0) },
    ];
}

export function makeFighter(x: number, y: number, facing: 1 | -1, color: string, light: string, hp: number, scale = 1): Fighter {
    const f: Fighter = {
        footX: x, footY: y, vy: 0, kvx: 0, grounded: true, homeX: x, facing, scale, pts: [], wobble: [], hp, maxHp: hp, alive: true,
        aim: facing > 0 ? -0.3 : Math.PI + 0.3, draw: 0, color, light, down: 0, walk: 0, walking: false,
        helmet: 0, plate: false, armed: true, burn: 0, poison: 0, frozen: 0, stun: 0, float: 0, boss: scale > 1.2, timer: 120, fade: 0,
    };
    f.pts = poseTargets(f).map((p) => ({ x: p.x, y: p.y, px: p.x, py: p.y }));
    f.wobble = f.pts.map(() => ({ x: 0, y: 0, vx: 0, vy: 0 }));
    return f;
}

/** Keeps a point out of the islands. Below them is only the void. */
function collide(p: Pt, r: number, plats: Platform[]): void {
    for (const c of plats) {
        if (p.x < c.x - r || p.x > c.x + c.w + r || p.y < c.top - r || p.y > c.top + c.h + r) continue;
        const up = p.y + r - c.top, down = c.top + c.h + r - p.y, left = p.x + r - c.x, right = c.x + c.w + r - p.x;
        const m = Math.min(up, down, left, right);
        if (m === up) { p.y = c.top - r; p.px = p.x - (p.x - p.px) * 0.55; }
        else if (m === down) { p.y = c.top + c.h + r; p.py = p.y; }
        else if (m === left) { p.x = c.x - r; p.px = p.x + (p.x - p.px) * 0.4; }
        else { p.x = c.x + c.w + r; p.px = p.x + (p.x - p.px) * 0.4; }
    }
}

/** Bounces a small round thing (apple, dropped bow or helmet) off every side of the islands. */
export function bounceOff(o: { x: number; y: number; vx: number; vy: number }, r: number, plats: Platform[], keep = 0.45): boolean {
    let hit = false;
    for (const c of plats) {
        if (o.x < c.x - r || o.x > c.x + c.w + r || o.y < c.top - r || o.y > c.top + c.h + r) continue;
        const up = o.y + r - c.top, down = c.top + c.h + r - o.y, left = o.x + r - c.x, right = c.x + c.w + r - o.x;
        const m = Math.min(up, down, left, right);
        if (m === up) { o.y = c.top - r; if (o.vy > 0) o.vy = -o.vy * keep; o.vx *= 0.85; }
        else if (m === down) { o.y = c.top + c.h + r; if (o.vy < 0) o.vy = -o.vy * keep; }
        else if (m === left) { o.x = c.x - r; if (o.vx > 0) o.vx = -o.vx * keep; }
        else { o.x = c.x + c.w + r; if (o.vx < 0) o.vx = -o.vx * keep; }
        hit = true;
    }
    return hit;
}

/** Bounces a small round thing off a fighter's head and body. */
export function bounceOffFighter(o: { x: number; y: number; vx: number; vy: number }, r: number, f: Fighter, keep = 0.5): boolean {
    const s = f.scale, h = f.pts[HEAD], a = f.pts[CHEST], b = f.pts[PELVIS];
    const qx = b.x - a.x, qy = b.y - a.y, l2 = qx * qx + qy * qy || 1;
    const t = Math.max(0, Math.min(1, ((o.x - a.x) * qx + (o.y - a.y) * qy) / l2));
    for (const [cx, cy, rr] of [[h.x, h.y, HEAD_R * s], [a.x + qx * t, a.y + qy * t, BONE_R * s]]) {
        const dx = o.x - cx, dy = o.y - cy, d = Math.hypot(dx, dy), min = rr + r;
        if (d >= min || d === 0) continue;
        const nx = dx / d, ny = dy / d, along = o.vx * nx + o.vy * ny;
        o.x = cx + nx * min;
        o.y = cy + ny * min;
        if (along < 0) { o.vx -= (1 + keep) * along * nx; o.vy -= (1 + keep) * along * ny; }
        return true;
    }
    return false;
}

/** A standing fighter's body is solid too: islands stop it from the side and from below. */
function bodyVsIslands(f: Fighter, plats: Platform[]): void {
    const s = f.scale, half = 8 * s, tall = 62 * s;
    for (const c of plats) {
        const top = f.footY - tall, bottom = f.footY - 1;
        if (bottom <= c.top || top >= c.top + c.h || f.footX + half <= c.x || f.footX - half >= c.x + c.w) continue;
        const pushDown = c.top + c.h - top, pushLeft = f.footX + half - c.x, pushRight = c.x + c.w - (f.footX - half);
        if (pushDown < Math.min(pushLeft, pushRight) && f.vy <= 0) {
            // Bonk: head into the underside.
            f.footY = c.top + c.h + tall;
            f.vy = Math.max(0, f.vy);
        } else if (pushLeft < pushRight) { f.footX = c.x - half; f.kvx = Math.min(0, f.kvx); }
        else { f.footX = c.x + c.w + half; f.kvx = Math.max(0, f.kvx); }
    }
}

/** Keeps fighters out of each other: standing ones shuffle apart, fallen ones pile up. */
export function separateFighters(list: Fighter[]): void {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j], ra = isRagdoll(a), rb = isRagdoll(b);
        if (!ra && !rb) {
            const dx = b.footX - a.footX, min = 8 * a.scale + 8 * b.scale;
            const overlapY = Math.min(a.footY, b.footY) - Math.max(a.footY - 62 * a.scale, b.footY - 62 * b.scale);
            if (overlapY <= 0 || Math.abs(dx) >= min) continue;
            const push = ((min - Math.abs(dx)) / 2) * (dx >= 0 ? 1 : -1);
            a.footX -= push;
            b.footX += push;
            continue;
        }
        if (ra) pushOut(a, b);
        if (rb) pushOut(b, a);
    }
}

/** Moves a ragdoll's joints out of another fighter's head and body. */
function pushOut(rag: Fighter, other: Fighter): void {
    if (Math.abs(rag.pts[PELVIS].x - other.pts[CHEST].x) > 120) return;
    rag.pts.forEach((p, i) => {
        const o = { x: p.x, y: p.y, vx: 0, vy: 0 };
        if (bounceOffFighter(o, (i === HEAD ? HEAD_R : 3) * rag.scale, other)) {
            p.px += o.x - p.x;
            p.py += o.y - p.y;
            p.x = o.x;
            p.y = o.y;
        }
    });
}

/** The island a standing fighter's feet land on this frame, if any. */
export function landing(x: number, fromY: number, toY: number, plats: Platform[]): Platform | null {
    for (const c of plats) if (x >= c.x - 3 && x <= c.x + c.w + 3 && fromY <= c.top + 1 && toY >= c.top) return c;
    return null;
}

/** Fell into the void below the islands. */
export function fellOff(f: Fighter): boolean {
    return isRagdoll(f) ? f.pts[PELVIS].y > H + 80 : f.footY > H + 80;
}

export function isRagdoll(f: Fighter): boolean {
    return !f.alive || f.down > 0;
}

export function stepFighter(f: Fighter, plats: Platform[]): void {
    if (!isRagdoll(f)) {
        if (f.float > 0) {
            f.footY -= 1.1;
            f.vy = 0;
        } else {
            const from = f.footY;
            f.vy += GRAV * 1.6;
            f.footY += f.vy;
            f.footX += f.kvx;
            const on = f.vy >= 0 ? landing(f.footX, from, f.footY, plats) : null;
            f.grounded = !!on;
            if (on) { f.footY = on.top; f.vy = 0; f.kvx *= 0.8; if (Math.abs(f.kvx) < 0.05) f.kvx = 0; }
        }
        bodyVsIslands(f, plats);
        if (f.walking) f.walk += 0.18;
        const t = poseTargets(f);
        f.pts.forEach((p, i) => {
            const w = f.wobble[i];
            w.vx = (w.vx - w.x * 0.18) * 0.82;
            w.vy = (w.vy - w.y * 0.18) * 0.82;
            w.x += w.vx;
            w.y += w.vy;
            p.px = p.x;
            p.py = p.y;
            p.x = t[i].x + w.x;
            p.y = t[i].y + w.y;
        });
        return;
    }
    if (f.alive && f.down !== Infinity) f.down--;
    for (const p of f.pts) {
        const vx = (p.x - p.px) * 0.99, vy = (p.y - p.py) * 0.99;
        p.px = p.x;
        p.py = p.y;
        p.x += vx;
        p.y += vy + GRAV;
    }
    for (let it = 0; it < 6; it++) {
        for (const [a, b] of STICKS) {
            const pa = f.pts[a], pb = f.pts[b];
            const dx = pb.x - pa.x, dy = pb.y - pa.y;
            const d = Math.hypot(dx, dy) || 0.01;
            const diff = (d - rest(a, b, f.scale)) / d / 2;
            pa.x += dx * diff; pa.y += dy * diff;
            pb.x -= dx * diff; pb.y -= dy * diff;
        }
        const h = f.pts[HEAD], pl = f.pts[PELVIS], min = 30 * f.scale;
        const hd = Math.hypot(h.x - pl.x, h.y - pl.y);
        if (hd < min) {
            const k = (min - hd) / (hd || 1) / 2;
            h.x += (h.x - pl.x) * k; h.y += (h.y - pl.y) * k;
            pl.x -= (h.x - pl.x) * k; pl.y -= (h.y - pl.y) * k;
        }
        f.pts.forEach((p, i) => collide(p, (i === HEAD ? HEAD_R : 3) * f.scale, plats));
    }
    if (f.alive && f.down <= 0 && !getUp(f, plats)) f.down = 20;
}

/** Knocks a fighter over into a ragdoll, carrying a shove. */
export function knockDown(f: Fighter, push: { vx: number; vy: number }, frames: number): void {
    const wasUp = !isRagdoll(f);
    f.down = Math.max(f.down, frames);
    f.walking = false;
    f.float = 0;
    if (wasUp) f.pts.forEach((p, i) => {
        const w = f.wobble[i];
        p.px = p.x - w.vx * 0.5 - push.vx * (i === HEAD ? 0.6 : 0.4);
        p.py = p.y - w.vy * 0.5 - push.vy * 0.3 + 1;
    });
    else for (const p of f.pts) { p.px -= push.vx * 0.3; p.py -= push.vy * 0.3; }
}

export function kill(f: Fighter, push: { vx: number; vy: number }): void {
    knockDown(f, push, 1);
    f.alive = false;
    f.float = 0;
}

/** Stands a knocked-down fighter back up where its hips are, if they're lying on an island. */
export function getUp(f: Fighter, plats: Platform[]): boolean {
    const pel = f.pts[PELVIS];
    const under = plats.find((c) => pel.x > c.x - 4 && pel.x < c.x + c.w + 4 && pel.y > c.top - 60 * f.scale && pel.y < c.top + 6);
    if (!under) return false;
    f.down = 0;
    f.footX = Math.max(under.x + 4, Math.min(under.x + under.w - 4, pel.x));
    f.footY = under.top;
    f.vy = 0;
    f.kvx = 0;
    f.grounded = true;
    const t = poseTargets(f);
    f.pts.forEach((p, i) => {
        const w = f.wobble[i];
        w.x = Math.max(-70, Math.min(70, p.x - t[i].x));
        w.y = Math.max(-70, Math.min(70, p.y - t[i].y));
        w.vx = 0;
        w.vy = 0;
    });
    return true;
}

/** Shoves a joint of a fighter, standing or not. */
export function shove(f: Fighter, i: number, vx: number, vy: number): void {
    if (isRagdoll(f)) { f.pts[i].px -= vx * 0.5; f.pts[i].py -= vy * 0.5; }
    else { f.wobble[i].vx += vx; f.wobble[i].vy += vy; }
}

/** Where an arrow moving from (x0,y0) to (x1,y1) this frame hits a fighter, if it does. */
export function arrowHit(f: Fighter, x0: number, y0: number, x1: number, y1: number): { part: number; a: number; b: number; t: number; x: number; y: number } | null {
    const s = f.scale;
    // Quick reject.
    const c = f.pts[CHEST];
    if (Math.abs(x1 - c.x) > 90 * s && Math.abs(x0 - c.x) > 90 * s) return null;
    let best: { part: number; a: number; b: number; t: number; x: number; y: number } | null = null;
    let bestD = Infinity;
    for (let i = 0; i <= 8; i++) {
        const u = i / 8, px = x0 + (x1 - x0) * u, py = y0 + (y1 - y0) * u;
        const h = f.pts[HEAD];
        const dh = Math.hypot(px - h.x, py - h.y);
        if (dh <= HEAD_R * s && dh < bestD) { bestD = dh; best = { part: HEAD, a: HEAD, b: HEAD, t: 0, x: px, y: py }; }
        for (const [ia, ib] of STICKS) {
            if (ia === HEAD) continue;
            const pa = f.pts[ia], pb = f.pts[ib];
            const qx = pb.x - pa.x, qy = pb.y - pa.y, l2 = qx * qx + qy * qy || 1;
            const t = Math.max(0, Math.min(1, ((px - pa.x) * qx + (py - pa.y) * qy) / l2));
            const d = Math.hypot(px - (pa.x + qx * t), py - (pa.y + qy * t));
            if (d <= BONE_R * s && d < bestD) { bestD = d; best = { part: ib === PELVIS ? CHEST : ib, a: ia, b: ib, t, x: px, y: py }; }
        }
        if (best) return best;
    }
    return best;
}
