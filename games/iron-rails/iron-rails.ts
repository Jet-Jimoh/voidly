import { loadKeep, storeKeep } from "../../shared/keep-save";
import { texture, vignette } from "../../shared/realism";
import { playPop, playSuccess, playFail } from "../../shared/sound";
import { WRAP, across, buildWorld, projX, regionAt, ringOf, simplifyArcs, type Box, type World, type WorldData } from "./world";
import { Railway, newSave, money, nextSpec, spec, AWAY_SHARE, AWAY_MAX_S, type Save, type Check } from "./sim";
import { GOALS } from "./goals";

// Iron Rails: start in one state, province or country and lay track between
// its cities. Every line earns money from the passengers riding it; spend it
// on more track, faster lines and new regions next door, until the whole
// world is one railway. The map has real borders (Natural Earth). The
// railway is kept for good and keeps earning a little while the game is closed.

const KEEP = "iron-rails";
/** How far in you can zoom (1 = the map's own size). */
const MAX_ZOOM = 8;

const TEMPLATE = `
<div class="page-shell ir-app" data-no-fit>
    <header class="ir-top">
        <h1>Iron Rails</h1>
        <div class="ir-facts">
            <span><small>Cash</small><b id="cash"></b></span>
            <span><small>Income</small><b id="inc"></b></span>
            <span><small>Regions</small><b id="regs"></b></span>
        </div>
        <div class="ir-tools">
            <button id="goalsBtn">🎯<span class="bn"> Goals</span></button>
            <button id="homeBtn" title="Back to your railway">📍<span class="bn"> Home</span></button>
            <button id="fitBtn" title="Whole map">⤢</button>
            <button id="helpBtn" title="How to play">?</button>
        </div>
    </header>
    <div class="ir-map" id="mapBox">
        <canvas id="map"></canvas>
        <div class="ir-banner hidden" id="banner"></div>
        <div class="ir-card hidden" id="card"></div>
        <div class="ir-sheet hidden" id="sheet"></div>
        <div class="ir-toasts" id="toasts"></div>
    </div>
</div>`;

let WORLD: World | null = null;
const world = (d: WorldData): World => (WORLD ??= buildWorld(d));

/** A batch of border or coast pieces close together, so only what's on screen gets stroked. */
interface Tile { box: Box; path: Path2D }
interface MapArt {
    /** Every region in one path, for the land fill. */
    land: Path2D;
    regions: Path2D[];
    coast: Tile[];
    borders: Tile[];
    countries: Tile[];
}
/** How much each level of detail smooths the outlines, in map units. */
const LODS = [0, 4, 12, 40];
/** Extra level, past the map's own detail: rounded outlines for close zoom. */
const SMOOTH = -1, SMOOTH_FROM = 2.5;
/** Rounds off an outline's corners (Chaikin), keeping its two ends where they are. */
function smoothArc(a: Float64Array, rounds: number): Float64Array {
    let pts = a;
    for (let r = 0; r < rounds; r++) {
        const n = pts.length / 2;
        if (n < 3) return pts;
        const out = new Float64Array((2 + (n - 1) * 2) * 2);
        let o = 0;
        out[o++] = pts[0]; out[o++] = pts[1];
        for (let k = 0; k < n - 1; k++) {
            const x0 = pts[k * 2], y0 = pts[k * 2 + 1], x1 = pts[k * 2 + 2], y1 = pts[k * 2 + 3];
            out[o++] = x0 * 0.75 + x1 * 0.25; out[o++] = y0 * 0.75 + y1 * 0.25;
            out[o++] = x0 * 0.25 + x1 * 0.75; out[o++] = y0 * 0.25 + y1 * 0.75;
        }
        out[o++] = pts[(n - 1) * 2]; out[o++] = pts[(n - 1) * 2 + 1];
        pts = out;
    }
    return pts;
}
const DATE_LINE = projX(180);
const ART = new Map<number, MapArt>();

function artFor(w: World, lod: number): MapArt {
    const have = ART.get(lod);
    if (have) return have;
    const arcs = lod === SMOOTH ? w.arcs.map((a) => smoothArc(a, 2)) : simplifyArcs(w.arcs, LODS[lod]);
    const ring = (p: Path2D, refs: number[]): void => {
        const pts = ringOf(arcs, refs);
        p.moveTo(pts[0], pts[1]);
        for (let k = 2; k < pts.length; k += 2) p.lineTo(pts[k], pts[k + 1]);
        p.closePath();
    };
    const land = new Path2D();
    const regions = w.regions.map((r) => {
        const p = new Path2D();
        for (const poly of r.polys) for (const refs of poly) { ring(p, refs); ring(land, refs); }
        return p;
    });
    // 0 coast, 1 border inside a country, 2 border between countries, -1 nothing to draw.
    const kind = (ai: number): number => {
        const sd = w.sides[ai];
        if (w.seams.has(ai) || (sd.length === 2 && sd[0] === sd[1])) return -1;
        if (sd.length === 1) return 0;
        return w.regions[sd[0]].country === w.regions[sd[1]].country ? 1 : 2;
    };
    const TILE = 1500, PIECE = 32;
    const tiles = [new Map<string, Tile>(), new Map<string, Tile>(), new Map<string, Tile>()];
    arcs.forEach((a, ai) => {
        const kd = kind(ai);
        if (kd < 0) return;
        const n = a.length / 2;
        for (let st = 0; st < n - 1; st += PIECE) {
            const en = Math.min(n - 1, st + PIECE);
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (let k = st; k <= en; k++) {
                x0 = Math.min(x0, a[k * 2]); x1 = Math.max(x1, a[k * 2]);
                y0 = Math.min(y0, a[k * 2 + 1]); y1 = Math.max(y1, a[k * 2 + 1]);
            }
            const key = `${Math.floor((x0 + x1) / 2 / TILE)},${Math.floor((y0 + y1) / 2 / TILE)}`;
            let t = tiles[kd].get(key);
            if (!t) tiles[kd].set(key, (t = { box: { x0, y0, x1, y1 }, path: new Path2D() }));
            t.box.x0 = Math.min(t.box.x0, x0); t.box.x1 = Math.max(t.box.x1, x1);
            t.box.y0 = Math.min(t.box.y0, y0); t.box.y1 = Math.max(t.box.y1, y1);
            t.path.moveTo(a[st * 2], a[st * 2 + 1]);
            for (let k = st + 1; k <= en; k++) {
                // The map data is cut in two along 180°, right through Chukotka: that's no coast.
                const cut = kd === 0 && Math.abs(a[k * 2] - DATE_LINE) < 3 && Math.abs(a[k * 2 - 2] - DATE_LINE) < 3;
                if (cut) t.path.moveTo(a[k * 2], a[k * 2 + 1]);
                else t.path.lineTo(a[k * 2], a[k * 2 + 1]);
            }
        }
    });
    const [coast, borders, countries] = tiles.map((m) => [...m.values()]);
    const art: MapArt = { land, regions, coast, borders, countries };
    ART.set(lod, art);
    return art;
}

/** Each country gets its own warm map colour (never sea-blue). */
const HUES: Record<string, number> = { USA: 98, Canada: 8, Mexico: 28, "United Kingdom": 350, France: 265, Germany: 30, Spain: 55, Italy: 140, Poland: 0, Ukraine: 50 };
const hue = (s: string): number => {
    if (s in HUES) return HUES[s];
    let h = 7;
    for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 997;
    const safe = [20, 75, 100, 150, 285, 310, 330, 12, 62, 128];
    return safe[h % safe.length];
};

const LINE_STYLE = [
    { w: 0, c: "" },
    { w: 2.6, c: "#7a5634" },
    { w: 3.6, c: "#2f2a26" },
    { w: 4.4, c: "#2c79b5" },
    { w: 5.4, c: "#cf3b34" },
    { w: 6, c: "#7c3fd1" },
    { w: 7, c: "#1f8f86" },
    // Ferries, whatever their size
    { w: 2.4, c: "#eaf6fa" },
];
const MAGLEV = 5, VACUUM = 6, FERRY = 7;
const HYDROFOIL = 4; // of the ferries
const styleOf = (e: { lvl: number; ferry: boolean }): number => (e.ferry ? FERRY : e.lvl);
const SIZE_NAME = ["", "Town", "Small city", "City", "Big city", "Metropolis"];

type Pick =
    | { kind: "city"; c: number }
    | { kind: "pair"; a: number; b: number; check: Check; ferry: Check }
    | { kind: "line"; e: number; confirmRemove?: boolean }
    | { kind: "region"; r: number }
    | null;

/** The map data is big, so it loads separately when the game opens. */
export function mount(shadow: ShadowRoot): () => void {
    let stop: (() => void) | null = null, gone = false;
    const wait = document.createElement("div");
    wait.className = "ir-loading";
    wait.textContent = "Loading the world map…";
    shadow.append(wait);
    void import("./map-world").then(({ WORLD_DATA }) => {
        wait.remove();
        if (!gone) stop = start(shadow, WORLD_DATA);
    });
    return () => { gone = true; stop?.(); };
}

function start(shadow: ShadowRoot, data: WorldData): () => void {
    const host = document.createElement("div");
    host.innerHTML = TEMPLATE;
    shadow.append(...host.childNodes);
    const $ = <T extends Element>(sel: string): T => shadow.querySelector(sel) as T;
    const canvas = $<HTMLCanvasElement>("#map");
    const ctx = canvas.getContext("2d")!;
    const box = $<HTMLDivElement>("#mapBox");
    const app = $<HTMLDivElement>(".ir-app");
    const card = $<HTMLDivElement>("#card");
    const sheet = $<HTMLDivElement>("#sheet");
    const banner = $<HTMLDivElement>("#banner");
    const toasts = $<HTMLDivElement>("#toasts");

    const w = world(data);
    const loaded = loadKeep<Save>(KEEP);
    // Saves from the old two-map version (v1) don't fit the new borders: start fresh.
    const save: Save = loaded && loaded.v === 2 ? loaded : newSave();
    const rw = new Railway(w, save);
    let pick: Pick = null;
    let dragLine: { a: number; x: number; y: number } | null = null;
    const cam = { x: 0, y: 0, s: 0.1 };
    let cw = 0, ch = 0, dpr = 1;
    let dead = false;

    const toast = (text: string, kind = ""): void => {
        const t = document.createElement("div");
        t.className = `ir-toast ${kind}`;
        t.textContent = text;
        toasts.append(t);
        setTimeout(() => t.remove(), 4200);
        while (toasts.children.length > 3) toasts.firstElementChild!.remove();
    };

    // Money made while the game was closed.
    {
        const away = Math.min(AWAY_MAX_S, Math.max(0, (Date.now() - save.last) / 1000));
        const got = away > 60 ? rw.income * away * AWAY_SHARE : 0;
        if (got > 1) {
            save.cash += got;
            save.earned += got;
            setTimeout(() => toast(`While you were away your trains earned ${money(got)}`, "good"), 400);
        }
    }

    const store = (): void => {
        save.last = Date.now();
        save.rate = rw.income;
        storeKeep(KEEP, save);
    };

    // ---- camera -------------------------------------------------------------

    const fitScale = (): number => {
        const b = w.box, pad = 120;
        return Math.min(cw / (b.x1 - b.x0 + pad * 2), ch / (b.y1 - b.y0 + pad * 2));
    };
    const clampCam = (): void => {
        const b = w.box, f = fitScale();
        // Zoomed right out you see the world once, never twice. Sideways it goes on for ever.
        cam.s = Math.min(MAX_ZOOM, Math.max(f * 0.85, cw / WRAP, cam.s));
        cam.y = Math.min(b.y1 + 200, Math.max(b.y0 - 200, cam.y));
    };
    const fit = (): void => {
        const b = w.box;
        cam.x = (b.x0 + b.x1) / 2;
        cam.y = (b.y0 + b.y1) / 2;
        cam.s = fitScale();
    };
    /** Zooms to the open part of the map (or the whole map before you start). */
    const home = (): void => {
        const mine = [...rw.open].flatMap((r) => w.regions[r].cities);
        if (!mine.length) { fit(); return; }
        // Start after the widest gap, in case the railway goes over the edge of the map.
        const row = mine.map((c) => w.cities[c].x).sort((a, b) => a - b);
        let from = 0, gap = row[0] + WRAP - row[row.length - 1];
        for (let k = 1; k < row.length; k++) if (row[k] - row[k - 1] > gap) { gap = row[k] - row[k - 1]; from = k; }
        const xs = row.map((x, k) => (k < from ? x + WRAP : x)), ys = mine.map((c) => w.cities[c].y);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        cam.x = (x0 + x1) / 2;
        cam.y = (y0 + y1) / 2;
        cam.s = Math.min(cw / (x1 - x0 + 700), ch / (y1 - y0 + 600));
        clampCam();
    };
    /** Where something is on screen: the map repeats, so whichever copy is nearest the middle. */
    const sx = (x: number): number => across(cam.x, x) * cam.s + cw / 2;
    /** Calls `fn` for each copy of a line that's in view, with its two ends on screen. */
    const eachCopy = (e: { a: number; b: number }, fn: (ax: number, ay: number, bx: number, by: number) => void): void => {
        const a = w.cities[e.a], b = w.cities[e.b];
        const x = sx(a.x), dx = across(a.x, b.x) * cam.s, ay = sy(a.y), by = sy(b.y);
        if (Math.max(ay, by) < -20 || Math.min(ay, by) > ch + 20) return;
        for (const k of [-1, 0, 1]) {
            const ax = x + k * WRAP * cam.s, bx = ax + dx;
            if (Math.max(ax, bx) >= -20 && Math.min(ax, bx) <= cw + 20) fn(ax, ay, bx, by);
        }
    };
    const sy = (y: number): number => (y - cam.y) * cam.s + ch / 2;
    const wx = (x: number): number => (x - cw / 2) / cam.s + cam.x;
    const wy = (y: number): number => (y - ch / 2) / cam.s + cam.y;
    /** The coarsest outlines that still look sharp at this zoom. */
    const lod = (): number => {
        if (cam.s >= SMOOTH_FROM) return SMOOTH;
        for (let k = LODS.length - 1; k > 0; k--) if (LODS[k] * cam.s <= 1.5) return k;
        return 0;
    };
    const zoomAt = (px: number, py: number, f: number): void => {
        const x = wx(px), y = wy(py);
        cam.s *= f;
        clampCam();
        cam.x = x - (px - cw / 2) / cam.s;
        cam.y = y - (py - ch / 2) / cam.s;
        clampCam();
    };

    const resize = (): void => {
        const first = cw === 0;
        const nd = Math.min(2, window.devicePixelRatio || 1), nw = Math.max(50, box.clientWidth), nh = Math.max(50, box.clientHeight);
        if (nw === cw && nh === ch && nd === dpr) return;
        dpr = nd;
        cw = nw;
        ch = nh;
        canvas.width = Math.round(cw * dpr);
        canvas.height = Math.round(ch * dpr);
        if (first) home();
        else clampCam();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(box);

    // ---- what's where -------------------------------------------------------

    const started = (): boolean => rw.open.size > 0;
    /** Biggest regions first, so they win when names would overlap. */
    const bySize = [...w.regions].sort((a, b) => (b.main.x1 - b.main.x0) * (b.main.y1 - b.main.y0) - (a.main.x1 - a.main.x0) * (a.main.y1 - a.main.y0));
    const cityShown = (c: number): boolean => rw.open.has(w.cities[c].region);
    const cityR = (c: number): number => (2.2 + w.cities[c].size * 1.05) * Math.min(1.5, Math.max(0.75, Math.sqrt(cam.s / 0.12)));

    const cityAt = (px: number, py: number): number => {
        let best = -1, bd = Infinity;
        for (const { i: c } of w.cities) {
            if (!cityShown(c)) continue;
            const d = Math.hypot(sx(w.cities[c].x) - px, sy(w.cities[c].y) - py);
            if (d < Math.max(14, cityR(c) + 6) && d < bd) { bd = d; best = c; }
        }
        return best;
    };
    const lineAt = (px: number, py: number): number => {
        let best = -1, bd = 9;
        rw.edges.forEach((e, i) => eachCopy(e, (ax, ay, bx, by) => {
            const l2 = (bx - ax) ** 2 + (by - ay) ** 2;
            const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / (l2 || 1)));
            const d = Math.hypot(px - (ax + (bx - ax) * t), py - (ay + (by - ay) * t));
            if (d < bd) { bd = d; best = i; }
        }));
        return best;
    };
    const regionAtScreen = (px: number, py: number): number => regionAt(w, wx(px), wy(py));

    /** The two ways to join a pair of cities: track or ship. */
    const checks = (a: number, b: number): { check: Check; ferry: Check } => ({ check: rw.check(a, b), ferry: rw.checkFerry(a, b) });

    // ---- the card at the bottom ---------------------------------------------

    const btn = (id: string, text: string, cls = "", off = false): string => `<button data-act="${id}" class="${cls}"${off ? " disabled" : ""}>${text}</button>`;

    const showCard = (): void => {
        if (!pick) { card.classList.add("hidden"); return; }
        card.classList.remove("hidden");
        let html = "";
        if (pick.kind === "city") {
            const c = w.cities[pick.c], lines = rw.at[pick.c].length;
            const g = save.grow[c.id] ?? 1;
            html = `<h3>${c.name}</h3><p class="sub">${w.regions[c.region].name} · ${SIZE_NAME[c.size]}${g > 1.005 ? ` · grown ×${g.toFixed(2)}` : ""}</p>
                <p>${lines ? `${lines} line${lines > 1 ? "s" : ""} · ${Math.round(rw.cityServed[pick.c] * 100)}% of passengers get a seat` : "No station yet."}</p>
                <p class="hint">Tap another city (or drag from this one) to lay track or start a ferry.</p>${btn("close", "Done", "plain")}`;
        } else if (pick.kind === "pair") {
            const a = w.cities[pick.a], b = w.cities[pick.b], k = pick.check, f = pick.ferry;
            html = `<h3>${a.name} → ${b.name}</h3><p class="sub">${Math.round(k.km)} km${k.water ? ` · ${k.water} km bridge or tunnel` : ""}</p>
                ${k.ok && f.ok ? `<p>Trains are faster and carry more. A ferry is slower${f.cost < k.cost ? " but cheaper" : ""}.</p>` : k.ok ? `<p>${rw.lineBetween(pick.a, pick.b) >= 0 ? "Replaces the ferry with single track." : "Single track. Trains start running as soon as it's built."}</p>` : f.ok ? `<p>Too far for track, but a ferry can sail it.</p>` : `<p class="bad">${k.why}</p>`}
                <div class="row">${k.ok ? btn("build", `${f.ok ? "Track" : "Build"} · ${money(k.cost)}`, "main", save.cash < k.cost) : ""}${f.ok ? btn("ferry", `⛴️ Ferry · ${money(f.cost)}`, "main", save.cash < f.cost) : ""}${btn("close", "Cancel", "plain")}</div>`;
        } else if (pick.kind === "line") {
            const e = rw.edges[pick.e];
            if (!e) { pick = null; showCard(); return; }
            const lv = spec(e), next = nextSpec(e), full = e.load / lv.cap;
            const cost = rw.upgradeCost(pick.e);
            html = `<h3>${w.cities[e.a].name} — ${w.cities[e.b].name}</h3><p class="sub">${lv.name} · ${Math.round(e.km)} km · ${lv.speed} km/h</p>
                <div class="ir-load"><i style="width:${Math.min(100, full * 100)}%" class="${full > 1 ? "over" : full > 0.8 ? "busy" : ""}"></i></div>
                <p>${full > 1 ? `<b class="bad">Full:</b> ${Math.round(full * 100)}% of seats wanted. Upgrade to carry more.` : `${Math.round(full * 100)}% full.`}</p>
                <div class="row">${next ? (rw.nextLocked(pick.e) ? `<span class="lock">${next.name} unlocks at ${next.regions} regions</span>` : btn("upgrade", `${next.name} · ${money(cost)}`, "main", save.cash < cost)) : `<span class="lock">${e.ferry ? "Fastest ferry there is. A bridge could carry more, if it's close enough" : "Fastest line there is"}</span>`}
                ${btn("remove", pick.confirmRemove ? "Really remove?" : "Remove", "danger")}${btn("close", "Done", "plain")}</div>`;
        } else {
            const r = w.regions[pick.r], open = rw.open.has(pick.r);
            const linked = r.cities.filter((c) => rw.at[c].length).length;
            let action = "";
            if (!open) {
                if (!started()) action = btn("unlock", `Start here · free`, "main");
                else if (rw.canUnlock(pick.r)) {
                    const cost = rw.unlockCost(pick.r);
                    action = btn("unlock", `Unlock · ${money(cost)}`, "main", save.cash < cost);
                } else action = `<p class="lock">Unlock a region next to it first.</p>`;
            }
            const country = r.country !== r.name ? `${r.country} · ` : "";
            html = `<h3>${r.name}${rw.complete(pick.r) ? " ✓" : ""}</h3><p class="sub">${country}${r.cities.length} cities: ${r.cities.map((c) => w.cities[c].name).slice(0, 6).join(", ")}${r.cities.length > 6 ? "…" : ""}</p>
                ${open ? `<p>${linked} of ${r.cities.length} cities on the railway.${rw.complete(pick.r) ? " Every city is connected!" : ""}</p>` : ""}
                <div class="row">${action}${btn("close", open ? "Done" : "Cancel", "plain")}</div>`;
        }
        card.innerHTML = html;
    };

    // Don't redraw the card under a finger that's pressing one of its buttons.
    let pressing = false;
    card.addEventListener("pointerdown", () => { pressing = true; });
    card.addEventListener("pointerup", () => setTimeout(() => { pressing = false; }, 0));
    card.addEventListener("pointerleave", () => { pressing = false; });
    card.addEventListener("click", (ev) => {
        const act = (ev.target as HTMLElement).closest("button")?.dataset.act;
        if (!act || !pick) return;
        if (act === "close") pick = null;
        else if (act === "build" && pick.kind === "pair") {
            const b = pick.b;
            if (rw.build(pick.a, pick.b)) { playPop(); pick = { kind: "city", c: b }; } else playFail();
        } else if (act === "ferry" && pick.kind === "pair") {
            const b = pick.b;
            if (rw.build(pick.a, b, true)) { playPop(); pick = { kind: "city", c: b }; } else playFail();
        } else if (act === "upgrade" && pick.kind === "line") {
            if (rw.upgrade(pick.e)) playSuccess(); else playFail();
        } else if (act === "remove" && pick.kind === "line") {
            if (pick.confirmRemove) { rw.remove(pick.e); pick = null; } else pick.confirmRemove = true;
        } else if (act === "unlock" && pick.kind === "region") {
            const first = !started();
            const r = pick.r;
            if (rw.unlock(r)) {
                playSuccess();
                toast(first ? `Your railway starts in ${w.regions[r].name}. Tap a city to begin.` : `${w.regions[r].name} unlocked`, "good");
                if (first) { home(); pick = null; }
            } else playFail();
        }
        showCard();
        hud();
        store();
    });

    // ---- sheets: goals and help ---------------------------------------------

    let sheetKind = "";
    const showSheet = (kind: string): void => {
        sheetKind = sheetKind === kind ? "" : kind;
        sheet.classList.toggle("hidden", !sheetKind);
        app.dataset.sheet = sheetKind;
        if (!sheetKind) return;
        if (sheetKind === "goals") {
            const next = GOALS.findIndex((g) => !save.goals.includes(g.id));
            sheet.innerHTML = `<div class="ir-sheet-head"><h3>Goals</h3>${btn("closeSheet", "✕", "plain")}</div>
                <ol class="ir-goals">${GOALS.map((g, i) => {
                    const done = save.goals.includes(g.id);
                    return `<li class="${done ? "done" : i === next ? "now" : ""}"><span>${done ? "✓" : i + 1}</span>${g.text}${g.reward ? `<small>${money(g.reward)}</small>` : ""}</li>`;
                }).join("")}</ol>
                <p class="ir-stat">Earned in all: ${money(save.earned)} · ${rw.connectedCities()} of ${w.cities.length} cities connected · ${Math.floor(save.played / 3600)}h ${Math.floor((save.played % 3600) / 60)}m played</p>`;
        } else {
            sheet.innerHTML = `<div class="ir-sheet-head"><h3>How to play</h3>${btn("closeSheet", "✕", "plain")}</div>
                <ul class="ir-help">
                <li><b>Lay track:</b> tap a city, then another (or drag from one to the other). Lines go straight, so they can only cross regions you've unlocked. Water needs a pricey bridge or tunnel.</li>
                <li><b>Earn:</b> every pair of connected cities sends passengers, more between big cities and fast lines. Money comes in by the second.</li>
                <li><b>Upgrade:</b> a line can only carry so much. Red lines are full: tap one to double it, electrify it, and later make it high-speed, then maglev, then a vacuum train.</li>
                <li><b>Ferries:</b> join two cities by the sea. They cost far less than a long bridge and reach any island, but they are slow and carry few people. Bigger and faster ones come later, up to the hydrofoil. Build track between the same cities to replace one.</li>
                <li><b>Grow:</b> cities where everyone gets a seat grow, which brings more passengers, so keep upgrading.</li>
                <li><b>Expand:</b> tap a pale region next to yours to unlock it, or an island across the sea. Each one costs more than the last. Crossing into a new country costs extra.</li>
                <li><b>The world:</b> start anywhere. The borders are real ones; big countries are split into their states or provinces.</li>
                <li>Your railway is saved for good and keeps earning a little while the game is closed (up to 8 hours).</li>
                <li>Drag to move the map, pinch or scroll to zoom. The world is round: keep going sideways and you come back to where you started, so Alaska is next door to Russia.</li>
                </ul>`;
        }
    };
    sheet.addEventListener("click", (ev) => {
        const act = (ev.target as HTMLElement).closest("button")?.dataset.act;
        if (act === "closeSheet") showSheet(sheetKind);
    });

    $<HTMLButtonElement>("#goalsBtn").addEventListener("click", () => showSheet("goals"));
    $<HTMLButtonElement>("#helpBtn").addEventListener("click", () => showSheet("help"));
    $<HTMLButtonElement>("#fitBtn").addEventListener("click", () => { fit(); clampCam(); });
    $<HTMLButtonElement>("#homeBtn").addEventListener("click", () => home());

    // ---- top bar ------------------------------------------------------------

    const cashEl = $<HTMLElement>("#cash"), incEl = $<HTMLElement>("#inc"), regsEl = $<HTMLElement>("#regs");
    const hud = (): void => {
        cashEl.textContent = money(save.cash);
        incEl.textContent = `${money(rw.income)}/s`;
        regsEl.textContent = `${rw.open.size} / ${w.regions.length}`;
        const msg = !started() ? "Choose where your railway starts: tap any state, province or country, anywhere in the world." : rw.edges.length === 0 ? "Tap a city, then another, to lay your first line." : "";
        banner.textContent = msg;
        banner.classList.toggle("hidden", !msg);
    };

    const checkGoals = (): void => {
        for (const g of GOALS) {
            if (save.goals.includes(g.id) || !g.done(rw)) continue;
            save.goals.push(g.id);
            save.cash += g.reward;
            playSuccess();
            toast(`🎯 ${g.text}${g.reward ? ` · +${money(g.reward)}` : ""}`, "goal");
            if (sheetKind === "goals") { sheetKind = ""; showSheet("goals"); }
        }
    };

    // ---- pointer: pan, zoom, tap, drag a line --------------------------------

    const pts = new Map<number, { x: number; y: number }>();
    let downAt: { x: number; y: number; t: number; city: number } | null = null;
    let moved = false;
    let pinch = 0;
    const local = (ev: PointerEvent | WheelEvent): { x: number; y: number } => {
        const r = canvas.getBoundingClientRect();
        return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    };

    canvas.addEventListener("pointerdown", (ev) => {
        canvas.setPointerCapture(ev.pointerId);
        const p = local(ev);
        pts.set(ev.pointerId, p);
        if (pts.size === 2) {
            const [a, b] = [...pts.values()];
            pinch = Math.hypot(a.x - b.x, a.y - b.y);
            downAt = null;
            dragLine = null;
            return;
        }
        moved = false;
        downAt = { ...p, t: performance.now(), city: cityAt(p.x, p.y) };
    });
    canvas.addEventListener("pointermove", (ev) => {
        const prev = pts.get(ev.pointerId);
        if (!prev) return;
        const p = local(ev);
        pts.set(ev.pointerId, p);
        if (pts.size === 2) {
            const [a, b] = [...pts.values()];
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            if (pinch > 0) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinch);
            const mx = (p.x - prev.x) / 2, my = (p.y - prev.y) / 2;
            cam.x -= mx / cam.s;
            cam.y -= my / cam.s;
            pinch = d;
            clampCam();
            return;
        }
        if (!downAt) return;
        if (!moved && Math.hypot(p.x - downAt.x, p.y - downAt.y) > 7) moved = true;
        if (!moved) return;
        if (downAt.city >= 0) {
            dragLine = { a: downAt.city, x: p.x, y: p.y };
        } else {
            cam.x -= (p.x - prev.x) / cam.s;
            cam.y -= (p.y - prev.y) / cam.s;
            clampCam();
        }
    });
    const up = (ev: PointerEvent): void => {
        const p = local(ev);
        pts.delete(ev.pointerId);
        if (pts.size) return;
        pinch = 0;
        if (dragLine) {
            const b = cityAt(p.x, p.y);
            if (b >= 0 && b !== dragLine.a) pick = { kind: "pair", a: dragLine.a, b, ...checks(dragLine.a, b) };
            else pick = { kind: "city", c: dragLine.a };
            dragLine = null;
            showCard();
        } else if (downAt && !moved) tap(p.x, p.y);
        downAt = null;
    };
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", (ev) => { pts.delete(ev.pointerId); dragLine = null; downAt = null; pinch = 0; });
    canvas.addEventListener("wheel", (ev) => {
        ev.preventDefault();
        const p = local(ev);
        zoomAt(p.x, p.y, Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0015)));
    }, { passive: false });

    const tap = (x: number, y: number): void => {
        if (sheetKind) showSheet(sheetKind);
        const c = cityAt(x, y);
        if (c >= 0) {
            if (pick?.kind === "city" && pick.c !== c) pick = { kind: "pair", a: pick.c, b: c, ...checks(pick.c, c) };
            else if (pick?.kind === "pair" && pick.b !== c) pick = { kind: "pair", a: pick.b, b: c, ...checks(pick.b, c) };
            else pick = { kind: "city", c };
        } else {
            const e = lineAt(x, y);
            if (e >= 0) pick = { kind: "line", e };
            else {
                const r = regionAtScreen(x, y);
                pick = r >= 0 && (!pick || pick.kind !== "region" || pick.r !== r) ? { kind: "region", r } : null;
            }
        }
        playPop();
        showCard();
    };

    // ---- drawing ------------------------------------------------------------

    // The map itself only changes when you move it or the regions change, so
    // it's painted onto a spare canvas and copied each frame. The whole world
    // takes a while to paint, so while you pan and zoom the last painting is
    // moved and stretched, and it's painted afresh once you pause (or stray
    // too far from it).
    const mapLayer = document.createElement("canvas");
    let mapKey = "", camKey = "", camMovedAt = 0, paintedAt = 0;
    const layerCam = { x: 0, y: 0, s: 0 };
    const drawMap = (now: number): void => {
        const pickR = pick?.kind === "region" ? pick.r : -1;
        const key = `${cw}|${ch}|${dpr}|${save.open.length}|${save.lines.length}|${pickR}`;
        const ck = `${cam.x}|${cam.y}|${cam.s}`;
        if (ck !== camKey) { camKey = ck; camMovedAt = now; }
        const same = cam.x === layerCam.x && cam.y === layerCam.y && cam.s === layerCam.s;
        const k = cam.s / layerCam.s;
        const dx = (cw / 2) * (1 - k) + (layerCam.x - cam.x) * cam.s, dy = (ch / 2) * (1 - k) + (layerCam.y - cam.y) * cam.s;
        const far = k > 1.6 || k < 0.6 || Math.hypot(dx, dy) > Math.max(cw, ch) * 0.12;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (key !== mapKey || (!same && (now - camMovedAt > 140 || (far && now - paintedAt > 120)))) {
            mapKey = key;
            if (mapLayer.width !== canvas.width || mapLayer.height !== canvas.height) {
                mapLayer.width = canvas.width;
                mapLayer.height = canvas.height;
            }
            paintMap(mapLayer.getContext("2d")!);
            layerCam.x = cam.x; layerCam.y = cam.y; layerCam.s = cam.s;
            paintedAt = now;
            ctx.drawImage(mapLayer, 0, 0);
            return;
        }
        if (same) { ctx.drawImage(mapLayer, 0, 0); return; }
        ctx.fillStyle = "#a8cbd3";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        // Zoomed out, the same painting also fills in the part that has just come round.
        for (const n of [-1, 1, 0]) {
            const x = dx + n * WRAP * cam.s;
            if (x > cw || x + cw * k < 0) continue;
            ctx.setTransform(k, 0, 0, k, x * dpr, dy * dpr);
            ctx.drawImage(mapLayer, 0, 0);
        }
    };
    const paintMap = (ctx: CanvasRenderingContext2D): void => {
        const art = artFor(w, lod());
        // What's on screen, in map units, so off-screen outlines can be skipped
        const vx0 = wx(-20), vx1 = wx(cw + 20), vy0 = wy(-20), vy1 = wy(ch + 20);
        // The copies of the world in view (two when you're looking across the edge of the map)
        const copies: number[] = [];
        for (let k = Math.ceil((vx0 - w.box.x1) / WRAP); k * WRAP + w.box.x0 <= vx1; k++) copies.push(k * WRAP);
        const seen = (b: Box, off: number): boolean => b.x1 + off >= vx0 && b.x0 + off <= vx1 && b.y1 >= vy0 && b.y0 <= vy1;
        const onMap = (off: number): void => ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (ox + off * s), dpr * oy);
        const strokeAll = (tiles: { box: Box; path: Path2D }[]): void => {
            for (const off of copies) {
                onMap(off);
                for (const t of tiles) if (seen(t.box, off)) ctx.stroke(t.path);
            }
        };
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = "#a8cbd3";
        ctx.fillRect(0, 0, cw, ch);
        // Sea: a faint texture of swell, pinned to the map as it pans
        const s = cam.s;
        const ox = cw / 2 - cam.x * s, oy = ch / 2 - cam.y * s;
        ctx.save();
        ctx.globalAlpha = 0.16;
        ctx.fillStyle = texture(ctx, "water", { tint: "#e8f8ff", scale: 1.6, dx: ox, dy: oy });
        ctx.fillRect(0, 0, cw, ch);
        ctx.restore();
        // Engraved ripple lines following the coast, as on an old chart
        ctx.lineJoin = "round";
        for (const k of [4, 2.5, 1]) {
            ctx.strokeStyle = `rgba(60, 100, 115, ${0.06 + (4 - k) * 0.03})`;
            ctx.lineWidth = (k * 7) / s;
            strokeAll(art.coast);
            if (k === 1) break;
            ctx.strokeStyle = "rgba(200, 230, 235, 0.35)";
            ctx.lineWidth = (k * 7 - 3) / s;
            strokeAll(art.coast);
        }
        // Land casts a soft shadow onto the sea
        ctx.save();
        ctx.shadowColor = "rgba(40, 60, 70, 0.35)";
        ctx.shadowBlur = 8 * dpr;
        ctx.shadowOffsetX = 2 * dpr;
        ctx.shadowOffsetY = 3 * dpr;
        ctx.fillStyle = "#e4dcc6";
        for (const off of copies) { onMap(off); ctx.fill(art.land, "evenodd"); }
        ctx.restore();
        ctx.save();
        const land = new Path2D();
        for (const off of copies) land.addPath(art.land, new DOMMatrix([s, 0, 0, s, ox + off * s, oy]));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clip(land, "evenodd");
        ctx.fillStyle = "#e4dcc6";
        ctx.fill(land, "evenodd");
        const isStart = !started();
        for (const reg of w.regions) {
            const where = copies.filter((off) => seen(reg.box, off));
            if (!where.length) continue;
            const r = reg.i, path = art.regions[r];
            let fill = "";
            if (rw.open.has(r)) {
                const h = hue(reg.country), done = rw.complete(r);
                fill = `hsl(${h} ${done ? 52 : 42}% ${done ? 66 : 74 + (r % 3) * 3}%)`;
            } else if (isStart) fill = `hsl(${hue(reg.country)} 30% ${80 + (r % 3) * 3}%)`;
            else if (rw.canUnlock(r)) fill = "#f1e8cf";
            if (pick?.kind === "region" && pick.r === r) fill = rw.open.has(r) ? `hsl(${hue(reg.country)} 60% 60%)` : "#fff4d0";
            if (fill) { ctx.globalAlpha = 0.85; ctx.fillStyle = fill; for (const off of where) { onMap(off); ctx.fill(path, "evenodd"); } ctx.globalAlpha = 1; }
        }
        // Parchment grain over all the land (drawn in screen space so it stays fine at any zoom)
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.globalAlpha = 0.45;
        ctx.globalCompositeOperation = "multiply";
        ctx.fillStyle = texture(ctx, "sand", { tint: "#fff4e0", scale: 0.9, dx: ox, dy: oy });
        ctx.fillRect(0, 0, cw, ch);
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = texture(ctx, "concrete", { tint: "#fff0d8", scale: 2.5, dx: ox, dy: oy });
        ctx.fillRect(0, 0, cw, ch);
        ctx.restore();
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(90, 64, 38, 0.35)";
        ctx.lineWidth = 0.9 / s;
        strokeAll(art.borders);
        ctx.strokeStyle = "rgba(90, 50, 30, 0.75)";
        ctx.lineWidth = 1.8 / s;
        ctx.setLineDash([5 / s, 3 / s]);
        strokeAll(art.countries);
        ctx.setLineDash([]);
        ctx.restore();
        ctx.strokeStyle = "#6f8f97";
        ctx.lineWidth = 1.1 / s;
        strokeAll(art.coast);
        // Aged-paper vignette
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        vignette(ctx, cw, ch, 0.28);
    };

    const label = (text: string, x: number, y: number, font: string, fill: string, align: CanvasTextAlign = "center"): void => {
        ctx.font = font;
        ctx.textAlign = align;
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(244, 238, 222, 0.9)";
        ctx.strokeText(text, x, y);
        ctx.fillStyle = fill;
        ctx.fillText(text, x, y);
    };

    const draw = (now: number): void => {
        drawMap(now);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.textBaseline = "middle";
        const s = cam.s;

        // Region names and prices. Prices always show; names only where there's room.
        const isStart = !started();
        const placed: number[] = [];
        const room = (x0: number, y0: number, x1: number, y1: number): boolean => {
            for (let k = 0; k < placed.length; k += 4) if (x0 < placed[k + 2] && x1 > placed[k] && y0 < placed[k + 3] && y1 > placed[k + 1]) return false;
            placed.push(x0, y0, x1, y1);
            return true;
        };
        const nameFits = (text: string, x: number, y: number, font: string): boolean => {
            ctx.font = font;
            const hw = ctx.measureText(text).width / 2 + 3;
            return room(x - hw, y - 8, x + hw, y + 8);
        };
        for (const reg of bySize) {
            const r = reg.i, open = rw.open.has(r), can = !isStart && rw.canUnlock(r);
            if (!open && !can && !isStart) continue;
            const x = sx(reg.lx), y = sy(reg.ly);
            if (x < -80 || x > cw + 80 || y < -40 || y > ch + 40) continue;
            const big = reg.cities.length >= 4 || s > 0.16;
            if (can) {
                const price = money(rw.unlockCost(r));
                ctx.font = "700 11px Georgia, serif";
                const tw = ctx.measureText(price).width + 14;
                ctx.fillStyle = save.cash >= rw.unlockCost(r) ? "#2f6b3a" : "#7d6a4f";
                ctx.beginPath();
                ctx.roundRect(x - tw / 2, y - 9 + (big ? 9 : 0), tw, 18, 9);
                ctx.fill();
                ctx.fillStyle = "#fffaf0";
                ctx.textAlign = "center";
                ctx.fillText(price, x, y + (big ? 9 : 0));
                room(x - tw / 2, y - 9 + (big ? 9 : 0), x + tw / 2, y + 9 + (big ? 9 : 0));
                const font = "italic 600 11px Georgia, serif";
                if (big && nameFits(reg.name, x, y - 8, font)) label(reg.name, x, y - 8, font, "#5b4630");
            } else if ((open && s > 0.09 && s < 0.6) || (isStart && (reg.main.x1 - reg.main.x0) * s > 70)) {
                const text = reg.name.toUpperCase(), font = `600 ${open ? 10 : 9}px Georgia, serif`, ly = y - (open ? 22 : 0);
                if (nameFits(text, x, ly, font)) label(text, x, ly, font, open ? "rgba(70, 45, 25, 0.6)" : "rgba(70, 45, 25, 0.75)");
            }
        }

        // Lines and trains, gathered into a few paths so a big railway still draws fast.
        const t = now / 1000;
        const halo = LINE_STYLE.map(() => new Path2D()), base = LINE_STYLE.map(() => new Path2D()), inner = LINE_STYLE.map(() => new Path2D());
        const trains = [new Path2D(), new Path2D()], ships = new Path2D(), foils = new Path2D();
        let picked: Path2D | null = null, pickedW = 0;
        const zoomedOut = s < 0.1;
        const pickedPath = new Path2D();
        rw.edges.forEach((e, i) => eachCopy(e, (ax, ay, bx, by) => {
            const lv = spec(e), st = styleOf(e), full = e.load / lv.cap;
            if (full > 1) { halo[st].moveTo(ax, ay); halo[st].lineTo(bx, by); }
            base[st].moveTo(ax, ay); base[st].lineTo(bx, by);
            inner[st].moveTo(ax, ay); inner[st].lineTo(bx, by);
            if (pick?.kind === "line" && pick.e === i) { picked = pickedPath; pickedPath.moveTo(ax, ay); pickedPath.lineTo(bx, by); pickedW = LINE_STYLE[st].w + 8; }
            // Trains: more of them on busier lines, faster on better ones.
            const len = Math.hypot(bx - ax, by - ay);
            if (len < 14) return;
            const n = Math.max(1, Math.min(6, Math.floor(len / 24), Math.round(Math.min(1, full) * 5)));
            const speed = (lv.speed / 3600) * 60; // map km per real second, sped up
            const dx = (bx - ax) / len, dy = (by - ay) / len;
            const hl = zoomedOut ? 3 : 4.5, hw = zoomedOut ? 1.5 : 2;
            const path = trains[e.lvl >= 3 ? 1 : 0], hulls = e.lvl >= HYDROFOIL ? foils : ships;
            for (let k = 0; k < n; k++) {
                let u = ((t * speed) / e.km + k / n) % 1;
                if (k % 2) u = 1 - u;
                const x = ax + (bx - ax) * u, y = ay + (by - ay) * u;
                if (e.ferry) { // a hull with a pointed bow, facing the way it sails
                    const f = k % 2 ? -1 : 1, fx = dx * f, fy = dy * f;
                    hulls.moveTo(x + fx * (hl + 3), y + fy * (hl + 3));
                    hulls.lineTo(x + fx * 1.5 - fy * (hw + 1), y + fy * 1.5 + fx * (hw + 1));
                    hulls.lineTo(x - fx * hl - fy * (hw + 1), y - fy * hl + fx * (hw + 1));
                    hulls.lineTo(x - fx * hl + fy * (hw + 1), y - fy * hl - fx * (hw + 1));
                    hulls.lineTo(x + fx * 1.5 + fy * (hw + 1), y + fy * 1.5 - fx * (hw + 1));
                    hulls.closePath();
                    continue;
                }
                path.moveTo(x - dx * hl - dy * hw, y - dy * hl + dx * hw);
                path.lineTo(x + dx * hl - dy * hw, y + dy * hl + dx * hw);
                path.lineTo(x + dx * hl + dy * hw, y + dy * hl - dx * hw);
                path.lineTo(x - dx * hl + dy * hw, y - dy * hl - dx * hw);
                path.closePath();
            }
        }));
        ctx.lineCap = "round";
        ctx.strokeStyle = `rgba(235, 90, 40, ${0.35 + 0.25 * Math.sin(t * 4)})`;
        for (let l = 1; l < LINE_STYLE.length; l++) { ctx.lineWidth = LINE_STYLE[l].w + 7; ctx.stroke(halo[l]); }
        if (picked) {
            ctx.strokeStyle = "#f3b33d";
            ctx.lineWidth = pickedW;
            ctx.stroke(picked);
        }
        if (!zoomedOut) { // wooden sleepers under the better lines
            ctx.lineCap = "butt";
            ctx.strokeStyle = "rgba(70, 45, 25, 0.7)";
            ctx.setLineDash([1.4, 2.6]);
            for (let l = 2; l < MAGLEV; l++) { ctx.lineWidth = LINE_STYLE[l].w + 6; ctx.stroke(base[l]); }
            ctx.setLineDash([]);
            ctx.lineCap = "round";
        }
        // Ferry routes: a dashed wake on the water
        ctx.strokeStyle = "rgba(36, 84, 104, 0.75)";
        ctx.setLineDash([6, 6]);
        ctx.lineWidth = LINE_STYLE[FERRY].w + 1.6;
        ctx.stroke(base[FERRY]);
        ctx.strokeStyle = LINE_STYLE[FERRY].c;
        ctx.lineWidth = LINE_STYLE[FERRY].w;
        ctx.stroke(inner[FERRY]);
        ctx.setLineDash([]);
        ctx.strokeStyle = "#2a1d12";
        for (let l = 1; l <= VACUUM; l++) { ctx.lineWidth = LINE_STYLE[l].w + 2; ctx.stroke(base[l]); }
        for (let l = 1; l <= VACUUM; l++) {
            ctx.strokeStyle = l === 2 ? "#d9c9a8" : LINE_STYLE[l].c;
            ctx.lineWidth = l === 2 ? 1.2 : LINE_STYLE[l].w;
            if (l === 1) ctx.setLineDash([5, 3]);
            ctx.stroke(inner[l]);
            ctx.setLineDash([]);
        }
        // Maglev: a glowing guideway down the middle
        ctx.strokeStyle = "#b9f3ff";
        ctx.lineWidth = 1.6;
        ctx.stroke(inner[MAGLEV]);
        // Vacuum trains: a glass tube, shining, with a ring every so often
        ctx.strokeStyle = "rgba(226, 255, 250, 0.85)";
        ctx.lineWidth = 3;
        ctx.stroke(inner[VACUUM]);
        ctx.lineCap = "butt";
        ctx.strokeStyle = "#0f4f4a";
        ctx.lineWidth = LINE_STYLE[VACUUM].w;
        ctx.setLineDash([1.6, 10]);
        ctx.stroke(inner[VACUUM]);
        ctx.setLineDash([]);
        ctx.lineCap = "round";
        ctx.lineWidth = 1;
        ctx.strokeStyle = "#1a120b";
        ctx.fillStyle = "#fff3d6";
        ctx.fill(trains[0]);
        ctx.fillStyle = "#ffffff";
        ctx.fill(trains[1]);
        ctx.fillStyle = "#e4572e";
        ctx.fill(ships);
        ctx.fillStyle = "#ffd23f";
        ctx.fill(foils);
        if (!zoomedOut) { ctx.stroke(trains[0]); ctx.stroke(trains[1]); ctx.stroke(ships); ctx.stroke(foils); }

        // A line being dragged or about to be built.
        const preview = (a: number, x: number, y: number, ok: boolean): void => {
            ctx.strokeStyle = ok ? "#2f6b3a" : "#b5332c";
            ctx.lineWidth = 3;
            ctx.setLineDash([7, 5]);
            ctx.beginPath(); ctx.moveTo(sx(w.cities[a].x), sy(w.cities[a].y)); ctx.lineTo(x, y); ctx.stroke();
            ctx.setLineDash([]);
        };
        if (dragLine) {
            const b = cityAt(dragLine.x, dragLine.y);
            preview(dragLine.a, b >= 0 ? sx(w.cities[b].x) : dragLine.x, b >= 0 ? sy(w.cities[b].y) : dragLine.y, b >= 0 && (rw.check(dragLine.a, b).ok || rw.checkFerry(dragLine.a, b).ok));
        }
        if (pick?.kind === "pair") preview(pick.a, sx(w.cities[pick.a].x) + across(w.cities[pick.a].x, w.cities[pick.b].x) * s, sy(w.cities[pick.b].y), pick.check.ok || pick.ferry.ok);

        // Cities: also gathered into a few paths.
        const faded = new Path2D(), rings = new Path2D(), dots = [new Path2D(), new Path2D(), new Path2D()];
        const names: [string, number, number, number][] = [];
        for (const city of w.cities) {
            const c = city.i;
            const x = sx(city.x), y = sy(city.y);
            if (x < -30 || x > cw + 30 || y < -30 || y > ch + 30) continue;
            if (!cityShown(c)) {
                if ((s < 0.1 && city.size < 4) || (s < 0.05 && city.size < 5)) continue;
                const r = 1.2 + city.size * 0.5;
                faded.moveTo(x + r, y);
                faded.arc(x, y, r, 0, Math.PI * 2);
                continue;
            }
            const r = cityR(c), on = rw.at[c].length > 0;
            const sel = (pick?.kind === "city" && pick.c === c) || (pick?.kind === "pair" && (pick.a === c || pick.b === c)) || dragLine?.a === c;
            if (sel) {
                ctx.fillStyle = "rgba(243, 179, 61, 0.55)";
                ctx.beginPath(); ctx.arc(x, y, r + 6 + Math.sin(t * 5) * 1.5, 0, Math.PI * 2); ctx.fill();
            }
            rings.moveTo(x + r, y);
            rings.arc(x, y, r, 0, Math.PI * 2);
            if (on) {
                const sv = rw.cityServed[c], d = Math.max(1.5, r * 0.45);
                const path = dots[sv > 0.85 ? 0 : sv > 0.5 ? 1 : 2];
                path.moveTo(x + d, y);
                path.arc(x, y, d, 0, Math.PI * 2);
            }
            const showName = city.size >= 5 || (s > 0.13 && city.size >= 4) || (s > 0.22 && city.size >= 3) || s > 0.36 || sel;
            if (showName) names.push([city.name, x + r + 4, y, city.size]);
        }
        ctx.fillStyle = "rgba(90, 70, 50, 0.45)";
        ctx.fill(faded);
        ctx.fillStyle = "#fffaf0";
        ctx.fill(rings);
        ctx.strokeStyle = "#2a1d12";
        ctx.lineWidth = 1.8;
        ctx.stroke(rings);
        ["#2f6b3a", "#c8963e", "#b5332c"].forEach((col, k) => { ctx.fillStyle = col; ctx.fill(dots[k]); });
        for (const [text, x, y, size] of names) label(text, x, y, `${size >= 4 ? 700 : 600} ${size >= 4 ? 12 : 11}px "Segoe UI", system-ui, sans-serif`, "#2a1d12", "left");
    };

    // ---- the clock ----------------------------------------------------------

    let last = performance.now();
    let hudAt = 0, goalAt = 0, saveAt = 0, cardAt = 0;
    let wall = Date.now();
    const frame = (now: number): void => {
        if (dead) return;
        const dtWall = (Date.now() - wall) / 1000;
        wall = Date.now();
        let dt = (now - last) / 1000;
        last = now;
        if (dtWall > 5) {
            // The tab was asleep: pay out like time away.
            const got = rw.income * Math.min(AWAY_MAX_S, dtWall) * AWAY_SHARE;
            save.cash += got;
            save.earned += got;
            if (got > 1 && dtWall > 60) toast(`While you were away your trains earned ${money(got)}`, "good");
            dt = 0;
        }
        rw.step(Math.min(dt, 0.25));
        if (now - hudAt > 250) { hudAt = now; hud(); }
        if (now - goalAt > 1000) { goalAt = now; checkGoals(); }
        if (now - cardAt > 1000 && (pick?.kind === "line" || pick?.kind === "region" || pick?.kind === "pair")) {
            cardAt = now;
            if (pick.kind === "pair") Object.assign(pick, checks(pick.a, pick.b));
            if (!pressing) showCard();
        }
        if (now - saveAt > 5000) { saveAt = now; store(); }
        draw(now);
        raf = requestAnimationFrame(frame);
    };
    let raf = requestAnimationFrame(frame);
    const onHide = (): void => { if (document.visibilityState === "hidden") store(); };
    document.addEventListener("visibilitychange", onHide);

    resize();
    hud();
    showCard();
    // Lets automated checks find cities on screen.
    Object.defineProperty(canvas, "probe", { value: { w, rw, save, at: (c: number): [number, number] => [sx(w.cities[c].x), sy(w.cities[c].y)], region: (r: number): [number, number] => [sx(w.regions[r].lx), sy(w.regions[r].ly)] } });

    return () => {
        dead = true;
        cancelAnimationFrame(raf);
        ro.disconnect();
        document.removeEventListener("visibilitychange", onHide);
        store();
    };
}
