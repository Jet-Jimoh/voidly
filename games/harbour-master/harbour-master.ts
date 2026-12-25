import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { litGradient, shadeColor, softShadow, sphereGradient, texture, vignette } from "../../shared/realism";
import { playBoom, playFail, playPop, playSuccess, playThud } from "../../shared/sound";
import { createPause } from "../../shared/pause";
import { loadKeep, storeKeep } from "../../shared/keep-save";
import { loadGame, saveGame, clearGame } from "../../shared/saved-game";
import { CARGO, CARGOS, H, HARBOURS, KIND, W, onLand, type Berth, type Cargo, type Harbour, type Kind } from "./harbours";

// Harbour Master. Ships sail in from the sea, each carrying one kind of
// cargo. Drag a course from a ship to a free berth of its colour; the cranes
// unload it, then drag it back out to the open sea to get paid. Ships that
// touch crash, and three crashes close the harbour for the day.
//
// It's a long game: the money you earn stays. Between shifts, the Harbour
// Office builds new berths, buys upgrades, and opens up bigger harbours.

const DAY = 150 * 60; // frames in a shift
const MAX_CRASHES = 3;
const PROGRESS = "harbour-master";
const SHIFT = "harbour-master";

type Up = "crane" | "pilot" | "fee" | "cafe" | "radar" | "cover";
const UPS: Record<Up, { name: string; max: number; base: number; what: (l: number) => string }> = {
    crane: { name: "Cranes", max: 6, base: 90, what: (l) => `unload ${Math.round((1 - 0.88 ** l) * 100)}% faster` },
    pilot: { name: "Pilots", max: 5, base: 110, what: (l) => `ships sail ${l * 8}% faster` },
    fee: { name: "Harbour dues", max: 8, base: 120, what: (l) => `+${l * 12}% pay per ship` },
    cafe: { name: "Waterside café", max: 5, base: 80, what: (l) => `ships wait ${l * 20}% longer` },
    radar: { name: "Radar", max: 3, base: 160, what: (l) => (l >= 3 ? "warns early, ships brake" : l ? `warns ${l * 0.8 + 0.8}s ahead` : "warns 0.8s ahead") },
    cover: { name: "Insurance", max: 4, base: 100, what: (l) => `crash fines −${l * 20}%` },
};
const UP_KEYS = Object.keys(UPS) as Up[];

interface Progress {
    cash: number;
    day: number;
    at: string;
    owned: Record<string, (Cargo | null)[]>;
    days: Record<string, number>; // shifts played at each harbour
    up: Record<Up, number>;
    stats: { served: number; crashes: number; best: number };
}

interface Ship {
    id: number;
    kind: Kind;
    cargo: Cargo;
    x: number; y: number; a: number;
    vx: number; vy: number;
    path: [number, number][];
    goal: number | null; // berth it's heading for
    exit: boolean; // path runs off the map
    drift: number; // pixels still to sail in before dropping anchor
    state: "sea" | "docking" | "unloading" | "ready" | "leaving" | "gone";
    berth: number | null;
    work: number; // unloading frames left
    wait: number; // patience frames left
    age: number;
    warn: number;
    done: boolean; // unloaded
}

interface Shift {
    hid: string;
    t: number;
    ships: Ship[];
    nextId: number;
    spawnIn: number;
    earned: number;
    fines: number;
    crashes: number;
    served: number;
    missed: number;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Harbour Master</h1>
    <p id="hint">Drag from a ship to a berth of its colour · when it's unloaded, drag it back out to sea · don't let ships touch</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="game-popup" id="popup"><div class="game-popup-card" id="card"></div></div>
    </div>
</div>
`;

const fresh = (): Progress => ({
    cash: 0, day: 1, at: "cove",
    owned: { cove: ownedStart(HARBOURS[0]) },
    days: {},
    up: { crane: 0, pilot: 0, fee: 0, cafe: 0, radar: 0, cover: 0 },
    stats: { served: 0, crashes: 0, best: 0 },
});
function ownedStart(h: Harbour): (Cargo | null)[] {
    const list: (Cargo | null)[] = h.berths.map(() => null);
    for (const [i, c] of h.start) list[i] = c;
    return list;
}
const money = (n: number): string => `$${Math.round(n).toLocaleString("en-US")}`;
const dock = (b: Berth, r: number): [number, number] => [b.x + b.nx * (r * 1.45 + 3), b.y + b.ny * (r * 1.45 + 3)];
const approach = (b: Berth): [number, number] => [b.x + b.nx * 30, b.y + b.ny * 30];

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render());
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => running });
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const card = $<HTMLDivElement>(shadow, "#card");

    const loaded = loadKeep<Progress>(PROGRESS);
    const prog: Progress = loaded ? { ...fresh(), ...loaded, up: { ...fresh().up, ...loaded.up }, stats: { ...fresh().stats, ...loaded.stats } } : fresh();
    const keep = (): void => { storeKeep(PROGRESS, prog); };
    const harbour = (): Harbour => HARBOURS.find((h) => h.id === prog.at) ?? HARBOURS[0];

    let s: Shift | null = null;
    let running = false;
    let raf = 0, last = 0, acc = 0, frame = 0;
    let floaters: { text: string; x: number; y: number; t: number; color: string }[] = [];
    let wakes: { x: number; y: number; t: number }[] = [];
    let booms: { x: number; y: number; t: number }[] = [];
    let drawing: { ship: Ship; pts: [number, number][]; goal: number | null; exit: boolean } | null = null;

    const berthsHere = (): (Cargo | null)[] => (prog.owned[prog.at] ??= ownedStart(harbour()));
    const taken = (i: number): boolean => !!s?.ships.some((sh) => sh.berth === i || sh.goal === i);

    // --- The shift ----------------------------------------------------------------

    function startShift(): void {
        s = { hid: prog.at, t: 0, ships: [], nextId: 1, spawnIn: 60, earned: 0, fines: 0, crashes: 0, served: 0, missed: 0 };
        popup.classList.add("hidden");
        running = true;
        floaters = []; wakes = []; booms = [];
        persist();
    }

    function persist(): void {
        if (s && running) saveGame<Shift>(SHIFT, s);
    }

    function spawn(): void {
        if (!s) return;
        const h = harbour();
        const cargos = [...new Set(berthsHere().filter((c): c is Cargo => !!c))];
        if (!cargos.length || s.ships.length >= 16) return;
        const free = h.entries.filter((e) => !s!.ships.some((sh) => Math.hypot(sh.x - e.x, sh.y - e.y) < 70));
        if (!free.length) return;
        const e = free[Math.floor(Math.random() * free.length)];
        const cargo = cargos[Math.floor(Math.random() * cargos.length)];
        const kind = CARGO[cargo].kind;
        s.ships.push({
            id: s.nextId++, kind, cargo, x: e.x - Math.cos(e.a) * 20, y: e.y - Math.sin(e.a) * 20, a: e.a, vx: 0, vy: 0,
            path: [], goal: null, exit: false, drift: 90 + Math.random() * 50, state: "sea", berth: null, work: 0,
            wait: patience(), age: 0, warn: 0, done: false,
        });
    }
    const patience = (): number => 60 * 55 * (1 + prog.up.cafe * 0.2);

    function spawnGap(): number {
        const played = prog.days[prog.at] ?? 0;
        const built = berthsHere().filter(Boolean).length;
        // More berths bring more traffic (and more money).
        const sec = Math.max(2.6, 8.2 - played * 0.35 - (prog.day > 10 ? 0.5 : 0)) * Math.max(0.55, Math.min(1.25, 2.5 / Math.max(1, built)));
        return Math.round(sec * 60 * (0.7 + Math.random() * 0.6));
    }

    function pay(sh: Ship): number {
        const k = KIND[sh.kind];
        const quick = sh.age < 60 * 45 ? 1.25 : 1;
        return Math.round(k.pay * harbour().pay * (1 + prog.up.fee * 0.12) * quick);
    }

    function step(): void {
        frame++;
        if (!s || !running) return;
        s.t++;
        if (--s.spawnIn <= 0) { spawn(); s.spawnIn = spawnGap(); }
        const h = harbour();
        const speedUp = 1 + prog.up.pilot * 0.08;

        for (const sh of s.ships) {
            sh.age++;
            const k = KIND[sh.kind];
            const sp = k.speed * speedUp * (sh.warn && prog.up.radar >= 3 && sh.warn === 2 ? 0 : 1);
            let tx: number | null = null, ty = 0;
            if (sh.state === "gone") { sh.work--; continue; }
            if (sh.state === "unloading") {
                if (--sh.work <= 0) { sh.state = "ready"; sh.done = true; playPop(); }
            } else if (sh.state === "docking" && sh.berth !== null) {
                [tx, ty] = dock(h.berths[sh.berth], k.r);
                if (Math.hypot(tx - sh.x, ty - sh.y) < 1.2) {
                    sh.state = "unloading";
                    sh.work = Math.round(k.unload * 60 * 0.88 ** prog.up.crane);
                    sh.x = tx; sh.y = ty; tx = null;
                    const b = h.berths[sh.berth];
                    sh.a = Math.atan2(-b.ny, -b.nx);
                }
            } else if (sh.path.length) {
                [tx, ty] = sh.path[0];
                if (Math.hypot(tx - sh.x, ty - sh.y) < sp + 0.5) {
                    sh.path.shift();
                    if (!sh.path.length) {
                        if (sh.goal !== null && sh.state === "sea") { sh.state = "docking"; sh.berth = sh.goal; sh.goal = null; }
                    }
                }
            } else if (sh.drift > 0 && sh.state === "sea") {
                // Sail in a little way, but drop anchor short of a ship already lying ahead.
                const ahead = s.ships.some((o) => {
                    if (o === sh) return false;
                    const dx = o.x - sh.x, dy = o.y - sh.y;
                    const along = dx * Math.cos(sh.a) + dy * Math.sin(sh.a);
                    return along > 0 && Math.hypot(dx, dy) < (KIND[o.kind].r + k.r) * 1.1 + 26;
                });
                if (ahead) sh.drift = 0;
                else { tx = sh.x + Math.cos(sh.a) * 10; ty = sh.y + Math.sin(sh.a) * 10; sh.drift -= sp; }
            }
            if (tx !== null) {
                const d = Math.hypot(tx - sh.x, ty - sh.y);
                const v = Math.min(sp * (sh.state === "docking" ? 0.6 : 1), d);
                sh.vx = d ? ((tx - sh.x) / d) * v : 0;
                sh.vy = d ? ((ty - sh.y) / d) * v : 0;
                sh.x += sh.vx; sh.y += sh.vy;
                if (v > 0.1) {
                    let da = Math.atan2(sh.vy, sh.vx) - sh.a;
                    while (da > Math.PI) da -= Math.PI * 2;
                    while (da < -Math.PI) da += Math.PI * 2;
                    sh.a += da * 0.2;
                    if (frame % 7 === sh.id % 7) wakes.push({ x: sh.x - Math.cos(sh.a) * k.r * 1.3, y: sh.y - Math.sin(sh.a) * k.r * 1.3, t: 50 });
                }
            } else { sh.vx = 0; sh.vy = 0; }
            if (sh.state === "ready" && sh.path.length) { sh.state = "leaving"; sh.berth = null; }
            // Patience runs while it's still waiting for a berth.
            if (sh.state === "sea" && sh.goal === null && --sh.wait <= 0) {
                // It gives up and slips away (fading out, so it can't hit anything on the way).
                sh.state = "gone";
                sh.work = 60;
                floaters.push({ text: "Fed up!", x: sh.x, y: sh.y - 14, t: 70, color: "#b91c1c" });
                s.missed++;
                playThud();
            }
        }

        // Ships that sailed off the map.
        s.ships = s.ships.filter((sh) => {
            if (sh.state === "gone") return sh.work > 0;
            const out = sh.x < -30 || sh.x > W + 30 || sh.y < -30 || sh.y > H + 30;
            if (!out) return true;
            if (sh.done) award(pay(sh), sh);
            else if (sh.wait > 0) s!.missed++;
            return false;
        });

        collide();
        if (s.t % 120 === 0) persist();
        floaters = floaters.filter((f) => --f.t > 0);
        wakes = wakes.filter((w) => --w.t > 0);
        booms = booms.filter((b) => --b.t > 0);
        if (s.t >= DAY || s.crashes >= MAX_CRASHES) endShift();
    }

    function award(p: number, sh: Ship): void {
        if (!s) return;
        s.earned += p;
        s.served++;
        prog.cash += p;
        prog.stats.served++;
        keep();
        floaters.push({ text: `+${money(p)}`, x: Math.max(30, Math.min(W - 30, sh.x)), y: Math.max(24, Math.min(H - 10, sh.y)), t: 80, color: "#15803d" });
        playSuccess();
    }

    function collide(): void {
        if (!s) return;
        const list = s.ships;
        const look = 45 + prog.up.radar * 45;
        for (const sh of list) sh.warn = 0;
        const dead = new Set<Ship>();
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
            const A = list[i], B = list[j];
            if (A.state === "gone" || B.state === "gone" || (A.state === "unloading" && B.state === "unloading")) continue;
            const rs = (KIND[A.kind].r + KIND[B.kind].r) * 1.1;
            const px = B.x - A.x, py = B.y - A.y;
            if (Math.hypot(px, py) < rs) { dead.add(A); dead.add(B); continue; }
            // Will they meet soon on their current courses?
            const vx = B.vx - A.vx, vy = B.vy - A.vy, vv = vx * vx + vy * vy;
            if (vv < 0.01) continue;
            const t = Math.max(0, Math.min(look, -(px * vx + py * vy) / vv));
            if (Math.hypot(px + vx * t, py + vy * t) < rs + 2) {
                A.warn = Math.max(A.warn, 1); B.warn = Math.max(B.warn, 1);
                // With the best radar one of them (the one that's moving, the younger) brakes.
                if (prog.up.radar >= 3 && t < 70) {
                    const brake = (B.vx || B.vy) && B.age < A.age ? B : (A.vx || A.vy) ? A : B;
                    brake.warn = 2;
                }
            }
        }
        if (!dead.size) return;
        for (const sh of dead) booms.push({ x: sh.x, y: sh.y, t: 50 });
        const fine = Math.round(30 * harbour().pay * (1 - prog.up.cover * 0.2)) * (dead.size / 2);
        s.crashes++;
        s.fines += fine;
        prog.cash = Math.max(0, prog.cash - fine);
        prog.stats.crashes++;
        keep();
        const any = [...dead][0];
        floaters.push({ text: `Crash! −${money(fine)}`, x: Math.max(60, Math.min(W - 60, any.x)), y: any.y - 18, t: 90, color: "#b91c1c" });
        s.ships = s.ships.filter((sh) => !dead.has(sh));
        if (drawing && dead.has(drawing.ship)) drawing = null;
        playBoom();
    }

    function endShift(): void {
        if (!s) return;
        running = false;
        const done = s;
        clearGame(SHIFT);
        prog.day++;
        prog.days[done.hid] = (prog.days[done.hid] ?? 0) + 1;
        prog.stats.best = Math.max(prog.stats.best, done.earned);
        keep();
        drawing = null;
        const closed = done.crashes >= MAX_CRASHES;
        if (closed) playFail(); else playSuccess();
        office(closed ? "Harbour closed!" : `Shift ${prog.day - 1} over`,
            `${closed ? "Three crashes shut the harbour early. " : ""}${done.served} ships served · earned ${money(done.earned)}${done.fines ? ` · fines ${money(done.fines)}` : ""}${done.missed ? ` · ${done.missed} left fed up` : ""}`);
        s = null;
    }

    // --- The Harbour Office ----------------------------------------------------------

    const upCost = (k: Up): number => Math.round(UPS[k].base * 1.65 ** prog.up[k]);
    const berthCost = (): number => Math.round(150 * harbour().pay * (1 + berthsHere().filter(Boolean).length * 0.45));
    const SWAP = 40;

    function office(title: string, sub: string): void {
        const h = harbour();
        const owned = berthsHere();
        const berths = owned.map((c, i) => c
            ? `<button class="hm-berth" data-berth="${i}" style="--c:${CARGO[c].color}" title="Change cargo (${money(SWAP)})"><b>${i + 1}</b><span>${CARGO[c].name}</span></button>`
            : `<button class="hm-berth empty" data-berth="${i}"${prog.cash < berthCost() ? " disabled" : ""}><b>${i + 1}</b><span>Build ${money(berthCost())}</span></button>`).join("");
        const ups = UP_KEYS.map((k) => {
            const l = prog.up[k], max = l >= UPS[k].max;
            return `<button class="hm-up" data-up="${k}"${max || prog.cash < upCost(k) ? " disabled" : ""}><b>${UPS[k].name} ${l}/${UPS[k].max}</b><small>${UPS[k].what(Math.min(UPS[k].max, l + (max ? 0 : 1)))}</small><span>${max ? "Max" : money(upCost(k))}</span></button>`;
        }).join("");
        const ports = HARBOURS.map((p) => {
            const has = !!prog.owned[p.id];
            const here = p.id === prog.at;
            return `<button class="hm-port${here ? " here" : ""}" data-port="${p.id}"${!has && prog.cash < p.price ? " disabled" : ""}><b>${p.name}</b><small>${has ? `×${p.pay} pay · ${prog.days[p.id] ?? 0} shifts` : `Buy ${money(p.price)}`}</small></button>`;
        }).join("");
        card.innerHTML = `<p class="big">${title}</p><p class="small">${sub}</p>
            <p class="hm-cash">${money(prog.cash)} <small>· best shift ${money(prog.stats.best)} · ${prog.stats.served} ships served</small></p>
            <button class="btn-success" id="go">Open ${h.name} · shift ${prog.day}</button>
            <h3>${h.name} berths <small>tap a berth to build it or change its cargo</small></h3><div class="hm-berths">${berths}</div>
            <h3>Upgrades</h3><div class="hm-ups">${ups}</div>
            <h3>Harbours</h3><div class="hm-ports">${ports}</div>`;
        card.querySelectorAll<HTMLElement>("[data-berth]").forEach((el) => el.addEventListener("click", () => {
            const i = Number(el.dataset.berth), cur = owned[i];
            if (cur) {
                if (prog.cash < SWAP) { playFail(); return; }
                prog.cash -= SWAP;
                owned[i] = CARGOS[(CARGOS.indexOf(cur) + 1) % CARGOS.length];
            } else {
                const cost = berthCost();
                if (prog.cash < cost) { playFail(); return; }
                prog.cash -= cost;
                // A new berth takes the cargo this harbour doesn't have yet.
                owned[i] = CARGOS.find((c) => !owned.includes(c)) ?? CARGOS[i % CARGOS.length];
            }
            playPop(); keep(); office(title, sub);
        }));
        card.querySelectorAll<HTMLElement>("[data-up]").forEach((el) => el.addEventListener("click", () => {
            const k = el.dataset.up as Up;
            if (prog.up[k] >= UPS[k].max || prog.cash < upCost(k)) { playFail(); return; }
            prog.cash -= upCost(k);
            prog.up[k]++;
            playPop(); keep(); office(title, sub);
        }));
        card.querySelectorAll<HTMLElement>("[data-port]").forEach((el) => el.addEventListener("click", () => {
            const p = HARBOURS.find((x) => x.id === el.dataset.port)!;
            if (!prog.owned[p.id]) {
                if (prog.cash < p.price) { playFail(); return; }
                prog.cash -= p.price;
                prog.owned[p.id] = ownedStart(p);
                playSuccess();
            } else playPop();
            prog.at = p.id;
            keep(); office(title, sub); render();
        }));
        card.querySelector("#go")!.addEventListener("click", startShift);
        popup.classList.remove("hidden");
        render();
    }

    // --- Steering: drag a course -------------------------------------------------------

    const toWorld = (e: PointerEvent): [number, number] => {
        const r = canvas.getBoundingClientRect();
        return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
    };

    function grab(x: number, y: number): Ship | null {
        if (!s) return null;
        let best: Ship | null = null, bd = 1e9;
        for (const sh of s.ships) {
            if (sh.state === "unloading" || sh.state === "docking" || sh.state === "gone") continue;
            const d = Math.hypot(sh.x - x, sh.y - y);
            if (d < KIND[sh.kind].r + 18 && d < bd) { best = sh; bd = d; }
        }
        return best;
    }

    function extend(x: number, y: number): void {
        if (!drawing || drawing.goal !== null || drawing.exit) return;
        const h = harbour();
        const sh = drawing.ship;
        const pts = drawing.pts;
        const [lx, ly] = pts[pts.length - 1];
        const d = Math.hypot(x - lx, y - ly);
        if (d < 7) return;
        const n = Math.ceil(d / 7);
        for (let k = 1; k <= n; k++) {
            const px = lx + ((x - lx) * k) / n, py = ly + ((y - ly) * k) / n;
            // Off the edge of the map: the ship will sail away.
            if (px < 2 || px > W - 2 || py < 2 || py > H - 2) {
                pts.push([px + (px < 2 ? -60 : px > W - 2 ? 60 : 0), py + (py < 2 ? -60 : py > H - 2 ? 60 : 0)]);
                drawing.exit = true;
                return;
            }
            // Reaching a berth: only one of its colour, free, and only before unloading.
            if (sh.state === "sea") {
                const owned = berthsHere();
                for (let i = 0; i < h.berths.length; i++) {
                    const [ax, ay] = approach(h.berths[i]);
                    if (owned[i] === sh.cargo && !taken(i) && Math.hypot(px - ax, py - ay) < 22) {
                        pts.push([ax, ay]);
                        drawing.goal = i;
                        return;
                    }
                }
            }
            if (onLand(h, px, py)) return; // the course stops at the shore
            pts.push([px, py]);
        }
    }

    canvas.addEventListener("pointerdown", (e) => {
        if (!running || pause.paused) return;
        const [x, y] = toWorld(e);
        const sh = grab(x, y);
        if (!sh) return;
        canvas.setPointerCapture(e.pointerId);
        drawing = { ship: sh, pts: [[sh.x, sh.y]], goal: null, exit: false };
    });
    canvas.addEventListener("pointermove", (e) => {
        if (!drawing) return;
        const [x, y] = toWorld(e);
        extend(x, y);
    });
    const finish = (): void => {
        if (!drawing || !s) { drawing = null; return; }
        const { ship, pts, goal, exit } = drawing;
        drawing = null;
        if (pts.length < 3 && goal === null && !exit) return; // just a tap
        ship.path = pts.slice(1);
        ship.goal = goal;
        ship.exit = exit;
        ship.drift = 0;
        if (ship.state === "ready" && ship.path.length) { ship.state = "leaving"; ship.berth = null; }
        if (goal !== null) playPop();
        persist();
    };
    canvas.addEventListener("pointerup", finish);
    canvas.addEventListener("pointercancel", () => { drawing = null; });

    // --- Drawing ----------------------------------------------------------------------------

    function render(): void {
        const h = harbour();
        const owned = berthsHere();
        // Sea: textured water drifting slowly, with two layers of sunlight
        // ripples sliding past each other.
        ctx.fillStyle = texture(ctx, "water", { scale: 3, dx: frame * 0.04, dy: frame * 0.02 });
        ctx.fillRect(0, 0, W, H);
        ctx.save();
        ctx.globalAlpha = 0.34;
        ctx.fillStyle = texture(ctx, "waves", { scale: 2, dx: frame * 0.1, dy: frame * 0.03 });
        ctx.fillRect(0, 0, W, H);
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = texture(ctx, "waves", { scale: 1.5, rotate: 0.25, dx: -frame * 0.07, dy: frame * 0.05 });
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
        // Deeper water away from the shore: darken towards the far side of the map.
        const depth = ctx.createLinearGradient(0, 0, 0, H);
        depth.addColorStop(0, "rgba(0,20,40,0)");
        depth.addColorStop(1, "rgba(0,20,45,0.28)");
        ctx.fillStyle = depth;
        ctx.fillRect(0, 0, W, H);
        // Ship wakes: soft churned foam that spreads as it fades.
        for (const w of wakes) {
            const k = w.t / 50;
            ctx.fillStyle = `rgba(235,248,255,${k * 0.45})`;
            ctx.beginPath(); ctx.arc(w.x, w.y, 2.5 + (50 - w.t) * 0.11, 0, Math.PI * 2); ctx.fill();
        }
        const trace = (poly: [number, number][]): void => {
            ctx.beginPath();
            poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
            ctx.closePath();
        };
        const isRock = (poly: [number, number][]): boolean => poly.length === 9;
        ctx.lineJoin = "round";
        // Shallows: lighter turquoise water around every shore, then lapping foam.
        for (const poly of h.land) {
            trace(poly);
            // Many thin steps so the fade has no visible bands.
            for (let w = 84; w >= 14; w -= 5) {
                ctx.strokeStyle = "rgba(105,220,205,0.045)"; ctx.lineWidth = w; ctx.stroke();
            }
            ctx.save();
            ctx.globalAlpha = 0.55 + Math.sin(frame * 0.03) * 0.15;
            ctx.strokeStyle = texture(ctx, "foam", { scale: 0.6, dx: Math.sin(frame * 0.02) * 6, dy: frame * 0.05 });
            ctx.lineWidth = 12 + Math.sin(frame * 0.03) * 3;
            ctx.stroke();
            ctx.restore();
        }
        for (const poly of h.land) {
            trace(poly);
            if (isRock(poly)) {
                // Wave-washed rock: stone texture, shaded like a boulder.
                softShadow(ctx, () => { ctx.fillStyle = texture(ctx, "rock", { scale: 0.9, tint: "#d9d2c4" }); ctx.fill(); }, { blur: 8, dx: 4, dy: 5, color: "rgba(0,30,50,0.45)" });
                const [cx, cy] = poly.reduce(([sx, sy], [x, y]) => [sx + x / 9, sy + y / 9], [0, 0]);
                const r = Math.hypot(poly[0][0] - cx, poly[0][1] - cy);
                ctx.fillStyle = sphereGradient(ctx, cx, cy, r * 1.15, "rgba(0,0,0,0)", { light: "rgba(255,255,255,0.5)", dark: "rgba(0,0,0,0.3)" });
                ctx.fill();
                continue;
            }
            // Beach, then grass on top with the land's edge throwing a little shade onto the water.
            ctx.strokeStyle = texture(ctx, "sand"); ctx.lineWidth = 14; ctx.stroke();
            softShadow(ctx, () => { ctx.fillStyle = texture(ctx, "grass", { scale: 0.8 }); ctx.fill(); }, { blur: 10, dx: 0, dy: 4, color: "rgba(60,45,20,0.4)" });
        }
        // Berths
        h.berths.forEach((b, i) => {
            const c = owned[i];
            const a = Math.atan2(b.ny, b.nx);
            ctx.save();
            ctx.translate(b.x, b.y);
            ctx.rotate(a - Math.PI / 2);
            // Concrete quay going back into the land, with rubber fenders on the water side.
            ctx.save();
            if (!c) ctx.globalAlpha = 0.55;
            softShadow(ctx, () => {
                ctx.fillStyle = texture(ctx, "concrete", { scale: 0.45 });
                ctx.fillRect(-31, -26, 62, 31);
            }, { blur: 6, dx: 0, dy: 4, color: "rgba(0,0,0,0.4)" });
            const edge = ctx.createLinearGradient(0, -26, 0, 5);
            edge.addColorStop(0, "rgba(255,255,255,0.08)"); edge.addColorStop(1, "rgba(0,0,0,0.22)");
            ctx.fillStyle = edge; ctx.fillRect(-31, -26, 62, 31);
            // Painted berth line in the cargo colour, and a yellow safety edge.
            ctx.fillStyle = c ? CARGO[c].color : "#64748b";
            ctx.fillRect(-31, -3, 62, 3);
            ctx.fillStyle = "#e7c440"; ctx.fillRect(-31, 0, 62, 1.5);
            ctx.fillStyle = "#1c1c1e";
            for (const fx of [-22, -7, 8, 23]) { ctx.beginPath(); ctx.roundRect(fx - 3, 3, 6, 3.5, 1.5); ctx.fill(); }
            for (const bx of [-27, 27]) {
                ctx.fillStyle = sphereGradient(ctx, bx, -5, 2.6, "#3a3f47");
                ctx.beginPath(); ctx.arc(bx, -5, 2.6, 0, Math.PI * 2); ctx.fill();
            }
            ctx.restore();
            if (c) {
                // Container stack on the quay, in the cargo colour.
                for (let k = 0; k < 4; k++) {
                    const cx = 4 + (k % 2) * 10, cy = -23 + Math.floor(k / 2) * 8;
                    softShadow(ctx, () => { ctx.fillStyle = litGradient(ctx, cx, cy, 9, 7, CARGO[c].color, 25); ctx.fillRect(cx, cy, 9, 7); }, { blur: 2, dx: 1, dy: 1.5 });
                    ctx.strokeStyle = "rgba(0,0,0,0.25)"; ctx.lineWidth = 0.6;
                    for (let r = 1; r < 9; r += 2) { ctx.beginPath(); ctx.moveTo(cx + r, cy); ctx.lineTo(cx + r, cy + 7); ctx.stroke(); }
                }
                // Berth number painted on the concrete.
                ctx.fillStyle = "rgba(255,255,255,0.8)";
                ctx.font = canvasFont(9, 800); ctx.textAlign = "center"; ctx.textBaseline = "middle";
                ctx.fillText(String(i + 1), 0, -12);
                // Crane seen from above: a yellow machine house, its boom swinging out over the water while working.
                const busy = s?.ships.some((sh) => sh.berth === i && sh.state === "unloading");
                const swing = busy ? 0.55 + Math.sin(frame * 0.05) * 0.5 : -0.25;
                ctx.save();
                ctx.translate(-17, -13);
                ctx.rotate(Math.PI / 2 - swing);
                softShadow(ctx, () => {
                    ctx.strokeStyle = "#d9a312"; ctx.lineWidth = 3.2; ctx.lineCap = "round";
                    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(busy ? 30 : 20, 0); ctx.stroke();
                }, { blur: 3, dx: 5, dy: 7, color: "rgba(0,0,0,0.35)" });
                ctx.strokeStyle = "#8a6200"; ctx.lineWidth = 0.7;
                for (let t = 3; t < (busy ? 30 : 20); t += 3) { ctx.beginPath(); ctx.moveTo(t, -1.6); ctx.lineTo(t + 1.5, 1.6); ctx.stroke(); }
                if (busy) { ctx.fillStyle = "#222"; ctx.fillRect(28, -1.2, 3, 2.4); }
                softShadow(ctx, () => { ctx.fillStyle = litGradient(ctx, -6, -6, 12, 12, "#f2b705", 30); ctx.fillRect(-6, -6, 12, 12); }, { blur: 3, dx: 3, dy: 4 });
                ctx.fillStyle = "#1e293b"; ctx.fillRect(2, -4, 3, 8);
                ctx.restore();
            } else {
                ctx.fillStyle = "rgba(30,41,59,0.75)";
                ctx.font = canvasFont(9, 700); ctx.textAlign = "center"; ctx.textBaseline = "middle";
                ctx.fillText(`${i + 1} · empty`, 0, -12);
            }
            ctx.restore();
            // Glow where the course should end while drawing.
            if (drawing && drawing.ship.state === "sea" && c === drawing.ship.cargo && !taken(i)) {
                const [ax, ay] = approach(b);
                ctx.strokeStyle = CARGO[c].color;
                ctx.lineWidth = 3;
                ctx.setLineDash([5, 4]);
                ctx.beginPath(); ctx.arc(ax, ay, 16 + Math.sin(frame * 0.15) * 2, 0, Math.PI * 2); ctx.stroke();
                ctx.setLineDash([]);
            }
        });
        if (s) {
            // Courses
            for (const sh of s.ships) if (sh.path.length) drawCourse([[sh.x, sh.y], ...sh.path], CARGO[sh.cargo].color, sh.goal !== null || sh.exit);
            if (drawing) drawCourse(drawing.pts, CARGO[drawing.ship.cargo].color, drawing.goal !== null || drawing.exit);
            for (const sh of s.ships) drawShip(sh);
        }
        for (const b of booms) {
            const k = 1 - b.t / 50;
            ctx.fillStyle = `rgba(249,115,22,${1 - k})`;
            ctx.beginPath(); ctx.arc(b.x, b.y, 8 + k * 26, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = `rgba(100,116,139,${(1 - k) * 0.7})`;
            ctx.beginPath(); ctx.arc(b.x + 6, b.y - 8 - k * 14, 6 + k * 12, 0, Math.PI * 2); ctx.fill();
        }
        for (const f of floaters) {
            ctx.font = canvasFont(15, 900);
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.lineWidth = 4; ctx.strokeStyle = "rgba(255,255,255,0.9)";
            const y = f.y - (80 - f.t) * 0.3;
            ctx.strokeText(f.text, f.x, y);
            ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, y);
        }
        vignette(ctx, W, H, 0.28);
        hud();
    }

    function drawCourse(pts: [number, number][], color: string, good: boolean): void {
        if (pts.length < 2) return;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.globalAlpha = good ? 0.9 : 0.55;
        ctx.lineWidth = 3;
        ctx.setLineDash([7, 6]);
        ctx.lineDashOffset = -frame * 0.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
        ctx.setLineDash([]);
        const [ex, ey] = pts[pts.length - 1];
        ctx.fillStyle = good ? color : "#fff";
        ctx.beginPath(); ctx.arc(ex, ey, 4, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }

    function drawShip(sh: Ship): void {
        const k = KIND[sh.kind];
        const r = k.r, L = r * 1.4, B = r * 0.62;
        const col = CARGO[sh.cargo].color;
        if (sh.state === "gone") {
            ctx.save();
            ctx.globalAlpha = Math.max(0, sh.work / 60);
            drawShip({ ...sh, state: "leaving", warn: 0 });
            ctx.restore();
            return;
        }
        // Warning ring
        if (sh.warn) {
            ctx.strokeStyle = `rgba(220,38,38,${0.6 + Math.sin(frame * 0.4) * 0.3})`;
            ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(sh.x, sh.y, r * 1.35 + 4, 0, Math.PI * 2); ctx.stroke();
        }
        // Patience ring while it waits for a berth
        if (sh.state === "sea") {
            const f = Math.max(0, sh.wait / patience());
            ctx.strokeStyle = f > 0.5 ? "rgba(255,255,255,0.75)" : f > 0.25 ? "#fbbf24" : "#ef4444";
            ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.arc(sh.x, sh.y, r * 1.35, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke();
        }
        // Bow wave while under way.
        const moving = Math.hypot(sh.vx, sh.vy) > 0.05;
        ctx.save();
        ctx.translate(sh.x, sh.y);
        ctx.rotate(sh.a);
        if (moving) {
            ctx.strokeStyle = "rgba(240,250,255,0.55)"; ctx.lineWidth = 1.6; ctx.lineCap = "round";
            const ph = (frame * 0.08) % 1;
            for (const side of [-1, 1]) {
                ctx.beginPath(); ctx.moveTo(L * 1.02, 0); ctx.quadraticCurveTo(L * 0.6, side * B * (1.25 + ph * 0.2), -L * 0.1, side * B * (1.6 + ph * 0.3)); ctx.stroke();
            }
        }
        const hull = (): void => {
            ctx.beginPath();
            ctx.moveTo(L, 0);
            ctx.bezierCurveTo(L * 0.8, -B * 0.75, L * 0.45, -B, L * 0.15, -B);
            ctx.lineTo(-L * 0.88, -B * 0.96);
            ctx.quadraticCurveTo(-L, -B * 0.9, -L, -B * 0.55);
            ctx.lineTo(-L, B * 0.55);
            ctx.quadraticCurveTo(-L, B * 0.9, -L * 0.88, B * 0.96);
            ctx.lineTo(L * 0.15, B);
            ctx.bezierCurveTo(L * 0.45, B, L * 0.8, B * 0.75, L, 0);
            ctx.closePath();
        };
        // Side shading across the beam: light from the top-left of the screen,
        // so work out which side of the ship faces it.
        const beamLight = (base: string): CanvasGradient => {
            const g = ctx.createLinearGradient(0, -B, 0, B);
            // The ship's local −y side points along (sin a, −cos a); the light comes from (−1, −1).
            const lit = Math.cos(sh.a) - Math.sin(sh.a) > 0 ? 1 : -1;
            g.addColorStop(0, shadeColor(base, lit * 22));
            g.addColorStop(0.5, base);
            g.addColorStop(1, shadeColor(base, -lit * 26));
            return g;
        };
        const hullColor = sh.kind === "big" ? "#24364f" : sh.kind === "mid" ? "#f1f4f7" : "#f4f1ea";
        softShadow(ctx, () => { hull(); ctx.fillStyle = hullColor; ctx.fill(); }, { blur: 7, dx: 5, dy: 7, color: "rgba(0,25,45,0.45)" });
        hull(); ctx.fillStyle = beamLight(hullColor); ctx.fill();
        ctx.strokeStyle = "rgba(10,15,25,0.75)"; ctx.lineWidth = 1.1; ctx.stroke();
        const deck = (): void => { ctx.save(); ctx.scale(0.88, 0.8); hull(); ctx.restore(); };
        if (sh.kind === "big") {
            deck(); ctx.fillStyle = beamLight("#7d3a2c"); ctx.fill();
            const done = sh.state === "ready" || sh.state === "leaving";
            const n = done ? 0 : sh.state === "unloading" ? Math.ceil((sh.work / (k.unload * 60 * 0.88 ** prog.up.crane)) * 4) : 4;
            if (sh.cargo === "fuel") {
                // Tanker: a row of round tank domes joined by a pipe run.
                ctx.strokeStyle = "#cbd5e1"; ctx.lineWidth = 1.2;
                ctx.beginPath(); ctx.moveTo(-L * 0.6, 0); ctx.lineTo(L * 0.6, 0); ctx.stroke();
                for (let i = 0; i < 4; i++) {
                    const tx = -L * 0.45 + i * L * 0.31, tr = B * 0.48;
                    ctx.globalAlpha = i < n ? 1 : 0.25;
                    ctx.fillStyle = sphereGradient(ctx, tx, 0, tr, col);
                    ctx.beginPath(); ctx.arc(tx, 0, tr, 0, Math.PI * 2); ctx.fill();
                    ctx.strokeStyle = "rgba(0,0,0,0.35)"; ctx.lineWidth = 0.6; ctx.stroke();
                }
                ctx.globalAlpha = 1;
            } else {
                // Container ship: stacks two wide, ribbed, in the cargo colour.
                for (let i = 0; i < n; i++) for (const side of [-1, 1]) {
                    const cx = -L * 0.58 + i * L * 0.3, cy = side < 0 ? -B * 0.62 : 0.02 * B;
                    const cw = L * 0.27, ch = B * 0.6;
                    ctx.fillStyle = litGradient(ctx, cx, cy, cw, ch, side < 0 ? col : shadeColor(col, -12), 20);
                    ctx.fillRect(cx, cy, cw, ch);
                    ctx.strokeStyle = "rgba(0,0,0,0.3)"; ctx.lineWidth = 0.5;
                    for (let r = cx + 1.5; r < cx + cw; r += 1.8) { ctx.beginPath(); ctx.moveTo(r, cy); ctx.lineTo(r, cy + ch); ctx.stroke(); }
                    ctx.strokeRect(cx, cy, cw, ch);
                }
            }
        } else if (sh.kind === "mid") {
            // Ferry: a long white superstructure with window rows and a coloured band.
            ctx.fillStyle = shadeColor(col, 0);
            ctx.fillRect(-L * 0.75, -B * 0.86, L * 1.45, B * 0.16);
            ctx.fillRect(-L * 0.75, B * 0.7, L * 1.45, B * 0.16);
            if (sh.cargo === "cars") {
                // Open car deck at the front.
                ctx.fillStyle = "#4b5563"; ctx.fillRect(-L * 0.1, -B * 0.62, L * 0.75, B * 1.24);
                const carCols = [col, "#e5e7eb", "#1f2937", "#b91c1c", col, "#93c5fd"];
                for (let i = 0; i < 6; i++) {
                    const cx = -L * 0.03 + (i % 3) * L * 0.23, cy = i < 3 ? -B * 0.5 : B * 0.08;
                    ctx.fillStyle = litGradient(ctx, cx, cy, L * 0.17, B * 0.4, carCols[i], 30);
                    ctx.beginPath(); ctx.roundRect(cx, cy, L * 0.17, B * 0.4, 1.5); ctx.fill();
                    ctx.fillStyle = "rgba(20,30,45,0.6)"; ctx.fillRect(cx + L * 0.05, cy + 0.6, L * 0.05, B * 0.4 - 1.2);
                }
            }
            const front = sh.cargo === "cars" ? -L * 0.12 : L * 0.55;
            ctx.fillStyle = beamLight("#ffffff");
            ctx.beginPath(); ctx.roundRect(-L * 0.78, -B * 0.58, front + L * 0.78, B * 1.16, 3); ctx.fill();
            ctx.strokeStyle = "rgba(0,0,0,0.2)"; ctx.lineWidth = 0.6; ctx.stroke();
            ctx.fillStyle = "#1e3a5f";
            for (let x = -L * 0.7; x < front - 2; x += 3.2) { ctx.fillRect(x, -B * 0.5, 1.8, 1.4); ctx.fillRect(x, B * 0.5 - 1.4, 1.8, 1.4); }
            if (sh.cargo === "folk") {
                // Passengers on the open sun deck.
                const people = ["#f87171", "#fbbf24", "#60a5fa", "#a78bfa", "#34d399", "#f9a8d4"];
                for (let i = 0; i < 6; i++) { ctx.fillStyle = people[i]; ctx.beginPath(); ctx.arc(-L * 0.4 + (i % 3) * L * 0.28, (i < 3 ? -1 : 1) * B * 0.2, 1.3, 0, Math.PI * 2); ctx.fill(); }
            }
            // Funnel in the cargo colour.
            ctx.fillStyle = sphereGradient(ctx, -L * 0.6, 0, B * 0.3, col);
            ctx.beginPath(); ctx.ellipse(-L * 0.6, 0, B * 0.34, B * 0.26, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#111"; ctx.beginPath(); ctx.ellipse(-L * 0.6, 0, B * 0.14, B * 0.1, 0, 0, Math.PI * 2); ctx.fill();
        } else {
            // Trawler: painted hull stripe, wooden deck, a wheelhouse and the net boom.
            ctx.save();
            ctx.strokeStyle = col; ctx.lineWidth = 2.2;
            hull(); ctx.stroke();
            ctx.restore();
            deck(); ctx.fillStyle = texture(ctx, "wood", { scale: 0.12, rotate: sh.a }); ctx.fill();
            ctx.strokeStyle = "#475569"; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(-L * 0.7, -B * 1.3); ctx.lineTo(-L * 0.45, 0); ctx.lineTo(-L * 0.7, B * 1.3); ctx.stroke();
            ctx.fillStyle = "rgba(30,60,50,0.55)";
            ctx.beginPath(); ctx.ellipse(-L * 0.75, 0, L * 0.12, B * 0.55, 0, 0, Math.PI * 2); ctx.fill();
            // Fish crates in the cargo colour.
            if (sh.state !== "ready" && sh.state !== "leaving") {
                ctx.fillStyle = litGradient(ctx, L * 0.15, -B * 0.4, L * 0.3, B * 0.8, col, 25);
                ctx.fillRect(L * 0.12, -B * 0.42, L * 0.32, B * 0.84);
            }
            ctx.fillStyle = beamLight("#ffffff");
            ctx.beginPath(); ctx.roundRect(-L * 0.35, -B * 0.5, L * 0.42, B, 1.5); ctx.fill();
            ctx.fillStyle = "#1e3a5f"; ctx.fillRect(L * 0.02, -B * 0.38, 1.4, B * 0.76);
        }
        if (sh.kind === "big") {
            // Bridge block and funnel at the stern.
            ctx.fillStyle = beamLight("#f8fafc");
            ctx.beginPath(); ctx.roundRect(-L * 0.93, -B * 0.72, L * 0.24, B * 1.44, 2); ctx.fill();
            ctx.strokeStyle = "rgba(0,0,0,0.3)"; ctx.lineWidth = 0.6; ctx.stroke();
            ctx.fillStyle = "#1e3a5f"; ctx.fillRect(-L * 0.72, -B * 0.66, 1.4, B * 1.32);
            ctx.fillStyle = "#1f2937"; ctx.beginPath(); ctx.ellipse(-L * 0.84, 0, B * 0.16, B * 0.22, 0, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
        // Ready to go: a tick bubble
        if (sh.state === "ready") {
            const bx = sh.x, by = sh.y - r - 12;
            ctx.fillStyle = "#16a34a";
            ctx.beginPath(); ctx.arc(bx, by, 9, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.moveTo(bx - 4, by); ctx.lineTo(bx - 1, by + 3); ctx.lineTo(bx + 4, by - 3); ctx.stroke();
        } else if (sh.state === "unloading") {
            const f = 1 - sh.work / (k.unload * 60 * 0.88 ** prog.up.crane);
            ctx.fillStyle = "rgba(15,23,42,0.6)";
            ctx.fillRect(sh.x - 14, sh.y - r - 12, 28, 5);
            ctx.fillStyle = "#facc15";
            ctx.fillRect(sh.x - 14, sh.y - r - 12, 28 * f, 5);
        }
    }

    function hud(): void {
        ctx.font = canvasFont(14, 800);
        ctx.textBaseline = "middle";
        const left = s ? `Shift ${prog.day} · ${Math.max(0, Math.ceil((DAY - s.t) / 60))}s` : harbour().name;
        const right = `${money(prog.cash)}`;
        const pill = (x: number, text: string, align: "left" | "right"): void => {
            const w = ctx.measureText(text).width + 18;
            const x0 = align === "left" ? x : x - w;
            ctx.fillStyle = "rgba(15,23,42,0.72)";
            ctx.beginPath(); ctx.roundRect(x0, 8, w, 24, 12); ctx.fill();
            ctx.fillStyle = "#fff"; ctx.textAlign = "left";
            ctx.fillText(text, x0 + 9, 20.5);
        };
        pill(8, left, "left");
        pill(W - 48, right, "right");
        if (s) {
            // Crash marks
            for (let i = 0; i < MAX_CRASHES; i++) {
                ctx.fillStyle = i < s.crashes ? "#ef4444" : "rgba(15,23,42,0.35)";
                ctx.beginPath(); ctx.arc(W / 2 - 18 + i * 18, 20, 6, 0, Math.PI * 2); ctx.fill();
            }
        }
    }

    // --- Loop --------------------------------------------------------------------------------

    function loop(t: number): void {
        raf = requestAnimationFrame(loop);
        if (pause.paused) { last = 0; return; }
        if (!last) last = t;
        acc = Math.min(acc + (t - last), 100);
        last = t;
        while (acc >= 1000 / 60) { step(); acc -= 1000 / 60; }
        render();
    }

    // Carry on a shift from before a reload, or open the office.
    const saved = loadGame<Shift>(SHIFT);
    if (saved && saved.hid === prog.at && Array.isArray(saved.ships) && saved.t < DAY) {
        s = saved;
        running = true;
        popup.classList.add("hidden");
    } else office("Harbour Office", prog.day === 1 ? "Welcome, Harbour Master. Two berths are built; open the harbour and bring the ships in." : `Shift ${prog.day} is next.`);
    raf = requestAnimationFrame(loop);
    const onHide = (): void => persist();
    window.addEventListener("pagehide", onHide);

    Object.defineProperty(canvas, "probe", {
        value: () => ({ running, prog: JSON.parse(JSON.stringify(prog)), shift: s && { t: s.t, earned: s.earned, crashes: s.crashes, served: s.served, missed: s.missed, ships: s.ships.map((sh) => ({ id: sh.id, cargo: sh.cargo, kind: sh.kind, x: sh.x, y: sh.y, state: sh.state, path: sh.path.length, warn: sh.warn })) } }),
    });
    // For tests: route a ship by id along points, as if dragged.
    Object.defineProperty(canvas, "route", {
        value: (id: number, pts: [number, number][]) => {
            const sh = s?.ships.find((x) => x.id === id);
            if (!sh) return false;
            drawing = { ship: sh, pts: [[sh.x, sh.y]], goal: null, exit: false };
            for (const [x, y] of pts) extend(x, y);
            const ok = drawing.goal !== null || drawing.exit;
            finish();
            return ok;
        },
    });
    Object.defineProperty(canvas, "berthsInfo", { value: () => harbour().berths.map((b, i) => ({ i, cargo: berthsHere()[i], at: approach(b), taken: taken(i) })) });
    Object.defineProperty(canvas, "skip", { value: (n: number) => { for (let i = 0; i < n; i++) step(); } });

    return () => {
        running = false;
        cancelAnimationFrame(raf);
        pause.destroy();
        window.removeEventListener("pagehide", onHide);
        destroyCanvas();
    };
}
