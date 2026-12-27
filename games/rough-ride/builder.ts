import { button } from "../../components/level-hub/level-hub";
import { RIDE_CARS, RIDE_PARTS_MAX, RIDE_PIECES, RIDE_WORLDS, type RideLevel, type RidePart, type RidePiece } from "../../model/level.model";
import { carById } from "./cars";
import { customLevel, partSpans, PIECES } from "./custom";
import { drawScene, Particles, type Camera } from "./draw";
import { buildTrack, WORLD_NAMES } from "./levels";
import { Sim } from "./sim";

// Rough Ride's level editor: snap pieces of road together, one after
// another. The picture on top is the real level, as the game draws it.

const SIZES = ["", "S", "M", "L"];

export function blankRide(): RideLevel {
    return { time: 0, world: "meadow", car: "pickup", moon: false, parts: [{ p: "hill", s: 1 }, { p: "jump", s: 1 }, { p: "flat", s: 1 }] };
}

const SKY: Record<RideLevel["world"], [string, string]> = {
    meadow: ["#7dd3fc", "#4d9f45"], canyon: ["#fdba74", "#b4532a"], frost: ["#bfdbfe", "#e2e8f0"], works: ["#64748b", "#3f3f46"], void: ["#2e1065", "#a21caf"], jungle: ["#a7f3d0", "#166534"],
};

/** A small picture: the whole road from start to finish. */
export function rideThumb(canvas: HTMLCanvasElement, data: RideLevel): void {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const track = buildTrack(customLevel("", data)), [sky, ground] = SKY[data.world];
    const w = canvas.width, h = canvas.height, end = track.finishX + 4;
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    const ys = track.lines.flatMap((l) => l.pts.filter(([x]) => x <= end).map(([, y]) => y));
    const lo = Math.min(...ys), hi = Math.max(...ys) + 5, k = Math.min(w / (end + 2), (h * 0.8) / Math.max(12, hi - lo));
    const X = (x: number): number => (x + 2) * k, Y = (y: number): number => h * 0.86 - (y - lo) * k;
    ctx.fillStyle = ground;
    for (const l of track.lines) {
        ctx.beginPath();
        ctx.moveTo(X(l.pts[0][0]), h);
        for (const [x, y] of l.pts) ctx.lineTo(X(x), Y(y));
        ctx.lineTo(X(l.pts[l.pts.length - 1][0]), h);
        ctx.fill();
    }
    ctx.strokeStyle = "#1b1530";
    ctx.lineWidth = 2;
    for (const p of track.props) {
        ctx.beginPath();
        if (p.t === "bridge" || p.t === "drawbridge") { ctx.moveTo(X(p.x0), Y(p.y0)); ctx.lineTo(X(p.x1), Y(p.y1)); }
        else if (p.t === "loop") ctx.arc(X(p.x), Y(p.y + p.r), p.r * k, 0, 7);
        else if (p.t === "spinner") ctx.arc(X(p.x), Y(p.y), p.r * k * 0.6, 0, 7);
        else if (p.t === "platform" || p.t === "crumble") { ctx.moveTo(X(p.x - p.w / 2), Y(p.y)); ctx.lineTo(X(p.x + p.w / 2), Y(p.y)); }
        ctx.stroke();
    }
    ctx.fillStyle = "#f4436e";
    const fy = Y(track.groundAt(track.finishX) ?? 0);
    ctx.fillRect(X(track.finishX), fy - 20, 2, 20);
    ctx.fillRect(X(track.finishX), fy - 20, 12, 8);
}

export function editRide(box: HTMLElement, data: RideLevel, changed: () => void): { destroy: () => void } {
    box.innerHTML = `
        <div class="lh-stage"><canvas class="grab" aria-label="The road so far. Drag to look around, tap a piece to pick it."></canvas></div>
        <div class="lh-strip" role="group" aria-label="Pieces in this level, in order"></div>
        <div class="lh-bar" data-is="picked"></div>
        <div class="lh-bar" data-is="settings">
            <button type="button" class="lh-quiet" data-act="undo">↶ Undo</button>
            <label>World <select data-is="world"></select></label>
            <label>Car <select data-is="car"></select></label>
            <label><input type="checkbox" data-is="moon"> 🌙 Moon gravity</label>
        </div>
        <div class="lh-tools"></div>`;
    const find = <T extends HTMLElement>(q: string): T => box.querySelector<T>(q)!;
    const canvas = find<HTMLCanvasElement>(".lh-stage canvas"), ctx = canvas.getContext("2d")!;
    const strip = find(".lh-strip"), picked = find("[data-is=picked]"), tools = find(".lh-tools");
    const worldSel = find<HTMLSelectElement>("[data-is=world]"), carSel = find<HTMLSelectElement>("[data-is=car]"), moon = find<HTMLInputElement>("[data-is=moon]"), undoBtn = find<HTMLButtonElement>("[data-act=undo]");
    for (const w of RIDE_WORLDS) worldSel.add(new Option(WORLD_NAMES[w], w));
    for (const c of RIDE_CARS) carSel.add(new Option(carById(c).name, c));

    /** The picked piece; new ones go in right after it. */
    let at = data.parts.length - 1;
    let sim = new Sim(customLevel("", data));
    let spans = partSpans(data.parts);
    const camera: Camera = { x: 8, y: 2, zoom: 14, shake: 0 };
    const target = { x: 8 };
    const none = new Particles();
    const undo: string[] = [];
    let raf = 0;

    // --- Changing the level ---------------------------------------------------

    function show(): void {
        at = Math.min(at, data.parts.length - 1);
        sim = new Sim(customLevel("", data));
        spans = partSpans(data.parts);
        worldSel.value = data.world;
        carSel.value = data.car;
        moon.checked = data.moon;
        undoBtn.disabled = !undo.length;
        drawStrip();
        drawPicked();
    }
    /** `plays` is false for changes that only alter how it looks: a beaten level stays beaten. */
    function change(fn: () => void, plays = true): void {
        undo.push(JSON.stringify(data));
        if (undo.length > 80) undo.shift();
        fn();
        if (plays) data.time = 0;
        show();
        changed();
    }
    function takeBack(): void {
        const last = undo.pop();
        if (!last) return;
        Object.assign(data, JSON.parse(last) as RideLevel);
        show();
        changed();
    }
    /** Brings the picked piece into view. */
    function visit(): void {
        const s = spans[at];
        if (s) target.x = (s.x0 + s.x1) / 2;
        strip.children[at]?.scrollIntoView({ block: "nearest", inline: "center" });
    }
    function pick(i: number): void {
        at = i;
        drawStrip();
        drawPicked();
        visit();
    }
    function insert(part: RidePart): void {
        if (data.parts.length >= RIDE_PARTS_MAX) return;
        change(() => { data.parts.splice(at + 1, 0, part); at++; });
        visit();
    }
    function move(by: -1 | 1): void {
        const to = at + by;
        if (to < 0 || to >= data.parts.length) return;
        change(() => { [data.parts[at], data.parts[to]] = [data.parts[to], data.parts[at]]; at = to; });
        visit();
    }

    // --- Lists and buttons ---------------------------------------------------------

    function drawStrip(): void {
        const left = strip.scrollLeft;
        strip.innerHTML = "";
        data.parts.forEach((part, i) => {
            const b = button(`${PIECES[part.p].icon} ${PIECES[part.p].name} · ${SIZES[part.s]}${part.ice ? " 🧊" : ""}`, () => pick(i), `lh-part${part.ice ? " ice" : ""}`);
            b.setAttribute("aria-pressed", String(i === at));
            strip.append(b);
        });
        if (!data.parts.length) strip.append(Object.assign(document.createElement("span"), { textContent: "No road yet: pick a piece below." }));
        strip.scrollLeft = left;
        const full = data.parts.length >= RIDE_PARTS_MAX;
        for (const b of tools.querySelectorAll("button")) b.disabled = full;
    }

    function drawPicked(): void {
        picked.innerHTML = "";
        const part = data.parts[at];
        const hint = Object.assign(document.createElement("p"), { className: "hint", textContent: `${data.parts.length}/${RIDE_PARTS_MAX} pieces. New ones go after the picked one.` });
        if (!part) return void picked.append(hint);
        const sizes = document.createElement("div");
        sizes.className = "lh-switch";
        sizes.setAttribute("role", "group");
        sizes.setAttribute("aria-label", "Size");
        for (const s of [1, 2, 3] as const) {
            const b = button(["", "Small", "Medium", "Large"][s], () => { if (part.s !== s) { change(() => { data.parts[at].s = s; }); visit(); } });
            b.setAttribute("aria-pressed", String(part.s === s));
            sizes.append(b);
        }
        const ice = button("🧊 Ice", () => change(() => { const p = data.parts[at]; if (p.ice) delete p.ice; else p.ice = true; }), part.ice ? "btn-secondary" : "lh-quiet");
        ice.setAttribute("aria-pressed", String(!!part.ice));
        const back = button("◀ Move", () => move(-1), "lh-quiet"), on = button("Move ▶", () => move(1), "lh-quiet");
        back.disabled = at === 0;
        on.disabled = at === data.parts.length - 1;
        const copy = button("⧉ Copy", () => insert({ ...data.parts[at] }), "lh-quiet");
        copy.disabled = data.parts.length >= RIDE_PARTS_MAX;
        picked.append(sizes, ice, back, on, copy, button("🗑 Remove", () => { change(() => { data.parts.splice(at, 1); at = Math.max(0, at - 1); }); visit(); }, "lh-quiet"), hint);
    }

    for (const group of ["Road", "Tricks", "Obstacles", "Rides"] as const) {
        tools.append(Object.assign(document.createElement("h4"), { textContent: group }));
        for (const p of RIDE_PIECES.filter((id) => PIECES[id].group === group)) {
            const b = button("", () => insert({ p: p as RidePiece, s: 2 }), "lh-tool");
            b.append(Object.assign(document.createElement("i"), { textContent: PIECES[p].icon }), PIECES[p].name);
            tools.append(b);
        }
    }

    worldSel.addEventListener("change", () => change(() => { data.world = worldSel.value as RideLevel["world"]; }, false));
    carSel.addEventListener("change", () => change(() => { data.car = carSel.value as RideLevel["car"]; }));
    moon.addEventListener("change", () => change(() => { data.moon = moon.checked; }));
    undoBtn.addEventListener("click", takeBack);
    box.addEventListener("keydown", (e) => {
        if (e.code !== "KeyZ" || !(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        takeBack();
    });

    // --- The picture ------------------------------------------------------------------

    /** Road height near x, looking across any hole. */
    function height(x: number): number {
        for (let d = 0; d < 40; d++) {
            const y = sim.track.groundAt(x - d) ?? sim.track.groundAt(x + d);
            if (y !== null) return y;
        }
        return 0;
    }

    function draw(): void {
        raf = requestAnimationFrame(draw);
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (!w || !h) return; // hidden while you try the level
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
        }
        target.x = Math.max(0, Math.min(sim.track.finishX, target.x));
        camera.zoom = Math.max(7, Math.min(24, Math.min(h / 18, w / 32)));
        camera.x += (target.x - camera.x) * (drag ? 1 : 0.15);
        camera.y += (height(target.x) + 1.5 - camera.y) * 0.12;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        // The picture's centre sits 40% across, as in the game.
        drawScene(ctx, w, h, sim, { ...camera, x: camera.x - (w * 0.1) / camera.zoom }, none);
        const s = spans[at];
        if (!s) return;
        const X = (x: number): number => w * 0.5 + (x - camera.x) * camera.zoom, x0 = X(s.x0), x1 = X(s.x1);
        ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
        ctx.fillRect(x0, 0, x1 - x0, h);
        ctx.fillStyle = "#fff";
        ctx.fillRect(x0 - 1, 0, 2, h);
        ctx.fillRect(x1 - 1, 0, 2, h);
    }

    let drag: { id: number; x: number; moved: number } | null = null;
    canvas.addEventListener("pointerdown", (e) => {
        if (drag) return;
        e.preventDefault();
        canvas.setPointerCapture(e.pointerId);
        target.x = camera.x;
        drag = { id: e.pointerId, x: e.clientX, moved: 0 };
    });
    canvas.addEventListener("pointermove", (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const dx = e.clientX - drag.x;
        drag.x = e.clientX;
        drag.moved += Math.abs(dx);
        if (drag.moved > 5) target.x -= dx / camera.zoom;
    });
    const drop = (e: PointerEvent): void => {
        if (!drag || e.pointerId !== drag.id) return;
        const tapped = drag.moved <= 5 && e.type === "pointerup";
        drag = null;
        if (!tapped) return;
        const b = canvas.getBoundingClientRect(), x = camera.x + (e.clientX - b.left - b.width / 2) / camera.zoom;
        const i = spans.findIndex((s) => x >= s.x0 && x < s.x1);
        if (i >= 0) pick(i);
    };
    canvas.addEventListener("pointerup", drop);
    canvas.addEventListener("pointercancel", drop);
    canvas.addEventListener("wheel", (e) => {
        e.preventDefault();
        target.x += (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / camera.zoom;
    }, { passive: false });

    show();
    visit();
    draw();
    return { destroy: () => { cancelAnimationFrame(raf); box.innerHTML = ""; } };
}
