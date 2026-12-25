import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { shadeColor, texture, vignette } from "../../shared/realism";
import { createPause } from "../../shared/pause";
import { playSuccess, playPop, playFail } from "../../shared/sound";

// Café management sim. Each day runs 8:00–20:00 (about two minutes).
// Customers walk in, check your price for what they fancy (and walk out if
// it's too much), queue, get served by your baristas, then sit at a table
// or take it away. Fast service and fair prices raise your star rating;
// rating, decor and marketing bring more people in. Between days you see
// the books (sales minus ingredients, wages, rent and marketing) and spend
// on equipment, staff and the room. Saved (and synced to your account).

const CANVAS_W = 800;
const CANVAS_H = 450;
const STEP_MS = 1000 / 60;
const DAY_SECONDS = 120; // real seconds at 1× speed
const OPEN_H = 8;
const CLOSE_H = 20;
const SAVE_KEY = "voidly-progress:cafe-tycoon";
const DOOR = { x: 400, y: 470 };
const QUEUE_TOP = 168;
const QUEUE_GAP = 26;
const MAX_QUEUE = 9;
const WALK = 85; // px per second
const WAGE = 35;
const RENT = 15;
const MARKETING_COST = 30;

type ItemId = "coffee" | "tea" | "croissant" | "cake" | "smoothie" | "sandwich";
type Weather = "sunny" | "cloudy" | "rainy" | "heatwave";
interface ItemDef { id: ItemId; name: string; icon: string; fair: number; cost: number; prep: number; appeal: number; kind: "hot" | "cold" | "food"; needs: EquipId | null }
type EquipId = "oven" | "display" | "juicer" | "kitchen";
interface EquipDef { id: EquipId; name: string; price: number; desc: string }

const ITEMS: ItemDef[] = [
    { id: "coffee", name: "Coffee", icon: "☕", fair: 3, cost: 0.8, prep: 4, appeal: 1.4, kind: "hot", needs: null },
    { id: "tea", name: "Tea", icon: "🍵", fair: 2.5, cost: 0.5, prep: 3, appeal: 0.8, kind: "hot", needs: null },
    { id: "croissant", name: "Croissant", icon: "🥐", fair: 3.5, cost: 1.1, prep: 3, appeal: 1, kind: "food", needs: "oven" },
    { id: "cake", name: "Cake", icon: "🍰", fair: 6, cost: 2, prep: 3, appeal: 0.9, kind: "food", needs: "display" },
    { id: "smoothie", name: "Smoothie", icon: "🥤", fair: 5, cost: 1.7, prep: 6, appeal: 1, kind: "cold", needs: "juicer" },
    { id: "sandwich", name: "Sandwich", icon: "🥪", fair: 7.5, cost: 2.8, prep: 8, appeal: 1.2, kind: "food", needs: "kitchen" },
];
const EQUIPMENT: EquipDef[] = [
    { id: "oven", name: "Pastry Oven", price: 150, desc: "Bake croissants" },
    { id: "display", name: "Cake Display", price: 320, desc: "Sell cake" },
    { id: "juicer", name: "Juice Bar", price: 260, desc: "Blend smoothies (big on hot days)" },
    { id: "kitchen", name: "Kitchen", price: 550, desc: "Make sandwiches (lunch rush!)" },
];
const WEATHER: Record<Weather, { label: string; icon: string; traffic: number; pref: Record<ItemDef["kind"], number> }> = {
    sunny: { label: "Sunny", icon: "☀️", traffic: 1.1, pref: { hot: 0.9, cold: 1.8, food: 1 } },
    cloudy: { label: "Cloudy", icon: "☁️", traffic: 1, pref: { hot: 1.1, cold: 0.9, food: 1 } },
    rainy: { label: "Rainy", icon: "🌧️", traffic: 0.75, pref: { hot: 1.7, cold: 0.4, food: 1.2 } },
    heatwave: { label: "Heatwave", icon: "🔥", traffic: 1.2, pref: { hot: 0.5, cold: 3, food: 0.8 } },
};
const GRADES = [
    { at: 0, name: "Street Stall" },
    { at: 1500, name: "Corner Café" },
    { at: 6000, name: "Popular Spot" },
    { at: 20000, name: "City Favourite" },
    { at: 60000, name: "Famous Coffeehouse" },
];
const TABLE_SPOTS = [
    { x: 120, y: 215 }, { x: 260, y: 215 }, { x: 540, y: 215 }, { x: 680, y: 215 },
    { x: 120, y: 330 }, { x: 260, y: 330 }, { x: 540, y: 330 }, { x: 680, y: 330 },
];

interface Save {
    v: 1;
    cash: number;
    day: number;
    stars: number;
    totalEarned: number;
    prices: Record<ItemId, number>; // multiplier of the fair price
    owned: Record<EquipId, boolean>;
    tables: number;
    decor: number;
    machine: number;
    training: number;
    stations: number;
    staff: number;
    marketing: boolean;
    best: number; // best day's profit
}

function freshSave(): Save {
    return {
        v: 1, cash: 100, day: 1, stars: 3, totalEarned: 0,
        prices: { coffee: 1, tea: 1, croissant: 1, cake: 1, smoothie: 1, sandwich: 1 },
        owned: { oven: false, display: false, juicer: false, kitchen: false },
        tables: 2, decor: 0, machine: 0, training: 0, stations: 1, staff: 1, marketing: false, best: 0,
    };
}

function loadSave(): Save {
    try {
        const raw = localStorage.getItem(SAVE_KEY);
        if (raw) {
            const s = JSON.parse(raw) as Partial<Save>;
            const base = freshSave();
            return { ...base, ...s, prices: { ...base.prices, ...(s.prices ?? {}) }, owned: { ...base.owned, ...(s.owned ?? {}) } };
        }
    } catch {
        // corrupt: start over
    }
    return freshSave();
}

const money = (n: number): string => `${n < 0 ? "-" : ""}$${Math.abs(n).toFixed(2)}`;

interface Customer {
    x: number; y: number;
    tx: number; ty: number;
    state: "enter" | "queue" | "toCounter" | "waiting" | "toSeat" | "sitting" | "leaving";
    item: ItemDef;
    price: number;
    waited: number;
    patience: number;
    timer: number;
    seat: number;
    shirt: string;
    hair: string;
    mood: string | null;
    moodT: number;
    station: number;
}
interface Barista { busy: Customer | null; t: number; total: number }

const TEMPLATE = `
<div class="page-shell cafe">
    <h1>Café Tycoon</h1>
    <p id="hint">Set prices, buy equipment, hire staff — keep the queue moving and the stars shining.</p>
    <div class="cafe-bar">
        <span id="cashLabel" class="cash"></span>
        <span id="dayLabel"></span>
        <div class="speed">
            <button data-speed="0">⏸</button><button data-speed="1">1×</button><button data-speed="2">2×</button><button data-speed="4">4×</button>
        </div>
    </div>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card report-card">
                <div id="popupBody"></div>
                <button id="actionBtn" class="btn-danger">Open the Café</button>
            </div>
        </div>
    </div>
    <div class="tabs">
        <button data-tab="menu" class="active">Menu &amp; Prices</button>
        <button data-tab="equip">Equipment</button>
        <button data-tab="staff">Staff</button>
        <button data-tab="room">Café</button>
    </div>
    <div class="panel" id="panel"></div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render());
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => open });
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupBody = $<HTMLDivElement>(shadow, "#popupBody");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const panelEl = $<HTMLDivElement>(shadow, "#panel");
    const cashLabel = $<HTMLSpanElement>(shadow, "#cashLabel");
    const dayLabel = $<HTMLSpanElement>(shadow, "#dayLabel");

    let save = loadSave();
    let tab: "menu" | "equip" | "staff" | "room" = "menu";
    let speed = 1;
    let open = false; // a day is in progress
    let dayT = 0; // seconds into the day
    let weather: Weather = "sunny";
    let customers: Customer[] = [];
    let queue: Customer[] = [];
    let baristas: Barista[] = [];
    let seats: (Customer | null)[] = [];
    let spawnAcc = 0;
    let floaters: { text: string; x: number; y: number; t: number; color: string }[] = [];
    let today = { sales: 0, ingredients: 0, served: 0, lost: 0, tooPricey: 0, sat: 0, items: {} as Record<string, number> };
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    let lastPanelSig = "";

    function persist(): void {
        try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* storage unavailable */ }
    }

    const grade = (): string => [...GRADES].reverse().find((g) => save.totalEarned >= g.at)!.name;
    const menu = (): ItemDef[] => ITEMS.filter((i) => !i.needs || save.owned[i.needs]);
    const priceOf = (i: ItemDef): number => Math.round(i.fair * save.prices[i.id] * 20) / 20;
    const clockText = (): string => {
        const mins = OPEN_H * 60 + (dayT / DAY_SECONDS) * (CLOSE_H - OPEN_H) * 60;
        const h = Math.floor(mins / 60), m = Math.floor(mins % 60);
        return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    };
    const popularity = (): number => 0.55 + save.stars * 0.2 + save.decor * 0.12 + (save.marketing ? 0.45 : 0) + Math.min(0.8, save.day * 0.03);
    // Busy times: breakfast, lunch, afternoon.
    const hourCurve = (h: number): number => 0.35 + Math.exp(-((h - 8.7) ** 2) / 0.8) * 1.1 + Math.exp(-((h - 12.7) ** 2) / 0.9) * 1.2 + Math.exp(-((h - 15.8) ** 2) / 1.2) * 0.6;

    // --- Day flow ---------------------------------------------------------------

    function startDay(): void {
        const w: Weather[] = ["sunny", "sunny", "cloudy", "cloudy", "rainy", "heatwave"];
        weather = w[Math.floor(Math.random() * w.length)];
        customers = [];
        queue = [];
        baristas = Array.from({ length: Math.min(save.staff, save.stations) }, () => ({ busy: null, t: 0, total: 0 }));
        seats = Array.from({ length: save.tables * 2 }, () => null);
        dayT = 0;
        spawnAcc = 0;
        today = { sales: 0, ingredients: 0, served: 0, lost: 0, tooPricey: 0, sat: 0, items: {} };
        open = true;
        popupEl.classList.add("hidden");
        if (speed === 0) setSpeed(1);
        renderPanel(true);
    }

    function endDay(): void {
        open = false;
        const extraStaff = Math.max(0, Math.min(save.staff, save.stations) - 1);
        const wages = extraStaff * WAGE;
        const rent = RENT + save.tables * 5;
        const marketing = save.marketing ? MARKETING_COST : 0;
        const costs = wages + rent + marketing;
        save.cash -= costs;
        const profit = today.sales - today.ingredients - costs;
        // Rating drifts toward how happy today's customers were (walk-outs count against you).
        const visits = today.served + today.lost;
        const avgSat = visits ? today.sat / visits : 0.6;
        save.stars = Math.max(1, Math.min(5, save.stars * 0.6 + (1 + avgSat * 4 + save.decor * 0.1) * 0.4));
        save.best = Math.max(save.best, profit);
        const dayNo = save.day;
        save.day++;
        persist();
        const topItem = Object.entries(today.items).sort((a, b) => b[1] - a[1])[0];
        popupBody.innerHTML = `
            <h2>Day ${dayNo} report</h2>
            <p class="grade">${grade()} · ${"★".repeat(Math.round(save.stars))}${"☆".repeat(5 - Math.round(save.stars))}</p>
            <table class="books">
                <tr><td>Customers served</td><td>${today.served}</td></tr>
                <tr><td>Walked out</td><td>${today.lost}${today.tooPricey ? ` (${today.tooPricey} said too pricey)` : ""}</td></tr>
                ${topItem ? `<tr><td>Best seller</td><td>${ITEMS.find((i) => i.id === topItem[0])!.icon} ${ITEMS.find((i) => i.id === topItem[0])!.name} ×${topItem[1]}</td></tr>` : ""}
                <tr><td>Sales</td><td class="pos">${money(today.sales)}</td></tr>
                <tr><td>Ingredients</td><td class="neg">−${money(today.ingredients)}</td></tr>
                <tr><td>Rent</td><td class="neg">−${money(rent)}</td></tr>
                ${wages ? `<tr><td>Wages</td><td class="neg">−${money(wages)}</td></tr>` : ""}
                ${marketing ? `<tr><td>Marketing</td><td class="neg">−${money(marketing)}</td></tr>` : ""}
                <tr class="total"><td>Profit</td><td class="${profit >= 0 ? "pos" : "neg"}">${money(profit)}</td></tr>
            </table>
            <p class="hint-line">${tipFor(avgSat)}</p>`;
        actionBtn.textContent = `Open Day ${save.day}`;
        popupEl.classList.remove("hidden");
        if (profit >= 0) playSuccess();
        else playFail();
        renderPanel(true);
    }

    function tipFor(avgSat: number): string {
        if (today.tooPricey > today.served * 0.3) return "Lots of people found you too pricey — try lowering a price or two.";
        if (today.lost - today.tooPricey > 5) return "People gave up waiting. Another barista or station (Staff tab) would help.";
        if (seats.every((s) => s !== null)) return "Your tables were full — more tables keep people happy.";
        if (avgSat > 0.75 && today.tooPricey === 0) return "Customers love you. You could probably charge a little more.";
        return "Tip: equipment unlocks new menu items, and weather changes what sells.";
    }

    // --- Simulation -------------------------------------------------------------

    const SHIRTS = ["#ef4444", "#3b82f6", "#22c55e", "#eab308", "#a855f7", "#f97316", "#14b8a6", "#ec4899"];
    const HAIR = ["#1f2937", "#78350f", "#fbbf24", "#9ca3af", "#7c2d12"];

    function spawnCustomer(): void {
        const items = menu();
        const pref = WEATHER[weather].pref;
        const weights = items.map((i) => i.appeal * pref[i.kind]);
        let r = Math.random() * weights.reduce((a, b) => a + b, 0);
        let item = items[0];
        for (let k = 0; k < items.length; k++) { r -= weights[k]; if (r <= 0) { item = items[k]; break; } }
        const price = priceOf(item);
        const c: Customer = {
            x: DOOR.x + (Math.random() - 0.5) * 30, y: DOOR.y, tx: DOOR.x, ty: DOOR.y - 40, state: "enter", item, price, waited: 0,
            patience: 22 + Math.random() * 18, timer: 0, seat: -1, shirt: SHIRTS[Math.floor(Math.random() * SHIRTS.length)],
            hair: HAIR[Math.floor(Math.random() * HAIR.length)], mood: item.icon, moodT: 2.5, station: -1,
        };
        // Would they pay this much?
        const willing = item.fair * (0.95 + Math.random() * 0.6) * (1 + save.decor * 0.05) * (0.85 + save.stars * 0.06);
        if (price > willing) {
            c.state = "leaving";
            c.tx = DOOR.x + (Math.random() < 0.5 ? -60 : 60);
            c.ty = DOOR.y + 30;
            c.mood = "😤";
            c.moodT = 3;
            today.lost++;
            today.tooPricey++;
            floaters.push({ text: "Too pricey!", x: c.x, y: c.y - 70, t: 0, color: "#f87171" });
        } else if (queue.length >= MAX_QUEUE) {
            c.state = "leaving";
            c.ty = DOOR.y + 30;
            c.mood = "😩";
            c.moodT = 3;
            today.lost++;
        } else {
            queue.push(c);
            c.state = "queue";
        }
        customers.push(c);
    }

    function stationPos(i: number): { x: number; y: number } {
        const n = baristas.length;
        return { x: 400 + (i - (n - 1) / 2) * 120, y: 118 };
    }

    function moveToward(c: Customer, dt: number): boolean {
        const dx = c.tx - c.x, dy = c.ty - c.y;
        const d = Math.hypot(dx, dy);
        const step = WALK * dt;
        if (d <= step) { c.x = c.tx; c.y = c.ty; return true; }
        c.x += (dx / d) * step;
        c.y += (dy / d) * step;
        return false;
    }

    function step(dt: number): void {
        for (const f of floaters) { f.t += dt; f.y -= 18 * dt; }
        floaters = floaters.filter((f) => f.t < 1.6);
        if (!open) return;
        dayT += dt;
        const hour = OPEN_H + (dayT / DAY_SECONDS) * (CLOSE_H - OPEN_H);
        // New customers (doors close a little before closing time)
        if (dayT < DAY_SECONDS * 0.96) {
            spawnAcc += dt * 0.32 * popularity() * WEATHER[weather].traffic * hourCurve(hour);
            while (spawnAcc >= 1) { spawnAcc -= 1; spawnCustomer(); }
        }
        // Queue positions
        queue.forEach((c, i) => { c.tx = 400; c.ty = QUEUE_TOP + i * QUEUE_GAP; });
        // Free baristas call the next customer
        baristas.forEach((b, i) => {
            if (!b.busy && queue.length && queue[0].state === "queue" && Math.hypot(queue[0].x - queue[0].tx, queue[0].y - queue[0].ty) < 4) {
                const c = queue.shift()!;
                c.state = "toCounter";
                c.station = i;
                const p = stationPos(i);
                c.tx = p.x;
                c.ty = p.y + 32;
                b.busy = c;
                const coffeeBonus = c.item.kind === "hot" ? 1 + save.machine * 0.25 : 1;
                b.t = c.item.prep / ((1 + save.training * 0.15) * coffeeBonus);
                b.total = b.t;
            }
        });
        for (const c of customers) {
            if (c.moodT > 0) c.moodT -= dt;
            const arrived = moveToward(c, dt);
            if (c.state === "queue") {
                c.waited += dt;
                if (c.waited > c.patience) {
                    queue.splice(queue.indexOf(c), 1);
                    c.state = "leaving";
                    c.tx = DOOR.x + 50;
                    c.ty = DOOR.y + 30;
                    c.mood = "😠";
                    c.moodT = 3;
                    today.lost++;
                }
            } else if (c.state === "toCounter" && arrived) {
                c.state = "waiting";
            } else if (c.state === "sitting") {
                c.timer -= dt;
                if (c.timer <= 0) {
                    seats[c.seat] = null;
                    c.state = "leaving";
                    c.tx = DOOR.x + (Math.random() - 0.5) * 40;
                    c.ty = DOOR.y + 30;
                }
            } else if (c.state === "toSeat" && arrived) {
                c.state = "sitting";
                c.timer = 10 + Math.random() * 14;
            }
        }
        // Orders being made
        baristas.forEach((b) => {
            const c = b.busy;
            if (!c || c.state !== "waiting") return;
            b.t -= dt;
            c.waited += dt;
            if (b.t > 0) return;
            b.busy = null;
            serve(c);
        });
        customers = customers.filter((c) => !(c.state === "leaving" && c.y >= DOOR.y + 25));
        if (dayT >= DAY_SECONDS && customers.every((c) => c.state === "leaving" || c.state === "sitting")) {
            // Closing: everyone still inside finishes up and goes.
            for (const c of customers) if (c.state === "sitting") { seats[c.seat] = null; c.state = "leaving"; c.tx = DOOR.x; c.ty = DOOR.y + 30; }
            endDay();
        }
    }

    function serve(c: Customer): void {
        save.cash += c.price;
        save.totalEarned += c.price;
        today.sales += c.price;
        save.cash -= c.item.cost;
        today.ingredients += c.item.cost;
        today.served++;
        today.items[c.item.id] = (today.items[c.item.id] ?? 0) + 1;
        // Happiness: value for money and how long they waited.
        const value = Math.max(0, Math.min(1, 1.35 - (c.price / c.item.fair) * 0.6));
        const speedScore = Math.max(0, 1 - c.waited / 45);
        const sat = value * 0.5 + speedScore * 0.5;
        today.sat += sat;
        c.mood = sat > 0.7 ? "😊" : sat > 0.4 ? "🙂" : "😐";
        c.moodT = 2.5;
        floaters.push({ text: `+${money(c.price)}`, x: c.x, y: c.y - 30, t: 0, color: "#4ade80" });
        playPop();
        const free = seats.findIndex((s) => s === null);
        if (free >= 0 && Math.random() < 0.65) {
            seats[free] = c;
            c.seat = free;
            c.state = "toSeat";
            const t = TABLE_SPOTS[Math.floor(free / 2)];
            c.tx = t.x + (free % 2 === 0 ? -30 : 30);
            c.ty = t.y;
        } else {
            c.state = "leaving";
            c.tx = DOOR.x + (Math.random() - 0.5) * 50;
            c.ty = DOOR.y + 30;
        }
    }

    // --- Rendering ----------------------------------------------------------------

    function drawRoom(): void {
        // Floor: long oak boards with staggered joints, lit by the windows
        ctx.fillStyle = texture(ctx, "wood", { tint: "#ffd8b0", scale: 0.55 });
        ctx.fillRect(0, 60, CANVAS_W, CANVAS_H - 60);
        for (let y = 60, row = 0; y < CANVAS_H; y += 22, row++) {
            ctx.fillStyle = "rgba(50, 25, 10, 0.45)";
            ctx.fillRect(0, y, CANVAS_W, 1.2);
            ctx.fillStyle = "rgba(255, 230, 190, 0.12)";
            ctx.fillRect(0, y + 1.2, CANVAS_W, 1);
            const off = (row * 97) % 160;
            ctx.fillStyle = "rgba(50, 25, 10, 0.4)";
            for (let x = -off; x < CANVAS_W; x += 160) ctx.fillRect(x, y, 1.2, 22);
            ctx.fillStyle = `rgba(${row % 3 === 0 ? "255,220,180,0.05" : row % 3 === 1 ? "0,0,0,0.05" : "120,60,20,0.05"})`;
            ctx.fillRect(0, y, CANVAS_W, 22);
        }
        // Daylight pools from the two windows
        for (const wx of [100, 700]) {
            const pool = ctx.createRadialGradient(wx, 90, 10, wx, 140, 200);
            pool.addColorStop(0, "rgba(255, 240, 200, 0.18)"); pool.addColorStop(1, "rgba(255, 240, 200, 0)");
            ctx.fillStyle = pool; ctx.fillRect(wx - 200, 60, 400, 300);
        }
        const decorTint = ["rgba(0,0,0,0)", "rgba(250, 204, 21, 0.04)", "rgba(250, 204, 21, 0.07)", "rgba(236, 72, 153, 0.07)", "rgba(168, 85, 247, 0.08)", "rgba(168, 85, 247, 0.1)"][Math.min(5, save.decor)];
        ctx.fillStyle = decorTint;
        ctx.fillRect(0, 60, CANVAS_W, CANVAS_H);
        // Back wall: exposed brick over a wooden wainscot
        ctx.fillStyle = "#8a4a32";
        ctx.fillRect(0, 0, CANVAS_W, 60);
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = texture(ctx, "concrete", { tint: "#e8a080", scale: 0.4 });
        ctx.fillRect(0, 0, CANVAS_W, 60);
        ctx.globalAlpha = 1;
        for (let y = 0, r = 0; y < 50; y += 8, r++) {
            ctx.fillStyle = "rgba(230, 210, 190, 0.35)";
            ctx.fillRect(0, y, CANVAS_W, 1.2);
            for (let x = r % 2 ? 0 : 12; x < CANVAS_W; x += 24) ctx.fillRect(x, y, 1.2, 8);
        }
        for (let k = 0; k < 40; k++) { // the odd darker brick
            const bx = (k * 211) % CANVAS_W, by = ((k * 7) % 6) * 8;
            ctx.fillStyle = "rgba(60, 20, 10, 0.18)"; ctx.fillRect(bx - (bx % 24) + (((by / 8) % 2) ? 0 : 12) + 1.2, by + 1.2, 22.8, 6.8);
        }
        ctx.fillStyle = texture(ctx, "wood", { tint: "#8a5a3a", scale: 0.4 });
        ctx.fillRect(0, 50, CANVAS_W, 10);
        ctx.fillStyle = "rgba(255, 220, 180, 0.25)"; ctx.fillRect(0, 50, CANVAS_W, 1.5);
        ctx.fillStyle = "rgba(0, 0, 0, 0.35)"; ctx.fillRect(0, 59, CANVAS_W, 1);
        // The wall casts a soft shadow onto the floor
        const ws = ctx.createLinearGradient(0, 60, 0, 78);
        ws.addColorStop(0, "rgba(30, 15, 5, 0.4)"); ws.addColorStop(1, "rgba(30, 15, 5, 0)");
        ctx.fillStyle = ws; ctx.fillRect(0, 60, CANVAS_W, 18);
        const hour = OPEN_H + (dayT / DAY_SECONDS) * (CLOSE_H - OPEN_H);
        const dusk = Math.max(0, Math.min(1, (hour - 17) / 3));
        const skyTop = weather === "rainy" ? "#64748b" : weather === "heatwave" ? "#fb923c" : "#7dd3fc";
        for (const wx of [40, 640]) {
            const g = ctx.createLinearGradient(0, 8, 0, 52);
            g.addColorStop(0, skyTop);
            g.addColorStop(1, dusk > 0 ? `rgba(124, 58, 237, ${0.4 + dusk * 0.6})` : "#e0f2fe");
            ctx.fillStyle = g;
            ctx.fillRect(wx, 8, 120, 44);
            // Street outside: a hint of buildings across the road
            ctx.fillStyle = "rgba(80, 90, 110, 0.35)";
            for (let k = 0; k < 4; k++) ctx.fillRect(wx + 4 + k * 30, 30 - (k % 2) * 8, 24, 22 + (k % 2) * 8);
            // Glass reflection streaks
            ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
            ctx.beginPath(); ctx.moveTo(wx + 10, 52); ctx.lineTo(wx + 34, 8); ctx.lineTo(wx + 46, 8); ctx.lineTo(wx + 22, 52); ctx.fill();
            ctx.beginPath(); ctx.moveTo(wx + 72, 52); ctx.lineTo(wx + 96, 8); ctx.lineTo(wx + 101, 8); ctx.lineTo(wx + 77, 52); ctx.fill();
            if (weather === "rainy") {
                ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
                ctx.lineWidth = 1;
                for (let k = 0; k < 10; k++) {
                    const rx = wx + ((k * 13 + performance.now() / 20) % 120), ry = 10 + ((k * 7 + performance.now() / 8) % 40);
                    ctx.beginPath();
                    ctx.moveTo(rx, ry);
                    ctx.lineTo(rx - 2, ry + 6);
                    ctx.stroke();
                }
            }
            // Painted wooden frame with a sill
            ctx.strokeStyle = "#f4ede2";
            ctx.lineWidth = 4;
            ctx.strokeRect(wx, 8, 120, 44);
            ctx.beginPath();
            ctx.moveTo(wx + 60, 8);
            ctx.lineTo(wx + 60, 52);
            ctx.stroke();
            ctx.strokeStyle = "rgba(0,0,0,0.25)"; ctx.lineWidth = 1;
            ctx.strokeRect(wx + 2.5, 10.5, 115, 39);
            ctx.fillStyle = "#e8dccb"; ctx.fillRect(wx - 6, 52, 132, 4);
            ctx.fillStyle = "rgba(0,0,0,0.3)"; ctx.fillRect(wx - 6, 56, 132, 2);
        }
        // Café sign: a dark painted board with warm lettering
        ctx.fillStyle = "rgba(0,0,0,0.3)";
        ctx.beginPath(); ctx.roundRect(316, 6, 172, 46, 6); ctx.fill();
        ctx.fillStyle = texture(ctx, "wood", { tint: "#5a3a28", scale: 0.4 });
        ctx.beginPath(); ctx.roundRect(314, 4, 172, 44, 6); ctx.fill();
        ctx.strokeStyle = "#c8a060"; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = "#fde68a";
        ctx.font = canvasFont(16, 800);
        ctx.textAlign = "center";
        ctx.fillText(`☕ ${grade()}`, 400, 25);
        ctx.font = canvasFont(11, 600);
        ctx.fillStyle = "rgba(253, 230, 138, 0.75)";
        ctx.fillText(`${WEATHER[weather].icon} ${WEATHER[weather].label}`, 400, 41);
        ctx.textAlign = "left";
        // Counter: panelled wooden front with a marble top
        const n = Math.max(1, baristas.length || Math.min(save.staff, save.stations));
        const cx0 = 400 - n * 60 - 30, cx1 = 400 + n * 60 + 30;
        ctx.fillStyle = texture(ctx, "wood", { tint: "#7a4a30", scale: 0.5 });
        ctx.fillRect(cx0, 64, cx1 - cx0, 66);
        ctx.fillStyle = "rgba(0, 0, 0, 0.2)"; ctx.fillRect(cx0, 64, cx1 - cx0, 66); // back bar sits in shade
        // Back shelf with equipment
        ctx.fillStyle = "#c8b8a8"; ctx.fillRect(cx0 + 6, 92, cx1 - cx0 - 12, 3);
        ctx.fillStyle = "rgba(0,0,0,0.35)"; ctx.fillRect(cx0 + 6, 95, cx1 - cx0 - 12, 2);
        const owned = EQUIPMENT.filter((e) => save.owned[e.id]);
        const kit = ["☕", ...owned.map((e) => ({ oven: "🔥", display: "🍰", juicer: "🍹", kitchen: "🍳" } as Record<EquipId, string>)[e.id])];
        ctx.font = canvasFont(18, 400);
        ctx.textAlign = "center";
        kit.forEach((k, i) => ctx.fillText(k, cx0 + 24 + i * 30, 88));
        ctx.textAlign = "left";
        ctx.fillStyle = "rgba(0,0,0,0.3)";
        ctx.fillRect(cx0 - 6, 140, cx1 - cx0 + 12, 6); // counter shadow on the floor
        ctx.fillStyle = texture(ctx, "concrete", { tint: "#f4f0ea", scale: 0.6 });
        ctx.beginPath();
        ctx.roundRect(cx0 - 6, 122, cx1 - cx0 + 12, 18, 6);
        ctx.fill();
        const top = ctx.createLinearGradient(0, 122, 0, 140);
        top.addColorStop(0, "rgba(255,255,255,0.55)");
        top.addColorStop(0.4, "rgba(255,255,255,0)");
        top.addColorStop(1, "rgba(60, 50, 40, 0.35)");
        ctx.fillStyle = top;
        ctx.fill();
        ctx.strokeStyle = "rgba(90, 80, 70, 0.5)"; ctx.lineWidth = 1; ctx.stroke();
        // Marble veining
        ctx.strokeStyle = "rgba(130, 120, 110, 0.35)"; ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (let vx = cx0 + 10; vx < cx1; vx += 47) { ctx.moveTo(vx, 124); ctx.quadraticCurveTo(vx + 12, 131, vx + 26, 137); }
        ctx.stroke();
        // Pendant lamps over the counter with warm pools of light
        for (let i = 0; i < n + 1; i++) {
            const lx = cx0 + 30 + i * ((cx1 - cx0 - 60) / Math.max(1, n));
            const glow = ctx.createRadialGradient(lx, 128, 4, lx, 128, 70);
            glow.addColorStop(0, "rgba(255, 210, 140, 0.28)"); glow.addColorStop(1, "rgba(255, 210, 140, 0)");
            ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(lx, 128, 70, 0, Math.PI * 2); ctx.fill();
        }
        // Tables: round solid-wood tops with chairs, each with a shadow
        for (let t = 0; t < save.tables; t++) {
            const s = TABLE_SPOTS[t];
            const sh = ctx.createRadialGradient(s.x + 6, s.y + 8, 4, s.x + 6, s.y + 8, 32);
            sh.addColorStop(0, "rgba(30, 15, 5, 0.35)"); sh.addColorStop(1, "rgba(30, 15, 5, 0)");
            ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(s.x + 6, s.y + 8, 32, 0, Math.PI * 2); ctx.fill();
            for (const side of [-1, 1]) {
                ctx.fillStyle = "rgba(30, 15, 5, 0.3)";
                ctx.beginPath(); ctx.roundRect(s.x + side * 30 - 7, s.y - 6, 18, 18, 5); ctx.fill();
                const cg = ctx.createLinearGradient(0, s.y - 9, 0, s.y + 9);
                cg.addColorStop(0, "#a8442a"); cg.addColorStop(1, "#5a1e10");
                ctx.fillStyle = cg;
                ctx.beginPath();
                ctx.roundRect(s.x + side * 30 - 9, s.y - 9, 18, 18, 5);
                ctx.fill();
                ctx.fillStyle = "rgba(255, 200, 170, 0.25)";
                ctx.beginPath(); ctx.roundRect(s.x + side * 30 - 7, s.y - 7, 14, 5, 3); ctx.fill();
            }
            ctx.fillStyle = texture(ctx, "wood", { tint: "#fff4e4", scale: 0.4 });
            ctx.beginPath();
            ctx.arc(s.x, s.y, 22, 0, Math.PI * 2);
            ctx.fill();
            const g = ctx.createRadialGradient(s.x - 8, s.y - 8, 2, s.x, s.y, 24);
            g.addColorStop(0, "rgba(255, 250, 230, 0.45)");
            g.addColorStop(0.6, "rgba(255, 250, 230, 0)");
            g.addColorStop(1, "rgba(60, 30, 10, 0.35)");
            ctx.fillStyle = g;
            ctx.fill();
            ctx.strokeStyle = "#4a2814";
            ctx.lineWidth = 2;
            ctx.stroke();
            if (save.decor >= 2) {
                ctx.font = canvasFont(12, 400);
                ctx.textAlign = "center";
                ctx.fillText(save.decor >= 4 ? "🌷" : "🕯️", s.x, s.y + 4);
                ctx.textAlign = "left";
            }
        }
        // Plants when decorated
        if (save.decor >= 1) {
            ctx.font = canvasFont(26, 400);
            ctx.fillText("🌿", 8, 430);
            ctx.fillText("🌿", 762, 430);
        }
        if (save.decor >= 3) {
            ctx.font = canvasFont(22, 400);
            ctx.fillText("🖼️", 260, 40);
            ctx.fillText("🖼️", 520, 40);
        }
        // Coir door mat
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        ctx.beginPath(); ctx.roundRect(352, 434, 100, 18, 4); ctx.fill();
        ctx.fillStyle = texture(ctx, "sand", { tint: "#b07848", scale: 0.4 });
        ctx.beginPath();
        ctx.roundRect(350, 432, 100, 18, 4);
        ctx.fill();
        ctx.strokeStyle = "#5a3018"; ctx.lineWidth = 2; ctx.stroke();
    }

    function drawPerson(x: number, y: number, shirt: string, hair: string, apron = false): void {
        const sh = ctx.createRadialGradient(x + 3, y + 10, 1, x + 3, y + 10, 13);
        sh.addColorStop(0, "rgba(20, 10, 5, 0.35)"); sh.addColorStop(1, "rgba(20, 10, 5, 0)");
        ctx.fillStyle = sh;
        ctx.beginPath();
        ctx.ellipse(x + 3, y + 10, 13, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        // Shoulders, lit from the upper left
        const body = ctx.createRadialGradient(x - 4, y - 2, 1, x, y + 2, 13);
        body.addColorStop(0, shadeColor(shirt, 30)); body.addColorStop(0.6, shirt); body.addColorStop(1, shadeColor(shirt, -40));
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.ellipse(x, y + 2, 12, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        if (apron) {
            ctx.fillStyle = "#f1ede6";
            ctx.fillRect(x - 5, y - 2, 10, 10);
            ctx.fillStyle = "rgba(0,0,0,0.12)"; ctx.fillRect(x + 2, y - 2, 3, 10);
            ctx.strokeStyle = "#f1ede6"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x - 5, y - 2); ctx.lineTo(x - 3, y - 9); ctx.moveTo(x + 5, y - 2); ctx.lineTo(x + 3, y - 9); ctx.stroke();
        }
        const skin = ctx.createRadialGradient(x - 2.5, y - 9.5, 0.5, x, y - 7, 7.5);
        skin.addColorStop(0, "#ffe4c8"); skin.addColorStop(0.7, "#f0c49c"); skin.addColorStop(1, "#c08a64");
        ctx.fillStyle = skin;
        ctx.beginPath();
        ctx.arc(x, y - 7, 7, 0, Math.PI * 2);
        ctx.fill();
        const hg = ctx.createLinearGradient(x - 7, y - 16, x + 7, y - 8);
        hg.addColorStop(0, shadeColor(hair, 35)); hg.addColorStop(1, shadeColor(hair, -25));
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.arc(x, y - 9, 7, Math.PI, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.25)";
        ctx.beginPath(); ctx.ellipse(x - 2.5, y - 13, 2.5, 1.2, -0.4, 0, Math.PI * 2); ctx.fill();
    }

    function render(): void {
        drawRoom();
        // Baristas behind the counter, with an order progress ring
        baristas.forEach((b, i) => {
            const p = stationPos(i);
            drawPerson(p.x, p.y - 30, "#065f46", "#1f2937", true);
            if (b.busy && b.busy.state === "waiting") {
                const f = 1 - Math.max(0, b.t) / Math.max(0.01, b.total);
                ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
                ctx.lineWidth = 4;
                ctx.beginPath();
                ctx.arc(p.x + 22, p.y - 44, 9, 0, Math.PI * 2);
                ctx.stroke();
                ctx.strokeStyle = "#4ade80";
                ctx.beginPath();
                ctx.arc(p.x + 22, p.y - 44, 9, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2);
                ctx.stroke();
                ctx.font = canvasFont(12, 400);
                ctx.textAlign = "center";
                ctx.fillText(b.busy.item.icon, p.x + 22, p.y - 40);
                ctx.textAlign = "left";
            }
        });
        // Customers (back to front)
        for (const c of [...customers].sort((a, b) => a.y - b.y)) {
            drawPerson(c.x, c.y, c.shirt, c.hair);
            if (c.state === "sitting") {
                ctx.font = canvasFont(11, 400);
                ctx.textAlign = "center";
                ctx.fillText(c.item.icon, c.x + (c.seat % 2 === 0 ? 16 : -16), c.y - 4);
                ctx.textAlign = "left";
            }
            if (c.mood && c.moodT > 0) {
                ctx.globalAlpha = Math.min(1, c.moodT);
                ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
                ctx.beginPath();
                ctx.roundRect(c.x - 13, c.y - 42, 26, 22, 8);
                ctx.fill();
                ctx.font = canvasFont(14, 400);
                ctx.textAlign = "center";
                ctx.fillText(c.mood, c.x, c.y - 26);
                ctx.textAlign = "left";
                ctx.globalAlpha = 1;
            }
            // Impatience: queueing customers turn red-ish as they near their limit
            if (c.state === "queue" && c.waited > c.patience * 0.6) {
                ctx.fillStyle = `rgba(239, 68, 68, ${Math.min(0.8, (c.waited / c.patience - 0.6) * 2)})`;
                ctx.beginPath();
                ctx.arc(c.x + 11, c.y - 14, 4, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        for (const f of floaters) {
            ctx.globalAlpha = Math.max(0, 1 - f.t / 1.6);
            ctx.font = canvasFont(13, 800);
            ctx.textAlign = "center";
            ctx.lineWidth = 3;
            ctx.strokeStyle = "rgba(10, 8, 23, 0.7)";
            ctx.strokeText(f.text, f.x, f.y);
            ctx.fillStyle = f.color;
            ctx.fillText(f.text, f.x, f.y);
            ctx.textAlign = "left";
            ctx.globalAlpha = 1;
        }
        vignette(ctx, CANVAS_W, CANVAS_H, 0.25);
        // HUD: clock and day progress
        ctx.fillStyle = "rgba(10, 8, 23, 0.6)";
        ctx.beginPath();
        ctx.roundRect(CANVAS_W - 150, 66, 140, 46, 10);
        ctx.fill();
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(18, 800);
        ctx.fillText(open ? clockText() : "Closed", CANVAS_W - 138, 89);
        ctx.font = canvasFont(11, 600);
        ctx.fillStyle = "#fde68a";
        ctx.fillText(`${"★".repeat(Math.round(save.stars))}${"☆".repeat(5 - Math.round(save.stars))}  queue ${queue.length}`, CANVAS_W - 138, 104);
        if (open) {
            ctx.fillStyle = "rgba(255, 255, 255, 0.15)";
            ctx.fillRect(CANVAS_W - 138, 70, 116, 3);
            ctx.fillStyle = "#facc15";
            ctx.fillRect(CANVAS_W - 138, 70, 116 * Math.min(1, dayT / DAY_SECONDS), 3);
        }
    }

    // --- Management panel ---------------------------------------------------------

    function updateBar(): void {
        cashLabel.textContent = money(save.cash);
        cashLabel.classList.toggle("broke", save.cash < 0);
        dayLabel.textContent = `Day ${save.day} · ${grade()} · ${"★".repeat(Math.round(save.stars))}`;
    }

    function cost(base: number, growth: number, level: number): number {
        return Math.round(base * Math.pow(growth, level));
    }

    function buyBtn(action: string, label: string, price: number | null, disabled = false): string {
        const can = price === null || save.cash >= price;
        return `<button class="buy" data-act="${action}" ${disabled || !can ? "disabled" : ""}>${label}${price !== null ? ` · ${money(price)}` : ""}</button>`;
    }

    function renderPanel(force = false): void {
        const sig = `${tab}|${Math.floor(save.cash)}|${JSON.stringify(save.prices)}|${open}`;
        if (!force && sig === lastPanelSig) return;
        lastPanelSig = sig;
        updateBar();
        let html = "";
        if (tab === "menu") {
            html = menu().map((i) => {
                const p = priceOf(i);
                const margin = p - i.cost;
                const feel = save.prices[i.id] <= 0.9 ? "Bargain" : save.prices[i.id] <= 1.1 ? "Fair" : save.prices[i.id] <= 1.35 ? "Pricey" : "Very pricey";
                return `<div class="row"><span class="ic">${i.icon}</span><span class="nm">${i.name}<small>costs ${money(i.cost)} to make</small></span>
                    <input type="range" min="0.6" max="2" step="0.05" value="${save.prices[i.id]}" data-price="${i.id}">
                    <span class="pr">${money(p)}<small>${feel} · ${money(margin)} profit</small></span></div>`;
            }).join("") + `<p class="note">Fair price is where most people happily buy. Higher prices mean more profit per sale but more walk-outs and lower ratings.</p>`;
        } else if (tab === "equip") {
            html = EQUIPMENT.map((e) => {
                const item = ITEMS.find((i) => i.needs === e.id)!;
                return `<div class="row"><span class="ic">${item.icon}</span><span class="nm">${e.name}<small>${e.desc}</small></span>${save.owned[e.id] ? `<span class="owned">Owned ✓</span>` : buyBtn(`equip:${e.id}`, "Buy", e.price)}</div>`;
            }).join("") + `<div class="row"><span class="ic">⚙️</span><span class="nm">Espresso Machine ${save.machine ? `Lv ${save.machine}` : ""}<small>Hot drinks made ${save.machine * 25}% faster → ${(save.machine + 1) * 25}%</small></span>${save.machine >= 5 ? `<span class="owned">Max</span>` : buyBtn("machine", "Upgrade", cost(90, 1.9, save.machine))}</div>`;
        } else if (tab === "staff") {
            const working = Math.min(save.staff, save.stations);
            html = `<div class="row"><span class="ic">👥</span><span class="nm">Baristas: ${save.staff}<small>You plus ${save.staff - 1} hired · ${money(WAGE)}/day each</small></span>
                    ${buyBtn("hire", "Hire", null, save.staff >= save.stations)}${buyBtn("fire", "Let go", null, save.staff <= 1)}</div>
                <div class="row"><span class="ic">🧾</span><span class="nm">Counter stations: ${save.stations}<small>Each barista needs a station (${working} working)</small></span>${save.stations >= 4 ? `<span class="owned">Max</span>` : buyBtn("station", "Add station", cost(180, 2, save.stations - 1))}</div>
                <div class="row"><span class="ic">🎓</span><span class="nm">Training ${save.training ? `Lv ${save.training}` : ""}<small>Everything made ${save.training * 15}% faster → ${(save.training + 1) * 15}%</small></span>${save.training >= 6 ? `<span class="owned">Max</span>` : buyBtn("training", "Train", cost(70, 1.75, save.training))}</div>
                ${save.staff >= save.stations && save.stations < 4 ? `<p class="note">Add a counter station to hire more baristas.</p>` : ""}`;
        } else {
            html = `<div class="row"><span class="ic">🪑</span><span class="nm">Tables: ${save.tables}<small>Seats for ${save.tables * 2} · rent +$5/day each</small></span>${save.tables >= TABLE_SPOTS.length ? `<span class="owned">Full</span>` : buyBtn("table", "Add table", cost(55, 1.35, save.tables - 2))}</div>
                <div class="row"><span class="ic">🎨</span><span class="nm">Decor ${save.decor ? `Lv ${save.decor}` : ""}<small>Prettier café: better ratings, people pay a bit more</small></span>${save.decor >= 5 ? `<span class="owned">Max</span>` : buyBtn("decor", "Redecorate", cost(110, 1.85, save.decor))}</div>
                <div class="row"><span class="ic">📣</span><span class="nm">Marketing<small>${money(MARKETING_COST)}/day for a lot more customers</small></span><button class="buy" data-act="marketing">${save.marketing ? "On — turn off" : "Off — turn on"}</button></div>
                <p class="note">Best day: ${money(save.best)} profit · Lifetime sales: ${money(save.totalEarned)}</p>
                <button class="reset-cafe" data-act="restart">Sell up and start a new café</button>`;
        }
        panelEl.innerHTML = html;
    }

    panelEl.addEventListener("input", (e) => {
        const el = e.target as HTMLInputElement;
        if (!el.dataset.price) return;
        save.prices[el.dataset.price as ItemId] = Number(el.value);
        persist();
        const row = el.closest(".row");
        const item = ITEMS.find((i) => i.id === el.dataset.price)!;
        const p = priceOf(item);
        const pr = row?.querySelector(".pr");
        const m = save.prices[item.id];
        if (pr) pr.innerHTML = `${money(p)}<small>${m <= 0.9 ? "Bargain" : m <= 1.1 ? "Fair" : m <= 1.35 ? "Pricey" : "Very pricey"} · ${money(p - item.cost)} profit</small>`;
        lastPanelSig = `${tab}|${Math.floor(save.cash)}|${JSON.stringify(save.prices)}|${open}`;
    });

    panelEl.addEventListener("click", (e) => {
        const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-act]");
        if (!btn || btn.disabled) return;
        const act = btn.dataset.act!;
        const spend = (n: number): boolean => {
            if (save.cash < n) return false;
            save.cash -= n;
            playSuccess();
            return true;
        };
        if (act.startsWith("equip:")) {
            const eq = EQUIPMENT.find((x) => x.id === act.slice(6))!;
            if (spend(eq.price)) save.owned[eq.id] = true;
        } else if (act === "machine") { if (spend(cost(90, 1.9, save.machine))) save.machine++; }
        else if (act === "hire") { if (save.staff < save.stations) { save.staff++; playPop(); } }
        else if (act === "fire") { if (save.staff > 1) save.staff--; }
        else if (act === "station") { if (spend(cost(180, 2, save.stations - 1))) save.stations++; }
        else if (act === "training") { if (spend(cost(70, 1.75, save.training))) save.training++; }
        else if (act === "table") {
            if (spend(cost(55, 1.35, save.tables - 2))) {
                save.tables++;
                if (open) seats.push(null, null);
            }
        } else if (act === "decor") { if (spend(cost(110, 1.85, save.decor))) save.decor++; }
        else if (act === "marketing") save.marketing = !save.marketing;
        else if (act === "restart") {
            if (!window.confirm("Sell up and start a brand new café? All money and upgrades are lost.")) return;
            save = freshSave();
            open = false;
            customers = [];
            queue = [];
            showStart();
        }
        // New stations/staff join right away during a day.
        if (open && (act === "hire" || act === "station")) {
            while (baristas.length < Math.min(save.staff, save.stations)) baristas.push({ busy: null, t: 0, total: 0 });
        }
        persist();
        renderPanel(true);
    });

    shadow.querySelectorAll<HTMLButtonElement>(".tabs button").forEach((b) => b.addEventListener("click", () => {
        tab = b.dataset.tab as typeof tab;
        shadow.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("active", x === b));
        renderPanel(true);
    }));

    function setSpeed(s: number): void {
        speed = s;
        shadow.querySelectorAll<HTMLButtonElement>(".speed button").forEach((b) => b.classList.toggle("active", Number(b.dataset.speed) === s));
    }
    shadow.querySelectorAll<HTMLButtonElement>(".speed button").forEach((b) => b.addEventListener("click", () => setSpeed(Number(b.dataset.speed))));

    function showStart(): void {
        popupBody.innerHTML = save.day === 1 && save.totalEarned === 0
            ? `<h2>Your very own café</h2><p>You've got $100, a coffee machine and a counter. Set your prices, open the doors, and grow it into the most famous coffeehouse in town.</p>`
            : `<h2>Welcome back</h2><p class="grade">${grade()} · ${"★".repeat(Math.round(save.stars))}</p><p>${money(save.cash)} in the bank. Ready for day ${save.day}?</p>`;
        actionBtn.textContent = save.day === 1 && save.totalEarned === 0 ? "Open the Café" : `Open Day ${save.day}`;
        popupEl.classList.remove("hidden");
        renderPanel(true);
    }

    actionBtn.addEventListener("click", startDay);

    function frame(time: number): void {
        rafId = requestAnimationFrame(frame);
        if (pause.paused) { lastTime = 0; return; }
        if (lastTime === 0) lastTime = time;
        accumulator += Math.min(time - lastTime, 100);
        lastTime = time;
        while (accumulator >= STEP_MS) {
            for (let k = 0; k < speed; k++) step(STEP_MS / 1000);
            accumulator -= STEP_MS;
        }
        render();
        renderPanel();
    }

    // Save now and then during a day, so a reload doesn't lose much.
    const autosave = setInterval(() => { if (open) persist(); }, 5000);

    setSpeed(1);
    showStart();
    rafId = requestAnimationFrame(frame);

    return () => {
        pause.destroy();
        if (rafId !== null) cancelAnimationFrame(rafId);
        clearInterval(autosave);
        if (open) persist();
        destroyCanvas();
    };
}
