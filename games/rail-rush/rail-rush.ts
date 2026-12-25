import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { loadKeep, storeKeep } from "../../shared/keep-save";
import { playSuccess, playFail, playPop, playThud } from "../../shared/sound";
import { createPause } from "../../shared/pause";

// Rail Rush. Coloured trains roll out of the tunnel one after another. Tap
// the switches to send each one down the right branch to the station of
// its own colour. Three wrong arrivals and the level is lost. Each level
// is a fixed track layout (the same every time you play it) with more
// stations, faster trains and shorter gaps as you go.

const W = 800;
const H = 500;
const LEVELS = 30;
const SAVE_ID = "rail-rush";
const STATION_X = W - 96;
const ROOT_X = 120;
const CAR_GAP = 17;

const COLORS = ["#ef4444", "#3b82f6", "#22c55e", "#eab308", "#a855f7", "#f97316", "#ec4899", "#14b8a6"];

interface Pt { x: number; y: number }
interface Node { x: number; y: number; depth: number; kids: Node[]; on: number; color: number; leaf: boolean }
interface Train { color: number; path: Pt[]; lens: number[]; d: number; at: Node; cars: number }
interface Progress { unlocked: number; stars: number[] }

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

function levelSpec(i: number): { leaves: number; trains: number; speed: number; gap: number; depth: number } {
    return {
        leaves: Math.min(8, 2 + Math.floor(i / 3)),
        trains: 8 + Math.floor(i * 0.8),
        speed: 1.15 + i * 0.035,
        gap: Math.max(62, 175 - i * 4),
        depth: i < 6 ? 3 : 4,
    };
}

/** Grows a random binary tree with the given number of stations. */
function buildTrack(level: number): { root: Node; switches: Node[]; leaves: Node[] } {
    const spec = levelSpec(level);
    const rand = rng(level * 7919 + 13);
    const root: Node = { x: 0, y: 0, depth: 0, kids: [], on: 0, color: 0, leaf: true };
    let leaves = [root];
    while (leaves.length < spec.leaves) {
        const can = leaves.filter((n) => n.depth < spec.depth);
        const n = can[Math.floor(rand() * can.length)];
        n.leaf = false;
        n.kids = [0, 1].map(() => ({ x: 0, y: 0, depth: n.depth + 1, kids: [], on: 0, color: 0, leaf: true }));
        leaves = [];
        const walk = (m: Node): void => { if (m.leaf) leaves.push(m); else m.kids.forEach(walk); };
        walk(root);
    }
    // Stations down the right side, switches in columns by depth.
    const colW = (STATION_X - 70 - ROOT_X) / Math.max(1, spec.depth - 1);
    const top = 56, span = H - 112;
    leaves.forEach((l, k) => { l.x = STATION_X; l.y = leaves.length === 1 ? H / 2 : top + (span * k) / (leaves.length - 1); });
    const switches: Node[] = [];
    const place = (n: Node): void => {
        if (n.leaf) return;
        n.kids.forEach(place);
        n.x = ROOT_X + n.depth * colW;
        n.y = (n.kids[0].y + n.kids[1].y) / 2;
        n.on = rand() < 0.5 ? 0 : 1;
        switches.push(n);
    };
    place(root);
    // Shuffle colours over the stations.
    const cols = COLORS.map((_, k) => k).slice(0, leaves.length);
    for (let k = cols.length - 1; k > 0; k--) { const j = Math.floor(rand() * (k + 1)); [cols[k], cols[j]] = [cols[j], cols[k]]; }
    leaves.forEach((l, k) => { l.color = cols[k]; });
    return { root, switches, leaves };
}

function edge(a: Pt, b: Pt): Pt[] {
    if (Math.abs(a.y - b.y) < 1) return [a, b];
    const lead = Math.min(22, (b.x - a.x) * 0.2);
    return [a, { x: a.x + lead, y: a.y }, { x: b.x - lead - 10, y: b.y }, b];
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Rail Rush</h1>
    <p id="hint">Tap a switch to flip it · send every train to the station of its colour</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">All aboard!</p>
                <button id="actionBtn" class="btn-success">Play</button>
                <p class="levels-label">Levels</p>
                <div class="level-grid" id="levelGrid"></div>
            </div>
        </div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render());
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const popupMessage = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const levelGrid = $<HTMLDivElement>(shadow, "#levelGrid");

    const loaded = loadKeep<Progress>(SAVE_ID);
    const progress: Progress = {
        unlocked: Math.min(LEVELS - 1, loaded?.unlocked ?? 0),
        stars: Array.from({ length: LEVELS }, (_, i) => loaded?.stars?.[i] ?? 0),
    };
    let level = progress.unlocked;
    let track = buildTrack(level);
    let trains: Train[] = [];
    let sent = 0, good = 0, bad = 0, total = 0;
    let gapLeft = 0;
    let running = false;
    let flashes: { x: number; y: number; ok: boolean; t: number }[] = [];
    let queue: number[] = [];
    let raf = 0, last = 0, acc = 0, frame = 0;
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), {
        isActive: () => running,
        levels: {
            count: () => LEVELS,
            current: () => level,
            open: (i) => i <= progress.unlocked,
            mark: (i) => "★".repeat(progress.stars[i]),
            pick: (i) => { level = i; loadLevel(); start(); },
            grid: () => { drawLevels(); return levelGrid; },
        },
    });

    function drawLevels(): void {
        levelGrid.innerHTML = "";
        for (let i = 0; i < LEVELS; i++) {
            const b = document.createElement("button");
            b.className = "level-btn" + (i === level ? " active" : "");
            const s = progress.stars[i];
            b.textContent = `${i + 1} ${s ? "★".repeat(s) + "☆".repeat(3 - s) : ""}`.trim();
            b.disabled = i > progress.unlocked;
            b.addEventListener("click", () => { level = i; loadLevel(); start(); });
            levelGrid.appendChild(b);
        }
    }

    function loadLevel(): void {
        track = buildTrack(level);
        trains = [];
        flashes = [];
        sent = good = bad = 0;
        const spec = levelSpec(level);
        total = spec.trains;
        // Every station gets at least one train, the rest are random.
        queue = track.leaves.map((l) => l.color);
        while (queue.length < total) queue.push(track.leaves[Math.floor(Math.random() * track.leaves.length)].color);
        for (let k = queue.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [queue[k], queue[j]] = [queue[j], queue[k]]; }
        gapLeft = 60;
    }

    function start(): void {
        loadLevel();
        running = true;
        popup.classList.add("hidden");
    }

    function finish(): void {
        running = false;
        const won = bad < 3;
        if (won) {
            const stars = bad === 0 ? 3 : bad === 1 ? 2 : 1;
            progress.stars[level] = Math.max(progress.stars[level], stars);
            if (level === progress.unlocked && progress.unlocked < LEVELS - 1) progress.unlocked++;
            storeKeep(SAVE_ID, progress);
            playSuccess();
            popupMessage.textContent = level === LEVELS - 1
                ? `Every line delivered! ${"★".repeat(stars)}`
                : `Level ${level + 1} done: ${good} of ${total} on time ${"★".repeat(stars)}`;
            if (level < LEVELS - 1) level++;
            actionBtn.textContent = `Play level ${level + 1}`;
        } else {
            // Lost: the same level starts again by itself.
            playFail();
            window.setTimeout(() => { if (!running && popup.classList.contains("hidden")) start(); }, 900);
            return;
        }
        loadLevel();
        drawLevels();
        setTimeout(() => popup.classList.remove("hidden"), 500);
    }

    function spawn(): void {
        const color = queue[sent++];
        const r = track.root;
        const path = [{ x: -40, y: r.y }, { x: r.x, y: r.y }];
        trains.push({ color, path, lens: lengths(path), d: 0, at: r, cars: 3 });
        playPop();
    }

    function lengths(p: Pt[]): number[] {
        const out = [0];
        for (let k = 1; k < p.length; k++) out.push(out[k - 1] + Math.hypot(p[k].x - p[k - 1].x, p[k].y - p[k - 1].y));
        return out;
    }
    function pointAt(t: Train, d: number): Pt & { a: number } {
        const L = t.lens;
        if (d <= 0) return { ...t.path[0], a: 0 };
        let k = 1;
        while (k < L.length - 1 && L[k] < d) k++;
        const a = t.path[k - 1], b = t.path[k];
        const f = Math.min(1, (d - L[k - 1]) / Math.max(0.001, L[k] - L[k - 1]));
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, a: Math.atan2(b.y - a.y, b.x - a.x) };
    }

    function step(): void {
        frame++;
        flashes = flashes.filter((f) => --f.t > 0);
        if (!running) return;
        const spec = levelSpec(level);
        if (sent < total && --gapLeft <= 0) { spawn(); gapLeft = spec.gap; }
        for (const t of trains) {
            t.d += spec.speed;
            const end = t.lens[t.lens.length - 1];
            if (t.d < end) continue;
            if (t.at.leaf) {
                const ok = t.at.color === t.color;
                if (ok) { good++; playSuccess(); } else { bad++; playThud(); }
                flashes.push({ x: t.at.x + 40, y: t.at.y, ok, t: 40 });
                t.cars = -1;
                continue;
            }
            // Reached a switch: take whichever way it's set now.
            const next = t.at.kids[t.at.on];
            const seg = edge(t.at, next);
            t.path.push(...seg.slice(1));
            t.lens = lengths(t.path);
            t.at = next;
        }
        trains = trains.filter((t) => t.cars > 0);
        if (bad >= 3 || (sent === total && trains.length === 0)) finish();
    }

    function tap(e: PointerEvent): void {
        if (!running) return;
        const rect = canvas.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * W;
        const y = ((e.clientY - rect.top) / rect.height) * H;
        let best: Node | null = null, bd = 48;
        for (const s of track.switches) {
            const d = Math.hypot(s.x - x, s.y - y);
            if (d < bd) { bd = d; best = s; }
        }
        if (best) { best.on = 1 - best.on; playPop(); }
    }

    // --- drawing ---------------------------------------------------------------

    function rails(p: Pt[], color: string, width: number): void {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(p[0].x, p[0].y);
        for (const q of p.slice(1)) ctx.lineTo(q.x, q.y);
        ctx.stroke();
    }

    function shape(k: number, x: number, y: number, s: number): void {
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        if (k === 0) ctx.arc(x, y, s, 0, Math.PI * 2);
        else if (k === 1) ctx.rect(x - s, y - s, s * 2, s * 2);
        else if (k === 2) { ctx.moveTo(x, y - s * 1.1); ctx.lineTo(x + s, y + s * 0.8); ctx.lineTo(x - s, y + s * 0.8); }
        else if (k === 3) { ctx.moveTo(x, y - s * 1.2); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s * 1.2); ctx.lineTo(x - s, y); }
        else if (k === 4) { ctx.rect(x - s, y - s * 0.35, s * 2, s * 0.7); ctx.rect(x - s * 0.35, y - s, s * 0.7, s * 2); }
        else if (k === 5) { ctx.arc(x, y, s, 0, Math.PI * 2); ctx.arc(x, y, s * 0.45, 0, Math.PI * 2, true); }
        else if (k === 6) { for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i * 4 * Math.PI) / 5; ctx.lineTo(x + Math.cos(a) * s * 1.2, y + Math.sin(a) * s * 1.2); } }
        else { for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; ctx.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s); } }
        ctx.closePath();
        ctx.fill("evenodd");
    }

    function render(): void {
        // Grass with little tufts.
        ctx.fillStyle = "#8fcf6e";
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = "#7cbd5c";
        for (let k = 0; k < 60; k++) { const x = (k * 137) % W, y = (k * 89) % H; ctx.fillRect(x, y, 6, 3); }
        // Track: sleepers then rails, inactive branches dimmer.
        const r = track.root;
        const all: [Pt[], boolean][] = [[[{ x: 0, y: r.y }, { x: r.x, y: r.y }], true]];
        const walk = (n: Node, live: boolean): void => {
            if (n.leaf) return;
            n.kids.forEach((c, k) => { all.push([edge(n, c), live && k === n.on]); walk(c, live && k === n.on); });
        };
        walk(r, true);
        for (const [p] of all) { ctx.setLineDash([3, 8]); rails(p, "#6b4a2b", 16); }
        ctx.setLineDash([]);
        for (const [p, live] of all) if (!live) rails(p, "#64748b", 6);
        for (const [p, live] of all) if (live) rails(p, "#1e293b", 7);
        // Tunnel
        ctx.fillStyle = "#57534e";
        ctx.beginPath();
        ctx.roundRect(-20, r.y - 34, 64, 68, 30);
        ctx.fill();
        ctx.fillStyle = "#1c1917";
        ctx.beginPath();
        ctx.roundRect(-20, r.y - 22, 50, 44, 22);
        ctx.fill();
        // Stations
        for (const l of track.leaves) {
            ctx.fillStyle = COLORS[l.color];
            ctx.strokeStyle = "#1e293b";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.roundRect(l.x + 4, l.y - 22, 78, 44, 8);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#1e293b";
            ctx.beginPath();
            ctx.moveTo(l.x, l.y - 22);
            ctx.lineTo(l.x + 43, l.y - 38);
            ctx.lineTo(l.x + 86, l.y - 22);
            ctx.closePath();
            ctx.fill();
            shape(l.color, l.x + 43, l.y, 11);
        }
        // Switch buttons
        for (const s of track.switches) {
            const to = s.kids[s.on];
            const a = Math.atan2(to.y - s.y, Math.max(40, to.x - s.x));
            ctx.fillStyle = "#fff";
            ctx.strokeStyle = "#1e293b";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(s.x, s.y, 17, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.save();
            ctx.translate(s.x, s.y);
            ctx.rotate(a);
            ctx.fillStyle = "#1e293b";
            ctx.beginPath();
            ctx.moveTo(11, 0);
            ctx.lineTo(-5, -8);
            ctx.lineTo(-5, 8);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }
        // Trains: engine first, cars trailing along the track behind it.
        for (const t of trains) {
            for (let c = t.cars - 1; c >= 0; c--) {
                const p = pointAt(t, t.d - c * CAR_GAP);
                if (p.x < -20) continue;
                ctx.save();
                ctx.translate(p.x, p.y);
                ctx.rotate(p.a);
                ctx.fillStyle = COLORS[t.color];
                ctx.strokeStyle = "#1e293b";
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.roundRect(-7, -8, c === 0 ? 18 : 14, 16, c === 0 ? [3, 8, 8, 3] : 3);
                ctx.fill();
                ctx.stroke();
                if (c === 0) shape(t.color, 1, 0, 4.5);
                ctx.restore();
            }
        }
        for (const f of flashes) {
            ctx.globalAlpha = Math.min(1, f.t / 15);
            ctx.font = canvasFont(26, 900);
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.lineWidth = 5;
            ctx.strokeStyle = "#1e293b";
            const y = f.y - 30 - (40 - f.t);
            ctx.strokeText(f.ok ? "✓" : "✗", f.x, y);
            ctx.fillStyle = f.ok ? "#4ade80" : "#f87171";
            ctx.fillText(f.ok ? "✓" : "✗", f.x, y);
        }
        ctx.globalAlpha = 1;
        // HUD
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.font = canvasFont(18, 800);
        ctx.fillStyle = "rgba(15,23,42,.75)";
        ctx.beginPath();
        ctx.roundRect(W / 2 - 150, 8, 300, 32, 16);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.fillText(`Level ${level + 1} · ${good}/${total} · ${"✗".repeat(bad)}${"○".repeat(3 - bad)}`, W / 2, 25);
    }

    function loop(t: number): void {
        raf = requestAnimationFrame(loop);
        if (pause.paused) { last = 0; return; }
        if (!last) last = t;
        acc = Math.min(acc + (t - last), 100);
        last = t;
        while (acc >= 1000 / 60) { step(); acc -= 1000 / 60; }
        render();
    }

    canvas.addEventListener("pointerdown", tap);
    actionBtn.addEventListener("click", () => start());
    loadLevel();
    drawLevels();
    popupMessage.textContent = progress.unlocked > 0 ? `Level ${level + 1} is next.` : "All aboard!";
    actionBtn.textContent = `Play level ${level + 1}`;
    raf = requestAnimationFrame(loop);
    // Lets automated checks see the trains and switches.
    Object.defineProperty(canvas, "probe", {
        value: () => ({ running, level, good, bad, sent, total, switches: track.switches.map((s) => ({ x: s.x, y: s.y, on: s.on })) }),
    });
    Object.defineProperty(canvas, "solve", {
        // Sets every switch for the leading unrouted train; used by the bot.
        value: () => {
            const t = trains.find((q) => !q.at.leaf);
            if (!t) return;
            const want = track.leaves.find((l) => l.color === t.color);
            const pathTo = (n: Node): Node[] | null => n === want ? [n] : n.leaf ? null : (() => { for (const c of n.kids) { const p = pathTo(c); if (p) return [n, ...p]; } return null; })();
            const p = pathTo(t.at);
            if (!p) return;
            for (let k = 0; k < p.length - 1; k++) p[k].on = p[k].kids.indexOf(p[k + 1]);
        },
    });

    return () => {
        running = false;
        cancelAnimationFrame(raf);
        pause.destroy();
        canvas.removeEventListener("pointerdown", tap);
        destroyCanvas();
    };
}
