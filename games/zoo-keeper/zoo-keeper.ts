import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { playFail, playPop, playSuccess } from "../../shared/sound";
import { createPause } from "../../shared/pause";
import { loadKeep, storeKeep } from "../../shared/keep-save";
import {
    COLS, DECOS, FOOD_COST, GATE, H, LAND, PLOT_H, PLOT_W, ROWS, SPECIES, SPECIES_IDS, STALLS, W,
    laneX, laneY, plotX, plotY, type DecoId, type SpeciesId, type StallId,
} from "./zoo-data";
import { drawAnimal, drawDeco, drawEnclosure, drawGrass, drawStall, drawTree } from "./zoo-draw";
import { texture } from "../../shared/realism";

// Zoo Keeper. Build enclosures on the plots of your zoo, fill them with
// animals and keep them fed and clean: hungry or dirty animals hide away and
// visitors lose interest. Visitors pay at the gate, wander the paths, buy
// snacks and drinks and drop litter. Each evening the books are done, babies
// may be born, and a good day raises the zoo's star rating, which unlocks
// new animals. Buy more land to grow. The zoo is kept between visits.

const DAY = 120 * 60;
const KEY = "zoo-keeper";
const KEEPER_WAGE = 40;
const CLEANER_WAGE = 30;
const SHIRTS = ["#ef4444", "#3b82f6", "#22c55e", "#eab308", "#a855f7", "#f97316", "#14b8a6", "#ec4899"];

interface Plot {
    kind: "empty" | "habitat" | "stall" | "deco";
    species?: SpeciesId;
    animals?: { baby: number }[]; // baby: days until grown (0 = adult)
    food?: number;
    clean?: number;
    toy?: number;
    big?: boolean;
    stall?: StallId;
    level?: number;
    deco?: DecoId;
}
interface Zoo {
    cash: number;
    day: number;
    t: number; // frames into today (0 = gates not open yet)
    land: number; // sections owned
    plots: Plot[]; // index r * COLS + c
    ticket: number;
    keepers: number;
    cleaners: number;
    rating: number; // 0..100, from how happy visitors leave
    best: number; // best star rating reached (unlocks stay unlocked)
    guests: number;
    litter: [number, number][];
    today: Today;
}
interface Today { tickets: number; sales: number; food: number; visitors: number; happy: number; left: number }
interface Visitor {
    x: number; y: number;
    node: [number, number];
    to: [number, number] | null;
    prev: [number, number] | null;
    out: [number, number][]; // the way to the gate, once leaving
    seen: Set<number>;
    fun: number; hunger: number; thirst: number;
    life: number; wait: number; leaving: boolean; litter: number;
    shirt: string;
}
interface Critter { x: number; y: number; tx: number; ty: number; dir: number; wait: number; moving: boolean }

const blankToday = (): Today => ({ tickets: 0, sales: 0, food: 0, visitors: 0, happy: 0, left: 0 });
function freshZoo(): Zoo {
    const plots: Plot[] = Array.from({ length: COLS * ROWS }, () => ({ kind: "empty" }));
    plots[3 * COLS + 1] = { kind: "habitat", species: "rabbit", animals: [{ baby: 0 }, { baby: 0 }], food: 80, clean: 90, toy: 0 };
    return { cash: 900, day: 1, t: 0, land: 1, plots, ticket: 6, keepers: 0, cleaners: 0, rating: 20, best: 0, guests: 0, litter: [], today: blankToday() };
}
const money = (n: number): string => `$${Math.round(n).toLocaleString("en-US")}`;

const TEMPLATE = `
<div class="page-shell">
    <h1>Zoo Keeper</h1>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="game-popup" id="popup"><div class="game-popup-card" id="card"></div></div>
    </div>
    <div class="zk-bar">
        <span class="zk-ticket">Ticket <button id="cheaper" aria-label="Cheaper">−</button><b id="ticket"></b><button id="dearer" aria-label="Dearer">+</button></span>
        <button id="staff" class="btn-secondary">Staff</button>
        <button id="books" class="btn-secondary">Zoo</button>
        <button id="gates" class="btn-success">Open the gates</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render());
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => open() });
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const card = $<HTMLDivElement>(shadow, "#card");
    const ticketEl = $<HTMLElement>(shadow, "#ticket");

    const saved = loadKeep<Zoo>(KEY);
    const zoo: Zoo = saved && Array.isArray(saved.plots) ? { ...freshZoo(), ...saved, today: { ...blankToday(), ...saved.today } } : freshZoo();
    const keep = (): void => { storeKeep(KEY, zoo); };

    let visitors: Visitor[] = [];
    const critters = new Map<number, Critter[]>();
    let floaters: { text: string; x: number; y: number; t: number; color: string }[] = [];
    let frame = 0, raf = 0, last = 0, acc = 0;
    let spawnIn = 60, keeperIn = 0, cleanerIn = 0;
    let panel = false; // a menu is open: the zoo waits
    const open = (): boolean => zoo.t > 0 && !panel;

    const owned = (i: number): boolean => LAND.slice(0, zoo.land).some((l) => l.plots.some(([c, r]) => r * COLS + c === i));
    const stars = (): number => {
        const kinds = new Set(zoo.plots.filter((p) => p.kind === "habitat" && p.animals?.length).map((p) => p.species)).size;
        return Math.max(0, Math.min(5, Math.floor((zoo.rating / 100) * 3.4 + Math.min(2, kinds * 0.3))));
    };
    const welfare = (p: Plot): number => Math.max(0, Math.min(100, ((p.food ?? 0) + (p.clean ?? 0)) / 2 + (p.toy ?? 0) * 10));
    const room = (p: Plot): number => (p.big ? 6 : 4);
    function appeal(p: Plot): number {
        if (p.kind !== "habitat" || !p.animals?.length) return 0;
        const sp = SPECIES[p.species!];
        const n = p.animals.reduce((a, x) => a + (x.baby ? 1.5 : 1), 0);
        return sp.appeal * Math.sqrt(n) * (0.3 + 0.7 * welfare(p) / 100);
    }
    const zooAppeal = (): number => zoo.plots.reduce((a, p) => a + appeal(p) + (p.kind === "deco" ? DECOS[p.deco!].fun : 0), 0);
    const fair = (): number => 5 + stars() * 2 + zooAppeal() / 18;

    // --- The day ---------------------------------------------------------------------

    function openGates(): void {
        zoo.t = 1;
        zoo.today = blankToday();
        visitors = [];
        spawnIn = 30;
        closePanel();
        keep();
    }

    function endDay(): void {
        const d = zoo.today;
        // Everyone still inside goes home.
        for (const v of visitors) leaveZoo(v);
        visitors = [];
        const wages = zoo.keepers * KEEPER_WAGE + zoo.cleaners * CLEANER_WAGE;
        zoo.cash -= wages;
        const avg = d.left ? d.happy / d.left : 0;
        const before = stars();
        if (d.left) zoo.rating = zoo.rating * 0.55 + avg * 0.45;
        // Babies grow, and happy pairs may have new ones.
        const births: string[] = [];
        zoo.plots.forEach((p, i) => {
            if (p.kind !== "habitat" || !p.animals) return;
            for (const a of p.animals) if (a.baby > 0) a.baby--;
            const adults = p.animals.filter((a) => !a.baby).length;
            if (adults >= 2 && welfare(p) >= 50 && p.animals.length < room(p) && Math.random() < 0.4) {
                p.animals.push({ baby: 3 });
                births.push(SPECIES[p.species!].name.toLowerCase());
                critters.delete(i);
            }
        });
        const now = stars();
        zoo.best = Math.max(zoo.best, now);
        const unlocked = SPECIES_IDS.filter((s) => SPECIES[s].stars > before && SPECIES[s].stars <= zoo.best && SPECIES[s].stars <= now);
        zoo.t = 0;
        zoo.day++;
        keep();
        playSuccess();
        const rows = [
            ["Tickets", d.tickets], ["Stalls", d.sales], ["Animal food", -d.food], ["Staff wages", -wages],
        ] as [string, number][];
        const total = rows.reduce((a, [, v]) => a + v, 0);
        showCard(`<p class="big">Day ${zoo.day - 1} is over</p>
            <p class="small">${d.visitors} visitors · ${d.left ? `they left ${Math.round(avg)}% happy` : "nobody came"}</p>
            <table class="zk-books">${rows.map(([k, v]) => `<tr><td>${k}</td><td class="${v < 0 ? "neg" : ""}">${v < 0 ? "−" : "+"}${money(Math.abs(v))}</td></tr>`).join("")}
            <tr class="sum"><td>Today</td><td class="${total < 0 ? "neg" : ""}">${total < 0 ? "−" : "+"}${money(Math.abs(total))}</td></tr></table>
            <p class="zk-stars">${"★".repeat(now)}${"☆".repeat(5 - now)}</p>
            ${births.length ? `<p class="small good">New babies: ${births.join(", ")}!</p>` : ""}
            ${unlocked.length ? `<p class="small good">Unlocked: ${unlocked.map((s) => SPECIES[s].name).join(", ")}</p>` : ""}
            <button class="btn-success" data-act="gates">Open the gates · day ${zoo.day}</button>
            <button class="btn-secondary" data-act="close">Build first</button>`);
    }

    function leaveZoo(v: Visitor): void {
        const happy = Math.max(0, Math.min(100, v.fun - Math.max(0, v.hunger - 70) * 0.5 - Math.max(0, v.thirst - 70) * 0.5));
        zoo.today.happy += happy;
        zoo.today.left++;
    }

    function spawnVisitor(): void {
        const price = Math.max(0.15, Math.min(1.4, 2 - zoo.ticket / fair()));
        if (Math.random() > price) return; // looked at the price and walked on
        zoo.cash += zoo.ticket;
        zoo.today.tickets += zoo.ticket;
        zoo.today.visitors++;
        zoo.guests++;
        visitors.push({
            x: GATE[0], y: GATE[1] + 8, node: [2, ROWS], to: [2, ROWS], prev: null, out: [], seen: new Set(),
            fun: 20, hunger: Math.random() * 30, thirst: Math.random() * 30, life: 60 * (50 + Math.random() * 50), wait: 0, leaving: false, litter: 0,
            shirt: SHIRTS[Math.floor(Math.random() * SHIRTS.length)],
        });
    }

    // The plots around a path crossing.
    function around(c: number, r: number): number[] {
        const out: number[] = [];
        for (const [dc, dr] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) {
            const pc = c + dc, pr = r + dr;
            if (pc >= 0 && pc < COLS && pr >= 0 && pr < ROWS && owned(pr * COLS + pc)) out.push(pr * COLS + pc);
        }
        return out;
    }

    function arrive(v: Visitor): void {
        const [c, r] = v.node;
        for (const i of around(c, r)) {
            const p = zoo.plots[i];
            if (p.kind === "habitat" && !v.seen.has(i) && p.animals?.length) {
                v.seen.add(i);
                const a = appeal(p);
                v.fun += a * 1.6;
                v.wait = 50;
                if (welfare(p) < 30 && Math.random() < 0.5) floaters.push({ text: "Poor things…", x: v.x, y: v.y - 10, t: 60, color: "#b45309" });
            } else if (p.kind === "deco" && !v.seen.has(i)) {
                v.seen.add(i);
                v.fun += DECOS[p.deco!].fun * 1.5;
            } else if (p.kind === "stall") {
                const st = p.stall!, lv = p.level ?? 1;
                const want = st === "snack" ? v.hunger > 45 : st === "drinks" ? v.thirst > 45 : !v.seen.has(i) && v.fun > 50 && Math.random() < 0.35;
                if (want) {
                    const cash = STALLS[st].sale * lv;
                    zoo.cash += cash;
                    zoo.today.sales += cash;
                    if (st === "snack") { v.hunger = 0; v.litter = 200; }
                    else if (st === "drinks") { v.thirst = 0; v.litter = 160; }
                    v.seen.add(i);
                    v.fun += 4;
                    v.wait = 30;
                    floaters.push({ text: `+${money(cash)}`, x: v.x, y: v.y - 10, t: 50, color: "#15803d" });
                }
            }
        }
        // Litter nearby spoils it a little.
        const mess = zoo.litter.filter(([lx, ly]) => Math.hypot(lx - v.x, ly - v.y) < 50).length;
        v.fun -= Math.min(6, mess * 0.8);
        if (v.leaving) return;
        if (v.life <= 0) { goHome(v); return; }
        // Next crossing: somewhere with things not seen yet, and not straight back.
        const opts: [number, number][] = [];
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nc = c + dc, nr = r + dr;
            if (nc < 0 || nc > COLS || nr < 0 || nr > ROWS) continue;
            if (!around(nc, nr).length && !(nc === 2 && nr === ROWS)) continue;
            opts.push([nc, nr]);
        }
        const score = (n: [number, number]): number => {
            let s = Math.random() * 2;
            for (const i of around(n[0], n[1])) if (!v.seen.has(i) && zoo.plots[i].kind !== "empty") s += 3;
            if (v.prev && n[0] === v.prev[0] && n[1] === v.prev[1]) s -= 4;
            return s;
        };
        opts.sort((a, b) => score(b) - score(a));
        v.prev = v.node;
        v.to = opts[0] ?? null;
        // Seen everything? Time to go.
        if (!opts.length || (score(opts[0]) < 2.2 && v.seen.size >= 2 && Math.random() < 0.3)) goHome(v);
    }

    function goHome(v: Visitor): void {
        v.leaving = true;
        const [c, r] = v.node;
        const route: [number, number][] = [];
        for (let rr = r + 1; rr <= ROWS; rr++) route.push([c, rr]);
        const step = c < 2 ? 1 : -1;
        for (let cc = c; cc !== 2; ) { cc += step; route.push([cc, ROWS]); }
        v.out = route;
        v.to = v.out.shift() ?? null;
    }

    function stepVisitors(): void {
        for (const v of visitors) {
            v.life--;
            v.hunger += 0.03;
            v.thirst += 0.035;
            if (v.litter > 0 && --v.litter === 0 && Math.random() < 0.55) dropLitter(v.x, v.y);
            if (Math.random() < 0.00012) dropLitter(v.x, v.y);
            if (v.wait > 0) { v.wait--; continue; }
            const [tx, ty] = v.to ? [laneX(v.to[0]), laneY(v.to[1])] : [GATE[0], H + 20];
            const d = Math.hypot(tx - v.x, ty - v.y);
            const sp = 0.65;
            if (d <= sp) {
                v.x = tx; v.y = ty;
                if (!v.to) { v.life = -9999; continue; }
                v.node = v.to;
                if (v.leaving) {
                    arrive(v);
                    v.to = v.out.shift() ?? null;
                } else arrive(v);
            } else { v.x += ((tx - v.x) / d) * sp; v.y += ((ty - v.y) / d) * sp; }
        }
        visitors = visitors.filter((v) => {
            if (v.y < H + 15) return true;
            leaveZoo(v);
            return false;
        });
    }

    function dropLitter(x: number, y: number): void {
        if (zoo.litter.length >= 40) return;
        zoo.litter.push([Math.round(x + (Math.random() - 0.5) * 8), Math.round(y + (Math.random() - 0.5) * 8)]);
    }

    function feed(i: number, who: "you" | "keeper"): boolean {
        const p = zoo.plots[i];
        if (p.kind !== "habitat" || !p.animals?.length) return false;
        const cost = FOOD_COST[SPECIES[p.species!].food] * p.animals.length;
        if (zoo.cash < cost) { if (who === "you") playFail(); return false; }
        zoo.cash -= cost;
        zoo.today.food += cost;
        p.food = 100;
        const [x, y] = [plotX(i % COLS) + PLOT_W / 2, plotY(Math.floor(i / COLS)) + 16];
        floaters.push({ text: who === "keeper" ? "Keeper fed them" : `Fed −${money(cost)}`, x, y, t: 60, color: "#92400e" });
        if (who === "you") playPop();
        return true;
    }
    function clean(i: number, who: "you" | "keeper"): void {
        const p = zoo.plots[i];
        p.clean = 100;
        const [x, y] = [plotX(i % COLS) + PLOT_W / 2, plotY(Math.floor(i / COLS)) + 16];
        floaters.push({ text: who === "keeper" ? "Keeper cleaned up" : "Sparkling!", x, y, t: 60, color: "#0e7490" });
        if (who === "you") playPop();
    }

    function step(): void {
        frame++;
        if (!open()) return;
        zoo.t++;
        // Animals get hungry and their enclosures get messy.
        zoo.plots.forEach((p) => {
            if (p.kind !== "habitat" || !p.animals?.length) return;
            const n = p.animals.length;
            p.food = Math.max(0, (p.food ?? 0) - (100 / (60 * 60)) * (0.5 + n * 0.15));
            p.clean = Math.max(0, (p.clean ?? 0) - (100 / (80 * 60)) * (0.4 + n * 0.15));
        });
        // Visitors arrive faster the more there is to see.
        if (--spawnIn <= 0 && zoo.t < DAY - 60 * 20) {
            const perMin = Math.min(55, 10 + zooAppeal() / 2.6);
            spawnIn = Math.round((3600 / perMin) * (0.6 + Math.random() * 0.8));
            if (visitors.length < 45) spawnVisitor();
        }
        if (zoo.t === DAY) for (const v of visitors) if (!v.leaving) goHome(v); // closing time
        stepVisitors();
        // Staff
        if (zoo.keepers && --keeperIn <= 0) {
            keeperIn = Math.round(360 / zoo.keepers);
            let worst = -1, need = 45;
            zoo.plots.forEach((p, i) => {
                if (p.kind !== "habitat" || !p.animals?.length) return;
                const m = Math.min(p.food ?? 0, p.clean ?? 0);
                if (m < need) { need = m; worst = i; }
            });
            if (worst >= 0) {
                const p = zoo.plots[worst];
                if ((p.food ?? 0) <= (p.clean ?? 0)) feed(worst, "keeper"); else clean(worst, "keeper");
            }
        }
        if (zoo.cleaners && --cleanerIn <= 0) {
            cleanerIn = Math.round(200 / zoo.cleaners);
            if (zoo.litter.length) zoo.litter.shift();
        }
        for (const [i, list] of critters) wander(i, list);
        floaters = floaters.filter((f) => --f.t > 0);
        if (zoo.t % 180 === 0) keep();
        if (zoo.t >= DAY && !visitors.length) endDay();
        else if (zoo.t >= DAY + 60 * 25) endDay(); // stragglers are shown out
    }

    // --- Animals walking about their enclosure --------------------------------------

    function crittersFor(i: number): Critter[] {
        const p = zoo.plots[i];
        const n = p.animals?.length ?? 0;
        let list = critters.get(i);
        if (!list || list.length !== n) {
            const x0 = plotX(i % COLS), y0 = plotY(Math.floor(i / COLS));
            list = Array.from({ length: n }, () => {
                const x = x0 + 18 + Math.random() * (PLOT_W - 36), y = y0 + 34 + Math.random() * (PLOT_H - 44);
                return { x, y, tx: x, ty: y, dir: Math.random() < 0.5 ? -1 : 1, wait: Math.random() * 120, moving: false };
            });
            critters.set(i, list);
        }
        return list;
    }
    function wander(i: number, list: Critter[]): void {
        const p = zoo.plots[i];
        const x0 = plotX(i % COLS), y0 = plotY(Math.floor(i / COLS));
        const lazy = welfare(p) < 30; // unhappy animals mope about
        for (const a of list) {
            if (a.wait > 0) { a.wait--; a.moving = false; continue; }
            const d = Math.hypot(a.tx - a.x, a.ty - a.y);
            if (d < 0.5) {
                a.wait = (lazy ? 200 : 60) + Math.random() * 160;
                a.tx = x0 + 18 + Math.random() * (PLOT_W - 36);
                a.ty = y0 + 34 + Math.random() * (PLOT_H - 44);
                continue;
            }
            const sp = lazy ? 0.12 : 0.3;
            a.x += ((a.tx - a.x) / d) * Math.min(sp, d);
            a.y += ((a.ty - a.y) / d) * Math.min(sp, d);
            if (Math.abs(a.tx - a.x) > 0.3) a.dir = a.tx > a.x ? 1 : -1;
            a.moving = true;
        }
    }

    // --- Menus ---------------------------------------------------------------------------

    function showCard(html: string): void {
        card.innerHTML = html;
        popup.classList.remove("hidden");
        render();
    }
    function closePanel(): void {
        panel = false;
        popup.classList.add("hidden");
        last = 0;
    }
    const between = (): boolean => zoo.t === 0;
    function back(): void {
        closePanel();
        render();
    }

    function plotMenu(i: number): void {
        const p = zoo.plots[i];
        panel = true;
        const st = Math.max(zoo.best, stars());
        if (!owned(i)) {
            const sec = LAND.findIndex((l) => l.plots.some(([c, r]) => r * COLS + c === i));
            const next = sec === zoo.land;
            showCard(`<p class="big">Land for sale</p>
                <p class="small">${next ? `Four more plots for your zoo.` : "Buy the land nearer the gate first."}</p>
                ${next ? `<button class="btn-success" data-act="land"${zoo.cash < LAND[sec].price ? " disabled" : ""}>Buy for ${money(LAND[sec].price)}</button>` : ""}
                <button class="btn-secondary" data-act="close">Close</button>`);
            return;
        }
        if (p.kind === "empty") {
            const hab = SPECIES_IDS.map((s) => {
                const sp = SPECIES[s], cost = sp.cost * 2.5, locked = sp.stars > st;
                return `<button class="zk-opt" data-act="build-h" data-v="${s}"${locked || zoo.cash < cost ? " disabled" : ""}><canvas data-pic="${s}" width="44" height="34"></canvas><b>${sp.name}</b><small>${locked ? `${"★".repeat(sp.stars)} needed` : `${money(cost)} · pair`}</small></button>`;
            }).join("");
            const other = [
                ...(Object.keys(STALLS) as StallId[]).map((s) => `<button class="zk-opt" data-act="build-s" data-v="${s}"${zoo.cash < STALLS[s].cost ? " disabled" : ""}><b>${STALLS[s].name}</b><small>${money(STALLS[s].cost)}</small></button>`),
                ...(Object.keys(DECOS) as DecoId[]).map((s) => `<button class="zk-opt" data-act="build-d" data-v="${s}"${zoo.cash < DECOS[s].cost ? " disabled" : ""}><b>${DECOS[s].name}</b><small>${money(DECOS[s].cost)}</small></button>`),
            ].join("");
            showCard(`<p class="big">Build here</p><p class="small">${money(zoo.cash)} to spend</p>
                <div class="zk-grid">${hab}</div><div class="zk-grid">${other}</div>
                <button class="btn-secondary" data-act="close">Close</button>`);
            card.querySelectorAll<HTMLCanvasElement>("canvas[data-pic]").forEach((c) => {
                const g = c.getContext("2d");
                if (g) drawAnimal(g, c.dataset.pic as SpeciesId, 22, 31, 1, 1, 0, false);
            });
        } else if (p.kind === "habitat") {
            const sp = SPECIES[p.species!];
            const n = p.animals!.length, babies = p.animals!.filter((a) => a.baby).length;
            const feedCost = FOOD_COST[sp.food] * n;
            const toyCost = Math.round(sp.cost * 0.5 * ((p.toy ?? 0) + 1));
            const bar = (label: string, v: number): string => `<div class="zk-meter"><span>${label}</span><i style="--v:${Math.round(v)}%;--c:${v < 30 ? "#ef4444" : v < 60 ? "#f59e0b" : "#22c55e"}"></i></div>`;
            showCard(`<p class="big">${sp.name}</p>
                <p class="small">${n} of ${room(p)}${babies ? ` · ${babies} bab${babies > 1 ? "ies" : "y"}` : ""} · eats ${sp.food} · draws ${Math.round(appeal(p))} interest</p>
                ${bar("Food", p.food ?? 0)}${bar("Clean", p.clean ?? 0)}${bar("Happy", welfare(p))}
                <div class="zk-acts">
                    <button data-act="feed"${!n ? " disabled" : ""}>Feed ${money(feedCost)}</button>
                    <button data-act="clean">Clean</button>
                    <button data-act="buy"${n >= room(p) || zoo.cash < sp.cost ? " disabled" : ""}>Add one ${money(sp.cost)}</button>
                    <button data-act="sell"${!n ? " disabled" : ""}>Send one to another zoo +${money(sp.cost * 0.5)}</button>
                    <button data-act="toy"${(p.toy ?? 0) >= 2 || zoo.cash < toyCost ? " disabled" : ""}>${(p.toy ?? 0) >= 2 ? "Toys: full" : `Toys & climbing ${money(toyCost)}`}</button>
                    <button data-act="big"${p.big || zoo.cash < sp.cost * 1.5 ? " disabled" : ""}>${p.big ? "Big enclosure ✓" : `Bigger enclosure ${money(sp.cost * 1.5)}`}</button>
                </div>
                <button class="btn-danger" data-act="clear">Pull it down</button>
                <button class="btn-secondary" data-act="close">Close</button>`);
        } else if (p.kind === "stall") {
            const s = STALLS[p.stall!], lv = p.level ?? 1, up = s.cost * lv;
            showCard(`<p class="big">${s.name} ${"★".repeat(lv)}</p><p class="small">Each sale makes ${money(s.sale * lv)}</p>
                <button data-act="up"${lv >= 3 || zoo.cash < up ? " disabled" : ""}>${lv >= 3 ? "Fully upgraded" : `Upgrade ${money(up)}`}</button>
                <button class="btn-danger" data-act="clear">Pull it down</button>
                <button class="btn-secondary" data-act="close">Close</button>`);
        } else {
            showCard(`<p class="big">${DECOS[p.deco!].name}</p><p class="small">Visitors enjoy walking past it.</p>
                <button class="btn-danger" data-act="clear">Pull it down</button>
                <button class="btn-secondary" data-act="close">Close</button>`);
        }
        card.dataset.plot = String(i);
    }

    function staffMenu(): void {
        panel = true;
        showCard(`<p class="big">Staff</p>
            <p class="small">Paid at the end of each day.</p>
            <div class="zk-staff"><span><b>Keepers</b> feed and clean the animals that need it most · ${money(KEEPER_WAGE)}/day</span>
                <span><button data-act="keeper-" ${zoo.keepers ? "" : "disabled"}>−</button><b>${zoo.keepers}</b><button data-act="keeper+">+</button></span></div>
            <div class="zk-staff"><span><b>Cleaners</b> pick up litter on the paths · ${money(CLEANER_WAGE)}/day</span>
                <span><button data-act="cleaner-" ${zoo.cleaners ? "" : "disabled"}>−</button><b>${zoo.cleaners}</b><button data-act="cleaner+">+</button></span></div>
            <button class="btn-secondary" data-act="close">Done</button>`);
    }

    function zooMenu(): void {
        panel = true;
        const kinds = new Set(zoo.plots.filter((p) => p.kind === "habitat" && p.animals?.length).map((p) => p.species)).size;
        const st = stars();
        const next = SPECIES_IDS.filter((s) => SPECIES[s].stars > Math.max(zoo.best, st));
        showCard(`<p class="big">Your zoo</p>
            <p class="zk-stars">${"★".repeat(st)}${"☆".repeat(5 - st)}</p>
            <p class="small">Visitors leave ${Math.round(zoo.rating)}% happy on average · ${kinds} kinds of animal · ${zoo.guests.toLocaleString("en-US")} visitors so far</p>
            <p class="small">Stars come from happy visitors and having lots of different animals.${next.length ? ` Next to unlock: ${SPECIES[next[0]].name} at ${"★".repeat(SPECIES[next[0]].stars)}.` : " Every animal is unlocked!"}</p>
            <p class="small">A fair ticket price for your zoo right now is about ${money(fair())}.</p>
            <button class="btn-secondary" data-act="close">Close</button>`);
    }

    function welcome(): void {
        panel = false;
        showCard(zoo.day === 1
            ? `<p class="big">Welcome, Zoo Keeper!</p>
               <p class="small">You have a field, two rabbits and ${money(zoo.cash)}. Tap an empty plot to build an enclosure, a stall or a garden. Tap the bowl and broom signs to feed and clean. Happy visitors raise your stars and unlock new animals.</p>
               <button class="btn-success" data-act="gates">Open the gates</button>
               <button class="btn-secondary" data-act="close">Look around first</button>`
            : `<p class="big">Day ${zoo.day}</p><p class="small">${money(zoo.cash)} in the bank · ${"★".repeat(stars())}${"☆".repeat(5 - stars())}</p>
               <button class="btn-success" data-act="gates">Open the gates</button>
               <button class="btn-secondary" data-act="close">Build first</button>`);
    }

    card.addEventListener("click", (e) => {
        const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
        if (!btn || (btn as HTMLButtonElement).disabled) return;
        const act = btn.dataset.act!, v = btn.dataset.v;
        const i = Number(card.dataset.plot ?? -1);
        const p = zoo.plots[i];
        const pay = (n: number): boolean => { if (zoo.cash < n) { playFail(); return false; } zoo.cash -= n; return true; };
        switch (act) {
            case "gates": openGates(); return;
            case "close": back(); return;
            case "land": {
                const price = LAND[zoo.land].price;
                if (!pay(price)) return;
                zoo.land++;
                playSuccess();
                break;
            }
            case "build-h": {
                const s = v as SpeciesId;
                if (!pay(SPECIES[s].cost * 2.5)) return;
                zoo.plots[i] = { kind: "habitat", species: s, animals: [{ baby: 0 }, { baby: 0 }], food: 100, clean: 100, toy: 0 };
                critters.delete(i);
                playSuccess();
                break;
            }
            case "build-s": if (!pay(STALLS[v as StallId].cost)) return; zoo.plots[i] = { kind: "stall", stall: v as StallId, level: 1 }; playSuccess(); break;
            case "build-d": if (!pay(DECOS[v as DecoId].cost)) return; zoo.plots[i] = { kind: "deco", deco: v as DecoId }; playSuccess(); break;
            case "feed": feed(i, "you"); break;
            case "clean": clean(i, "you"); break;
            case "buy": if (!pay(SPECIES[p.species!].cost)) return; p.animals!.push({ baby: 0 }); critters.delete(i); playPop(); break;
            case "sell": {
                const a = p.animals!;
                const k = a.findIndex((x) => !x.baby) >= 0 ? a.findIndex((x) => !x.baby) : 0;
                a.splice(k, 1);
                zoo.cash += SPECIES[p.species!].cost * 0.5;
                critters.delete(i);
                playPop();
                break;
            }
            case "toy": if (!pay(Math.round(SPECIES[p.species!].cost * 0.5 * ((p.toy ?? 0) + 1)))) return; p.toy = (p.toy ?? 0) + 1; playPop(); break;
            case "big": if (!pay(SPECIES[p.species!].cost * 1.5)) return; p.big = true; playPop(); break;
            case "up": if (!pay(STALLS[p.stall!].cost * (p.level ?? 1))) return; p.level = (p.level ?? 1) + 1; playPop(); break;
            case "clear": {
                let refund = 0;
                if (p.kind === "habitat") refund = SPECIES[p.species!].cost * (0.75 + p.animals!.length * 0.5);
                else if (p.kind === "stall") refund = STALLS[p.stall!].cost * 0.3;
                else if (p.kind === "deco") refund = DECOS[p.deco!].cost * 0.3;
                zoo.cash += Math.round(refund);
                zoo.plots[i] = { kind: "empty" };
                critters.delete(i);
                playPop();
                break;
            }
            case "keeper+": zoo.keepers++; break;
            case "keeper-": zoo.keepers = Math.max(0, zoo.keepers - 1); break;
            case "cleaner+": zoo.cleaners++; break;
            case "cleaner-": zoo.cleaners = Math.max(0, zoo.cleaners - 1); break;
        }
        keep();
        if (act.startsWith("keeper") || act.startsWith("cleaner")) staffMenu();
        else if (act === "land" || act.startsWith("build") || act === "clear") back();
        else plotMenu(i);
    });

    $<HTMLButtonElement>(shadow, "#cheaper").addEventListener("click", () => { zoo.ticket = Math.max(0, zoo.ticket - 1); showTicket(); keep(); });
    $<HTMLButtonElement>(shadow, "#dearer").addEventListener("click", () => { zoo.ticket = Math.min(60, zoo.ticket + 1); showTicket(); keep(); });
    $<HTMLButtonElement>(shadow, "#staff").addEventListener("click", () => staffMenu());
    $<HTMLButtonElement>(shadow, "#books").addEventListener("click", () => zooMenu());
    const gatesBtn = $<HTMLButtonElement>(shadow, "#gates");
    gatesBtn.addEventListener("click", () => { if (between()) openGates(); });
    const showTicket = (): void => { ticketEl.textContent = money(zoo.ticket); };

    // --- Tapping the zoo -------------------------------------------------------------------

    const needIcons = (i: number): { kind: "food" | "clean"; x: number; y: number }[] => {
        const p = zoo.plots[i];
        if (p.kind !== "habitat" || !p.animals?.length) return [];
        const x = plotX(i % COLS) + PLOT_W - 14, y = plotY(Math.floor(i / COLS)) + 13;
        const out: { kind: "food" | "clean"; x: number; y: number }[] = [];
        if ((p.food ?? 0) < 40) out.push({ kind: "food", x, y });
        if ((p.clean ?? 0) < 40) out.push({ kind: "clean", x: x - (out.length ? 26 : 0), y });
        return out;
    };

    canvas.addEventListener("pointerdown", (e) => {
        if (!popup.classList.contains("hidden") || pause.paused) return;
        const r = canvas.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * W, y = ((e.clientY - r.top) / r.height) * H;
        // The feed / clean signs do the job straight away.
        for (let i = 0; i < zoo.plots.length; i++) for (const ic of needIcons(i)) {
            if (Math.hypot(ic.x - x, ic.y - y) < 15) {
                if (ic.kind === "food") feed(i, "you"); else clean(i, "you");
                keep();
                return;
            }
        }
        // Litter on the paths
        const k = zoo.litter.findIndex(([lx, ly]) => Math.hypot(lx - x, ly - y) < 14);
        if (k >= 0) { zoo.litter.splice(k, 1); playPop(); keep(); return; }
        for (let i = 0; i < zoo.plots.length; i++) {
            const px = plotX(i % COLS), py = plotY(Math.floor(i / COLS));
            if (x >= px && x <= px + PLOT_W && y >= py && y <= py + PLOT_H) { plotMenu(i); return; }
        }
    });

    // --- Drawing -------------------------------------------------------------------------------

    function render(): void {
        // Paths everywhere, plots on top.
        // Paved paths: warm stone setts
        ctx.fillStyle = texture(ctx, "concrete", { tint: "#f0dcb8", scale: 0.5 });
        ctx.fillRect(0, 0, W, H);
        ctx.globalAlpha = 0.4;
        ctx.fillStyle = texture(ctx, "sand", { scale: 0.5 });
        ctx.fillRect(0, 0, W, H);
        ctx.globalAlpha = 1;
        ctx.fillStyle = "rgba(150, 120, 80, 0.35)";
        for (let c = 0; c <= COLS; c++) ctx.fillRect(laneX(c) - 1, 0, 2, H);
        for (let r = 0; r <= ROWS; r++) ctx.fillRect(0, laneY(r) - 1, W, 2);
        // Gate
        ctx.fillStyle = "#7a5230";
        ctx.fillRect(GATE[0] - 22, H - 16, 5, 16);
        ctx.fillRect(GATE[0] + 17, H - 16, 5, 16);
        ctx.fillStyle = "#16a34a";
        ctx.fillRect(GATE[0] - 26, H - 22, 52, 8);
        for (let i = 0; i < zoo.plots.length; i++) drawPlot(i);
        for (let i = 0; i < zoo.plots.length; i++) {
            const x = plotX(i % COLS), y = plotY(Math.floor(i / COLS));
            ctx.strokeStyle = "rgba(90, 70, 40, 0.45)"; ctx.lineWidth = 1.5;
            ctx.strokeRect(x - 0.75, y - 0.75, PLOT_W + 1.5, PLOT_H + 1.5);
            ctx.strokeStyle = "rgba(255, 245, 220, 0.5)"; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(x - 2, y + PLOT_H + 2); ctx.lineTo(x + PLOT_W + 2, y + PLOT_H + 2); ctx.lineTo(x + PLOT_W + 2, y - 2); ctx.stroke();
        }
        // Litter
        for (const [lx, ly] of zoo.litter) {
            ctx.fillStyle = "#f8fafc"; ctx.fillRect(lx - 2.5, ly - 2, 5, 4);
            ctx.strokeStyle = "#64748b"; ctx.lineWidth = 0.8; ctx.strokeRect(lx - 2.5, ly - 2, 5, 4);
        }
        // Visitors
        for (const v of visitors) {
            const bob = v.wait > 0 ? 0 : Math.abs(Math.sin((frame + v.x + v.y) * 0.25)) * 1.4;
            ctx.fillStyle = "rgba(0,0,0,0.18)";
            ctx.beginPath(); ctx.ellipse(v.x, v.y + 4, 5, 2, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = v.shirt;
            ctx.beginPath(); ctx.roundRect(v.x - 4.5, v.y - 7 - bob, 9, 10, 3); ctx.fill();
            ctx.fillStyle = "#f2c9a0";
            ctx.beginPath(); ctx.arc(v.x, v.y - 11 - bob, 3.8, 0, Math.PI * 2); ctx.fill();
        }
        for (const f of floaters) {
            ctx.font = canvasFont(11, 800);
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            const y = f.y - (60 - f.t) * 0.3;
            ctx.lineWidth = 3; ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.strokeText(f.text, f.x, y);
            ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, y);
        }
        hud();
    }

    function drawPlot(i: number): void {
        const c = i % COLS, r = Math.floor(i / COLS);
        const x = plotX(c), y = plotY(r);
        const p = zoo.plots[i];
        if (!owned(i)) {
            drawGrass(ctx, x, y, PLOT_W, PLOT_H, 0);
            for (let k = 0; k < 5; k++) drawTree(ctx, x + 14 + ((k * 41 + i * 13) % (PLOT_W - 28)), y + 18 + ((k * 29 + i * 7) % (PLOT_H - 36)), "#3f8a35");
            const sec = LAND.findIndex((l) => l.plots.some(([cc, rr]) => rr * COLS + cc === i));
            if (sec === zoo.land) {
                ctx.fillStyle = "#fef3c7"; ctx.strokeStyle = "#7a5230"; ctx.lineWidth = 2;
                ctx.beginPath(); ctx.roundRect(x + PLOT_W / 2 - 34, y + PLOT_H / 2 - 12, 68, 24, 4); ctx.fill(); ctx.stroke();
                ctx.fillStyle = "#7a5230"; ctx.font = canvasFont(10, 800); ctx.textAlign = "center"; ctx.textBaseline = "middle";
                ctx.fillText(`For sale ${money(LAND[sec].price)}`, x + PLOT_W / 2, y + PLOT_H / 2);
            }
            return;
        }
        if (p.kind === "empty") {
            drawGrass(ctx, x, y, PLOT_W, PLOT_H);
            ctx.strokeStyle = "rgba(255,255,255,0.7)"; ctx.lineWidth = 2; ctx.setLineDash([6, 5]);
            ctx.strokeRect(x + 6, y + 6, PLOT_W - 12, PLOT_H - 12); ctx.setLineDash([]);
            ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.font = canvasFont(22, 900); ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.fillText("+", x + PLOT_W / 2, y + PLOT_H / 2 - 6);
            ctx.font = canvasFont(10, 800); ctx.fillText("Build", x + PLOT_W / 2, y + PLOT_H / 2 + 12);
        } else if (p.kind === "habitat") {
            const sp = SPECIES[p.species!];
            drawEnclosure(ctx, sp.biome, x, y, PLOT_W, PLOT_H, i + 1);
            const list = crittersFor(i);
            const order = list.map((a, k) => ({ a, k })).sort((m, n) => m.a.y - n.a.y);
            for (const { a, k } of order) drawAnimal(ctx, p.species!, a.x, a.y, a.dir, p.animals![k]?.baby ? 0.65 : 1, frame + k * 13, a.moving);
            // Name plate
            ctx.font = canvasFont(9, 800);
            const w = ctx.measureText(sp.name).width + 10;
            ctx.fillStyle = "rgba(255,255,255,0.88)";
            ctx.beginPath(); ctx.roundRect(x + 4, y + 4, w, 14, 4); ctx.fill();
            ctx.fillStyle = "#3f2d1c"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
            ctx.fillText(sp.name, x + 9, y + 11.5);
            for (const ic of needIcons(i)) drawNeed(ic.kind, ic.x, ic.y);
        } else if (p.kind === "stall") drawStall(ctx, p.stall!, x, y, PLOT_W, PLOT_H, p.level ?? 1);
        else drawDeco(ctx, p.deco!, x, y, PLOT_W, PLOT_H, frame);
    }

    function drawNeed(kind: "food" | "clean", x: number, y: number): void {
        const pulse = 1 + Math.sin(frame * 0.15) * 0.08;
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(pulse, pulse);
        ctx.fillStyle = "#fff"; ctx.strokeStyle = kind === "food" ? "#dc2626" : "#0e7490"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        if (kind === "food") {
            // A bowl
            ctx.fillStyle = "#dc2626";
            ctx.beginPath(); ctx.moveTo(-6, -1); ctx.lineTo(6, -1); ctx.quadraticCurveTo(5, 6, 0, 6); ctx.quadraticCurveTo(-5, 6, -6, -1); ctx.fill();
            ctx.fillStyle = "#a16207"; ctx.beginPath(); ctx.arc(-2, -2, 2, 0, Math.PI * 2); ctx.arc(2, -2.5, 2, 0, Math.PI * 2); ctx.fill();
        } else {
            // A broom
            ctx.strokeStyle = "#7a5230"; ctx.lineWidth = 1.8;
            ctx.beginPath(); ctx.moveTo(4, -7); ctx.lineTo(-1, 2); ctx.stroke();
            ctx.fillStyle = "#eab308";
            ctx.beginPath(); ctx.moveTo(-4, 0); ctx.lineTo(1, 3); ctx.lineTo(-2, 8); ctx.lineTo(-7, 5); ctx.fill();
        }
        ctx.restore();
    }

    function hud(): void {
        ctx.fillStyle = "rgba(43,33,24,0.82)";
        ctx.fillRect(0, 0, W, 30);
        ctx.font = canvasFont(13, 800);
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";
        ctx.fillStyle = "#fff";
        const mins = Math.min(DAY, zoo.t) / DAY * 9 * 60;
        const clock = zoo.t ? `${9 + Math.floor(mins / 60)}:${String(Math.floor(mins % 60)).padStart(2, "0")}` : "closed";
        ctx.fillText(`Day ${zoo.day} · ${clock}`, 10, 15.5);
        ctx.fillStyle = "#86efac";
        ctx.fillText(money(zoo.cash), 150, 15.5);
        ctx.fillStyle = "#fde047";
        const st = stars();
        ctx.fillText("★".repeat(st) + "☆".repeat(5 - st), 250, 15.5);
        ctx.fillStyle = "#fff";
        ctx.fillText(`${visitors.length} visitors`, 345, 15.5);
    }

    // --- Loop ----------------------------------------------------------------------------------

    function loop(t: number): void {
        raf = requestAnimationFrame(loop);
        if (pause.paused) { last = 0; return; }
        if (!last) last = t;
        acc = Math.min(acc + (t - last), 100);
        last = t;
        while (acc >= 1000 / 60) { step(); acc -= 1000 / 60; }
        render();
        gatesBtn.hidden = !between();
    }

    showTicket();
    if (zoo.t === 0) welcome(); else popup.classList.add("hidden");
    raf = requestAnimationFrame(loop);
    const onHide = (): void => keep();
    window.addEventListener("pagehide", onHide);

    Object.defineProperty(canvas, "probe", { value: () => ({ zoo: JSON.parse(JSON.stringify(zoo)), visitors: visitors.length, stars: stars(), appeal: zooAppeal(), fair: fair(), panel }) });
    Object.defineProperty(canvas, "skip", { value: (n: number) => { for (let i = 0; i < n; i++) step(); } });
    Object.defineProperty(canvas, "zoo", { value: zoo });
    Object.defineProperty(canvas, "tapPlot", { value: (i: number) => plotMenu(i) });

    return () => {
        keep();
        cancelAnimationFrame(raf);
        pause.destroy();
        window.removeEventListener("pagehide", onHide);
        destroyCanvas();
    };
}
