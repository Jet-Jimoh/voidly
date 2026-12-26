// Draws a flight. The view slides between two distances: far out, to fly the
// plane, and close in with the wall cut away, to walk around the cabin.

import { cityOf, planeOf, type City } from "./data";
import { shadeColor, texture } from "../../shared/realism";
import { FAULTS, ITEMS, NEED_ICON, ROTATE, RUNWAY, SHELF, STRIP, binX, glide, shelfX, type Flight, type Goal, type Helper, type Passenger } from "./flight";
import { lessMotion } from "../../shared/motion";

export interface Camera { /** 0 far out, 1 in the cabin. */ z: number; /** Plane-to-screen, from the last frame. */ ox: number; oy: number; s: number }

const INK = "#1d2b45", FLOOR = 40, ROOF = -62, EMOJI = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
const SKY: Record<City["sky"], [string, string, string, string]> = {
    // top, horizon, far hills, ground
    day: ["#3fa9e8", "#cdeefb", "#8fc7a1", "#6cb36f"],
    sunset: ["#5b4b9a", "#ffb37a", "#a8637a", "#8a5a4f"],
    night: ["#0d1638", "#37508c", "#24345f", "#1a2747"],
    snow: ["#7fa8cc", "#eef6fb", "#c4d6e4", "#f2f7fa"],
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
/** Between two "#rrggbb" colours. */
function blend(a: string, b: string, t: number): string {
    if (t <= 0) return a;
    if (t >= 1) return b;
    const p = (h: string, i: number): number => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
    return "#" + [0, 1, 2].map((i) => Math.round(mix(p(a, i), p(b, i), t)).toString(16).padStart(2, "0")).join("");
}
const hash = (n: number): number => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

export function draw(c: CanvasRenderingContext2D, W: number, H: number, f: Flight, cam: Camera, dt: number, calm: boolean): void {
    const want = f.phase === "cruise" && !f.seated ? 1 : 0;
    cam.z += (want - cam.z) * Math.min(1, dt * 5);
    if (Math.abs(want - cam.z) < 0.002) cam.z = want;
    const z = cam.z * cam.z * (3 - 2 * cam.z), low = !f.crashed && (f.phase === "ready" || f.phase === "roll" || f.phase === "land" || f.phase === "stop" || f.phase === "over");
    const far = Math.min(W * 0.34, 380, H * 0.62) / f.len, near = Math.min((H * 0.5) / 170, W / 310);
    const s = far * (near / far) ** z;
    const ground = H * 0.86, up = (y: number): number => ground - 30 * far - (y / 100) * (ground - H * 0.16);
    const px = mix(W * 0.24, Math.max(W - (f.len + 10) * near, Math.min(-20 * near, W / 2 - f.x * near)) + (f.len / 2) * near, z);
    const py = mix(up(f.y), H * 0.52, z);
    const jolt = calm || lessMotion() ? 0 : f.shake * 5;
    const jx = Math.sin(f.t * 61) * jolt, jy = Math.cos(f.t * 47) * jolt;
    cam.s = s;
    cam.ox = px - (f.len / 2) * s + jx;
    cam.oy = py + jy;
    const perSec = mix((W * 0.7) / 8, 420, z), travel = f.phase === "land" ? f.done + 8 + (13 - f.dist) : f.phase === "stop" || f.phase === "over" ? f.done + 8 + 13 - f.dist + f.run : f.phase === "cruise" ? f.done + 8 : f.run;

    sky(c, W, H, f, travel, ground, perSec, z);
    if (low) runway(c, W, f, px, ground, perSec, far, up);
    // Storms and the rest sit ahead of the nose.
    for (const h of f.ahead) {
        const x = px + (f.len / 2) * s * 0.6 + h.x * perSec, y = py + (up(h.y) - up(f.y)) * mix(1, 3, z), r = (h.r / 100) * (ground - H * 0.16) * mix(1, 2.4, z);
        if (h.kind === "storm") storm(c, x, y, r, f.t + h.dodge * 9, f.up.radar > 0 || h.warned);
        else if (h.kind === "wind") wind(c, x, y, r, perSec, f.t);
        else if (h.kind === "birds") birds(c, x, y, r, f.t);
        else { c.save(); c.translate(x, y); c.scale(-far * 0.8, far * 0.8); c.translate(-240, 0); shell(c, 480, "#e2e8f0", "#64748b", 0, f.t); c.restore(); }
    }
    c.save();
    c.translate(cam.ox, cam.oy);
    c.scale(s, s);
    const tilt = f.phase === "roll" && f.y > 0 ? -0.16 : f.phase === "land" ? -f.vy * 0.007 - (f.dist < 1.5 && f.y < 8 ? 0.05 : 0) : -f.vy * 0.006;
    if (z < 1) { c.translate(f.len / 2, 0); c.rotate(tilt * (1 - z)); c.translate(-f.len / 2, 0); }
    const type = planeOf(f.plane);
    if (f.y < 34 && z < 0.5) wheels(c, f);
    shell(c, f.len, type.body, type.stripe, z, f.t);
    if (z > 0.02) { c.globalAlpha = Math.min(1, z * 1.6); inside(c, f, type.stripe); c.globalAlpha = 1; }
    wing(c, f, type.stripe, z);
    if (z > 0.3) warnings(c, f, true);
    c.restore();
    if (z > 0.6 && f.faults.some((x) => x.kind === "power")) { c.fillStyle = `rgba(8,12,32,${0.4 + Math.sin(f.t * 23) * 0.05})`; c.fillRect(0, 0, W, H); }
    if (f.crashed) smoke(c, cam.ox, cam.oy, f.len * s, s, f.t);
    if (z < 0.5) flying(c, W, H, f, px, far, up);
}

/** Smoke rising from a crashed plane. */
function smoke(c: CanvasRenderingContext2D, x: number, y: number, w: number, s: number, t: number): void {
    for (let i = 0; i < 10; i++) {
        const life = (t * 0.45 + hash(i)) % 1, r = (30 + life * 90) * s;
        c.fillStyle = `rgba(${60 + i * 6},${60 + i * 6},${66 + i * 6},${0.5 * (1 - life)})`;
        c.beginPath();
        c.arc(x + w * (0.35 + hash(i + 5) * 0.45) + Math.sin(t + i) * 20 * s, y - 20 * s - life * 420 * s, r, 0, 7);
        c.fill();
    }
}

// --- Outside -----------------------------------------------------------------

function paintSky(c: CanvasRenderingContext2D, W: number, H: number, kind: City["sky"]): void {
    const [top, bottom] = SKY[kind], g = c.createLinearGradient(0, 0, 0, H * 0.86);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    if (kind === "night") {
        c.fillStyle = "#fff";
        for (let i = 0; i < 70; i++) { c.globalAlpha = 0.3 + hash(i) * 0.6; c.fillRect(hash(i + 7) * W, hash(i + 90) * H * 0.6, 2, 2); }
        c.globalAlpha = 1;
    }
    const sx = W * 0.8, sy = H * (kind === "sunset" ? 0.52 : 0.2), sr = Math.min(W, H) * 0.055;
    const bloom = c.createRadialGradient(sx, sy, sr * 0.5, sx, sy, sr * (kind === "night" ? 4 : 9));
    bloom.addColorStop(0, kind === "night" ? "rgba(240,240,220,0.25)" : kind === "sunset" ? "rgba(255,200,130,0.55)" : "rgba(255,250,220,0.6)");
    bloom.addColorStop(1, "rgba(255,240,200,0)");
    c.fillStyle = bloom;
    c.fillRect(0, 0, W, H);
    c.fillStyle = kind === "night" ? "#f3f0dc" : kind === "sunset" ? "#ffe0a3" : "#fff6cf";
    c.beginPath();
    c.arc(sx, sy, sr, 0, 7);
    c.fill();
    if (kind === "night") { c.fillStyle = "rgba(180,175,150,0.35)"; c.beginPath(); c.arc(sx - sr * 0.3, sy - sr * 0.2, sr * 0.25, 0, 7); c.arc(sx + sr * 0.35, sy + sr * 0.3, sr * 0.18, 0, 7); c.fill(); }
    // Haze thickening toward the horizon
    const haze = c.createLinearGradient(0, H * 0.5, 0, H * 0.86);
    haze.addColorStop(0, "rgba(255,255,255,0)");
    haze.addColorStop(1, kind === "night" ? "rgba(60,80,130,0.35)" : kind === "sunset" ? "rgba(255,190,150,0.4)" : "rgba(255,255,255,0.4)");
    c.fillStyle = haze;
    c.fillRect(0, H * 0.5, W, H * 0.4);
}

function sky(c: CanvasRenderingContext2D, W: number, H: number, f: Flight, travel: number, ground: number, perSec: number, z: number): void {
    const a = cityOf(f.from), b = cityOf(f.offer.to), left = f.total - f.done;
    const enRoute = f.phase === "cruise" || f.crashed === 1;
    // How far the look has turned from the home city's to the destination's.
    const k = f.phase === "ready" || f.phase === "roll" ? 0 : enRoute ? clamp01((f.done / f.total - 0.3) / 0.4) : 1;
    paintSky(c, W, H, a.sky);
    if (k > 0 && a.sky !== b.sky) { c.save(); c.globalAlpha = k; paintSky(c, W, H, b.sky); c.restore(); }
    // Stormy skies darken in and out rather than switching.
    const gloom = f.offer.weather === 2 ? (f.phase === "cruise" ? clamp01(Math.min(f.done, left) / 5) : 0) : 0;
    if (gloom > 0) { c.fillStyle = `rgba(60,72,100,${0.28 * gloom})`; c.fillRect(0, 0, W, H); }
    const hills = blend(SKY[a.sky][2], SKY[b.sky][2], k), land = blend(SKY[a.sky][3], SKY[b.sky][3], k);
    const snowy = mix(a.sky === "snow" ? 1 : 0, b.sky === "snow" ? 1 : 0, k), drop = z * H * 0.5, base = ground + drop;
    // The home city sinks behind the horizon after takeoff; the next one rises into view near the end.
    const home = f.phase === "ready" || f.phase === "roll" ? 1 : enRoute ? clamp01(1 - f.done / 7) : 0;
    const away = f.crashed === 1 || f.phase === "ready" || f.phase === "roll" ? 0 : f.phase === "cruise" ? clamp01((11 - left) / 9) : 1;
    // Hills, then the ground, each sliding at its own speed.
    // Far range, pale with distance, then the nearer hills
    c.fillStyle = hills;
    c.globalAlpha = 0.45;
    c.beginPath();
    c.moveTo(0, H + 2);
    for (let x = 0; x <= W + 20; x += 20) { const u = (x + travel * perSec * 0.07) / 260 + 9; c.lineTo(x, base - 30 - (Math.sin(u) + Math.sin(u * 1.7 + 2) * 0.6 + 1.6) * H * 0.04); }
    c.lineTo(W, H + 2);
    c.fill();
    c.globalAlpha = 1;
    const hg = c.createLinearGradient(0, base - H * 0.12, 0, base);
    hg.addColorStop(0, hills); hg.addColorStop(1, shadeColor(hills, -18));
    c.fillStyle = hg;
    c.beginPath();
    c.moveTo(0, H + 2);
    for (let x = 0; x <= W + 20; x += 20) { const u = (x + travel * perSec * 0.16) / 170; c.lineTo(x, base - 14 - (Math.sin(u) + Math.sin(u * 2.3 + 1) * 0.5 + 1.5) * H * 0.028); }
    c.lineTo(W, H + 2);
    c.fill();
    c.save(); c.clip(); c.globalAlpha = 0.3; c.globalCompositeOperation = "multiply";
    c.fillStyle = texture(c, "grass", { scale: 1.2, dx: -travel * perSec * 0.16 });
    c.fillRect(0, base - H * 0.15, W, H * 0.15);
    c.restore();
    if (home > 0) skyline(c, W, base, H, travel * perSec * 0.3, a, home);
    if (away > 0) skyline(c, W, base, H, travel * perSec * 0.3, b, away);
    c.fillStyle = land;
    c.fillRect(0, base - 6, W, H);
    c.save();
    c.globalCompositeOperation = "multiply";
    for (const [kind, amount] of [["grass", 1 - snowy], ["snow", snowy]] as const) {
        if (amount <= 0.01) continue;
        c.globalAlpha = 0.55 * amount;
        c.fillStyle = texture(c, kind, { scale: 0.9, dx: -travel * perSec });
        c.fillRect(0, base - 6, W, H);
    }
    c.restore();
    const gshade = c.createLinearGradient(0, base - 6, 0, H);
    gshade.addColorStop(0, "rgba(255,255,255,0.12)"); gshade.addColorStop(1, "rgba(0,0,0,0.2)");
    c.fillStyle = gshade;
    c.fillRect(0, base - 6, W, H);
    c.fillStyle = "rgba(255,255,255,0.13)";
    for (let i = 0; i < 9; i++) { const w = 90 + hash(i) * 120, x = ((hash(i + 3) * 1600 - travel * perSec) % (W + 260) + W + 260) % (W + 260) - 220; c.fillRect(x, base + 12 + hash(i + 40) * 40, w, 5); }
    for (let i = 0; i < 9; i++) {
        const depth = 0.35 + hash(i + 11) * 0.6, r = (20 + hash(i) * 26) * depth * mix(1, 2.2, z);
        cloud(c, ((hash(i + 60) * 2000 - travel * perSec * depth * 0.7) % (W + 300) + W + 300) % (W + 300) - 150, H * (0.1 + hash(i + 20) * 0.55), r, 0.35 + depth * 0.3);
    }
}
function cloud(c: CanvasRenderingContext2D, x: number, y: number, r: number, alpha: number, color = "#ffffff"): void {
    c.save();
    c.globalAlpha *= alpha;
    // Puffy cumulus: shaded flat base, sunlit tops
    const g = c.createLinearGradient(0, y - r * 1.2, 0, y + r * 0.55);
    g.addColorStop(0, color);
    g.addColorStop(0.6, color);
    g.addColorStop(1, shadeColor(color, -22));
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(x - r, y, r * 0.8, r * 0.55, 0, 0, 7);
    c.ellipse(x, y - r * 0.35, r, r * 0.8, 0, 0, 7);
    c.ellipse(x + r * 1.1, y, r * 0.9, r * 0.5, 0, 0, 7);
    c.ellipse(x - r * 0.45, y - r * 0.55, r * 0.6, r * 0.5, 0, 0, 7);
    c.ellipse(x + r * 0.55, y - r * 0.6, r * 0.55, r * 0.45, 0, 0, 7);
    c.ellipse(x + r * 0.2, y + r * 0.2, r * 1.3, r * 0.35, 0, 0, 7);
    c.fill();
    c.fillStyle = "rgba(255,255,255,0.35)";
    c.beginPath();
    c.ellipse(x - r * 0.2, y - r * 0.75, r * 0.5, r * 0.25, 0, 0, 7);
    c.fill();
    c.restore();
}
function skyline(c: CanvasRenderingContext2D, W: number, base: number, H: number, shift: number, city: City, amount: number): void {
    const seed = city.code.charCodeAt(0) + city.code.charCodeAt(1) * 3, dark = city.sky === "night";
    // Partly there: lower down (behind the horizon, which is drawn over it) and hazy.
    c.save();
    c.globalAlpha = 0.25 + 0.75 * amount;
    c.translate(0, (1 - amount) * H * 0.2);
    for (let i = 0; i < 16; i++) {
        const w = 26 + hash(seed + i) * 34, h = H * (0.05 + hash(seed + i * 3) * 0.13), x = ((i * 70 + hash(i) * 30 - shift * 0.4) % 1120 + 1120) % 1120 - 60;
        if (x > W) continue;
        c.fillStyle = dark ? "#16213f" : `hsl(${205 + hash(seed + i) * 30} 22% ${62 + hash(i) * 12}%)`;
        c.fillRect(x, base - 6 - h, w, h);
        c.fillStyle = dark ? "#ffd978" : "rgba(255,255,255,0.45)";
        for (let yy = base - h + 2; yy < base - 14; yy += 11) for (let xx = x + 5; xx < x + w - 6; xx += 9) if (hash(xx + yy * 3 + seed - shift * 0) > 0.45) c.fillRect(xx, yy, 4, 5);
    }
    c.restore();
}
function runway(c: CanvasRenderingContext2D, W: number, f: Flight, px: number, ground: number, perSec: number, far: number, up: (y: number) => number): void {
    const landing = f.phase === "land" || f.phase === "stop" || f.phase === "over";
    // Where the strip starts and ends, in seconds from the plane.
    const from = landing ? f.dist - (f.phase === "land" ? 0 : f.run) : -f.run - 1.6, to = landing ? from + STRIP + 1.5 : RUNWAY * 0.62 - f.run + 0.4;
    const a = Math.max(-20, px + from * perSec), b = Math.min(W + 20, px + to * perSec), y = ground - 2;
    if (b > a) {
        c.fillStyle = "#48536a";
        c.fillRect(a, y, b - a, 20);
        c.fillStyle = texture(c, "asphalt", { scale: 0.5, dx: px });
        c.fillRect(a, y, b - a, 20);
        c.fillStyle = "rgba(255,255,255,0.75)";
        c.fillRect(a, y + 1, b - a, 1.5);
        c.fillRect(a, y + 17, b - a, 1.5);
        c.fillStyle = "rgba(0,0,0,0.25)";
        c.fillRect(a, y + 20, b - a, 3);
        c.fillStyle = "#fff";
        for (let k = Math.ceil(from * 2) / 2; k < to; k += 0.5) { const x = px + (Math.floor((k - from) * 2) / 2 + from) * perSec; if (x > a - 5 && x < b - 26) c.fillRect(x, y + 8, 26, 4); }
        for (let k = 0; k < (to - from) * 3; k++) { const x = px + (from + k / 3) * perSec; if (x < -5 || x > W + 5) continue; c.fillStyle = landing && k < 4 ? "#4ade80" : "#ffd166"; c.beginPath(); c.arc(x, y, 3, 0, 7); c.fill(); }
    }
    if (f.phase !== "land") return;
    for (let d = Math.min(13, f.dist); d > 0.2; d -= 0.75) {
        const x = px + (f.dist - d) * perSec, yy = up(glide(d));
        if (x > W + 10) break;
        const off = Math.abs(f.y - glide(f.dist));
        c.fillStyle = off < 7 ? "#4ade80" : off < 14 ? "#ffd166" : "#fb7185";
        c.globalAlpha = 0.85;
        c.beginPath();
        c.moveTo(x + 9 , yy + 30 * far);
        c.lineTo(x - 5, yy + 30 * far - 6);
        c.lineTo(x - 5, yy + 30 * far + 6);
        c.fill();
        c.globalAlpha = 1;
    }
}
function storm(c: CanvasRenderingContext2D, x: number, y: number, r: number, t: number, ring: boolean): void {
    if (ring) { c.strokeStyle = "rgba(220,38,38,0.55)"; c.lineWidth = 2.5; c.setLineDash([8, 7]); c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); c.setLineDash([]); }
    cloud(c, x - r * 0.1, y + r * 0.18, r * 0.46, 1, "#4a5670");
    cloud(c, x + r * 0.08, y - r * 0.16, r * 0.42, 1, "#66738f");
    if (Math.sin(t * 5) > 0.45) {
        c.fillStyle = "#ffe066";
        c.beginPath();
        c.moveTo(x + r * 0.1, y + r * 0.2); c.lineTo(x - r * 0.18, y + r * 0.62); c.lineTo(x, y + r * 0.6); c.lineTo(x - r * 0.1, y + r); c.lineTo(x + r * 0.28, y + r * 0.48); c.lineTo(x + r * 0.1, y + r * 0.5);
        c.fill();
    }
}
function wind(c: CanvasRenderingContext2D, x: number, y: number, r: number, perSec: number, t: number): void {
    const len = perSec * 3;
    c.fillStyle = "rgba(255,255,255,0.22)";
    c.beginPath();
    c.roundRect(x, y - r, len, r * 2, r);
    c.fill();
    c.strokeStyle = "rgba(255,255,255,0.9)";
    c.lineWidth = 3;
    c.lineCap = "round";
    for (let i = 0; i < 6; i++) { const u = ((t * 0.9 + i / 6) % 1) * (len - 50), yy = y - r * 0.6 + (i % 3) * r * 0.6; c.beginPath(); c.moveTo(x + u, yy); c.lineTo(x + u + 36, yy); c.stroke(); }
    label(c, x + len / 2, y, "Tailwind", 13, "#0b5c8a");
}
function birds(c: CanvasRenderingContext2D, x: number, y: number, r: number, t: number): void {
    c.strokeStyle = INK;
    c.lineWidth = 2.5;
    for (let i = 0; i < 6; i++) { const bx = x + (hash(i) - 0.5) * r * 3, by = y + (hash(i + 5) - 0.5) * r * 1.8, fl = Math.sin(t * 11 + i) * 5; c.beginPath(); c.moveTo(bx - 8, by - fl); c.quadraticCurveTo(bx - 3, by - 3, bx, by); c.quadraticCurveTo(bx + 3, by - 3, bx + 8, by - fl); c.stroke(); }
}
function label(c: CanvasRenderingContext2D, x: number, y: number, text: string, size: number, color: string): void {
    c.font = `700 ${size}px Fredoka, sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = color;
    c.fillText(text, x, y);
}

/** The dials you need while flying: takeoff speed, and what's coming off the edge of the screen. */
function flying(c: CanvasRenderingContext2D, W: number, H: number, f: Flight, px: number, far: number, up: (y: number) => number): void {
    if (f.phase === "roll" && f.y === 0) {
        const w = Math.min(320, W * 0.7), x = W / 2 - w / 2, y = H * 0.3;
        c.fillStyle = "rgba(255,255,255,0.92)";
        c.beginPath(); c.roundRect(x - 12, y - 30, w + 24, 62, 14); c.fill();
        label(c, W / 2, y - 14, f.speed < ROTATE[0] ? "Speeding up…" : f.speed <= ROTATE[1] ? "Now! Pull up!" : "Pull up!", 16, INK);
        c.fillStyle = "#d7dfeb"; c.fillRect(x, y + 4, w, 14);
        c.fillStyle = "#34c37b"; c.fillRect(x + w * ROTATE[0], y + 4, w * (ROTATE[1] - ROTATE[0]), 14);
        c.fillStyle = "#f97316"; c.fillRect(x + w * f.speed - 3, y - 1, 6, 24);
    }
    for (const h of f.ahead) {
        const x = px + (f.len / 2) * far * 0.6 + h.x * ((W * 0.7) / 8), y = Math.max(40, Math.min(H - 30, up(h.y)));
        if (x < W - 10 || (!h.warned && f.up.radar === 0) || h.kind === "wind") continue;
        c.fillStyle = "#dc2626";
        c.beginPath(); c.roundRect(W - 46, y - 18, 40, 36, 10); c.fill();
        c.font = `20px ${EMOJI}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = "#fff";
        c.fillText(h.kind === "storm" ? "⛈️" : h.kind === "birds" ? "🐦" : "✈️", W - 26, y + 1);
    }
}

// --- The plane ---------------------------------------------------------------

function hull(c: CanvasRenderingContext2D, len: number): void {
    c.beginPath();
    c.moveTo(18, -52);
    c.quadraticCurveTo(70, ROOF - 12, 130, ROOF - 12);
    c.lineTo(len - 140, ROOF - 12);
    c.quadraticCurveTo(len - 40, ROOF - 10, len - 6, 4);
    c.quadraticCurveTo(len + 4, 26, len - 40, 46);
    c.quadraticCurveTo(len - 90, FLOOR + 26, len - 160, FLOOR + 26);
    c.lineTo(150, FLOOR + 26);
    c.quadraticCurveTo(60, FLOOR + 14, 18, -52);
}
function shell(c: CanvasRenderingContext2D, len: number, body: string, stripe: string, z: number, _t: number): void {
    c.lineJoin = "round";
    c.strokeStyle = INK;
    c.lineWidth = 5;
    c.fillStyle = stripe;
    c.beginPath(); c.moveTo(24, -50); c.lineTo(-22, -158); c.lineTo(24, -158); c.lineTo(112, -70); c.closePath(); c.fill(); c.stroke();
    hull(c, len);
    c.fillStyle = body;
    c.fill();
    c.save();
    c.clip();
    // Polished-metal shading: bright band along the crown, darker belly
    const sheen = c.createLinearGradient(0, ROOF - 12, 0, FLOOR + 26);
    sheen.addColorStop(0, "rgba(255,255,255,0.25)");
    sheen.addColorStop(0.18, "rgba(255,255,255,0.55)");
    sheen.addColorStop(0.35, "rgba(255,255,255,0)");
    sheen.addColorStop(0.75, "rgba(20,30,50,0.08)");
    sheen.addColorStop(1, "rgba(20,30,50,0.3)");
    c.fillStyle = sheen;
    c.fillRect(0, ROOF - 14, len + 10, FLOOR - ROOF + 42);
    c.strokeStyle = "rgba(29,43,69,0.12)"; c.lineWidth = 1.5; // panel seams
    for (let x = 140; x < len - 120; x += 120) { c.beginPath(); c.moveTo(x, ROOF - 12); c.lineTo(x, FLOOR + 26); c.stroke(); }
    c.fillStyle = stripe;
    c.fillRect(0, FLOOR + 2, len + 10, 9);
    c.fillStyle = "rgba(29,43,69,0.1)";
    c.fillRect(0, FLOOR + 11, len + 10, 30);
    c.restore();
    hull(c, len);
    c.stroke();
    if (z < 1) {
        c.save();
        c.globalAlpha = 1 - z;
        const glass = c.createLinearGradient(0, -46, 0, -5);
        glass.addColorStop(0, "#d8f0ff"); glass.addColorStop(0.45, "#6ab0dc"); glass.addColorStop(1, "#2a5a88");
        c.fillStyle = glass;
        c.lineWidth = 3;
        for (let x = 170; x < len - 150; x += 46) { c.beginPath(); c.roundRect(x - 9, -30, 18, 25, 8); c.fill(); c.stroke(); }
        c.beginPath(); c.moveTo(len - 96, -46); c.lineTo(len - 58, -40); c.lineTo(len - 30, -12); c.lineTo(len - 92, -14); c.closePath(); c.fill(); c.stroke();
        c.restore();
    }
}
function wheels(c: CanvasRenderingContext2D, f: Flight): void {
    c.strokeStyle = INK;
    c.lineWidth = 7;
    for (const x of [f.len * 0.42, f.len * 0.5, f.len - 110]) { c.beginPath(); c.moveTo(x, FLOOR + 20); c.lineTo(x, FLOOR + 44); c.stroke(); c.fillStyle = "#2b3344"; c.beginPath(); c.arc(x, FLOOR + 50, 15, 0, 7); c.fill(); c.fillStyle = "#aab4c5"; c.beginPath(); c.arc(x, FLOOR + 50, 6, 0, 7); c.fill(); }
}
function wing(c: CanvasRenderingContext2D, f: Flight, stripe: string, z: number): void {
    const x = f.engine, y = FLOOR + 18, hot = f.faults.some((o) => o.kind === "engine");
    c.save();
    c.globalAlpha = 1 - z * 0.12;
    c.strokeStyle = INK;
    c.lineWidth = 5;
    const eg = c.createLinearGradient(0, y + 14, 0, y + 54);
    eg.addColorStop(0, "#ffffff"); eg.addColorStop(0.35, "#dfe6f0"); eg.addColorStop(1, "#8a98ac");
    c.fillStyle = eg;
    c.beginPath(); c.roundRect(x - 40, y + 14, 104, 40, 20); c.fill(); c.stroke();
    c.fillStyle = stripe;
    c.beginPath(); c.ellipse(x + 62, y + 34, 9, 19, 0, 0, 7); c.fill(); c.stroke();
    const wg = c.createLinearGradient(x + 70, y - 4, x - 130, y + 40);
    wg.addColorStop(0, "#ffffff"); wg.addColorStop(1, "#b8c4d4");
    c.fillStyle = wg;
    c.beginPath(); c.moveTo(x + 70, y - 4); c.lineTo(x - 130, y + 40); c.lineTo(x - 162, y + 40); c.lineTo(x - 80, y - 4); c.closePath(); c.fill(); c.stroke();
    c.restore();
    if (hot) for (let i = 0; i < 7; i++) {
        const u = (f.t * 1.6 + i / 7) % 1;
        c.globalAlpha = 1 - u;
        c.fillStyle = i % 2 ? "#4b5563" : "#f97316";
        c.beginPath(); c.arc(x - 44 - u * 130, y + 32 - u * 26 + Math.sin(i * 5) * 7, 9 + u * 20, 0, 7); c.fill();
    }
    c.globalAlpha = 1;
}

function emoji(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number): void {
    c.font = `${size}px ${EMOJI}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#000";
    c.fillText(text, x, y);
}
function inside(c: CanvasRenderingContext2D, f: Flight, stripe: string): void {
    const first = f.people[0].x - 26, last = f.panel - 6;
    c.save();
    hull(c, f.len);
    c.clip();
    const base = c.globalAlpha;
    c.fillStyle = "#fdf3e1"; c.fillRect(0, ROOF - 14, f.len + 10, 140);
    c.fillStyle = "#e9d9bd"; c.fillRect(0, ROOF - 14, f.len + 10, 16);
    c.fillStyle = "#b9cbd9"; c.fillRect(f.toolbox - 26, ROOF, first - f.toolbox + 20, FLOOR - ROOF);
    c.fillStyle = "#cfe0ea"; c.fillRect(60, ROOF, f.toolbox - 86, FLOOR - ROOF);
    c.fillStyle = "#c3cede"; c.fillRect(last, ROOF, 300, FLOOR - ROOF);
    c.fillStyle = "#33507a"; c.fillRect(0, FLOOR, f.len + 10, 8);
    c.fillStyle = "#8c9bb3"; c.fillRect(0, FLOOR + 8, f.len + 10, 60);
    // Luggage under the floor.
    for (let x = 150; x < f.len - 170; x += 34) { if (Math.abs(x - f.engine) < 90) continue; c.fillStyle = ["#c2703d", "#2f6f73", "#8d3b4a", "#d1a13c"][Math.floor(hash(x) * 4)]; c.fillRect(x, FLOOR + 13, 24, 12); }
    // Overhead lockers and windows.
    c.fillStyle = "#efe2c8"; c.fillRect(first, ROOF + 3, last - first, 17);
    c.strokeStyle = "rgba(29,43,69,0.25)"; c.lineWidth = 1.5;
    for (let x = first; x < last; x += 46) c.strokeRect(x, ROOF + 3, 46, 17);
    f.people.forEach((p) => {
        c.fillStyle = "#8fd0f0"; c.beginPath(); c.roundRect(p.x - 9, -33, 18, 22, 8); c.fill();
        c.strokeStyle = "#cdbb98"; c.lineWidth = 2.5; c.stroke();
    });
    // Toilet, toolbox and galley.
    const block = f.faults.some((o) => o.kind === "toilet"), dark = f.faults.some((o) => o.kind === "power");
    c.fillStyle = block ? "#f0a4a4" : "#ffffff"; c.beginPath(); c.roundRect(f.toilet - 20, -42, 40, FLOOR + 42, 5); c.fill(); c.strokeStyle = INK; c.lineWidth = 2.5; c.stroke();
    emoji(c, "🚻", f.toilet, -14, 18);
    c.fillStyle = "#c9502e"; c.fillRect(f.toolbox - 15, 20, 30, 20);
    emoji(c, ITEMS.tools.icon, f.toolbox, 10, 25);
    c.fillStyle = "#8fa3b8"; c.fillRect(f.galley - 18, 14, 5 * 27 + 8, 26);
    c.fillStyle = "#6c8199"; c.fillRect(f.galley - 18, 10, 5 * 27 + 8, 5);
    if (dark) c.globalAlpha = base * 0.35;
    for (const i of SHELF) { c.fillStyle = "rgba(255,255,255,0.85)"; c.beginPath(); c.arc(shelfX(f, i), -10, 13, 0, 7); c.fill(); emoji(c, ITEMS[i].icon, shelfX(f, i), -9, 17); }
    c.globalAlpha = base;
    // Trash can by the galley, lid open a crack when there's rubbish to bin.
    {
        const bx = binX(f), open = f.carry.includes("rubbish") ? 0.35 : 0;
        c.fillStyle = "#64748b"; c.beginPath(); c.moveTo(bx - 10, 8); c.lineTo(bx + 10, 8); c.lineTo(bx + 8, 40); c.lineTo(bx - 8, 40); c.closePath(); c.fill();
        c.strokeStyle = INK; c.lineWidth = 2; c.stroke();
        c.strokeStyle = "#94a3b8"; c.lineWidth = 1.5; c.beginPath(); c.moveTo(bx - 4, 13); c.lineTo(bx - 3, 36); c.moveTo(bx + 4, 13); c.lineTo(bx + 3, 36); c.stroke();
        c.save(); c.translate(bx - 11, 7); c.rotate(-open); c.fillStyle = "#475569"; c.beginPath(); c.roundRect(0, -4, 22, 5, 2); c.fill(); c.strokeStyle = INK; c.lineWidth = 2; c.stroke(); c.fillRect(8, -7, 6, 3); c.restore();
    }
    // Cockpit wall, panel and controls.
    c.fillStyle = "#7f8fa8"; c.fillRect(last, ROOF, 5, 34); c.fillRect(last, ROOF + 34, 5, 4);
    c.fillStyle = "#5c6c86"; c.fillRect(f.panel - 1, -34, 22, 34); emoji(c, "⚡", f.panel + 10, -17, 15);
    c.fillStyle = "#8fd0f0"; c.beginPath(); c.moveTo(f.len - 92, -48); c.lineTo(f.len - 56, -42); c.lineTo(f.len - 24, -12); c.lineTo(f.len - 60, -12); c.closePath(); c.fill(); c.strokeStyle = INK; c.lineWidth = 3; c.stroke();
    c.fillStyle = "#44546e"; c.beginPath(); c.moveTo(f.len - 62, 4); c.lineTo(f.len - 10, -8); c.lineTo(f.len, 40); c.lineTo(f.len - 50, 40); c.closePath(); c.fill();
    c.fillStyle = "#7ee0a1"; c.fillRect(f.len - 50, 8, 7, 5); c.fillStyle = "#ffd166"; c.fillRect(f.len - 39, 5, 7, 5); c.fillStyle = "#fb7185"; c.fillRect(f.len - 28, 2, 7, 5);
    seat(c, f.seat, "#41618f");
    f.people.forEach((p) => { seat(c, p.x, stripe); person(c, p, f.t); });
    c.restore();
    c.globalAlpha = base;

    warnings(c, f, false);
    for (const h of f.crew) worker(c, h, f.t);
    if (f.phase === "cruise" && !f.seated) captain(c, f);
    f.people.forEach((p) => {
        if (p.need) bubble(c, p.x, -48, NEED_ICON[p.need], p.left / p.full > 0.5 ? "#22a861" : p.left / p.full > 0.25 ? "#e59413" : "#dc2626", p.left / p.full, f.t, p.left / p.full < 0.25);
        else if (p.happy > 0) { c.globalAlpha = base * Math.min(1, p.happy); emoji(c, "💛", p.x, -34 - (1.4 - p.happy) * 16, 15); c.globalAlpha = base; }
    });
}
/** The engine's warning goes on top of the wing, the others behind the people. */
function warnings(c: CanvasRenderingContext2D, f: Flight, engine: boolean): void {
    const base = c.globalAlpha;
    for (const o of f.faults) {
        if ((o.kind === "engine") !== engine) continue;
        if (o.kind === "leak") { c.strokeStyle = "#e0f2fe"; c.lineWidth = 3; for (let i = 0; i < 5; i++) { const u = (f.t * 2 + i / 5) % 1; c.globalAlpha = base * (1 - u); c.beginPath(); c.moveTo(o.x, -22); c.lineTo(o.x + Math.cos(i * 1.3 + 1) * 40 * u, -22 + Math.sin(i * 1.3 + 1) * 34 * u); c.stroke(); } c.globalAlpha = base; }
        const y = o.kind === "engine" ? FLOOR + 46 : o.kind === "leak" ? -70 : -46;
        bubble(c, o.x, y - 12, FAULTS[o.kind].icon, "#dc2626", 1, f.t, true);
        if (o.fix > 0) { c.fillStyle = "#fff"; c.fillRect(o.x - 22, y + 10, 44, 8); c.fillStyle = "#22a861"; c.fillRect(o.x - 21, y + 11, 42 * o.fix, 6); }
    }
}
function seat(c: CanvasRenderingContext2D, x: number, color: string): void {
    c.fillStyle = color;
    c.beginPath(); c.roundRect(x - 17, -8, 9, 38, 4); c.fill();
    c.beginPath(); c.roundRect(x - 17, 20, 30, 11, 4); c.fill();
    c.fillStyle = "#5b6980"; c.fillRect(x - 8, 31, 4, 9); c.fillRect(x + 5, 31, 4, 9);
}
function person(c: CanvasRenderingContext2D, p: Passenger, t: number): void {
    const k = p.kid ? 0.8 : 1, y = 21;
    c.save();
    c.translate(p.x - 1, y);
    c.scale(k, k);
    c.fillStyle = "#3d4d68"; c.beginPath(); c.roundRect(-8, -5, 20, 8, 4); c.fill(); c.fillRect(7, -2, 6, 18);
    c.fillStyle = p.blanket ? "#c9a7e8" : p.shirt; c.beginPath(); c.roundRect(-9, -23, 16, p.blanket ? 28 : 22, 6); c.fill();
    const bob = p.mood < 35 ? Math.sin(t * 9 + p.x) : 0;
    c.fillStyle = p.skin; c.beginPath(); c.arc(0, -32 + bob, 10, 0, 7); c.fill();
    c.fillStyle = p.hair; c.beginPath(); c.arc(-1, -35 + bob, 10, Math.PI * 0.95, Math.PI * 1.95); c.fill();
    c.fillStyle = INK; c.beginPath(); c.arc(2, -32 + bob, 1.4, 0, 7); c.arc(7, -32 + bob, 1.4, 0, 7); c.fill();
    c.strokeStyle = INK; c.lineWidth = 1.5; c.beginPath();
    const smile = (p.mood - 50) / 50 * 3; c.moveTo(1, -27 + bob); c.quadraticCurveTo(4.5, -27 + bob + smile, 8, -27 + bob); c.stroke();
    c.restore();
}
function bubble(c: CanvasRenderingContext2D, x: number, y: number, icon: string, color: string, k: number, t: number, urgent: boolean): void {
    const r = 14 + (urgent ? Math.sin(t * 8) * 1.3 : 0);
    c.fillStyle = "#fff"; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    c.beginPath(); c.moveTo(x - 5, y + r - 2); c.lineTo(x, y + r + 6); c.lineTo(x + 5, y + r - 2); c.fill();
    c.strokeStyle = "rgba(29,43,69,0.18)"; c.lineWidth = 3; c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke();
    c.strokeStyle = color; c.beginPath(); c.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); c.stroke();
    emoji(c, icon, x, y + 1, 16);
}
function standing(c: CanvasRenderingContext2D, x: number, skin: string, hair: string, top: string, face: number, walking: boolean, t: number): void {
    c.save();
    c.translate(x, FLOOR);
    c.scale(face, 1);
    const w = walking ? Math.sin(t * 14) * 7 : 0;
    c.strokeStyle = INK; c.lineCap = "round"; c.lineWidth = 6; c.beginPath(); c.moveTo(-2, -20); c.lineTo(-3 - w, -2); c.moveTo(2, -20); c.lineTo(3 + w, -2); c.stroke();
    c.fillStyle = top; c.beginPath(); c.roundRect(-9, -46, 18, 29, 6); c.fill();
    c.fillStyle = skin; c.beginPath(); c.arc(1, -55, 10.5, 0, 7); c.fill();
    c.fillStyle = hair; c.beginPath(); c.arc(0, -57, 10.5, Math.PI * 0.9, Math.PI * 1.95); c.fill();
    c.fillStyle = INK; c.beginPath(); c.arc(4, -54, 1.5, 0, 7); c.arc(9, -54, 1.5, 0, 7); c.fill();
    c.restore();
}
function worker(c: CanvasRenderingContext2D, h: Helper, t: number): void {
    if (h.job === "copilot") { c.save(); c.beginPath(); c.rect(h.x - 30, -70, 60, 92); c.clip(); standing(c, h.x - 8, h.skin, h.hair, "#ffffff", 1, false, t); c.restore(); return; }
    standing(c, h.x, h.skin, h.hair, h.job === "mechanic" ? "#f2a33a" : "#d6456a", 1, h.aim >= 0 && h.busy === 0, t);
    if (h.carry) emoji(c, ITEMS[h.carry].icon, h.x + 12, FLOOR - 32, 14);
    c.fillStyle = "#fff"; c.font = "600 9px Fredoka, sans-serif"; c.textAlign = "center"; c.lineWidth = 3; c.strokeStyle = "rgba(29,43,69,0.75)"; c.strokeText(h.name, h.x, FLOOR + 6); c.fillText(h.name, h.x, FLOOR + 6);
}
function captain(c: CanvasRenderingContext2D, f: Flight): void {
    c.fillStyle = "rgba(249,115,22,0.35)"; c.beginPath(); c.ellipse(f.x, FLOOR + 1, 17, 5, 0, 0, 7); c.fill();
    standing(c, f.x, "#f0c39c", "#3a2a1e", "#17305c", f.face, f.walk !== null, f.t);
    c.save(); c.translate(f.x, FLOOR); c.scale(f.face, 1);
    c.fillStyle = "#17305c"; c.beginPath(); c.roundRect(-11, -72, 23, 9, 4); c.fill(); c.fillRect(-9, -65, 24, 4); c.fillStyle = "#ffd166"; c.fillRect(1, -70, 5, 4); c.fillRect(-6, -40, 4, 3);
    c.restore();
    f.carry.forEach((i, k) => emoji(c, ITEMS[i].icon, f.x + (k - (f.carry.length - 1) / 2) * 19, FLOOR - 86, 17));
    if (f.hold > 0) { c.strokeStyle = "#22a861"; c.lineWidth = 4; c.beginPath(); c.arc(f.x, FLOOR - 56, 19, -Math.PI / 2, -Math.PI / 2 + f.hold * 6.28); c.stroke(); }
}

/** What's under a tap in the cabin. */
export function pick(f: Flight, cam: Camera, sx: number, sy: number): Goal | number | null {
    const x = (sx - cam.ox) / cam.s, y = (sy - cam.oy) / cam.s;
    if (y < -90 || y > 95) return null;
    const near = (a: number, r: number): boolean => Math.abs(a - x) < r;
    const broken = f.faults.find((o) => near(o.x, 24) && (o.kind === "engine" ? y > 0 : o.kind === "leak" ? y < -64 : true));
    if (broken) return { kind: "fix", fault: broken.kind };
    const i = f.people.findIndex((p) => near(p.x, 23));
    if (i >= 0 && f.people[i].need) return { kind: "serve", i };
    if (near(f.toolbox, 20)) return { kind: "pick", item: "tools" };
    const item = SHELF.find((s) => near(shelfX(f, s), 13.5));
    if (item) return { kind: "pick", item };
    if (near(binX(f), 12) && y > -10) return { kind: "bin" };
    if (x > f.panel + 22) return { kind: "sit" };
    return Math.max(80, Math.min(f.seat, x));
}
