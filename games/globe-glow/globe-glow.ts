import { $ } from "../../src/dom";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { wireDifficultyButtons, type Difficulty } from "../../shared/difficulty";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { setupResponsiveCanvas } from "../../shared/canvas-theme";
import { LANDS, findLand, suggestLands, borderKm, type Land, type Vec } from "./globe-data";

// Globe Glow: find the hidden country on a spinning 3D globe. Every guess
// lights up on the map, glowing from icy blue (far away) to hot red (right
// next door), measured border to border. Fewer guesses is better.

const SAVE_ID = "globe-glow";
const BEST_KEY = "voidly-progress:globe-glow:best";
const HINT_COST = 3; // the continent hint counts as this many guesses
const FAR_KM = 9000; // this far (or more) is fully cold

const TIERS: Record<Difficulty, number> = { easy: 1, medium: 2, hard: 3 };

const TEMPLATE = `
<div class="page-shell">
    <h1>Globe Glow</h1>
    <p id="hint">Find the hidden country. Guesses glow red when you're close, blue when you're far.</p>
    <div class="gg-board" id="board">
        <div class="gg-top">
            <span id="countText">Guesses 0</span>
            <span id="closeText">Closest --</span>
            <span id="bestText" class="high-score">Best --</span>
        </div>
        <div class="gg-globe-wrap">
            <canvas id="globe" width="600" height="600" aria-label="Globe. Drag to spin, pinch or scroll to zoom."></canvas>
            <div class="gg-tip" id="tip"></div>
            <div class="gg-legend" aria-hidden="true"><span>Far</span><i></i><span>Close</span></div>
        </div>
        <div class="gg-guess-row">
            <div class="gg-input-wrap">
                <input id="guessInput" type="text" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="Type a country…" aria-label="Your guess">
                <div class="gg-suggest" id="suggest"></div>
            </div>
            <button id="guessBtn">Guess</button>
        </div>
        <div class="gg-actions">
            <button id="hintBtn" class="gg-small">Continent hint (+${HINT_COST})</button>
            <button id="giveUpBtn" class="gg-small btn-danger">Give up</button>
        </div>
        <ul class="gg-guesses" id="guesses"></ul>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupTitle" class="gg-popup-title">Light up the globe</p>
                <p id="popupMessage">A country is hidden somewhere on Earth. Guess any country to see how warm you are.</p>
                <p id="popupBest" class="high-score"></p>
                <div class="controls-row">
                    <button id="diffEasyBtn" class="mode-btn">Easy</button>
                    <button id="diffMediumBtn" class="mode-btn">Medium</button>
                    <button id="diffHardBtn" class="mode-btn">Hard</button>
                </div>
                <button id="startBtn" class="btn-danger">Start</button>
            </div>
        </div>
    </div>
</div>
`;

interface Saved {
    difficulty: Difficulty;
    target: string;
    guesses: string[];
    hint: boolean;
    over: boolean;
    won: boolean;
    yaw: number;
    pitch: number;
    zoom: number;
}

interface Guess { land: Land; km: number }

/** 0 = right there (red) … 1 = far away (blue). */
const warmth = (km: number): number => Math.min(1, Math.sqrt(km / FAR_KM));

/** Hot red → orange → pale → cold blue. */
function glowColor(km: number, alpha = 1): string {
    const t = warmth(km);
    const stops: [number, number, number, number][] = [
        [0, 239, 35, 35],
        [0.3, 249, 115, 22],
        [0.52, 250, 204, 21],
        [0.7, 186, 230, 253],
        [1, 37, 99, 235],
    ];
    let i = 0;
    while (i < stops.length - 2 && t > stops[i + 1][0]) i++;
    const [t0, r0, g0, b0] = stops[i], [t1, r1, g1, b1] = stops[i + 1];
    const k = (t - t0) / (t1 - t0);
    const mix = (a: number, b: number): number => Math.round(a + (b - a) * k);
    return `rgba(${mix(r0, r1)}, ${mix(g0, g1)}, ${mix(b0, b1)}, ${alpha})`;
}

const fmtKm = (km: number): string => km < 1 ? "touching" : `${Math.round(km).toLocaleString()} km`;
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#globe");
    const tip = $<HTMLDivElement>(shadow, "#tip");
    const guessesEl = $<HTMLUListElement>(shadow, "#guesses");
    const input = $<HTMLInputElement>(shadow, "#guessInput");
    const suggestEl = $<HTMLDivElement>(shadow, "#suggest");
    const guessBtn = $<HTMLButtonElement>(shadow, "#guessBtn");
    const hintBtn = $<HTMLButtonElement>(shadow, "#hintBtn");
    const giveUpBtn = $<HTMLButtonElement>(shadow, "#giveUpBtn");
    const countText = $<HTMLSpanElement>(shadow, "#countText");
    const closeText = $<HTMLSpanElement>(shadow, "#closeText");
    const bestText = $<HTMLSpanElement>(shadow, "#bestText");
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const popupTitle = $<HTMLParagraphElement>(shadow, "#popupTitle");
    const popupMessage = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const popupBest = $<HTMLParagraphElement>(shadow, "#popupBest");
    const startBtn = $<HTMLButtonElement>(shadow, "#startBtn");

    let difficulty: Difficulty = "medium";
    let target: Land = LANDS.find((l) => l.target)!;
    let guesses: Guess[] = [];
    let hint = false;
    let over = true; // no game running (popup showing, or the answer is shown)
    let won = false;
    let started = false; // a game has been played since the page opened
    let pick = -1;
    let shown = 0; // guess rows already on screen (only new ones animate)

    // View: yaw spins around the poles, pitch tilts north/south.
    let yaw = 0.3, pitch = 0.35, zoom = 1;
    let goal: { yaw: number; pitch: number } | null = null;
    let spin = true; // idle spin until you touch the globe
    let dirty = true;
    let focus: Land | null = null; // country with a name label
    let pulse = 0;

    // A round globe only needs a square: a wider canvas would just add empty space.
    const view = setupResponsiveCanvas(canvas, 600, 600, () => { dirty = true; });
    const ctx = view.ctx;

    // --- Difficulty and best -------------------------------------------------

    const highlight = wireDifficultyButtons(
        {
            easy: $<HTMLButtonElement>(shadow, "#diffEasyBtn"),
            medium: $<HTMLButtonElement>(shadow, "#diffMediumBtn"),
            hard: $<HTMLButtonElement>(shadow, "#diffHardBtn"),
        },
        (d) => {
            difficulty = d;
            highlight(d);
            showBest();
        },
    );
    const bestKey = (): string => `${BEST_KEY}:${difficulty}`;
    function loadBest(): number | null {
        const v = Number(localStorage.getItem(bestKey()));
        return Number.isFinite(v) && v > 0 ? v : null;
    }
    function showBest(): void {
        const b = loadBest();
        bestText.textContent = `Best ${b ?? "--"}`;
        popupBest.textContent = b ? `Best (${difficulty}): found in ${b} ${b === 1 ? "guess" : "guesses"}` : `Best (${difficulty}): --`;
    }

    const cost = (): number => guesses.length + (hint ? HINT_COST : 0);

    function persist(): void {
        if (!started || over) { clearGame(SAVE_ID); return; }
        saveGame<Saved>(SAVE_ID, {
            difficulty, target: target.name, guesses: guesses.map((g) => g.land.name),
            hint, over, won, yaw, pitch, zoom,
        });
    }

    // --- Globe drawing ---------------------------------------------------------

    function rotate(v: Vec): Vec {
        // Spin around the y (polar) axis, then tilt around x.
        const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
        const x = v[0] * cy - v[2] * sy;
        const z1 = v[0] * sy + v[2] * cy;
        const y = v[1] * cp - z1 * sp;
        const z = v[1] * sp + z1 * cp;
        return [x, y, z];
    }

    // Drawn straight in backing-buffer pixels, so the globe always matches
    // the canvas's real size whatever shape the page fitter gives it.
    const dpr = (): number => window.devicePixelRatio || 1;
    const layout = (): { cx: number; cy: number; r: number } => {
        const w = canvas.width, h = canvas.height;
        return { cx: w / 2, cy: h / 2, r: Math.min(w, h) * 0.44 * zoom };
    };

    /** Path of a country on the visible side; points on the far side are pulled to the rim. */
    function landPath(land: Land, cx: number, cy: number, r: number): Path2D | null {
        const path = new Path2D();
        let any = false;
        for (const ring of land.rings) {
            let front = false;
            const pts: [number, number][] = [];
            for (const v of ring) {
                const [x, y, z] = rotate(v);
                if (z > 0) {
                    front = true;
                    pts.push([cx + x * r, cy - y * r]);
                } else {
                    const l = Math.hypot(x, y) || 1;
                    pts.push([cx + (x / l) * r, cy - (y / l) * r]);
                }
            }
            if (!front) continue;
            any = true;
            path.moveTo(pts[0][0], pts[0][1]);
            for (let i = 1; i < pts.length; i++) path.lineTo(pts[i][0], pts[i][1]);
            path.closePath();
        }
        return any ? path : null;
    }

    let paths = new Map<Land, Path2D>();

    function draw(): void {
        const w = canvas.width, h = canvas.height, px = dpr();
        const { cx, cy, r } = layout();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, w, h);

        // Atmosphere glow.
        const halo = ctx.createRadialGradient(cx, cy, r * 0.95, cx, cy, r * 1.14);
        halo.addColorStop(0, "rgba(96, 165, 250, 0.45)");
        halo.addColorStop(1, "rgba(96, 165, 250, 0)");
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 1.14, 0, Math.PI * 2);
        ctx.fill();

        // Ocean.
        const sea = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
        sea.addColorStop(0, "#1e4f8f");
        sea.addColorStop(1, "#0b1d3f");
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = sea;
        ctx.fill();
        ctx.clip();

        // Graticule: every 30 degrees.
        ctx.strokeStyle = "rgba(147, 197, 253, 0.13)";
        ctx.lineWidth = px;
        const line = (pts: Vec[]): void => {
            ctx.beginPath();
            let pen = false;
            for (const v of pts) {
                const [x, y, z] = rotate(v);
                if (z <= 0) { pen = false; continue; }
                if (pen) ctx.lineTo(cx + x * r, cy - y * r);
                else ctx.moveTo(cx + x * r, cy - y * r);
                pen = true;
            }
            ctx.stroke();
        };
        const deg = Math.PI / 180;
        for (let lat = -60; lat <= 60; lat += 30) {
            const pts: Vec[] = [];
            for (let lon = -180; lon <= 180; lon += 6) pts.push([Math.cos(lat * deg) * Math.sin(lon * deg), Math.sin(lat * deg), Math.cos(lat * deg) * Math.cos(lon * deg)]);
            line(pts);
        }
        for (let lon = -180; lon < 180; lon += 30) {
            const pts: Vec[] = [];
            for (let lat = -90; lat <= 90; lat += 6) pts.push([Math.cos(lat * deg) * Math.sin(lon * deg), Math.sin(lat * deg), Math.cos(lat * deg) * Math.cos(lon * deg)]);
            line(pts);
        }

        // Land.
        const guessed = new Map(guesses.map((g) => [g.land, g]));
        paths = new Map();
        for (const land of LANDS) {
            const p = landPath(land, cx, cy, r);
            if (!p) continue;
            paths.set(land, p);
            const g = guessed.get(land);
            const isTarget = land === target && (won || (over && started));
            if (isTarget) {
                ctx.fillStyle = won ? `hsl(${140 + Math.sin(pulse) * 8}, 75%, ${52 + Math.sin(pulse) * 6}%)` : "#22c55e";
            } else if (g) {
                ctx.fillStyle = glowColor(g.km);
            } else if (hint && land.continent === target.continent && !over) {
                ctx.fillStyle = "#6b7d74";
            } else {
                ctx.fillStyle = "#4b5563";
            }
            ctx.fill(p, "evenodd");
            ctx.strokeStyle = g || isTarget ? "rgba(255, 255, 255, 0.85)" : "rgba(15, 23, 42, 0.55)";
            ctx.lineWidth = (g || isTarget ? 1.4 : 0.6) * px;
            ctx.stroke(p);
        }

        // Shading: light from the top left, darker towards the rim.
        const shade = ctx.createRadialGradient(cx - r * 0.4, cy - r * 0.45, r * 0.05, cx, cy, r * 1.02);
        shade.addColorStop(0, "rgba(255, 255, 255, 0.16)");
        shade.addColorStop(0.55, "rgba(255, 255, 255, 0)");
        shade.addColorStop(1, "rgba(0, 0, 20, 0.5)");
        ctx.fillStyle = shade;
        ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        ctx.restore();

        // Name label on the focused country (latest guess or a tapped one).
        if (focus) {
            const [x, y, z] = rotate(focus.centre);
            if (z > 0.05) {
                const sx = cx + x * r, sy = cy - y * r;
                const g = guessed.get(focus);
                const label = g && focus !== target ? `${focus.name} · ${fmtKm(g.km)}` : focus === target && won ? `🎯 ${focus.name}` : focus.name;
                ctx.font = `700 ${Math.round(14 * px)}px "Fredoka", "Segoe UI", Arial, sans-serif`;
                const tw = ctx.measureText(label).width, pad = 8 * px, bh = 26 * px;
                const bx = Math.max(6 * px, Math.min(w - tw - pad * 2 - 6 * px, sx - tw / 2 - pad));
                const by = Math.max(6 * px, sy - bh - 12 * px);
                ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
                ctx.beginPath();
                ctx.roundRect(bx, by, tw + pad * 2, bh, 8 * px);
                ctx.fill();
                ctx.strokeStyle = g && focus !== target ? glowColor(g.km) : "#22c55e";
                ctx.lineWidth = 2 * px;
                ctx.stroke();
                ctx.fillStyle = "#f8fafc";
                ctx.textBaseline = "middle";
                ctx.fillText(label, bx + pad, by + bh / 2 + px);
                ctx.beginPath();
                ctx.arc(sx, sy, 3.5 * px, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }

    /** Turn the globe so a country faces you. */
    function aim(land: Land): void {
        const [x, y, z] = land.centre;
        let ty = Math.atan2(x, z);
        const tp = Math.max(-1.2, Math.min(1.2, Math.atan2(y, Math.hypot(x, z))));
        // Take the short way round.
        while (ty - yaw > Math.PI) ty -= Math.PI * 2;
        while (ty - yaw < -Math.PI) ty += Math.PI * 2;
        goal = { yaw: ty, pitch: tp };
        spin = false;
    }

    let raf = 0;
    let last = performance.now();
    function frame(now: number): void {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        if (goal) {
            const k = 1 - Math.pow(0.002, dt);
            yaw += (goal.yaw - yaw) * k;
            pitch += (goal.pitch - pitch) * k;
            if (Math.abs(goal.yaw - yaw) < 0.002 && Math.abs(goal.pitch - pitch) < 0.002) { goal = null; persist(); }
            dirty = true;
        } else if (spin && !dragging) {
            yaw -= dt * 0.18;
            dirty = true;
        }
        if (won) { pulse += dt * 4; dirty = true; }
        if (dirty && !document.hidden) {
            dirty = false;
            draw();
        }
        raf = requestAnimationFrame(frame);
    }

    // --- Drag to spin, pinch / wheel to zoom, tap for a name -------------------

    const pointers = new Map<number, { x: number; y: number }>();
    let dragging = false, moved = 0, pinchStart = 0, zoomStart = 1;

    const toLogical = (e: PointerEvent | WheelEvent): { x: number; y: number } => {
        const rect = canvas.getBoundingClientRect();
        return { x: ((e.clientX - rect.left) / rect.width) * canvas.width, y: ((e.clientY - rect.top) / rect.height) * canvas.height };
    };
    const pinchDist = (): number => {
        const [a, b] = [...pointers.values()];
        return Math.hypot(a.x - b.x, a.y - b.y);
    };

    function onDown(e: PointerEvent): void {
        canvas.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        dragging = true;
        moved = 0;
        spin = false;
        goal = null;
        if (pointers.size === 2) { pinchStart = pinchDist(); zoomStart = zoom; }
    }
    function onMove(e: PointerEvent): void {
        const p = pointers.get(e.pointerId);
        if (!p) return;
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        p.x = e.clientX;
        p.y = e.clientY;
        if (pointers.size >= 2) {
            zoom = Math.max(1, Math.min(4, zoomStart * (pinchDist() / (pinchStart || 1))));
            moved += 10;
        } else {
            const rect = canvas.getBoundingClientRect();
            const per = (Math.PI / (rect.height * 0.88 * zoom)) * 1.1;
            yaw -= dx * per;
            pitch = Math.max(-1.35, Math.min(1.35, pitch + dy * per));
            moved += Math.abs(dx) + Math.abs(dy);
        }
        dirty = true;
    }
    function onUp(e: PointerEvent): void {
        if (!pointers.has(e.pointerId)) return;
        pointers.delete(e.pointerId);
        if (pointers.size === 0) {
            dragging = false;
            if (moved < 6) tapAt(toLogical(e));
            persist();
        }
    }
    function onWheel(e: WheelEvent): void {
        e.preventDefault();
        zoom = Math.max(1, Math.min(4, zoom * Math.exp(-e.deltaY * 0.0015)));
        spin = false;
        dirty = true;
    }
    function tapAt(p: { x: number; y: number }): void {
        const { cx, cy, r } = layout();
        if (Math.hypot(p.x - cx, p.y - cy) > r) { focus = null; dirty = true; return; }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        let hit: Land | null = null;
        for (const [land, path] of paths) {
            if (ctx.isPointInPath(path, p.x, p.y, "evenodd")) { hit = land; break; }
        }
        // Only guessed countries (and the answer once shown) give their name away.
        const known = hit && (guesses.some((g) => g.land === hit) || (over && started && hit === target));
        focus = known ? hit : null;
        dirty = true;
    }

    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });

    // --- Guess list and status ---------------------------------------------------

    function renderList(): void {
        countText.textContent = `Guesses ${cost()}`;
        const best = guesses.filter((g) => g.land !== target).reduce<Guess | null>((b, g) => (!b || g.km < b.km ? g : b), null);
        closeText.textContent = won ? "Found it!" : best ? `Closest ${fmtKm(best.km)}` : "Closest --";
        closeText.style.color = won ? "#4ade80" : best ? glowColor(best.km) : "";
        hintBtn.disabled = over || hint;
        hintBtn.textContent = hint ? `Continent: ${target.continent}` : `Continent hint (+${HINT_COST})`;
        giveUpBtn.disabled = over;
        input.disabled = over;
        guessBtn.disabled = over;

        const sorted = [...guesses].sort((a, b) => a.km - b.km);
        const latest = guesses[guesses.length - 1];
        guessesEl.innerHTML = "";
        if (over && started) {
            const li = document.createElement("li");
            li.className = "gg-result";
            li.innerHTML = won
                ? `<span>🎯 <b>${esc(target.name)}</b> in ${cost()} ${cost() === 1 ? "guess" : "guesses"}</span><button id="againBtn">Play again</button>`
                : `<span>It was <b>${esc(target.name)}</b></span><button id="againBtn">Play again</button>`;
            li.querySelector("button")!.addEventListener("click", showMenu);
            guessesEl.appendChild(li);
        }
        for (const g of sorted) {
            const li = document.createElement("li");
            if (g === latest && guesses.length > shown) li.classList.add("gg-new");
            if (g.land === target) li.classList.add("gg-hit");
            const pct = Math.round((1 - warmth(g.km)) * 100);
            li.innerHTML = g.land === target
                ? `<span class="gg-name">${esc(g.land.name)}</span><span class="gg-km">🎯</span>`
                : `<span class="gg-chip" style="background:${glowColor(g.km)}"></span><span class="gg-name">${esc(g.land.name)}</span>`
                + `<span class="gg-km">${fmtKm(g.km)}</span><span class="gg-bar"><i style="width:${Math.max(4, pct)}%;background:${glowColor(g.km)}"></i></span>`;
            li.addEventListener("click", () => { focus = g.land; aim(g.land); dirty = true; });
            guessesEl.appendChild(li);
        }
        shown = guesses.length;
        dirty = true;
    }

    let flashTimer = 0;
    function flash(text: string): void {
        tip.textContent = text;
        tip.classList.add("show");
        window.clearTimeout(flashTimer);
        flashTimer = window.setTimeout(() => tip.classList.remove("show"), 1800);
    }

    function submit(text: string): void {
        if (over) return;
        const land = findLand(text);
        hideSuggest();
        if (!land) {
            input.classList.remove("gg-shake");
            void input.offsetWidth;
            input.classList.add("gg-shake");
            flash(text.trim() ? "Not on this map. Try another name (tiny islands aren't drawn)." : "Type a country first.");
            return;
        }
        if (guesses.some((g) => g.land === land)) {
            flash(`Already guessed ${land.name}`);
            focus = land;
            aim(land);
            input.value = "";
            return;
        }
        const km = land === target ? 0 : borderKm(land, target);
        guesses.push({ land, km });
        input.value = "";
        focus = land;
        aim(land);
        if (land === target) {
            won = true;
            over = true;
            playSuccess();
            const b = loadBest();
            if (!b || cost() < b) {
                try { localStorage.setItem(bestKey(), String(cost())); } catch { /* storage full */ }
            }
            showBest();
        } else {
            playPop();
        }
        renderList();
        persist();
        if (!over) input.focus();
    }

    // --- Suggestions ---------------------------------------------------------------

    function hideSuggest(): void {
        suggestEl.classList.remove("show");
        suggestEl.innerHTML = "";
        pick = -1;
    }
    function showSuggest(): void {
        const list = suggestLands(input.value, 6).filter((l) => !guesses.some((g) => g.land === l));
        if (!list.length || findLand(input.value)?.name === list[0]?.name && list.length === 1) { hideSuggest(); return; }
        suggestEl.innerHTML = "";
        list.forEach((l, i) => {
            const b = document.createElement("button");
            b.type = "button";
            b.textContent = l.name;
            if (i === pick) b.classList.add("on");
            b.addEventListener("pointerdown", (e) => { e.preventDefault(); submit(l.name); });
            suggestEl.appendChild(b);
        });
        suggestEl.classList.add("show");
    }
    input.addEventListener("input", () => { pick = -1; showSuggest(); });
    input.addEventListener("blur", () => window.setTimeout(hideSuggest, 120));
    input.addEventListener("keydown", (e) => {
        const items = suggestEl.querySelectorAll<HTMLButtonElement>("button");
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            if (!items.length) return;
            e.preventDefault();
            pick = (pick + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
            items.forEach((b, i) => b.classList.toggle("on", i === pick));
        } else if (e.key === "Enter") {
            e.preventDefault();
            if (pick >= 0 && items[pick]) submit(items[pick].textContent ?? "");
            else submit(!findLand(input.value) && items.length >= 1 ? items[0].textContent ?? "" : input.value);
        } else if (e.key === "Escape") {
            hideSuggest();
        }
    });
    guessBtn.addEventListener("click", () => {
        const items = suggestEl.querySelectorAll<HTMLButtonElement>("button");
        submit(!findLand(input.value) && items.length >= 1 ? items[0].textContent ?? "" : input.value);
    });

    hintBtn.addEventListener("click", () => {
        if (over || hint) return;
        hint = true;
        playPop();
        flash(`It's in ${target.continent}`);
        renderList();
        persist();
    });
    giveUpBtn.addEventListener("click", () => {
        if (over) return;
        over = true;
        won = false;
        playFail();
        focus = target;
        aim(target);
        renderList();
        persist();
    });

    // --- Game flow -----------------------------------------------------------------

    function showMenu(): void {
        popupTitle.textContent = won ? "Nice find!" : started ? "New country?" : "Light up the globe";
        popupMessage.textContent = "A country is hidden somewhere on Earth. Guess any country to see how warm you are.";
        showBest();
        popup.classList.remove("hidden");
    }

    function newGame(): void {
        const pool = LANDS.filter((l) => l.target && l.tier <= TIERS[difficulty]);
        // Hard leans towards the less famous countries.
        const weighted = difficulty === "hard" ? pool.flatMap((l) => (l.tier === 3 ? [l, l] : [l])) : pool;
        let next = weighted[Math.floor(Math.random() * weighted.length)];
        if (next === target && pool.length > 1) next = weighted[Math.floor(Math.random() * weighted.length)];
        target = next;
        guesses = [];
        hint = false;
        over = false;
        won = false;
        started = true;
        focus = null;
        shown = 0;
        zoom = 1;
        spin = true;
        popup.classList.add("hidden");
        renderList();
        persist();
        input.focus();
    }
    startBtn.addEventListener("click", newGame);

    // --- Start (or carry on after a reload) ----------------------------------------

    highlight(difficulty);
    const saved = loadGame<Saved>(SAVE_ID);
    const savedTarget = saved && LANDS.find((l) => l.name === saved.target);
    if (saved && savedTarget && !saved.over) {
        difficulty = saved.difficulty;
        highlight(difficulty);
        target = savedTarget;
        guesses = saved.guesses
            .map((n) => LANDS.find((l) => l.name === n))
            .filter((l): l is Land => !!l)
            .map((land) => ({ land, km: land === target ? 0 : borderKm(land, target) }));
        hint = saved.hint;
        over = false;
        won = false;
        started = true;
        yaw = saved.yaw;
        pitch = saved.pitch;
        zoom = saved.zoom || 1;
        spin = false;
        shown = guesses.length;
        popup.classList.add("hidden");
        renderList();
        showBest();
    } else {
        renderList();
        showBest();
    }

    raf = requestAnimationFrame(frame);

    return () => {
        cancelAnimationFrame(raf);
        window.clearTimeout(flashTimer);
        view.destroy();
    };
}
