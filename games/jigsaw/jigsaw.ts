// Jigsaw: real jigsaw pieces (tabs and blanks) cut from a picture. Pick a
// picture (or your own photo) and a size from 3×3 to 12×12. Pieces start
// scattered around the frame; drag them in. A piece locks when it's in the
// right place, and pieces that belong next to each other snap together, so
// you can build bits of the picture on the table and move them as one.
// Drag the table to look around, pinch or scroll to zoom.
//
// The unfinished puzzle is kept until you finish it or start another, so it's
// still on the table next time (on any device, once you're signed in).
// Fastest times per size go on the leaderboards.

import { PICTURES, SIZE as PIC_SIZE, paintPicture, type Picture } from "./pictures";
import { storeKeep, loadKeep, dropKeep } from "../../shared/keep-save";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playClick, playSuccess } from "../../shared/sound";

const SAVE_ID = "jigsaw-table";
/** Where the puzzle was kept when it only survived a reload. */
const OLD_SAVE_KEY = "voidly-progress:save:jigsaw";
const PROGRESS_KEY = "voidly-progress:jigsaw";
/** Your own photo stays on this device only (too big to sync with the account). */
const PHOTO_KEY = "voidly-jigsaw-photo";
const SIZES = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const P = 100; // a piece's side in table units
const M = 0.3; // room for the tabs around a piece, as a share of its side
const MAX_ZOOM = 6;

interface Progress {
    /** "picture:size" for every puzzle finished. */
    done: string[];
    pic: string;
    n: number;
}

interface Group { x: number; y: number; locked: boolean; pieces: number[] }

interface Save {
    pic: string;
    n: number;
    seed: number;
    /** For each group: x, y, locked (0/1), then its pieces. */
    groups: number[][];
    secs: number;
    ghost: boolean;
    edges: boolean;
}

const HTML = `
<div class="page-shell jg-app" data-no-fit>
    <header class="jg-top">
        <h1>Jigsaw</h1>
        <p class="jg-how">Drag pieces into the frame · they lock when they're in the right spot · pieces that belong together snap together · drag the table to look around, pinch or scroll to zoom</p>
        <div class="jg-facts hidden" id="facts">
            <span><small>Time</small><b id="time">0:00</b></span>
            <span><small>Placed</small><b id="placed">0</b></span>
        </div>
        <div class="jg-tools hidden" id="tools">
            <button id="ghostBtn" title="Show the picture faintly in the frame">🖼️<span class="bn"> Picture</span></button>
            <button id="edgesBtn" title="Show only edge pieces">🧩<span class="bn"> Edges</span></button>
            <button id="tidyBtn" title="Spread the loose pieces out again">🧹<span class="bn"> Tidy</span></button>
            <button id="fitBtn" title="See the whole table">⤢</button>
            <button id="newBtn" title="Choose another puzzle">🔁<span class="bn"> New</span></button>
        </div>
    </header>
    <div class="jg-table" id="tableBox">
        <canvas id="cv"></canvas>
        <div class="jg-zoom hidden" id="zoom"><button id="zoomIn" aria-label="Zoom in">+</button><button id="zoomOut" aria-label="Zoom out">−</button></div>
        <div class="jg-picker" id="picker">
            <button class="jg-resume hidden" id="resumeBtn"></button>
            <h2>Pick a picture</h2>
            <div class="jg-pics" id="pics"></div>
            <h2>How many pieces?</h2>
            <div class="jg-sizes" id="sizes"></div>
            <p class="jg-best" id="best"></p>
            <div class="jg-actions">
                <label class="jg-photo"><input type="file" id="photoIn" accept="image/*" hidden>📷 Use my own photo</label>
                <button class="jg-start" id="startBtn">Start puzzle</button>
            </div>
        </div>
        <div class="jg-win hidden" id="win"></div>
    </div>
</div>`;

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

const fmt = (s: number): string => {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = Math.floor(s % 60);
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
};

function loadProgress(): Progress {
    try {
        const p = JSON.parse(localStorage.getItem(PROGRESS_KEY) || "null") as Partial<Progress> | null;
        if (p) return { done: Array.isArray(p.done) ? p.done : [], pic: p.pic ?? PICTURES[0].id, n: SIZES.includes(p.n ?? 0) ? p.n! : 4 };
    } catch { /* start fresh */ }
    return { done: [], pic: PICTURES[0].id, n: 4 };
}

function storeProgress(p: Progress): void {
    try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(p)); } catch { /* storage full */ }
}

// ---- piece shapes -------------------------------------------------------------

interface Edge { s: number; t: number; h: number }

/** The outline of piece (row, col) in its own units (its cell is 0..P). */
function piecePath(n: number, row: number, col: number, hEdge: Edge[][], vEdge: Edge[][]): Path2D {
    const path = new Path2D();
    // Walks from a to b; the tab bulges to the left of the walking direction when out > 0.
    // (Bottom and left sides walk their edge backwards, so the tab's sideways nudge flips: rev.)
    const side = (ax: number, ay: number, bx: number, by: number, e: Edge | null, out: number, rev = false): void => {
        if (!e) { path.lineTo(bx, by); return; }
        const ux = (bx - ax) / P, uy = (by - ay) / P; // along, one unit = P
        const nx = uy * out * e.s, ny = -ux * out * e.s; // normal, outward when s*out = 1
        const pt = (t: number, h: number): [number, number] => {
            const tt = t + (t > 0.05 && t < 0.95 ? (rev ? -e.t : e.t) : 0);
            return [ax + ux * tt * P + nx * h * e.h * P, ay + uy * tt * P + ny * h * e.h * P];
        };
        const seg = (c1: [number, number], c2: [number, number], end: [number, number]): void => {
            const a = pt(...c1), b = pt(...c2), d = pt(...end);
            path.bezierCurveTo(a[0], a[1], b[0], b[1], d[0], d[1]);
        };
        seg([0.25, 0], [0.43, 0], [0.4, 0.08]);
        seg([0.3, 0.16], [0.38, 0.26], [0.5, 0.26]);
        seg([0.62, 0.26], [0.7, 0.16], [0.6, 0.08]);
        seg([0.57, 0], [0.75, 0], [1, 0]);
    };
    path.moveTo(0, 0);
    // top: walking right, "left" of that is up (outward) → out = 1. Edge shared with the piece above,
    // whose bottom tab sign is vEdge[row-1][col].s (positive = sticks down into us).
    side(0, 0, P, 0, row > 0 ? vEdge[row - 1][col] : null, -1);
    side(P, 0, P, P, col < n - 1 ? hEdge[row][col] : null, 1);
    side(P, P, 0, P, row < n - 1 ? vEdge[row][col] : null, 1, true);
    side(0, P, 0, 0, col > 0 ? hEdge[row][col - 1] : null, -1, true);
    path.closePath();
    return path;
}

// ---------------------------------------------------------------------------------

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += HTML;
    const $ = <T extends HTMLElement>(sel: string): T => shadow.querySelector(sel) as T;
    const box = $<HTMLDivElement>("#tableBox"), cv = $<HTMLCanvasElement>("#cv"), ctx = cv.getContext("2d")!;
    const picker = $<HTMLDivElement>("#picker"), winEl = $<HTMLDivElement>("#win");
    const facts = $<HTMLDivElement>("#facts"), tools = $<HTMLDivElement>("#tools"), zoomEl = $<HTMLDivElement>("#zoom");
    const timeEl = $<HTMLElement>("#time"), placedEl = $<HTMLElement>("#placed");
    const ghostBtn = $<HTMLButtonElement>("#ghostBtn"), edgesBtn = $<HTMLButtonElement>("#edgesBtn");
    const app = $<HTMLDivElement>(".jg-app");

    const progress = loadProgress();
    let alive = true;

    // ---- the puzzle on the table ----
    let n = 0, seed = 0, picId = "";
    let image: HTMLCanvasElement | null = null;
    let paths: Path2D[] = [], bitmaps: HTMLCanvasElement[] = [];
    let groups: Group[] = [];
    let groupOf: number[] = [];
    let secs = 0, ghost = false, edgesOnly = false, playing = false, finished = false;
    let table = { x: 0, y: 0, w: 0, h: 0 };
    const cam = { x: 0, y: 0, s: 1 };
    let viewW = 1, viewH = 1, dpr = 1;
    const hit = document.createElement("canvas").getContext("2d")!;

    const isEdge = (i: number): boolean => { const r = Math.floor(i / n), c = i % n; return r === 0 || c === 0 || r === n - 1 || c === n - 1; };
    const placedCount = (): number => groups.filter((g) => g.locked).reduce((a, g) => a + g.pieces.length, 0);

    const photo = (): string | null => { try { return localStorage.getItem(PHOTO_KEY); } catch { return null; } };

    async function pictureCanvas(id: string): Promise<HTMLCanvasElement | null> {
        if (id !== "photo") {
            const pic = PICTURES.find((p) => p.id === id);
            return pic ? paintPicture(pic, PIC_SIZE) : null;
        }
        const url = photo();
        if (!url) return null;
        const img = new Image();
        img.src = url;
        try { await img.decode(); } catch { return null; }
        const out = document.createElement("canvas");
        out.width = out.height = PIC_SIZE;
        out.getContext("2d")!.drawImage(img, 0, 0, PIC_SIZE, PIC_SIZE);
        return out;
    }

    function cut(): void {
        const r = rng(seed);
        const edge = (): Edge => ({ s: r() < 0.5 ? 1 : -1, t: (r() - 0.5) * 0.08, h: 0.9 + r() * 0.2 });
        const hEdge: Edge[][] = [], vEdge: Edge[][] = [];
        for (let row = 0; row < n; row++) { hEdge.push([]); vEdge.push([]); for (let col = 0; col < n; col++) { hEdge[row].push(edge()); vEdge[row].push(edge()); } }
        paths = []; bitmaps = [];
        const cs = PIC_SIZE / n, k = cs / P, pad = M * cs, side = cs + pad * 2;
        for (let i = 0; i < n * n; i++) {
            const row = Math.floor(i / n), col = i % n;
            const path = piecePath(n, row, col, hEdge, vEdge);
            paths.push(path);
            const b = document.createElement("canvas");
            b.width = b.height = Math.ceil(side);
            const g = b.getContext("2d")!;
            g.translate(pad, pad);
            g.scale(k, k);
            g.save();
            g.clip(path);
            g.drawImage(image!, -col * P, -row * P, n * P, n * P);
            g.restore();
            // A little bevel so pieces read as pieces.
            g.lineJoin = "round";
            g.save(); g.clip(path);
            g.translate(1.2, 1.2); g.strokeStyle = "rgba(255,255,255,0.45)"; g.lineWidth = 2.2; g.stroke(path);
            g.translate(-2.4, -2.4); g.strokeStyle = "rgba(0,0,0,0.35)"; g.lineWidth = 2.2; g.stroke(path);
            g.restore();
            g.strokeStyle = "rgba(0,0,0,0.4)"; g.lineWidth = 0.8; g.stroke(path);
            bitmaps.push(b);
        }
    }

    /** Where loose pieces go: the table around the frame, in a grid of spots. */
    function layout(only?: number[]): void {
        const F = n * P, aspect = Math.max(0.45, Math.min(2.4, viewW / viewH));
        let area = F * F * 3.1;
        const loose = only ?? groups.filter((g) => !g.locked && g.pieces.length === 1).map((g) => g.pieces[0]);
        for (let tries = 0; tries < 12; tries++) {
            const w = Math.max(F * 1.3, Math.sqrt(area * aspect)), h = Math.max(F * 1.3, area / w);
            const slot = P * 1.32;
            const x0 = F / 2 - w / 2, y0 = F / 2 - h / 2;
            const spots: [number, number][] = [];
            for (let y = y0 + slot / 2; y + slot / 2 <= y0 + h; y += slot) for (let x = x0 + slot / 2; x + slot / 2 <= x0 + w; x += slot) {
                if (x > -P * 0.85 && x < F + P * 0.85 && y > -P * 0.85 && y < F + P * 0.85) continue;
                spots.push([x, y]);
            }
            if (spots.length >= loose.length || tries === 11) {
                table = { x: x0, y: y0, w, h };
                // Nearest spots first, so the pieces sit close to the frame; edges nearest when sorting.
                spots.sort((a, b) => Math.hypot(a[0] - F / 2, a[1] - F / 2) - Math.hypot(b[0] - F / 2, b[1] - F / 2));
                const r = rng(seed ^ (only ? 0 : 0x55aa) ^ Math.floor(Math.random() * 1e9));
                const order = [...loose].sort(() => r() - 0.5);
                if (edgesOnly) order.sort((a, b) => Number(isEdge(b)) - Number(isEdge(a)));
                const used = spots.slice(0, order.length).sort(() => r() - 0.5);
                order.forEach((piece, k) => {
                    const spot = used[k % Math.max(1, used.length)] ?? [x0 + r() * w, y0 + r() * h];
                    const g = groups[groupOf[piece]];
                    const row = Math.floor(piece / n), col = piece % n;
                    g.x = spot[0] - P / 2 + (r() - 0.5) * P * 0.15 - col * P;
                    g.y = spot[1] - P / 2 + (r() - 0.5) * P * 0.15 - row * P;
                });
                return;
            }
            area *= 1.15;
        }
    }

    function fit(): void {
        let minX = Math.min(table.x, 0), minY = Math.min(table.y, 0), maxX = Math.max(table.x + table.w, n * P), maxY = Math.max(table.y + table.h, n * P);
        for (const g of groups) for (const i of g.pieces) {
            const x = g.x + (i % n) * P, y = g.y + Math.floor(i / n) * P;
            minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x + P); maxY = Math.max(maxY, y + P);
        }
        const pad = P * 0.5;
        cam.s = Math.min(viewW / (maxX - minX + pad * 2), viewH / (maxY - minY + pad * 2));
        cam.x = (minX + maxX) / 2 - viewW / cam.s / 2;
        cam.y = (minY + maxY) / 2 - viewH / cam.s / 2;
        draw();
    }

    const minZoom = (): number => Math.min(viewW / (table.w + P * 2), viewH / (table.h + P * 2)) * 0.6;
    function zoomAt(f: number, sx: number, sy: number): void {
        const wx = cam.x + sx / cam.s, wy = cam.y + sy / cam.s;
        // No closer than the pieces stay sharp (each is cut from PIC_SIZE/n pixels of the picture).
        const most = Math.min(MAX_ZOOM * (viewW / (n * P)), ((PIC_SIZE / n) * 2.5) / P);
        cam.s = Math.max(minZoom(), Math.min(most, cam.s * f));
        cam.x = wx - sx / cam.s; cam.y = wy - sy / cam.s;
        draw();
    }

    // ---- drawing ----
    let frameReq = 0;
    function draw(): void {
        if (!frameReq) frameReq = requestAnimationFrame(paint);
    }
    function paint(): void {
        frameReq = 0;
        if (!alive) return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, cv.width, cv.height);
        if (!image || !n) return;
        ctx.setTransform(dpr * cam.s, 0, 0, dpr * cam.s, -cam.x * cam.s * dpr, -cam.y * cam.s * dpr);
        const F = n * P;
        // the frame
        ctx.fillStyle = "rgba(20,12,6,0.55)";
        ctx.fillRect(-6, -6, F + 12, F + 12);
        ctx.fillStyle = "#2a1c12";
        ctx.fillRect(0, 0, F, F);
        if (ghost) {
            ctx.globalAlpha = 0.28;
            ctx.drawImage(image, 0, 0, F, F);
            ctx.globalAlpha = 1;
        }
        ctx.strokeStyle = "rgba(255,230,190,0.35)"; ctx.lineWidth = 2 / cam.s;
        ctx.strokeRect(0, 0, F, F);
        const pad = M * P, side = P + pad * 2;
        const viewL = cam.x - P, viewT = cam.y - P, viewR = cam.x + viewW / cam.s + P, viewB = cam.y + viewH / cam.s + P;
        for (const g of groups) {
            if (edgesOnly && !g.locked && !g.pieces.some(isEdge)) continue;
            const lifted = drag?.kind === "piece" && groups[drag.group] === g;
            if (lifted) { ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 18 * cam.s * dpr; ctx.shadowOffsetY = 6 * cam.s * dpr; }
            for (const i of g.pieces) {
                const x = g.x + (i % n) * P, y = g.y + Math.floor(i / n) * P;
                if (x > viewR || y > viewB || x + P < viewL || y + P < viewT) continue;
                ctx.drawImage(bitmaps[i], x - pad, y - pad, side, side);
            }
            if (lifted) { ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; }
        }
    }

    function resize(): void {
        const rect = box.getBoundingClientRect();
        dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const oldW = viewW, oldH = viewH;
        viewW = Math.max(1, rect.width); viewH = Math.max(1, rect.height);
        cv.width = Math.round(viewW * dpr); cv.height = Math.round(viewH * dpr);
        // keep the same middle in view
        cam.x += (oldW - viewW) / cam.s / 2; cam.y += (oldH - viewH) / cam.s / 2;
        // Resizing a canvas wipes it: repaint straight away rather than waiting for a frame.
        if (frameReq) { cancelAnimationFrame(frameReq); frameReq = 0; }
        paint();
    }
    const ro = new ResizeObserver(resize);
    ro.observe(box);

    // ---- saving ----
    function save(): void {
        if (!playing || finished) return;
        const state: Save = { pic: picId, n, seed, secs, ghost, edges: edgesOnly, groups: groups.map((g) => [Math.round(g.x * 10) / 10, Math.round(g.y * 10) / 10, g.locked ? 1 : 0, ...g.pieces]) };
        storeKeep(SAVE_ID, state);
    }

    function showStats(): void {
        timeEl.textContent = fmt(secs);
        placedEl.textContent = `${placedCount()}/${n * n}`;
        ghostBtn.classList.toggle("on", ghost);
        edgesBtn.classList.toggle("on", edgesOnly);
    }

    // ---- snapping ----
    function merge(into: number, from: number): void {
        const a = groups[into], b = groups[from];
        for (const i of b.pieces) { a.pieces.push(i); }
        a.locked = a.locked || b.locked;
        groups.splice(from, 1);
        groupOf = new Array(n * n);
        groups.forEach((g, gi) => g.pieces.forEach((i) => (groupOf[i] = gi)));
    }

    /** After letting go of a group: lock it into the frame, or join its neighbours. */
    function settle(gi: number): void {
        const tol = Math.max(P * 0.22, 14 / cam.s);
        let g = groups[gi], snapped = false;
        if (Math.abs(g.x) < tol && Math.abs(g.y) < tol) {
            g.x = 0; g.y = 0; g.locked = true; snapped = true;
        }
        let changed = true;
        while (changed) {
            changed = false;
            g = groups[gi];
            for (const i of g.pieces) {
                const row = Math.floor(i / n), col = i % n;
                for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
                    const rr = row + dr, cc = col + dc;
                    if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
                    const oi = groupOf[rr * n + cc];
                    if (oi === gi) continue;
                    const o = groups[oi];
                    if (Math.abs(o.x - g.x) < tol && Math.abs(o.y - g.y) < tol) {
                        // The locked one (or the bigger one) stays put; the other moves onto it.
                        const keepOther = o.locked || (!g.locked && o.pieces.length >= g.pieces.length);
                        if (keepOther) { g.x = o.x; g.y = o.y; } else { o.x = g.x; o.y = g.y; }
                        const lo = Math.min(gi, oi), hi = Math.max(gi, oi);
                        merge(lo, hi);
                        gi = lo;
                        snapped = changed = true;
                        break;
                    }
                }
                if (changed) break;
            }
        }
        // Locked groups all sit at 0,0: fold them into one.
        const locked = groups.map((x, k) => (x.locked ? k : -1)).filter((k) => k >= 0);
        while (locked.length > 1) { const k = locked.pop()!; merge(locked[0], k); }
        // Keep locked pieces at the bottom of the pile.
        groups.sort((a, b) => Number(b.locked) - Number(a.locked));
        groupOf = new Array(n * n);
        groups.forEach((x, k) => x.pieces.forEach((i) => (groupOf[i] = k)));
        if (snapped) playClick();
        showStats();
        if (placedCount() === n * n) win();
        else save();
    }

    // ---- input ----
    type Drag = { kind: "piece"; group: number; id: number; lx: number; ly: number; moved: boolean } | { kind: "pan"; id: number; lx: number; ly: number };
    let drag: Drag | null = null;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch: { d: number; mx: number; my: number } | null = null;

    const local = (e: PointerEvent | WheelEvent): [number, number] => {
        const r = cv.getBoundingClientRect();
        return [e.clientX - r.left, e.clientY - r.top];
    };

    function groupAt(sx: number, sy: number): number {
        const wx = cam.x + sx / cam.s, wy = cam.y + sy / cam.s;
        for (let gi = groups.length - 1; gi >= 0; gi--) {
            const g = groups[gi];
            if (edgesOnly && !g.locked && !g.pieces.some(isEdge)) continue;
            for (const i of g.pieces) {
                const x = g.x + (i % n) * P, y = g.y + Math.floor(i / n) * P;
                if (wx < x - M * P || wy < y - M * P || wx > x + P + M * P || wy > y + P + M * P) continue;
                if (hit.isPointInPath(paths[i], wx - x, wy - y)) return gi;
            }
        }
        return -1;
    }

    cv.addEventListener("pointerdown", (e) => {
        if (!playing || finished) return;
        cv.setPointerCapture(e.pointerId);
        const [sx, sy] = local(e);
        pointers.set(e.pointerId, { x: sx, y: sy });
        if (pointers.size === 2) {
            // Second finger: zoom instead (a piece being carried is put down where it is).
            if (drag?.kind === "piece") { const g = drag.group; drag = null; settle(g); }
            drag = null;
            const [a, b] = [...pointers.values()];
            pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
            return;
        }
        if (pointers.size > 2) return;
        const gi = groupAt(sx, sy);
        if (gi >= 0 && !groups[gi].locked) {
            // Pick it up: to the top of the pile.
            const g = groups.splice(gi, 1)[0];
            groups.push(g);
            groupOf = new Array(n * n);
            groups.forEach((x, k) => x.pieces.forEach((i) => (groupOf[i] = k)));
            drag = { kind: "piece", group: groups.length - 1, id: e.pointerId, lx: sx, ly: sy, moved: false };
        } else drag = { kind: "pan", id: e.pointerId, lx: sx, ly: sy };
        draw();
    });

    cv.addEventListener("pointermove", (e) => {
        if (!pointers.has(e.pointerId)) return;
        const [sx, sy] = local(e);
        pointers.set(e.pointerId, { x: sx, y: sy });
        if (pinch && pointers.size >= 2) {
            const [a, b] = [...pointers.values()];
            const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
            cam.x -= (mx - pinch.mx) / cam.s; cam.y -= (my - pinch.my) / cam.s;
            if (pinch.d > 10) zoomAt(d / pinch.d, mx, my);
            pinch = { d, mx, my };
            draw();
            return;
        }
        if (!drag || drag.id !== e.pointerId) return;
        const dx = (sx - drag.lx) / cam.s, dy = (sy - drag.ly) / cam.s;
        drag.lx = sx; drag.ly = sy;
        if (drag.kind === "piece") {
            const g = groups[drag.group];
            g.x += dx; g.y += dy;
            // Don't let pieces wander off the table.
            const F = n * P;
            g.x = Math.max(table.x - F, Math.min(table.x + table.w + F, g.x));
            g.y = Math.max(table.y - F, Math.min(table.y + table.h + F, g.y));
            drag.moved = true;
        } else {
            cam.x -= dx; cam.y -= dy;
        }
        draw();
    });

    const up = (e: PointerEvent): void => {
        pointers.delete(e.pointerId);
        if (pointers.size < 2) pinch = null;
        if (!drag || drag.id !== e.pointerId) return;
        const d = drag;
        drag = null;
        if (d.kind === "piece") settle(d.group);
        draw();
    };
    cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up);
    cv.addEventListener("wheel", (e) => {
        if (!playing) return;
        e.preventDefault();
        const [sx, sy] = local(e);
        zoomAt(Math.exp(-e.deltaY * 0.0015), sx, sy);
    }, { passive: false });
    $<HTMLButtonElement>("#zoomIn").addEventListener("click", () => zoomAt(1.35, viewW / 2, viewH / 2));
    $<HTMLButtonElement>("#zoomOut").addEventListener("click", () => zoomAt(1 / 1.35, viewW / 2, viewH / 2));

    ghostBtn.addEventListener("click", () => { ghost = !ghost; showStats(); save(); draw(); });
    edgesBtn.addEventListener("click", () => { edgesOnly = !edgesOnly; showStats(); save(); draw(); });
    $<HTMLButtonElement>("#tidyBtn").addEventListener("click", () => { layout(); save(); fit(); });
    $<HTMLButtonElement>("#fitBtn").addEventListener("click", () => fit());
    $<HTMLButtonElement>("#newBtn").addEventListener("click", () => {
        // The puzzle stays on the table until another one is started.
        save();
        openPicker();
    });

    // ---- the clock ----
    const tick = setInterval(() => {
        if (!playing || finished || document.visibilityState !== "visible") return;
        secs++;
        showStats();
        if (secs % 5 === 0) save();
    }, 1000);

    // ---- starting, finishing ----
    async function begin(pic: string, size: number, restore?: Save): Promise<boolean> {
        const img = await pictureCanvas(pic);
        if (!img || !alive) return false;
        image = img; picId = pic; n = size;
        seed = restore?.seed ?? Math.floor(Math.random() * 2 ** 31);
        cut();
        finished = false;
        winEl.classList.add("hidden");
        picker.classList.add("hidden");
        facts.classList.remove("hidden"); tools.classList.remove("hidden"); zoomEl.classList.remove("hidden");
        app.dataset.screen = "play";
        resize();
        if (restore) {
            groups = restore.groups.map((a) => ({ x: a[0], y: a[1], locked: a[2] === 1, pieces: a.slice(3) }));
            secs = restore.secs; ghost = restore.ghost; edgesOnly = restore.edges;
            groupOf = new Array(n * n);
            groups.forEach((g, k) => g.pieces.forEach((i) => (groupOf[i] = k)));
            layoutTableOnly();
        } else {
            groups = [];
            for (let i = 0; i < n * n; i++) groups.push({ x: 0, y: 0, locked: false, pieces: [i] });
            groupOf = groups.map((_, i) => i);
            secs = 0; ghost = n <= 4; edgesOnly = false;
            layout();
        }
        playing = true;
        showStats();
        fit();
        save();
        return true;
    }

    /** The table's size for a restored puzzle, without moving anything. */
    function layoutTableOnly(): void {
        const F = n * P, aspect = Math.max(0.45, Math.min(2.4, viewW / viewH));
        const area = F * F * 3.1;
        const w = Math.max(F * 1.3, Math.sqrt(area * aspect)), h = Math.max(F * 1.3, area / w);
        table = { x: F / 2 - w / 2, y: F / 2 - h / 2, w, h };
    }

    function win(): void {
        finished = true;
        playing = false;
        dropKeep(SAVE_ID);
        playSuccess();
        const key = `jigsaw:best-time-sec:${n}`;
        const before = getHighScore(key);
        updateHighScore(key, secs, "min");
        const tag = `${picId}:${n}`;
        if (!progress.done.includes(tag)) progress.done.push(tag);
        storeProgress(progress);
        const record = before === null || secs < before;
        const pic = picId === "photo" ? "your photo" : PICTURES.find((p) => p.id === picId)?.name ?? "";
        winEl.innerHTML = `<div class="jg-win-card"><h2>🎉 Puzzle done!</h2><p>${pic} · ${n}×${n} (${n * n} pieces)</p><p class="jg-win-time">${fmt(secs)}</p><p>${record ? "🏆 Your fastest " + n + "×" + n + " yet!" : "Your best " + n + "×" + n + ": " + fmt(before ?? secs)}</p><div class="jg-actions"><button id="admire">Admire it</button><button class="jg-start" id="again">Next puzzle</button></div></div>`;
        winEl.classList.remove("hidden");
        winEl.querySelector("#admire")!.addEventListener("click", () => { winEl.classList.add("hidden"); fit(); });
        winEl.querySelector("#again")!.addEventListener("click", () => openPicker());
        ghost = false;
        showStats();
        fit();
    }

    // ---- the picker ----
    const picsEl = $<HTMLDivElement>("#pics"), sizesEl = $<HTMLDivElement>("#sizes"), bestEl = $<HTMLParagraphElement>("#best");
    let choice = { pic: progress.pic, n: progress.n };
    if (choice.pic === "photo" && !photo()) choice.pic = PICTURES[0].id;

    function thumbFor(pic: Picture): HTMLCanvasElement {
        return paintPicture(pic, 160);
    }

    function renderPicker(): void {
        picsEl.innerHTML = "";
        const all: { id: string; name: string; art: () => HTMLElement }[] = PICTURES.map((p) => ({ id: p.id, name: p.name, art: () => thumbFor(p) }));
        const ph = photo();
        if (ph) all.push({ id: "photo", name: "My photo", art: () => { const img = new Image(); img.src = ph; img.alt = ""; return img; } });
        for (const p of all) {
            const b = document.createElement("button");
            b.className = "jg-pic" + (p.id === choice.pic ? " on" : "");
            b.title = p.name;
            const art = p.art();
            art.classList.add("jg-art");
            const name = document.createElement("span");
            name.textContent = p.name;
            b.append(art, name);
            if (progress.done.includes(`${p.id}:${choice.n}`)) {
                const tick = document.createElement("i");
                tick.className = "jg-done";
                tick.textContent = "✓";
                tick.title = `Done at ${choice.n}×${choice.n}`;
                b.append(tick);
            }
            b.addEventListener("click", () => { choice.pic = p.id; renderPicker(); });
            picsEl.append(b);
        }
        sizesEl.innerHTML = "";
        for (const s of SIZES) {
            const b = document.createElement("button");
            b.className = "jg-size" + (s === choice.n ? " on" : "");
            b.innerHTML = `${s}×${s}<small>${s * s}</small>`;
            b.addEventListener("click", () => { choice.n = s; renderPicker(); });
            sizesEl.append(b);
        }
        const best = getHighScore(`jigsaw:best-time-sec:${choice.n}`);
        bestEl.textContent = best !== null ? `Your fastest ${choice.n}×${choice.n}: ${fmt(best)}` : `${choice.n * choice.n} pieces`;
    }

    function openPicker(): void {
        playing = false;
        finished = false;
        image = null; n = 0; groups = [];
        winEl.classList.add("hidden");
        facts.classList.add("hidden"); tools.classList.add("hidden"); zoomEl.classList.add("hidden");
        picker.classList.remove("hidden");
        app.dataset.screen = "pick";
        const left = kept();
        resumeBtn.classList.toggle("hidden", !left);
        if (left) {
            const name = left.pic === "photo" ? "My photo" : PICTURES.find((p) => p.id === left.pic)?.name ?? "";
            const placed = left.groups.reduce((a, g) => a + (g[2] === 1 ? g.length - 3 : 0), 0);
            const away = left.pic === "photo" && !photo();
            resumeBtn.disabled = away;
            resumeBtn.textContent = away
                ? `Your unfinished ${left.n}×${left.n} photo puzzle is on the device that has the photo`
                : `Keep going: ${name} ${left.n}×${left.n}, ${placed} of ${left.n * left.n} placed, ${fmt(left.secs)}`;
        }
        renderPicker();
        draw();
    }

    /** The unfinished puzzle, if there is one and it makes sense. */
    function kept(): Save | null {
        const s = loadKeep<Save>(SAVE_ID);
        const ok = s && SIZES.includes(s.n) && Array.isArray(s.groups) && s.groups.reduce((a, g) => a + g.length - 3, 0) === s.n * s.n;
        return ok ? s : null;
    }

    async function resume(s: Save): Promise<void> {
        if (await begin(s.pic, s.n, s)) return;
        // A photo puzzle needs the photo, which stays on the device it was added on.
        if (alive) openPicker();
    }
    const resumeBtn = $<HTMLButtonElement>("#resumeBtn");
    resumeBtn.addEventListener("click", () => {
        const s = kept();
        if (s) void resume(s);
    });

    $<HTMLButtonElement>("#startBtn").addEventListener("click", async () => {
        const left = kept();
        const placed = left ? left.groups.reduce((a, g) => a + (g[2] === 1 ? g.length - 3 : 0), 0) : 0;
        // Pieces placed in the frame, or joined together on the table.
        if (left && (placed > 0 || left.groups.length < left.n * left.n) && !window.confirm("Start a new puzzle? The one you haven't finished will be put away for good.")) return;
        progress.pic = choice.pic; progress.n = choice.n;
        storeProgress(progress);
        const btn = $<HTMLButtonElement>("#startBtn");
        btn.disabled = true;
        btn.textContent = "Cutting pieces…";
        await new Promise((r) => setTimeout(r, 30));
        const ok = await begin(choice.pic, choice.n);
        btn.disabled = false;
        btn.textContent = "Start puzzle";
        if (!ok) openPicker();
    });

    $<HTMLInputElement>("#photoIn").addEventListener("change", async (e) => {
        const input = e.target as HTMLInputElement;
        const file = input.files?.[0];
        input.value = "";
        if (!file) return;
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.src = url;
        try { await img.decode(); } catch { URL.revokeObjectURL(url); window.alert("That picture couldn't be opened."); return; }
        // Crop the middle square, shrink it, and keep it on this device.
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const out = document.createElement("canvas");
        out.width = out.height = 900;
        out.getContext("2d")!.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 900, 900);
        URL.revokeObjectURL(url);
        let data = out.toDataURL("image/jpeg", 0.85);
        try { localStorage.setItem(PHOTO_KEY, data); }
        catch {
            data = out.toDataURL("image/jpeg", 0.6);
            try { localStorage.setItem(PHOTO_KEY, data); } catch { window.alert("There isn't room to keep that photo on this device."); return; }
        }
        choice.pic = "photo";
        renderPicker();
    });

    // ---- start: resume the puzzle on the table, or show the picker ----
    try {
        const old = JSON.parse(localStorage.getItem(OLD_SAVE_KEY) || "null") as { state?: Save } | null;
        if (old?.state && !kept()) storeKeep(SAVE_ID, old.state);
        localStorage.removeItem(OLD_SAVE_KEY);
    } catch { /* nothing to move over */ }
    openPicker();
    const saved = kept();
    if (saved) void resume(saved);

    // The "Reset progress" button (added after mount) goes at the bottom of the picker.
    const moveReset = setTimeout(() => {
        const reset = shadow.querySelector(".progress-reset");
        if (reset) picker.append(reset);
    }, 0);

    const onVis = (): void => { if (document.visibilityState === "hidden") save(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", save);

    return () => {
        save();
        alive = false;
        clearInterval(tick);
        clearTimeout(moveReset);
        ro.disconnect();
        document.removeEventListener("visibilitychange", onVis);
        window.removeEventListener("pagehide", save);
        if (frameReq) cancelAnimationFrame(frameReq);
    };
}
