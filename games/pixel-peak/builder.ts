import { button } from "../../components/level-hub/level-hub";
import { PEAK_COLS_MAX, PEAK_COLS_MIN, PEAK_GEMS, PEAK_ROWS, type PeakLevel } from "../../model/level.model";
import { createHero, makePainter, parseLevel, TILE, WORLD_NAMES, type World } from "./pixel-peak";

// Pixel Peak's level editor: pick a block, paint it on the grid. Levels are
// the same character maps as the game's own.

const VIEW_H = 450;
/** Moving platforms go down this many tiles wide at a time. */
const PLATFORM = 3;
const LOOK = "look";

/** Character, name, and whether dragging paints a trail of them. */
const TOOLS: [string, string, boolean][] = [
    ["#", "Ground", true], ["I", "Ice", true], ["-", "Ledge", true], ["^", "Spikes", true], ["S", "Spring", false], ["o", "Coin", true], ["*", "Gem", false],
    ["W", "Walker", false], ["H", "Slider", false], ["V", "Lift", false], ["P", "Start", false], ["E", "Exit", false], [".", "Erase", true],
];
/** Tools the brush size works on. */
const BRUSHED = "#I^o.";

export function blankPeak(): PeakLevel {
    const cols = 48, empty = ".".repeat(cols), ground = "#".repeat(cols);
    const map = Array.from({ length: PEAK_ROWS }, (_, r) => (r >= PEAK_ROWS - 2 ? ground : empty));
    map[PEAK_ROWS - 3] = `..P${".".repeat(cols - 6)}E..`;
    return { time: 0, world: 0, map };
}

/** The level as the game sees it, coping with a missing start or exit. */
function parse(map: string[]): World {
    const world = parseLevel(map);
    if (!map.some((r) => r.includes("E"))) world.exit = { x: -999, y: 0 };
    return world;
}
const heroOf = (map: string[], world: World): ReturnType<typeof createHero> | null => (map.some((r) => r.includes("P")) ? { ...createHero(world), grounded: true } : null);

/** A small picture: the start of the level. */
export function peakThumb(canvas: HTMLCanvasElement, data: PeakLevel): void {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const s = canvas.height / VIEW_H, world = parse(data.map);
    ctx.setTransform(s, 0, 0, s, 0, 0);
    makePainter(ctx)({ w: canvas.width / s, world, hero: heroOf(data.map, world), camera: { x: 0, y: 0 }, frames: 30, theme: data.world });
}

export function editPeak(box: HTMLElement, data: PeakLevel, changed: () => void): { destroy: () => void } {
    box.innerHTML = `
        <div class="lh-stage"><canvas tabindex="0" aria-label="The level. Pick a block below, then draw here."></canvas></div>
        <div class="lh-bar">
            <button type="button" class="lh-quiet" data-act="undo">↶ Undo</button>
            <input type="range" min="0" step="1" aria-label="Scroll along the level">
            <label>Brush <select data-is="brush"><option value="1">1×1</option><option value="2">2×2</option><option value="3">3×3</option></select></label>
            <label>World <select data-is="world"></select></label>
            <button type="button" class="lh-quiet" data-act="shorter">− Shorter</button>
            <button type="button" class="lh-quiet" data-act="longer">+ Longer</button>
        </div>
        <div class="lh-tools"></div>`;
    const canvas = box.querySelector<HTMLCanvasElement>(".lh-stage canvas")!, ctx = canvas.getContext("2d")!;
    const slider = box.querySelector<HTMLInputElement>("input[type=range]")!;
    const worldSel = box.querySelector<HTMLSelectElement>("[data-is=world]")!, brushSel = box.querySelector<HTMLSelectElement>("[data-is=brush]")!;
    const toolBox = box.querySelector<HTMLElement>(".lh-tools")!;
    const act = (name: string): HTMLButtonElement => box.querySelector<HTMLButtonElement>(`[data-act=${name}]`)!;
    WORLD_NAMES.forEach((n, i) => worldSel.add(new Option(n, String(i))));

    let tool = "#";
    let grid = data.map.map((r) => r.split(""));
    let world = parse(data.map);
    let hero = heroOf(data.map, world);
    let camX = 0, viewW = 800, scale = 1, frames = 0, raf = 0;
    let hover: { c: number; r: number } | null = null;
    const undo: string[] = [];
    const paint = makePainter(ctx);
    const cols = (): number => grid[0].length;

    // --- Changing the level ---------------------------------------------------

    const snapshot = (): string => JSON.stringify(data);
    function remember(before: string): void {
        undo.push(before);
        if (undo.length > 80) undo.shift();
        act("undo").disabled = false;
    }
    /** Shows the level again after the grid changed. */
    function refresh(): void {
        data.map = grid.map((r) => r.join(""));
        world = parse(data.map);
        hero = heroOf(data.map, world);
        look(camX);
    }
    /** Anything that changes how it plays means it has to be beaten again. */
    function commit(before: string): void {
        refresh();
        remember(before);
        data.time = 0;
        changed();
    }
    function takeBack(): void {
        const last = undo.pop();
        act("undo").disabled = !undo.length;
        if (!last) return;
        Object.assign(data, JSON.parse(last) as PeakLevel);
        grid = data.map.map((r) => r.split(""));
        worldSel.value = String(data.world);
        refresh();
        drawTools();
        changed();
    }

    /** Clears a square; a moving platform goes as a whole. */
    function clear(c: number, r: number): void {
        const ch = grid[r][c];
        if (ch === "H" || ch === "V") {
            let a = c, b = c;
            while (grid[r][a - 1] === ch) a--;
            while (grid[r][b + 1] === ch) b++;
            for (let i = a; i <= b; i++) grid[r][i] = ".";
        }
        grid[r][c] = ".";
    }

    function put(c: number, r: number): void {
        if (r < 0 || r >= PEAK_ROWS || c < 0 || c >= cols()) return;
        if (tool === "H" || tool === "V") {
            const at = Math.min(c, cols() - PLATFORM);
            for (let i = 0; i < PLATFORM; i++) clear(at + i, r);
            for (let i = 0; i < PLATFORM; i++) grid[r][at + i] = tool;
            return;
        }
        // One start, one exit, and up to three gems: the oldest moves.
        const max = tool === "P" || tool === "E" ? 1 : tool === "*" ? PEAK_GEMS : Infinity;
        if (max !== Infinity && grid[r][c] !== tool) {
            const at: [number, number][] = [];
            grid.forEach((row, y) => row.forEach((ch, x) => { if (ch === tool) at.push([y, x]); }));
            if (at.length >= max) grid[at[0][0]][at[0][1]] = ".";
        }
        const size = BRUSHED.includes(tool) ? Number(brushSel.value) : 1, off = Math.floor((size - 1) / 2);
        for (let y = r - off; y < r - off + size; y++) for (let x = c - off; x < c - off + size; x++) {
            if (y < 0 || y >= PEAK_ROWS || x < 0 || x >= cols()) continue;
            clear(x, y);
            grid[y][x] = tool;
        }
    }

    function resize(by: number): void {
        const n = Math.max(PEAK_COLS_MIN, Math.min(PEAK_COLS_MAX, cols() + by));
        if (n === cols()) return;
        const before = snapshot();
        grid = grid.map((row, r) => (n < row.length ? row.slice(0, n) : [...row, ...Array<string>(n - row.length).fill(r >= PEAK_ROWS - 2 ? "#" : ".")]));
        commit(before);
        look(Infinity);
    }

    // --- Looking around ----------------------------------------------------------

    function look(x: number): void {
        const most = Math.max(0, cols() * TILE - viewW);
        camX = Math.max(0, Math.min(most, x));
        slider.max = String(Math.round(most));
        slider.value = String(Math.round(camX));
        slider.disabled = most === 0;
        act("shorter").disabled = cols() <= PEAK_COLS_MIN;
        act("longer").disabled = cols() >= PEAK_COLS_MAX;
    }

    function draw(): void {
        raf = requestAnimationFrame(draw);
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (!w || !h) return; // hidden while you try the level
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
            scale = h / VIEW_H;
            viewW = w / scale;
            look(camX);
        }
        frames++;
        ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
        // A level narrower than the window: only its own part is drawn.
        const shown = Math.min(viewW, cols() * TILE);
        ctx.fillStyle = "#0a0817";
        ctx.fillRect(0, 0, viewW, VIEW_H);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, shown, VIEW_H);
        ctx.clip();
        paint({ w: shown, world, hero, camera: { x: camX, y: 0 }, frames, theme: data.world });
        const ox = -Math.round(camX);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.09)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let c = Math.floor(camX / TILE); c * TILE + ox <= shown; c++) { ctx.moveTo(c * TILE + ox, 0); ctx.lineTo(c * TILE + ox, PEAK_ROWS * TILE); }
        for (let r = 1; r <= PEAK_ROWS; r++) { ctx.moveTo(0, r * TILE); ctx.lineTo(shown, r * TILE); }
        ctx.stroke();
        if (hover && tool !== LOOK) {
            const size = BRUSHED.includes(tool) ? Number(brushSel.value) : 1, off = Math.floor((size - 1) / 2), wide = tool === "H" || tool === "V" ? PLATFORM : size;
            ctx.strokeStyle = "#fff";
            ctx.lineWidth = 2;
            ctx.strokeRect((hover.c - off) * TILE + ox, (hover.r - off) * TILE, wide * TILE, size * TILE);
        }
        ctx.restore();
    }

    // --- Drawing with the mouse or a finger -----------------------------------------

    const cell = (e: PointerEvent): { c: number; r: number } => {
        const b = canvas.getBoundingClientRect();
        return { c: Math.floor(((e.clientX - b.left) / scale + camX) / TILE), r: Math.floor((e.clientY - b.top) / scale / TILE) };
    };
    let stroke: { id: number; before: string; last: { c: number; r: number }; panX: number | null } | null = null;

    canvas.addEventListener("pointerdown", (e) => {
        if (e.button > 1 || stroke) return;
        e.preventDefault();
        canvas.focus({ preventScroll: true });
        canvas.setPointerCapture(e.pointerId);
        const at = cell(e);
        const pan = tool === LOOK || e.button === 1;
        stroke = { id: e.pointerId, before: snapshot(), last: at, panX: pan ? e.clientX : null };
        if (!pan) { put(at.c, at.r); refresh(); }
    });
    canvas.addEventListener("pointermove", (e) => {
        hover = e.pointerType === "touch" ? null : cell(e);
        if (!stroke || e.pointerId !== stroke.id) return;
        if (stroke.panX !== null) {
            look(camX - (e.clientX - stroke.panX) / scale);
            stroke.panX = e.clientX;
            return;
        }
        if (!TOOLS.find((t) => t[0] === tool)?.[2]) return;
        // Every square between the last one and here, however fast you draw.
        const to = cell(e), from = stroke.last, n = Math.max(Math.abs(to.c - from.c), Math.abs(to.r - from.r));
        if (!n) return;
        for (let i = 1; i <= n; i++) put(Math.round(from.c + ((to.c - from.c) * i) / n), Math.round(from.r + ((to.r - from.r) * i) / n));
        stroke.last = to;
        refresh();
    });
    const lift = (e: PointerEvent): void => {
        if (!stroke || e.pointerId !== stroke.id) return;
        const { before, panX } = stroke;
        stroke = null;
        if (panX === null && snapshot() !== before) commit(before);
    };
    canvas.addEventListener("pointerup", lift);
    canvas.addEventListener("pointercancel", lift);
    canvas.addEventListener("pointerleave", () => { hover = null; });
    canvas.addEventListener("wheel", (e) => {
        e.preventDefault();
        look(camX + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY));
    }, { passive: false });

    // --- Buttons ------------------------------------------------------------------------

    function drawTools(): void {
        toolBox.innerHTML = "";
        // Pictures come from the game's own drawing: one of everything in a row.
        const row = TOOLS.map(([ch]) => `${ch}${ch === "H" || ch === "V" ? "" : "."}...`).join("");
        const sheet = document.createElement("canvas"), sctx = sheet.getContext("2d")!;
        sheet.width = row.length * TILE;
        sheet.height = 6 * TILE;
        const map = Array.from({ length: 6 }, (_, r) => (r === 4 ? row : ".".repeat(row.length))), w = parse(map);
        makePainter(sctx)({ w: sheet.width, world: w, hero: heroOf(map, w), camera: { x: 0, y: 0 }, frames: 1, theme: data.world });
        let at = 0;
        const add = (id: string, label: string, pic: HTMLElement): void => {
            const b = button("", () => { tool = id; canvas.classList.toggle("grab", id === LOOK); for (const x of toolBox.children) x.setAttribute("aria-pressed", String(x === b)); }, "lh-tool");
            b.append(pic, label);
            b.setAttribute("aria-pressed", String(tool === id));
            toolBox.append(b);
        };
        const icon = (s: string): HTMLElement => Object.assign(document.createElement("i"), { textContent: s });
        add(LOOK, "Look", icon("✋"));
        for (const [ch, name] of TOOLS) {
            const pic = document.createElement("canvas");
            pic.width = pic.height = 64;
            pic.getContext("2d")!.drawImage(sheet, at * TILE, 4 * TILE, TILE, TILE, 0, 0, 64, 64);
            at += ch === "H" || ch === "V" ? 4 : 5;
            add(ch, ch === "^" && data.world === 2 ? "Lava" : name, ch === "." ? icon("🧽") : pic);
        }
    }

    slider.addEventListener("input", () => look(Number(slider.value)));
    worldSel.value = String(data.world);
    worldSel.addEventListener("change", () => {
        // Only the colours change, so a beaten level stays beaten.
        remember(snapshot());
        data.world = Number(worldSel.value);
        drawTools();
        changed();
    });
    act("undo").addEventListener("click", takeBack);
    act("undo").disabled = true;
    act("shorter").addEventListener("click", () => resize(-8));
    act("longer").addEventListener("click", () => resize(8));
    const onKey = (e: KeyboardEvent): void => {
        if (!canvas.clientWidth) return;
        if (e.code === "KeyZ" && (e.ctrlKey || e.metaKey)) takeBack();
        else if (e.target === canvas && e.code === "ArrowLeft") look(camX - TILE * 2);
        else if (e.target === canvas && e.code === "ArrowRight") look(camX + TILE * 2);
        else return;
        e.preventDefault();
    };
    box.addEventListener("keydown", onKey);

    drawTools();
    look(0);
    draw();
    return { destroy: () => { cancelAnimationFrame(raf); box.innerHTML = ""; } };
}
