import { loadKeep, storeKeep } from "../../shared/keep-save";
import { playPop, playSuccess, playFail } from "../../shared/sound";
import { buildWorld, nearestCity, isLand, type World, type MapId } from "./world";
import { NORTH_AMERICA } from "./map-na";
import { EUROPE } from "./map-eu";
import { Railway, newSave, money, LEVELS, EUROPE_COST, EUROPE_NEEDS, AWAY_SHARE, AWAY_MAX_S, type Save, type Check } from "./sim";
import { GOALS, openOn } from "./goals";

// Iron Rails: start in one state, province or country and lay track between
// its cities. Every line earns money from the passengers riding it; spend it
// on more track, faster lines and new regions next door, until the whole of
// North America (and then Europe) is one railway. The railway is kept for
// good and keeps earning a little while the game is closed.

const KEEP = "iron-rails";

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
            <button id="goalsBtn">🎯<span class="bn"> Goals</span><i id="goalDot" class="hidden"></i></button>
            <button id="mapBtn">🌍<span class="bn"> Europe</span></button>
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
const world = (): World => (WORLD ??= buildWorld([NORTH_AMERICA, EUROPE]));

interface MapArt {
    land: Path2D;
    water: Path2D;
    regions: Map<number, Path2D>;
    borders: Path2D;
    countries: Path2D;
    box: { x0: number; y0: number; x1: number; y1: number };
}
const ART = new Map<MapId, MapArt>();

function artFor(w: World, id: MapId): MapArt {
    const have = ART.get(id);
    if (have) return have;
    const m = w.maps[id];
    const poly = (p: Path2D, flat: number[]): void => {
        p.moveTo(flat[0], flat[1]);
        for (let k = 2; k < flat.length; k += 2) p.lineTo(flat[k], flat[k + 1]);
        p.closePath();
    };
    const segs = (flat: number[]): Path2D => {
        const p = new Path2D();
        for (let k = 0; k < flat.length; k += 4) { p.moveTo(flat[k], flat[k + 1]); p.lineTo(flat[k + 2], flat[k + 3]); }
        return p;
    };
    const land = new Path2D(), water = new Path2D();
    m.land.forEach((p) => poly(land, p));
    m.water.forEach((p) => poly(water, p));
    const regions = new Map<number, Path2D>();
    for (const r of m.regions) {
        const p = new Path2D();
        w.regions[r].cells.forEach((c) => poly(p, c));
        regions.set(r, p);
    }
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const c of m.cities) {
        const city = w.cities[c];
        box.x0 = Math.min(box.x0, city.x); box.x1 = Math.max(box.x1, city.x);
        box.y0 = Math.min(box.y0, city.y); box.y1 = Math.max(box.y1, city.y);
    }
    const art: MapArt = { land, water, regions, borders: segs(m.borders), countries: segs(m.countryBorders), box };
    ART.set(id, art);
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
];
const SIZE_NAME = ["", "Town", "Small city", "City", "Big city", "Metropolis"];

type Pick =
    | { kind: "city"; c: number }
    | { kind: "pair"; a: number; b: number; check: Check }
    | { kind: "line"; e: number; confirmRemove?: boolean }
    | { kind: "region"; r: number }
    | null;

export function mount(shadow: ShadowRoot): () => void {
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

    const w = world();
    const loaded = loadKeep<Save>(KEEP);
    const save: Save = loaded && loaded.v === 1 ? loaded : newSave();
    const rw = new Railway(w, save);
    let view: MapId = save.view === "eu" && save.europe ? "eu" : "na";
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
        save.view = view;
        storeKeep(KEEP, save);
    };

    // ---- camera -------------------------------------------------------------

    const fitScale = (): number => {
        const b = artFor(w, view).box, pad = 120;
        return Math.min(cw / (b.x1 - b.x0 + pad * 2), ch / (b.y1 - b.y0 + pad * 2));
    };
    const clampCam = (): void => {
        const b = artFor(w, view).box, f = fitScale();
        cam.s = Math.min(2.2, Math.max(f * 0.85, cam.s));
        cam.x = Math.min(b.x1 + 200, Math.max(b.x0 - 200, cam.x));
        cam.y = Math.min(b.y1 + 200, Math.max(b.y0 - 200, cam.y));
    };
    const fit = (): void => {
        const b = artFor(w, view).box;
        cam.x = (b.x0 + b.x1) / 2;
        cam.y = (b.y0 + b.y1) / 2;
        cam.s = fitScale();
    };
    /** Zooms to the open part of the map (or the whole map before you start). */
    const home = (): void => {
        const mine = [...rw.open].filter((r) => w.regions[r].map === view).flatMap((r) => w.regions[r].cities);
        if (!mine.length) { fit(); return; }
        const xs = mine.map((c) => w.cities[c].x), ys = mine.map((c) => w.cities[c].y);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        cam.x = (x0 + x1) / 2;
        cam.y = (y0 + y1) / 2;
        cam.s = Math.min(cw / (x1 - x0 + 700), ch / (y1 - y0 + 600));
        clampCam();
    };
    const sx = (x: number): number => (x - cam.x) * cam.s + cw / 2;
    const sy = (y: number): number => (y - cam.y) * cam.s + ch / 2;
    const wx = (x: number): number => (x - cw / 2) / cam.s + cam.x;
    const wy = (y: number): number => (y - ch / 2) / cam.s + cam.y;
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

    const started = (): boolean => [...rw.open].some((r) => w.regions[r].map === view);
    const cityShown = (c: number): boolean => rw.open.has(w.cities[c].region);
    const cityR = (c: number): number => (2.2 + w.cities[c].size * 1.05) * Math.min(1.5, Math.max(0.75, Math.sqrt(cam.s / 0.12)));

    const cityAt = (px: number, py: number): number => {
        let best = -1, bd = Infinity;
        for (const c of w.maps[view].cities) {
            if (!cityShown(c)) continue;
            const d = Math.hypot(sx(w.cities[c].x) - px, sy(w.cities[c].y) - py);
            if (d < Math.max(14, cityR(c) + 6) && d < bd) { bd = d; best = c; }
        }
        return best;
    };
    const lineAt = (px: number, py: number): number => {
        let best = -1, bd = 9;
        rw.edges.forEach((e, i) => {
            const a = w.cities[e.a], b = w.cities[e.b];
            if (a.map !== view) return;
            const ax = sx(a.x), ay = sy(a.y), bx = sx(b.x), by = sy(b.y);
            const l2 = (bx - ax) ** 2 + (by - ay) ** 2;
            const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / (l2 || 1)));
            const d = Math.hypot(px - (ax + (bx - ax) * t), py - (ay + (by - ay) * t));
            if (d < bd) { bd = d; best = i; }
        });
        return best;
    };
    const regionAtScreen = (px: number, py: number): number => {
        const x = wx(px), y = wy(py), m = w.maps[view];
        if (!isLand(m, x, y)) return -1;
        return w.cities[nearestCity(w, m, x, y)].region;
    };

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
                <p class="hint">Tap another city (or drag from this one) to lay track.</p>${btn("close", "Done", "plain")}`;
        } else if (pick.kind === "pair") {
            const a = w.cities[pick.a], b = w.cities[pick.b], k = pick.check;
            html = `<h3>${a.name} → ${b.name}</h3><p class="sub">${Math.round(k.km)} km${k.water ? ` · ${k.water} km bridge or tunnel` : ""}</p>
                ${k.ok ? `<p>Single track. Trains start running as soon as it's built.</p>` : `<p class="bad">${k.why}</p>`}
                <div class="row">${k.ok ? btn("build", `Build · ${money(k.cost)}`, "main", save.cash < k.cost) : ""}${btn("close", "Cancel", "plain")}</div>`;
        } else if (pick.kind === "line") {
            const e = rw.edges[pick.e];
            if (!e) { pick = null; showCard(); return; }
            const lv = LEVELS[e.lvl], next = LEVELS[e.lvl + 1], full = e.load / lv.cap;
            const cost = rw.upgradeCost(pick.e);
            html = `<h3>${w.cities[e.a].name} — ${w.cities[e.b].name}</h3><p class="sub">${lv.name} · ${Math.round(e.km)} km · ${lv.speed} km/h</p>
                <div class="ir-load"><i style="width:${Math.min(100, full * 100)}%" class="${full > 1 ? "over" : full > 0.8 ? "busy" : ""}"></i></div>
                <p>${full > 1 ? `<b class="bad">Full:</b> ${Math.round(full * 100)}% of seats wanted. Upgrade to carry more.` : `${Math.round(full * 100)}% full.`}</p>
                <div class="row">${next ? (rw.levelLocked(e.lvl + 1) ? `<span class="lock">${next.name} unlocks at ${next.regions} regions</span>` : btn("upgrade", `${next.name} · ${money(cost)}`, "main", save.cash < cost)) : `<span class="lock">Fastest line there is</span>`}
                ${btn("remove", pick.confirmRemove ? "Really remove?" : "Remove", "danger")}${btn("close", "Done", "plain")}</div>`;
        } else {
            const r = w.regions[pick.r], open = rw.open.has(pick.r);
            const linked = r.cities.filter((c) => rw.at[c].length).length;
            let action = "";
            if (!open) {
                if (!started()) action = view === "eu" && !save.europe ? `<p class="bad">Europe isn't open yet.</p>` : btn("unlock", `Start here · free`, "main");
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
            const canEurope = !save.europe && save.open.length >= EUROPE_NEEDS;
            sheet.innerHTML = `<div class="ir-sheet-head"><h3>Goals</h3>${btn("closeSheet", "✕", "plain")}</div>
                ${save.europe ? "" : `<div class="ir-europe"><b>🌍 Europe</b><span>${canEurope ? `Ready: open a second railway across the Atlantic.` : `Opens once you have ${EUROPE_NEEDS} regions (${save.open.length} now).`}</span>${btn("europe", `Open Europe · ${money(EUROPE_COST)}`, "main", !canEurope || save.cash < EUROPE_COST)}</div>`}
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
                <li><b>Upgrade:</b> a line can only carry so much. Red lines are full: tap one to double it, electrify it, and later make it high-speed.</li>
                <li><b>Grow:</b> cities where everyone gets a seat grow, which brings more passengers, so keep upgrading.</li>
                <li><b>Expand:</b> tap a grey region next to yours to unlock it. Each one costs more than the last. Crossing into a new country costs extra.</li>
                <li><b>Europe:</b> after ${EUROPE_NEEDS} regions you can open a second railway across the Atlantic (in Goals).</li>
                <li>Your railway is saved for good and keeps earning a little while the game is closed (up to 8 hours).</li>
                <li>Drag to move the map, pinch or scroll to zoom.</li>
                </ul>`;
        }
    };
    sheet.addEventListener("click", (ev) => {
        const act = (ev.target as HTMLElement).closest("button")?.dataset.act;
        if (act === "closeSheet") showSheet(sheetKind);
        else if (act === "europe" && !save.europe && save.open.length >= EUROPE_NEEDS && save.cash >= EUROPE_COST) {
            save.cash -= EUROPE_COST;
            save.europe = true;
            playSuccess();
            sheetKind = "";
            sheet.classList.add("hidden");
            switchMap("eu");
            toast("Europe is open! Tap any region to start your railway there.", "good");
            store();
        }
    });

    const switchMap = (to: MapId): void => {
        view = to;
        pick = null;
        showCard();
        home();
        hud();
    };
    $<HTMLButtonElement>("#goalsBtn").addEventListener("click", () => showSheet("goals"));
    $<HTMLButtonElement>("#helpBtn").addEventListener("click", () => showSheet("help"));
    $<HTMLButtonElement>("#fitBtn").addEventListener("click", () => { fit(); clampCam(); });
    $<HTMLButtonElement>("#mapBtn").addEventListener("click", () => {
        if (!save.europe) { showSheet("goals"); return; }
        switchMap(view === "na" ? "eu" : "na");
    });

    // ---- top bar ------------------------------------------------------------

    const cashEl = $<HTMLElement>("#cash"), incEl = $<HTMLElement>("#inc"), regsEl = $<HTMLElement>("#regs");
    const mapBtn = $<HTMLButtonElement>("#mapBtn"), goalDot = $<HTMLElement>("#goalDot");
    const hud = (): void => {
        cashEl.textContent = money(save.cash);
        incEl.textContent = `${money(rw.income)}/s`;
        regsEl.textContent = `${openOn(rw, view)} / ${w.maps[view].regions.length}`;
        mapBtn.innerHTML = view === "na" ? `🌍<span class="bn"> Europe</span>` : `🌎<span class="bn"> America</span>`;
        mapBtn.classList.toggle("locked", !save.europe);
        goalDot.classList.toggle("hidden", save.europe || save.open.length < EUROPE_NEEDS || save.cash < EUROPE_COST);
        const msg = !started() ? (view === "eu" && !save.europe ? "" : `Choose where your railway starts: tap any ${view === "na" ? "state, province or country" : "country or region"}.`) : rw.edges.length === 0 ? "Tap a city, then another, to lay your first line." : "";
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
            if (b >= 0 && b !== dragLine.a) pick = { kind: "pair", a: dragLine.a, b, check: rw.check(dragLine.a, b) };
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
            if (pick?.kind === "city" && pick.c !== c) pick = { kind: "pair", a: pick.c, b: c, check: rw.check(pick.c, c) };
            else if (pick?.kind === "pair" && pick.b !== c) pick = { kind: "pair", a: pick.b, b: c, check: rw.check(pick.b, c) };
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
    // it's painted onto a spare canvas and copied each frame.
    const mapLayer = document.createElement("canvas");
    let mapKey = "";
    const drawMap = (): void => {
        const pickR = pick?.kind === "region" ? pick.r : -1;
        const key = `${view}|${cam.x}|${cam.y}|${cam.s}|${cw}|${ch}|${dpr}|${save.open.length}|${save.lines.length}|${save.europe}|${pickR}`;
        if (key !== mapKey) {
            mapKey = key;
            if (mapLayer.width !== canvas.width || mapLayer.height !== canvas.height) {
                mapLayer.width = canvas.width;
                mapLayer.height = canvas.height;
            }
            paintMap(mapLayer.getContext("2d")!);
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(mapLayer, 0, 0);
    };
    const paintMap = (ctx: CanvasRenderingContext2D): void => {
        const art = artFor(w, view);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = "#a8cbd3";
        ctx.fillRect(0, 0, cw, ch);
        const s = cam.s;
        ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (cw / 2 - cam.x * s), dpr * (ch / 2 - cam.y * s));
        ctx.save();
        ctx.clip(art.land);
        ctx.fillStyle = "#e4dcc6";
        ctx.fill(art.land);
        const isStart = !started() && !(view === "eu" && !save.europe);
        for (const [r, path] of art.regions) {
            const reg = w.regions[r];
            let fill = "";
            if (rw.open.has(r)) {
                const h = hue(reg.country), done = rw.complete(r);
                fill = `hsl(${h} ${done ? 52 : 42}% ${done ? 66 : 74 + (r % 3) * 3}%)`;
            } else if (isStart) fill = `hsl(${hue(reg.country)} 30% ${80 + (r % 3) * 3}%)`;
            else if (rw.canUnlock(r)) fill = "#f1e8cf";
            if (pick?.kind === "region" && pick.r === r) fill = rw.open.has(r) ? `hsl(${hue(reg.country)} 60% 60%)` : "#fff4d0";
            if (fill) { ctx.fillStyle = fill; ctx.fill(path); }
        }
        ctx.fillStyle = "#a8cbd3";
        ctx.fill(art.water);
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(90, 64, 38, 0.35)";
        ctx.lineWidth = 0.9 / s;
        ctx.stroke(art.borders);
        ctx.strokeStyle = "rgba(90, 50, 30, 0.75)";
        ctx.lineWidth = 1.8 / s;
        ctx.setLineDash([5 / s, 3 / s]);
        ctx.stroke(art.countries);
        ctx.setLineDash([]);
        ctx.restore();
        ctx.strokeStyle = "#6f8f97";
        ctx.lineWidth = 1.1 / s;
        ctx.stroke(art.land);
        ctx.stroke(art.water);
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
        drawMap();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.textBaseline = "middle";
        const s = cam.s;

        // Region names and prices.
        const isStart = !started() && !(view === "eu" && !save.europe);
        for (const r of w.maps[view].regions) {
            const reg = w.regions[r], open = rw.open.has(r), can = !isStart && rw.canUnlock(r);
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
                if (big) label(reg.name, x, y - 8, "italic 600 11px Georgia, serif", "#5b4630");
            } else if ((open && s > 0.09 && s < 0.6) || (isStart && big)) {
                label(reg.name.toUpperCase(), x, y - (open ? 22 : 0), `600 ${open ? 10 : 9}px Georgia, serif`, open ? "rgba(70, 45, 25, 0.6)" : "rgba(70, 45, 25, 0.75)");
            }
        }

        // Lines and trains, gathered into a few paths so a big railway still draws fast.
        const t = now / 1000;
        const halo = LINE_STYLE.map(() => new Path2D()), base = LINE_STYLE.map(() => new Path2D()), inner = LINE_STYLE.map(() => new Path2D());
        const trains = [new Path2D(), new Path2D()];
        let picked = null as [number, number, number, number, number] | null;
        const zoomedOut = s < 0.1;
        rw.edges.forEach((e, i) => {
            const a = w.cities[e.a], b = w.cities[e.b];
            if (a.map !== view) return;
            const ax = sx(a.x), ay = sy(a.y), bx = sx(b.x), by = sy(b.y);
            if (Math.max(ax, bx) < -20 || Math.min(ax, bx) > cw + 20 || Math.max(ay, by) < -20 || Math.min(ay, by) > ch + 20) return;
            const full = e.load / LEVELS[e.lvl].cap;
            if (full > 1) { halo[e.lvl].moveTo(ax, ay); halo[e.lvl].lineTo(bx, by); }
            base[e.lvl].moveTo(ax, ay); base[e.lvl].lineTo(bx, by);
            inner[e.lvl].moveTo(ax, ay); inner[e.lvl].lineTo(bx, by);
            if (pick?.kind === "line" && pick.e === i) picked = [ax, ay, bx, by, e.lvl];
            // Trains: more of them on busier lines, faster on better ones.
            const len = Math.hypot(bx - ax, by - ay);
            if (len < 14) return;
            const n = Math.max(1, Math.min(6, Math.floor(len / 24), Math.round((Math.min(e.load, LEVELS[e.lvl].cap) / LEVELS[e.lvl].cap) * 5)));
            const speed = (LEVELS[e.lvl].speed / 3600) * 60; // map km per real second, sped up
            const dx = (bx - ax) / len, dy = (by - ay) / len;
            const hl = zoomedOut ? 3 : 4.5, hw = zoomedOut ? 1.5 : 2;
            const path = trains[e.lvl >= 3 ? 1 : 0];
            for (let k = 0; k < n; k++) {
                let u = ((t * speed) / e.km + k / n) % 1;
                if (k % 2) u = 1 - u;
                const x = ax + (bx - ax) * u, y = ay + (by - ay) * u;
                path.moveTo(x - dx * hl - dy * hw, y - dy * hl + dx * hw);
                path.lineTo(x + dx * hl - dy * hw, y + dy * hl + dx * hw);
                path.lineTo(x + dx * hl + dy * hw, y + dy * hl - dx * hw);
                path.lineTo(x - dx * hl + dy * hw, y - dy * hl - dx * hw);
                path.closePath();
            }
        });
        ctx.lineCap = "round";
        ctx.strokeStyle = `rgba(235, 90, 40, ${0.35 + 0.25 * Math.sin(t * 4)})`;
        for (let l = 1; l < LINE_STYLE.length; l++) { ctx.lineWidth = LINE_STYLE[l].w + 7; ctx.stroke(halo[l]); }
        if (picked) {
            const [ax, ay, bx, by, l] = picked;
            ctx.strokeStyle = "#f3b33d";
            ctx.lineWidth = LINE_STYLE[l].w + 8;
            ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
        }
        ctx.strokeStyle = "#2a1d12";
        for (let l = 1; l < LINE_STYLE.length; l++) { ctx.lineWidth = LINE_STYLE[l].w + 2; ctx.stroke(base[l]); }
        for (let l = 1; l < LINE_STYLE.length; l++) {
            ctx.strokeStyle = l === 2 ? "#d9c9a8" : LINE_STYLE[l].c;
            ctx.lineWidth = l === 2 ? 1.2 : LINE_STYLE[l].w;
            if (l === 1) ctx.setLineDash([5, 3]);
            ctx.stroke(inner[l]);
            ctx.setLineDash([]);
        }
        ctx.lineWidth = 1;
        ctx.strokeStyle = "#1a120b";
        ctx.fillStyle = "#fff3d6";
        ctx.fill(trains[0]);
        ctx.fillStyle = "#ffffff";
        ctx.fill(trains[1]);
        if (!zoomedOut) { ctx.stroke(trains[0]); ctx.stroke(trains[1]); }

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
            preview(dragLine.a, b >= 0 ? sx(w.cities[b].x) : dragLine.x, b >= 0 ? sy(w.cities[b].y) : dragLine.y, b >= 0 && rw.check(dragLine.a, b).ok);
        }
        if (pick?.kind === "pair") preview(pick.a, sx(w.cities[pick.b].x), sy(w.cities[pick.b].y), pick.check.ok);

        // Cities: also gathered into a few paths.
        const faded = new Path2D(), rings = new Path2D(), dots = [new Path2D(), new Path2D(), new Path2D()];
        const names: [string, number, number, number][] = [];
        for (const c of w.maps[view].cities) {
            const city = w.cities[c];
            const x = sx(city.x), y = sy(city.y);
            if (x < -30 || x > cw + 30 || y < -30 || y > ch + 30) continue;
            if (!cityShown(c)) {
                if (s < 0.1 && city.size < 4) continue;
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
            if (pick.kind === "pair") pick.check = rw.check(pick.a, pick.b);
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
