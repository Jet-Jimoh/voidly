import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { playFail, playPop, playSuccess, playThud } from "../../shared/sound";
import { createPause } from "../../shared/pause";
import { createTouchPad } from "../../shared/touch-pad";
import { loadKeep, storeKeep } from "../../shared/keep-save";
import { drawPerson } from "../creature-catcher/art";
import { shadeColor, sphereGradient, texture, vignette, type TextureKind } from "../../shared/realism";
import {
    ANIMALS, BUILD, CROP, CROPS, GOALS, GOODS, HEART, MAX_HEARTS, RECIPES, SEASONS, SEASON_DAYS, VILLAGERS, WEEKDAYS,
    type AnimalKind, type BuildId, type Villager,
} from "./farm-data";

// Farm Life: grow crops through the seasons, raise chickens and cows, make
// friends in town and grow the farm. The farm is kept when you leave.

// Flexible view: reshaped to fit the screen (see FlexShape).
let W = 800;
let H = 450;
const TS = 40;
const STEP_MS = 1000 / 60;
const SAVE_ID = "farm-life";
/** Real seconds per game hour. */
const HOUR_SECONDS = 30;
const DAY_START = 6 * 60;
const DAY_END = 26 * 60;

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const touchy = (): boolean => matchMedia("(pointer: coarse)").matches;

// Ground and objects
const G = { GRASS: 0, PATH: 1, TILLED: 2, WATER: 3, FLOOR: 4 } as const;
const O = { NONE: 0, WEED: 1, STONE: 2, TWIG: 3, TREE: 4, BOULDER: 5, FENCE: 6, SPRINKLER: 7, BIN: 8, WALL: 9, CROP: 10 } as const;
const F = { WET: 1, FERT: 2, DEAD: 4 } as const;
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
type Dir = 0 | 1 | 2 | 3;

interface Bld { id: string; label: string; x: number; y: number; w: number; h: number; door: [number, number]; roof: string }
interface Land { name: "farm" | "town"; w: number; h: number; g: Uint8Array; o: Uint8Array; a: Uint8Array; f: Uint8Array; blds: Bld[] }

interface Animal { k: AnimalKind; n: string; f: number; pet: boolean; fed: boolean; ready: string | null }
interface Pal { p: number; talk: boolean; gift: boolean; got: number; recipe: boolean }
interface Request { who: string; item: string; n: number; reward: number; done: boolean }

interface Save {
    v: 1;
    day: number; time: number; at: "farm" | "town"; x: number; y: number; d: Dir;
    energy: number; coins: number; can: number;
    inv: Record<string, number>;
    seed: string; item: string; slot: number;
    farm: string;
    built: Partial<Record<BuildId, boolean>>;
    animals: Animal[];
    pals: Record<string, Pal>;
    recipes: string[]; cooked: string[];
    shipped: number; kinds: string[]; earned: number;
    bin: Record<string, number>;
    request: Request | null;
    rain: boolean; rainNext: boolean;
    picked: string[];
    won: boolean;
    news: string[];
}

const FARM_W = 40, FARM_H = 32, TOWN_W = 36, TOWN_H = 26;

function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function blank(name: Land["name"], w: number, h: number): Land {
    return { name, w, h, g: new Uint8Array(w * h), o: new Uint8Array(w * h), a: new Uint8Array(w * h), f: new Uint8Array(w * h), blds: [] };
}

function addBld(L: Land, b: Bld): void {
    L.blds.push(b);
    for (let x = b.x; x < b.x + b.w; x++) for (let y = b.y; y < b.y + b.h; y++) { L.g[y * L.w + x] = G.FLOOR; L.o[y * L.w + x] = O.WALL; }
}
function pave(L: Land, x0: number, y0: number, x1: number, y1: number): void {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) { L.g[y * L.w + x] = G.PATH; L.o[y * L.w + x] = O.NONE; }
}

const FARM_BLDS: Record<string, Bld> = {
    house: { id: "house", label: "HOME", x: 4, y: 2, w: 6, h: 4, door: [7, 5], roof: "#c0563f" },
    coop: { id: "coop", label: "COOP", x: 4, y: 10, w: 5, h: 4, door: [6, 13], roof: "#d9a441" },
    barn: { id: "barn", label: "BARN", x: 4, y: 17, w: 7, h: 4, door: [7, 20], roof: "#a33b2f" },
};
const BIN: [number, number] = [11, 5];
const FARM_GATE = 22; // fence row closing off the south field

/** A fresh farm: overgrown, with a path, a pond and the house. */
function newFarm(): Land {
    const L = blank("farm", FARM_W, FARM_H), r = rng(2024);
    for (let y = 0; y < FARM_H; y++) for (let x = 0; x < FARM_W; x++) {
        const i = y * FARM_W + x;
        if (x < 1 || y < 1 || x >= FARM_W - 1 || y >= FARM_H - 1) { L.o[i] = O.TREE; L.a[i] = 0; continue; }
        const q = r();
        L.o[i] = q < 0.13 ? O.WEED : q < 0.18 ? O.STONE : q < 0.23 ? O.TWIG : q < 0.26 ? O.TREE : q < 0.275 && y > FARM_GATE ? O.BOULDER : O.NONE;
    }
    // Keep the yard around the house and the building plots clear.
    const clear = (x0: number, y0: number, x1: number, y1: number): void => { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) L.o[y * FARM_W + x] = O.NONE; };
    clear(2, 1, 14, 8);
    clear(3, 9, 11, 22);
    clear(14, 8, 24, 13);
    for (let x = 28; x <= 34; x++) for (let y = 3; y <= 7; y++) if ((x - 31) ** 2 / 9 + (y - 5) ** 2 / 4 <= 1.1) { L.g[y * FARM_W + x] = G.WATER; L.o[y * FARM_W + x] = O.NONE; }
    pave(L, 7, 6, 7, 8);
    pave(L, 7, 8, FARM_W - 1, 8);
    pave(L, 7, 8, 7, 21);
    for (let x = 1; x < FARM_W - 1; x++) if (x !== 7) { L.o[FARM_GATE * FARM_W + x] = O.FENCE; }
    L.o[FARM_GATE * FARM_W + 7] = O.FENCE;
    L.o[BIN[1] * FARM_W + BIN[0]] = O.BIN;
    addBld(L, FARM_BLDS.house);
    return L;
}

function makeTown(): Land {
    const L = blank("town", TOWN_W, TOWN_H), r = rng(77);
    for (let y = 0; y < TOWN_H; y++) for (let x = 0; x < TOWN_W; x++) {
        const i = y * TOWN_W + x;
        if (x < 1 || y < 1 || x >= TOWN_W - 1 || (y >= TOWN_H - 1)) L.o[i] = O.TREE;
        else if (y < 6 && x < 12 && r() < 0.35) L.o[i] = O.TREE;
        else if (y >= 22 && y <= 23) L.g[i] = G.WATER;
    }
    pave(L, 0, 12, TOWN_W - 2, 13);
    pave(L, 13, 15, 23, 19);
    pave(L, 18, 13, 18, 15);
    pave(L, 30, 14, 31, 21);
    for (let x = 30; x <= 31; x++) for (let y = 22; y <= 23; y++) { L.g[y * TOWN_W + x] = G.PATH; }
    const b = (id: string, label: string, x: number, y: number, w: number, h: number, roof: string): void => {
        const door: [number, number] = [x + (w >> 1), y + h - 1];
        for (let yy = y - 1; yy <= y + h; yy++) for (let xx = x - 1; xx <= x + w; xx++) if (L.o[yy * TOWN_W + xx] === O.TREE && yy > 0 && xx > 0) L.o[yy * TOWN_W + xx] = O.NONE;
        addBld(L, { id, label, x, y, w, h, door, roof });
        pave(L, door[0], door[1] + 1, door[0], 12);
    };
    b("bakery", "BAKERY", 5, 7, 5, 4, "#e58fb0");
    b("store", "STORE", 13, 7, 6, 4, "#4f8ff7");
    b("clinic", "CLINIC", 21, 2, 5, 4, "#5ec4a6");
    b("carpenter", "CARPENTER", 26, 7, 7, 4, "#a0703c");
    b("juniper", "", 2, 16, 4, 3, "#a78bfa");
    b("tobias", "", 25, 16, 4, 3, "#64748b");
    pave(L, 23, 6, 23, 12);
    pave(L, 4, 19, 4, 20);
    pave(L, 4, 20, 13, 20);
    pave(L, 27, 19, 27, 20);
    pave(L, 23, 20, 30, 20);
    L.o[15 * TOWN_W + 18] = O.WALL; // notice board
    return L;
}
const BOARD: [number, number] = [18, 15];

// Farm state packs into four bytes a tile.
function packFarm(L: Land): string {
    const n = L.w * L.h, b = new Uint8Array(n * 4);
    b.set(L.g, 0); b.set(L.o, n); b.set(L.a, n * 2); b.set(L.f, n * 3);
    let s = "";
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
    return btoa(s);
}
function unpackFarm(s: string): Land {
    const L = newFarm(), n = L.w * L.h, raw = atob(s);
    if (raw.length !== n * 4) return L;
    const b = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    L.g.set(b.subarray(0, n)); L.o.set(b.subarray(n, n * 2)); L.a.set(b.subarray(n * 2, n * 3)); L.f.set(b.subarray(n * 3));
    return L;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Farm Life</h1>
    <p id="hint">WASD / arrows walk · Space use tool · E talk, harvest &amp; open · 1–7 or Q pick a tool · B bag</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div id="bar" class="bar hidden"></div>
        <div id="talk" class="talkbox hidden"></div>
        <div class="game-popup" id="popup"><div class="game-popup-card" id="card"></div></div>
    </div>
</div>
`;

const TOOLS = [
    { id: "hoe", icon: "⛏", name: "Hoe" },
    { id: "can", icon: "💧", name: "Watering Can" },
    { id: "axe", icon: "🪓", name: "Axe" },
    { id: "pick", icon: "🔨", name: "Pickaxe" },
    { id: "scythe", icon: "🌾", name: "Scythe" },
    { id: "seed", icon: "🌱", name: "Seeds" },
    { id: "hand", icon: "🎁", name: "Hand" },
];

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const wrap = $<HTMLDivElement>(shadow, ".canvas-wrap");
    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render(), { min: 0.6, max: 2.1, keep: "area", onShape: (w, h) => { W = w; H = h; } });
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const card = $<HTMLDivElement>(shadow, "#card");
    const bar = $<HTMLDivElement>(shadow, "#bar");
    const talkBox = $<HTMLDivElement>(shadow, "#talk");

    let s = loadKeep<Save>(SAVE_ID);
    let farm = s ? unpackFarm(s.farm) : newFarm();
    const town = makeTown();
    let L: Land = farm;
    let playing = false;
    let rafId: number | null = null;
    let last = 0;
    let acc = 0;
    let frames = 0;
    let saveTimer = 0;
    const me = { x: 7, y: 6, d: 2 as Dir, fx: 7, fy: 6, move: 0, turn: 0, swing: 0 };
    const held = new Set<string>();
    const pad = { x: 0, y: 0 };
    let note = { text: "", t: 0 };
    const pops: { x: number; y: number; text: string; t: number; color: string }[] = [];
    let talkLines: string[] = [];
    let talkThen: (() => void) | null = null;

    const pause = createPause(shadow, wrap, { isActive: () => playing && popup.classList.contains("hidden") && talkBox.classList.contains("hidden") });

    // --- State helpers ---------------------------------------------------------

    const season = (): number => Math.floor(s!.day / SEASON_DAYS) % 4;
    const dayOf = (): number => (s!.day % SEASON_DAYS) + 1;
    const year = (): number => Math.floor(s!.day / (SEASON_DAYS * 4)) + 1;
    const maxEnergy = (): number => (s!.built.house ? 160 : 120);
    const canMax = (): number => (s!.built.tools ? 80 : 40);
    const give = (id: string, n = 1): void => { s!.inv[id] = (s!.inv[id] ?? 0) + n; };
    const take = (id: string, n = 1): boolean => { if ((s!.inv[id] ?? 0) < n) return false; s!.inv[id] -= n; if (!s!.inv[id]) delete s!.inv[id]; return true; };
    const count = (id: string): number => s!.inv[id] ?? 0;
    const hearts = (v: Villager): number => Math.min(MAX_HEARTS, Math.floor(s!.pals[v.id].p / HEART));
    const clock = (): string => { const m = Math.floor(s!.time), h = Math.floor(m / 60) % 24; return `${((h + 11) % 12) + 1}:${String(m % 60 - (m % 10)).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
    const say = (text: string): void => { note = { text, t: 150 }; };
    const pop = (x: number, y: number, text: string, color = "#fff"): void => { pops.push({ x: x * TS + 20, y: y * TS, text, t: 60, color }); };

    function store(): void {
        if (!s) return;
        s.farm = packFarm(farm);
        Object.assign(s, { at: L.name, x: me.x, y: me.y, d: me.d });
        storeKeep(SAVE_ID, s);
    }

    function fresh(): Save {
        const pals: Record<string, Pal> = {};
        for (const v of VILLAGERS) pals[v.id] = { p: 0, talk: false, gift: false, got: 0, recipe: false };
        return {
            v: 1, day: 0, time: DAY_START, at: "farm", x: 7, y: 6, d: 2, energy: 120, coins: 500, can: 40,
            inv: { "s:turnip": 15, "s:potato": 5 }, seed: "s:turnip", item: "", slot: 0, farm: "", built: {}, animals: [], pals,
            recipes: ["salad", "omelet"], cooked: [], shipped: 0, kinds: [], earned: 0, bin: {}, request: null, rain: false, rainNext: false, picked: [], won: false, news: [],
        };
    }

    // --- Menus -----------------------------------------------------------------

    function screen(html: string, acts: Record<string, (el: HTMLElement) => void>, keep = false): void {
        const top = popup.scrollTop;
        card.innerHTML = html;
        popup.classList.remove("hidden");
        popup.scrollTop = keep ? top : 0;
        card.querySelectorAll<HTMLElement>("[data-do]").forEach((el) => el.addEventListener("click", () => { playPop(); acts[el.dataset.do!]?.(el); }));
    }
    const close = (): void => { popup.classList.add("hidden"); store(); syncBar(); };
    const chip = (id: string): string => `<i class="dot" style="background:${GOODS[id]?.color ?? "#999"}"></i>`;

    function title(): void {
        playing = false;
        bar.classList.add("hidden");
        screen(`
            <p class="big">Farm Life</p>
            <p class="small">Your grandfather left you his overgrown farm in Willow Valley. Clear it, plant it, and make the valley your home.</p>
            ${s ? `<p>${SEASONS[season()]} ${dayOf()}, Year ${year()} · ${s.coins} coins${s.won ? " · 🏆 Golden Scarecrow" : ""}</p>
            <div class="row"><button class="btn-danger" data-do="go">Continue</button><button data-do="new">New farm</button></div>` : `<div class="row"><button class="btn-danger" data-do="new">Start farming</button></div>`}`, {
            go: begin,
            new: () => (s ? sure() : startNew()),
        });
        function sure(): void {
            screen(`<p class="big">Start a new farm?</p><p>Your current farm will be erased for good.</p><div class="row"><button class="btn-danger" data-do="yes">Erase and start</button><button data-do="no">Keep it</button></div>`, { yes: startNew, no: title });
        }
    }

    function startNew(): void {
        s = fresh();
        farm = newFarm();
        newRequest();
        begin();
        talk([
            "Mayor's note: Welcome to Willow Valley! Your grandfather's farm is all yours. It's a little… overgrown.",
            touchy() ? "Pick a tool from the bar at the bottom, then press USE on the tile in front of you. ACT talks, harvests and opens doors." : "Pick a tool with 1–7 (or Q), press Space to use it on the tile in front of you. E talks, harvests and opens doors.",
            "Hoe the soil, plant turnip seeds and water them every day. Put what you grow in the shipping bin by the house: you're paid overnight.",
            "Town is through the gate to the east. Go and say hello! Sleep in your house before 2 am.",
        ]);
    }

    function begin(): void {
        const sv = s!;
        L = sv.at === "town" ? town : farm;
        Object.assign(me, { x: sv.x, y: sv.y, d: sv.d, fx: sv.x, fy: sv.y, move: 0 });
        popup.classList.add("hidden");
        playing = true;
        syncBar();
        if (rafId === null) { last = 0; rafId = requestAnimationFrame(frame); }
    }

    function talk(lines: string[], then?: () => void): void {
        talkLines = [...lines];
        talkThen = then ?? null;
        nextTalk();
    }
    function nextTalk(): void {
        const line = talkLines.shift();
        if (line === undefined) {
            talkBox.classList.add("hidden");
            const f = talkThen;
            talkThen = null;
            f?.();
            return;
        }
        talkBox.classList.remove("hidden");
        talkBox.innerHTML = `<button data-next>${esc(line)}<span>▼</span></button>`;
        talkBox.querySelector("[data-next]")!.addEventListener("click", nextTalk);
    }
    const talking = (): boolean => !talkBox.classList.contains("hidden");

    function syncBar(): void {
        if (!s || !playing) { bar.classList.add("hidden"); return; }
        bar.classList.remove("hidden");
        bar.innerHTML = TOOLS.map((t, i) => {
            let label = t.name, extra = "";
            if (t.id === "seed") { label = s!.seed ? GOODS[s!.seed].name : "No seeds"; extra = s!.seed ? `<small>${count(s!.seed)}</small>` : ""; }
            if (t.id === "hand") { label = s!.item ? GOODS[s!.item].name : "Hand"; extra = s!.item ? `<small>${count(s!.item)}</small>` : ""; }
            if (t.id === "can") extra = `<small>${s!.can}</small>`;
            return `<button class="slot${i === s!.slot ? " on" : ""}" data-slot="${i}" title="${esc(label)}" aria-label="${esc(label)}">${t.id === "seed" && s!.seed ? chip(s!.seed) : t.id === "hand" && s!.item ? chip(s!.item) : t.icon}${extra}</button>`;
        }).join("") + `<button class="slot bag" data-bag aria-label="Bag">🎒</button>`;
        bar.querySelectorAll<HTMLElement>("[data-slot]").forEach((el) => el.addEventListener("click", () => {
            const i = Number(el.dataset.slot);
            if (i === s!.slot && (i === 5 || i === 6)) return bag(i === 5 ? "seeds" : "items");
            s!.slot = i;
            syncBar();
        }));
        bar.querySelector("[data-bag]")!.addEventListener("click", () => bag());
    }

    function bag(tab: "seeds" | "items" | "friends" | "goals" = "items"): void {
        const sv = s!;
        const tabs = (["items", "seeds", "friends", "goals"] as const).map((t) => `<button class="tab${t === tab ? " on" : ""}" data-do="tab" data-t="${t}">${{ items: "Bag", seeds: "Seeds", friends: "Friends", goals: "Goals" }[t]}</button>`).join("");
        let body = "";
        if (tab === "seeds") {
            const list = Object.keys(sv.inv).filter((k) => k.startsWith("s:"));
            body = `<div class="list">${list.map((k) => { const c = CROP[k.slice(2)]; const ok = c.seasons.includes(season()); return `<div class="line"><b>${chip(c.id)}${GOODS[k].name} ×${sv.inv[k]}</b><small>${c.seasons.map((q) => SEASONS[q]).join(" & ")} · ${c.days} days${c.regrow ? `, then every ${c.regrow}` : ""}${ok ? "" : " · not this season"}</small><button data-do="pickseed" data-k="${k}"${sv.seed === k ? " class='on'" : ""}>${sv.seed === k ? "Holding" : "Hold"}</button></div>`; }).join("") || "<p>No seeds. Mae's store in town sells them.</p>"}</div>`;
        } else if (tab === "items") {
            const list = Object.keys(sv.inv).filter((k) => !k.startsWith("s:"));
            body = `<p class="small">⚡ ${Math.round(sv.energy)}/${maxEnergy()} energy · ${sv.coins} coins</p><div class="list">${list.map((k) => {
                const g = GOODS[k];
                return `<div class="line"><b>${chip(k)}${g.name} ×${sv.inv[k]}</b><small>${g.sell} each${g.energy ? ` · +${g.energy}⚡` : ""}</small>
                ${g.energy ? `<button data-do="eat" data-k="${k}">Eat</button>` : ""}<button data-do="hold" data-k="${k}"${sv.item === k ? " class='on'" : ""}>${sv.item === k ? "Holding" : "Hold"}</button></div>`;
            }).join("") || "<p>Empty.</p>"}</div><p class="small">Hold an item to give it as a gift, place a sprinkler or spread fertilizer.</p>`;
        } else if (tab === "friends") {
            body = `<div class="list">${VILLAGERS.map((v) => { const h = hearts(v), p = sv.pals[v.id]; return `<div class="line"><b>${v.name}</b><small>${v.job}</small><span class="hearts">${"♥".repeat(h)}<i>${"♥".repeat(MAX_HEARTS - h)}</i></span><small>${p.talk ? "talked" : "not talked"} · ${p.gift ? "gift given" : "no gift yet"} today${h >= 2 ? ` · loves ${v.loves.map((q) => GOODS[q].name).join(", ")}` : ""}</small></div>`; }).join("")}</div>`;
        } else {
            body = `<div class="list">${GOALS.map((g) => `<div class="line${goalDone(g.id) ? " done" : ""}"><b>${goalDone(g.id) ? "✓" : "○"} ${g.text}</b><small>${goalProgress(g.id)}</small></div>`).join("")}</div>
                <p class="small">Finish them all to win the Golden Scarecrow.${sv.won ? " You did it! 🏆" : ""}</p><p class="small">Shipped ${sv.shipped} crops · earned ${sv.earned} coins in total.</p>`;
        }
        screen(`<div class="row tabs">${tabs}<button class="tab" data-do="close">Close ✕</button></div>${body}`, {
            tab: (el) => bag(el.dataset.t as "items"),
            close,
            pickseed: (el) => { sv.seed = el.dataset.k!; sv.slot = 5; close(); },
            hold: (el) => { sv.item = el.dataset.k!; sv.slot = 6; close(); },
            eat: (el) => eat(el.dataset.k!, () => bag("items")),
        }, true);
    }

    function eat(k: string, then: () => void): void {
        const g = GOODS[k];
        if (!take(k)) return;
        s!.energy = Math.min(maxEnergy(), s!.energy + (g.energy ?? 0));
        if (s!.item === k && !count(k)) s!.item = "";
        playSuccess();
        then();
    }

    function goalDone(id: string): boolean {
        const sv = s!;
        if (id === "ship100") return sv.shipped >= 100;
        if (id === "allcrops") return CROPS.every((c) => sv.kinds.includes(c.id));
        if (id === "friends") return VILLAGERS.every((v) => hearts(v) >= 5);
        if (id === "animals") return sv.animals.filter((a) => a.k === "chicken").length >= 4 && sv.animals.filter((a) => a.k === "cow").length >= 2;
        if (id === "cook") return RECIPES.every((r) => sv.cooked.includes(r.id));
        return sv.earned >= 60000;
    }
    function goalProgress(id: string): string {
        const sv = s!;
        if (id === "ship100") return `${Math.min(100, sv.shipped)}/100`;
        if (id === "allcrops") return `${sv.kinds.length}/${CROPS.length}: still need ${CROPS.filter((c) => !sv.kinds.includes(c.id)).map((c) => c.name).join(", ") || "nothing"}`;
        if (id === "friends") return VILLAGERS.map((v) => `${v.name} ${hearts(v)}`).join(" · ");
        if (id === "animals") return `${sv.animals.filter((a) => a.k === "chicken").length}/4 chickens, ${sv.animals.filter((a) => a.k === "cow").length}/2 cows`;
        if (id === "cook") return `${sv.cooked.length}/${RECIPES.length}`;
        return `${sv.earned}/60000`;
    }
    function checkGoals(): void {
        if (s!.won || !GOALS.every((g) => goalDone(g.id))) return;
        s!.won = true;
        s!.coins += 10000;
        playSuccess();
        s!.news.push("The whole valley gathers at your gate. You've won the Golden Scarecrow, and 10,000 coins! 🏆");
    }

    // --- Places ----------------------------------------------------------------

    function enterDoor(b: Bld): void {
        if (b.id === "house") return house();
        if (b.id === "coop" || b.id === "barn") return shed(b.id);
        if (b.id === "store") return storeMenu();
        if (b.id === "carpenter") return carpenter();
        const who: Record<string, string> = { bakery: "rosa", clinic: "imani", juniper: "juniper", tobias: "tobias" };
        const v = VILLAGERS.find((q) => q.id === who[b.id]);
        talk([v ? `${v.name}'s ${b.id === "bakery" ? "bakery" : b.id === "clinic" ? "clinic" : "house"}. The door's locked. ${v.name} must be out and about in town.` : "Locked."]);
    }

    function house(): void {
        const sv = s!;
        screen(`
            <p class="big">Home</p><p class="small">${SEASONS[season()]} ${dayOf()} · ${clock()} · ⚡ ${Math.round(sv.energy)}/${maxEnergy()}</p>
            <div class="row"><button class="btn-danger" data-do="sleep">Sleep till morning</button><button data-do="cook">Kitchen</button><button data-do="out">Leave</button></div>`, {
            sleep: () => sleep(false), cook: kitchen, out: close,
        });
    }

    function kitchen(): void {
        const sv = s!;
        screen(`
            <p class="big">Kitchen</p><p class="small">Cooked food gives lots of energy, sells well and makes great gifts.</p>
            <div class="list">${RECIPES.map((r) => {
                const known = sv.recipes.includes(r.id), ok = known && Object.entries(r.needs).every(([k, n]) => count(k) >= n);
                return `<div class="line"><b>${chip(r.id)}${known ? GOODS[r.id].name : "???"}</b><small>${known ? Object.entries(r.needs).map(([k, n]) => `${n} ${GOODS[k].name}${count(k) >= n ? "" : " ✗"}`).join(", ") : `Make friends with ${r.from} to learn this`}</small>${known ? `<button data-do="cook" data-k="${r.id}"${ok ? "" : " disabled"}>Cook</button>` : ""}</div>`;
            }).join("")}</div>
            <div class="row"><button data-do="back">Back</button></div>`, {
            cook: (el) => {
                const r = RECIPES.find((q) => q.id === el.dataset.k)!;
                for (const [k, n] of Object.entries(r.needs)) take(k, n);
                give(r.id);
                if (!sv.cooked.includes(r.id)) sv.cooked.push(r.id);
                playSuccess();
                checkGoals();
                kitchen();
            },
            back: house,
        }, true);
    }

    function shed(kind: "coop" | "barn"): void {
        const sv = s!, list = sv.animals.filter((a) => ANIMALS[a.k].home === kind);
        const ready = list.filter((a) => a.ready);
        screen(`
            <p class="big">${kind === "coop" ? "Coop" : "Barn"}</p>
            <p class="small">Each animal eats one hay a day (you have ${count("hay")}). Pet them daily: happy animals give better goods.</p>
            <div class="list">${list.map((a) => `<div class="line"><b>${a.k === "chicken" ? "🐔" : "🐄"} ${esc(a.n)}</b><span class="hearts">${"♥".repeat(Math.floor(a.f / 20))}<i>${"♥".repeat(5 - Math.floor(a.f / 20))}</i></span><small>${a.ready ? `has a ${GOODS[a.ready].name} for you` : a.fed ? "fed" : "hungry yesterday"}</small><button data-do="pet" data-n="${esc(a.n)}"${a.pet ? " disabled" : ""}>${a.pet ? "Petted" : "Pet"}</button></div>`).join("") || `<p>Empty. Hollis sells ${kind === "coop" ? "chickens" : "cows"} at the carpenter's.</p>`}</div>
            <div class="row">${ready.length ? `<button class="btn-danger" data-do="collect">Collect ${ready.length}</button>` : ""}<button data-do="out">Leave</button></div>`, {
            pet: (el) => { const a = list.find((q) => q.n === el.dataset.n)!; a.pet = true; a.f = Math.min(100, a.f + 6); playPop(); shed(kind); },
            collect: () => { for (const a of ready) { give(a.ready!); a.ready = null; } playSuccess(); shed(kind); },
            out: close,
        }, true);
    }

    function storeMenu(): void {
        const sv = s!, now = season();
        const seeds = CROPS.filter((c) => c.seasons.includes(now) || c.seasons.includes((now + 1) % 4)).map((c) => `s:${c.id}`);
        const stock: [string, number][] = [...seeds.map((k) => [k, CROP[k.slice(2)].seed] as [string, number]), ["fertilizer", 15], ["hay", 25], ["sprinkler", 600]];
        screen(`
            <p class="big">Mae's Store</p><p class="cash">${sv.coins} coins</p>
            <div class="list">${stock.map(([k, price]) => {
                const c = k.startsWith("s:") ? CROP[k.slice(2)] : null;
                return `<div class="line"><b>${chip(c ? c.id : k)}${GOODS[k].name}</b><small>${c ? `${c.seasons.map((q) => SEASONS[q]).join(" & ")} · ${c.days} days${c.regrow ? ` (regrows every ${c.regrow})` : ""} · sells for ${c.sell}` : k === "sprinkler" ? "Waters the 8 tiles around it every morning" : k === "hay" ? "Feed for animals" : "Makes crops grow faster"} · you have ${count(k)}</small>
                <button data-do="buy" data-k="${k}" data-p="${price}" data-n="1"${sv.coins < price ? " disabled" : ""}>${price}</button>
                <button data-do="buy" data-k="${k}" data-p="${price}" data-n="10"${sv.coins < price * 10 ? " disabled" : ""}>10 for ${price * 10}</button></div>`;
            }).join("")}</div>
            <div class="row"><button class="btn-danger" data-do="out">Leave</button></div>`, {
            buy: (el) => { const n = Number(el.dataset.n), p = Number(el.dataset.p); sv.coins -= p * n; give(el.dataset.k!, n); if (el.dataset.k!.startsWith("s:") && !sv.seed) sv.seed = el.dataset.k!; playPop(); storeMenu(); },
            out: close,
        }, true);
    }

    function carpenter(): void {
        const sv = s!;
        const can = (b: BuildId): boolean => sv.coins >= BUILD[b].coins && count("wood") >= BUILD[b].wood && count("stone") >= BUILD[b].stone;
        const animal = (k: AnimalKind): string => {
            const a = ANIMALS[k], has = !!sv.built[a.home], n = sv.animals.filter((q) => ANIMALS[q.k].home === a.home).length;
            return `<div class="line"><b>${k === "chicken" ? "🐔" : "🐄"} ${a.name}</b><small>${has ? `${n}/6 in the ${a.home}` : `needs a ${a.home}`} · gives ${GOODS[a.makes].name} daily</small><button data-do="animal" data-k="${k}"${!has || n >= 6 || sv.coins < a.price ? " disabled" : ""}>${a.price}</button></div>`;
        };
        screen(`
            <p class="big">Hollis's Workshop</p><p class="cash">${sv.coins} coins · ${count("wood")} wood · ${count("stone")} stone</p>
            <div class="list">${(Object.keys(BUILD) as BuildId[]).map((b) => {
                const d = BUILD[b];
                return `<div class="line${sv.built[b] ? " done" : ""}"><b>${d.name}</b><small>${d.about} · ${d.coins} coins${d.wood ? `, ${d.wood} wood` : ""}${d.stone ? `, ${d.stone} stone` : ""}</small>${sv.built[b] ? "<span>✓ Done</span>" : `<button data-do="build" data-k="${b}"${can(b) ? "" : " disabled"}>Build</button>`}</div>`;
            }).join("")}${animal("chicken")}${animal("cow")}</div>
            <div class="row"><button class="btn-danger" data-do="out">Leave</button></div>`, {
            build: (el) => {
                const b = el.dataset.k as BuildId, d = BUILD[b];
                sv.coins -= d.coins; take("wood", d.wood); take("stone", d.stone);
                sv.built[b] = true;
                if (b === "coop" || b === "barn") addBld(farm, FARM_BLDS[b]);
                if (b === "field") for (let x = 1; x < FARM_W - 1; x++) if (farm.o[FARM_GATE * FARM_W + x] === O.FENCE && x > 6 && x < 9) farm.o[FARM_GATE * FARM_W + x] = O.NONE;
                if (b === "tools") s!.can = canMax();
                playSuccess();
                carpenter();
            },
            animal: (el) => {
                const k = el.dataset.k as AnimalKind, names = k === "chicken" ? ["Clucky", "Nugget", "Peep", "Omelette", "Dot", "Feathers"] : ["Daisy", "Moomin", "Butter", "Clover", "Patches", "Brie"];
                const used = sv.animals.map((a) => a.n), n = names.find((q) => !used.includes(q)) ?? `${ANIMALS[k].name} ${sv.animals.length + 1}`;
                sv.coins -= ANIMALS[k].price;
                sv.animals.push({ k, n, f: 20, pet: false, fed: true, ready: null });
                playSuccess();
                checkGoals();
                carpenter();
            },
            out: close,
        }, true);
    }

    function binMenu(): void {
        const sv = s!, list = Object.keys(sv.inv).filter((k) => GOODS[k].kind !== "seed" && k !== "sprinkler" && k !== "hay" && k !== "fertilizer");
        const inBin = Object.entries(sv.bin).reduce((t, [k, n]) => t + GOODS[k].sell * n, 0);
        screen(`
            <p class="big">Shipping Bin</p><p class="small">Everything in the bin is sold overnight. In the bin now: <b class="cash">${inBin} coins</b> worth.</p>
            <div class="list">${list.map((k) => `<div class="line"><b>${chip(k)}${GOODS[k].name} ×${sv.inv[k]}</b><small>${GOODS[k].sell} each</small><button data-do="ship" data-k="${k}" data-n="1">Ship 1</button><button data-do="ship" data-k="${k}" data-n="${sv.inv[k]}">Ship all</button></div>`).join("") || "<p>Nothing to ship.</p>"}</div>
            <div class="row"><button class="btn-danger" data-do="out">Done</button></div>`, {
            ship: (el) => { const k = el.dataset.k!, n = Number(el.dataset.n); if (take(k, n)) sv.bin[k] = (sv.bin[k] ?? 0) + n; if (sv.item === k && !count(k)) sv.item = ""; playPop(); binMenu(); },
            out: close,
        }, true);
    }

    function board(): void {
        const r = s!.request;
        if (!r || r.done) { talk(["The notice board. Nobody needs anything right now. Check again tomorrow!"]); return; }
        const v = VILLAGERS.find((q) => q.id === r.who)!;
        if (count(r.item) >= r.n) {
            talk([`${v.name} needs ${r.n} ${GOODS[r.item].name}. You have them! Hand them over?`], () => {
                take(r.item, r.n);
                r.done = true;
                s!.coins += r.reward;
                s!.earned += r.reward;
                s!.pals[v.id].p += 30;
                playSuccess();
                talk([`${v.name}: Thank you! Here's ${r.reward} coins, as promised.`]);
            });
        } else talk([`HELP WANTED: ${v.name} needs ${r.n} ${GOODS[r.item].name}. Reward: ${r.reward} coins. (You have ${count(r.item)}.)`]);
    }

    function newRequest(): void {
        const sv = s!, rnd = rng(sv.day * 31 + 7), now = season();
        const pool = [...CROPS.filter((c) => c.seasons.includes(now) && c.days <= 8 + Math.min(4, sv.day)).map((c) => c.id), "egg", "milk", "mushroom", "wood", "stone", "fiber"]
            .filter((k) => !((k === "egg" && !sv.built.coop) || (k === "milk" && !sv.built.barn)));
        const item = pool[Math.floor(rnd() * pool.length)], n = GOODS[item].kind === "stuff" ? 20 + Math.floor(rnd() * 20) : 2 + Math.floor(rnd() * 4);
        sv.request = { who: VILLAGERS[Math.floor(rnd() * VILLAGERS.length)].id, item, n, reward: Math.round(GOODS[item].sell * n * 2.5 + 50), done: false };
    }

    // --- A new day ---------------------------------------------------------------

    function sleep(passedOut: boolean): void {
        const sv = s!;
        playing = false;
        // Sell what's in the bin
        let pay = 0;
        const sold: string[] = [];
        for (const [k, n] of Object.entries(sv.bin)) {
            pay += GOODS[k].sell * n;
            sold.push(`${n} ${GOODS[k].name}`);
            if (GOODS[k].kind === "crop") { sv.shipped += n; if (!sv.kinds.includes(k)) sv.kinds.push(k); }
        }
        sv.bin = {};
        sv.coins += pay;
        sv.earned += pay;
        let lost = 0;
        if (passedOut) { lost = Math.min(500, Math.floor(sv.coins * 0.1)); sv.coins -= lost; }
        const before = season();
        sv.day++;
        const turned = season() !== before;
        sv.time = DAY_START;
        sv.energy = passedOut ? Math.round(maxEnergy() * 0.6) : maxEnergy();
        sv.rain = sv.rainNext;
        sv.rainNext = season() !== 3 && Math.random() < 0.22;
        growFarm(turned);
        // Animals
        const animalNews: string[] = [];
        for (const a of sv.animals) {
            a.fed = take("hay");
            if (!a.pet) a.f = Math.max(0, a.f - 3);
            if (a.fed && !a.ready) a.ready = Math.random() < a.f / 160 ? ANIMALS[a.k].best : ANIMALS[a.k].makes;
            else if (!a.fed) a.f = Math.max(0, a.f - 8);
            a.pet = false;
        }
        if (sv.animals.some((a) => !a.fed)) animalNews.push("Some animals went hungry. Buy hay at Mae's store.");
        for (const p of Object.values(sv.pals)) { p.talk = false; p.gift = false; }
        sv.picked = [];
        newRequest();
        checkGoals();
        // Back home
        L = farm;
        Object.assign(me, { x: 7, y: 6, d: 2, fx: 7, fy: 6, move: 0 });
        store();
        const news = sv.news.splice(0);
        screen(`
            <p class="big">${SEASONS[season()]} ${dayOf()}, Year ${year()}</p>
            <p class="small">${WEEKDAYS[sv.day % 7]} · ${sv.rain ? "🌧 Rain today. The crops are watered." : season() === 3 ? "❄ Snowy and bright." : "☀ Sunny."}</p>
            ${passedOut ? `<p>You passed out after 2 am! Someone carried you home${lost ? ` and charged ${lost} coins for the trouble` : ""}.</p>` : ""}
            ${pay ? `<p>Shipped yesterday: ${esc(sold.join(", "))}</p><p class="cash">+${pay} coins</p>` : ""}
            ${turned ? `<p><b>${SEASONS[season()]} is here!</b> ${season() === 3 ? "Only snow peas grow in winter." : "New seeds are in Mae's store."} Crops from last season have withered.</p>` : ""}
            ${[...animalNews, ...news].map((n) => `<p>${esc(n)}</p>`).join("")}
            <div class="row"><button class="btn-danger" data-do="go">Rise and shine</button></div>`, { go: begin });
    }

    function growFarm(turned: boolean): void {
        const sv = s!, now = season(), n = FARM_W * FARM_H;
        const wetNow = new Uint8Array(n);
        for (let i = 0; i < n; i++) if (farm.o[i] === O.SPRINKLER) for (const d of [-FARM_W - 1, -FARM_W, -FARM_W + 1, -1, 1, FARM_W - 1, FARM_W, FARM_W + 1]) wetNow[i + d] = 1;
        let weeds = 0;
        for (let i = 0; i < n; i++) {
            const o = farm.o[i];
            if (o >= O.CROP && !(farm.f[i] & F.DEAD)) {
                const c = CROPS[o - O.CROP];
                if (turned && !c.seasons.includes(now)) farm.f[i] |= F.DEAD;
                else if (farm.f[i] & F.WET && farm.a[i] < c.days) farm.a[i] = Math.min(c.days, farm.a[i] + 1 + (farm.f[i] & F.FERT && Math.random() < 0.3 ? 1 : 0));
            }
            farm.f[i] &= ~F.WET;
            if (farm.g[i] === G.TILLED && (sv.rain || wetNow[i])) farm.f[i] |= F.WET;
            if (farm.g[i] === G.TILLED && farm.o[i] === O.NONE && !(farm.f[i] & F.WET) && Math.random() < 0.08) { farm.g[i] = G.GRASS; farm.f[i] = 0; }
            if (farm.g[i] === G.GRASS && farm.o[i] === O.NONE && weeds < 4 && Math.random() < 0.004 && now !== 3) { farm.o[i] = O.WEED; weeds++; }
        }
    }

    // --- Doing things -------------------------------------------------------------

    const idx = (x: number, y: number): number => y * L.w + x;
    const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < L.w && y < L.h;
    const front = (): [number, number] => [me.x + DX[me.d], me.y + DY[me.d]];

    function villagersHere(): { v: Villager; x: number; y: number }[] {
        if (L !== town || !s) return [];
        const h = s.time / 60, part = h < 12 ? 0 : h < 18 ? 1 : 2;
        if (h >= 22) return [];
        return VILLAGERS.map((v) => {
            let [x, y] = v.spots[part];
            const sway = Math.floor(frames / 400 + VILLAGERS.indexOf(v) * 3) % 4;
            const nx = x + [0, 1, 0, -1][sway], ny = y;
            if (walkable(nx, ny, true)) x = nx;
            return { v, x, y };
        });
    }

    function walkable(x: number, y: number, ignorePeople = false): boolean {
        if (!inside(x, y)) return false;
        const i = idx(x, y);
        if (L.g[i] === G.WATER) return false;
        const o = L.o[i];
        if (o !== O.NONE && o < O.CROP) return false;
        if (!ignorePeople && villagersHere().some((p) => p.x === x && p.y === y)) return false;
        return true;
    }

    function spend(n: number): boolean {
        if (s!.energy < n) { say("You're too tired. Eat something or go to bed."); playFail(); return false; }
        s!.energy -= n;
        return true;
    }

    function harvest(x: number, y: number): boolean {
        const i = idx(x, y), o = L.o[i];
        if (L !== farm || o < O.CROP || farm.f[i] & F.DEAD) return false;
        const c = CROPS[o - O.CROP];
        if (farm.a[i] < c.days) return false;
        const n = c.id === "potato" && Math.random() < 0.3 ? 2 : 1;
        give(c.id, n);
        pop(x, y, `+${n} ${c.name}`, "#bef264");
        playPop();
        if (c.regrow) farm.a[i] = c.days - c.regrow;
        else { farm.o[i] = O.NONE; farm.a[i] = 0; farm.f[i] &= ~F.FERT; }
        return true;
    }

    /** USE: the held tool on the tile in front. */
    function useTool(): void {
        const sv = s!, [x, y] = front();
        if (!inside(x, y)) return;
        const i = idx(x, y), g = L.g[i], o = L.o[i], tool = TOOLS[sv.slot].id, power = sv.built.tools ? 2 : 1;
        me.swing = 14;
        if (harvest(x, y)) return;
        const pal = villagersHere().find((p) => p.x === x && p.y === y);
        if (pal) { if (tool === "hand" && sv.item) gift(pal.v); else chat(pal.v); return; }
        switch (tool) {
            case "hoe":
                if (L !== farm) { say("Better not dig up the town."); return; }
                if (inPlot(x, y)) { say("Keep this plot clear for a building."); return; }
                if (g === G.GRASS && o === O.NONE && spend(2)) { L.g[i] = G.TILLED; playThud(); }
                else if (o === O.WEED) cut(i, x, y);
                break;
            case "can": {
                if (g === G.WATER) { sv.can = canMax(); pop(x, y, "Refilled!", "#7dd3fc"); playPop(); syncBar(); return; }
                if (sv.can <= 0) { say("The can is empty. Fill it at the pond."); playFail(); return; }
                if (!spend(1)) return;
                const tiles = power > 1 ? [0, 1, -1].map((k) => (me.d % 2 ? [x, y + k] : [x + k, y])) : [[x, y]];
                for (const [tx, ty] of tiles) if (inside(tx, ty) && L.g[idx(tx, ty)] === G.TILLED) L.f[idx(tx, ty)] |= F.WET;
                sv.can--;
                syncBar();
                playPop();
                break;
            }
            case "axe":
                if ((o === O.TWIG || o === O.WEED) && spend(1)) { if (o === O.TWIG) { give("wood", 2); pop(x, y, "+2 wood", "#fcd34d"); } else cut(i, x, y); L.o[i] = O.NONE; playThud(); }
                else if (o === O.TREE) {
                    if (L === town || (x < 1 || y < 1 || x >= L.w - 1 || y >= L.h - 1)) { say("This tree is too big to chop down."); return; }
                    if (!spend(3)) return;
                    L.a[i] += power;
                    playThud();
                    if (L.a[i] >= 5) { L.o[i] = O.NONE; L.a[i] = 0; give("wood", 12); pop(x, y, "+12 wood", "#fcd34d"); playSuccess(); }
                }
                break;
            case "pick":
                if (o === O.STONE && spend(2)) { L.o[i] = O.NONE; give("stone", 2); pop(x, y, "+2 stone", "#e5e7eb"); playThud(); }
                else if (o === O.BOULDER) {
                    if (!spend(3)) return;
                    L.a[i] += power;
                    playThud();
                    if (L.a[i] >= 6) { L.o[i] = O.NONE; L.a[i] = 0; give("stone", 15); pop(x, y, "+15 stone", "#e5e7eb"); playSuccess(); }
                } else if (o === O.SPRINKLER) { L.o[i] = O.NONE; give("sprinkler"); pop(x, y, "Picked up", "#fff"); }
                else if (g === G.TILLED && (o === O.NONE || L.f[i] & F.DEAD) && spend(1)) { L.g[i] = G.GRASS; L.o[i] = O.NONE; L.f[i] = 0; }
                break;
            case "scythe":
                if (o === O.WEED) cut(i, x, y);
                else if (o >= O.CROP && L.f[i] & F.DEAD) { L.o[i] = O.NONE; L.f[i] &= ~F.DEAD; playThud(); }
                break;
            case "seed": {
                const k = sv.seed;
                if (!k || !count(k)) { say("No seeds in hand. Pick some from the bag (🎒)."); return; }
                if (g !== G.TILLED || o !== O.NONE) { if (g !== G.TILLED) say("Seeds need hoed soil."); return; }
                const c = CROP[k.slice(2)];
                if (!c.seasons.includes(season())) { say(`${c.name} won't grow in ${SEASONS[season()].toLowerCase()}.`); playFail(); return; }
                take(k);
                L.o[i] = O.CROP + CROPS.indexOf(c);
                L.a[i] = 0;
                playPop();
                syncBar();
                break;
            }
            case "hand": {
                const k = sv.item;
                if (!k) { interact(); return; }
                if (k === "sprinkler" && L === farm && o === O.NONE && (g === G.GRASS || g === G.TILLED)) { take(k); L.o[i] = O.SPRINKLER; playPop(); }
                else if (k === "fertilizer" && g === G.TILLED && !(L.f[i] & F.FERT)) { take(k); L.f[i] |= F.FERT; pop(x, y, "Fertilized", "#d6a77a"); playPop(); }
                else if (GOODS[k].energy && !interactable(x, y)) eat(k, () => pop(me.x, me.y, `+${GOODS[k].energy}⚡`, "#fde047"));
                else interact();
                if (!count(k)) sv.item = "";
                syncBar();
                break;
            }
        }
    }

    function inPlot(x: number, y: number): boolean {
        return L === farm && (["coop", "barn"] as const).some((k) => { const b = FARM_BLDS[k]; return !s!.built[k] && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h; });
    }

    function cut(i: number, x: number, y: number): void {
        if (!spend(1)) return;
        L.o[i] = O.NONE;
        if (Math.random() < 0.6) { give("fiber"); pop(x, y, "+1 fiber", "#bef264"); }
        playPop();
    }

    function interactable(x: number, y: number): boolean {
        return L.blds.some((b) => b.door[0] === x && b.door[1] === y) || (L === farm && x === BIN[0] && y === BIN[1]) || (L === town && x === BOARD[0] && y === BOARD[1]);
    }

    /** ACT: talk, harvest, open doors, pick up things. */
    function interact(): void {
        const [x, y] = front();
        if (!inside(x, y)) return;
        if (harvest(x, y)) return;
        const pal = villagersHere().find((p) => p.x === x && p.y === y);
        if (pal) return chat(pal.v);
        const b = L.blds.find((q) => q.door[0] === x && q.door[1] === y);
        if (b) return enterDoor(b);
        if (L === farm && x === BIN[0] && y === BIN[1]) return binMenu();
        if (L === town && x === BOARD[0] && y === BOARD[1]) return board();
        const f = forage().find((q) => q.x === x && q.y === y);
        if (f) { s!.picked.push(f.id); give(f.item); pop(x, y, `+1 ${GOODS[f.item].name}`, "#f0abfc"); playPop(); return; }
        if (L.g[idx(x, y)] === G.WATER && TOOLS[s!.slot].id !== "can") say("Pick the watering can (2) to fill it here.");
    }

    function chat(v: Villager): void {
        const p = s!.pals[v.id];
        if (!p.talk) { p.talk = true; p.p += 6; }
        const h = hearts(v), lines = [`${v.name}: ${v.lines[Math.min(4, Math.floor(h / 2))]}`];
        const steps = [3, 6, 9];
        while (p.got < 3 && h >= steps[p.got]) {
            const [item, n] = v.gifts[p.got];
            give(item, n);
            lines.push(`${v.name} gives you ${n > 1 ? `${n} ${GOODS[item].name}` : `a ${GOODS[item].name}`}. “For my favourite farmer.”`);
            p.got++;
        }
        const r = RECIPES.find((q) => q.from === v.name && !s!.recipes.includes(q.id));
        if (r && h >= 4) { s!.recipes.push(r.id); lines.push(`${v.name} teaches you to make ${GOODS[r.id].name}! Cook it in your kitchen.`); }
        talk(lines, () => { checkGoals(); syncBar(); });
    }

    function gift(v: Villager): void {
        const sv = s!, p = sv.pals[v.id], k = sv.item;
        if (p.gift) { talk([`${v.name}: You already gave me something today. Thank you, though!`]); return; }
        take(k);
        p.gift = true;
        let line: string;
        if (v.loves.includes(k)) { p.p += 60; line = `“${GOODS[k].name}! I love this! How did you know?”`; playSuccess(); }
        else if (v.likes.includes(k)) { p.p += 30; line = `“Oh, ${GOODS[k].name}. That's lovely, thank you.”`; }
        else if (v.hates.includes(k)) { p.p = Math.max(0, p.p - 25); line = `“…${GOODS[k].name}? Um. Thanks, I guess.”`; playFail(); }
        else { p.p += 14; line = "“That's kind of you. Thanks!”"; }
        p.p = Math.min(p.p, HEART * MAX_HEARTS + 20);
        if (!count(k)) sv.item = "";
        syncBar();
        talk([`${v.name}: ${line}`], () => checkGoals());
    }

    function forage(): { id: string; x: number; y: number; item: string }[] {
        if (L !== town || !s) return [];
        const r = rng(s.day * 977 + 3), now = season(), out: { id: string; x: number; y: number; item: string }[] = [];
        const items = [["leek", "daffodil", "mushroom"], ["berry", "mushroom", "leek"], ["mushroom", "hazelnut", "berry"], ["holly", "hazelnut", "mushroom"]][now];
        for (let i = 0; i < 40 && out.length < 5; i++) {
            const x = 1 + Math.floor(r() * 12), y = 1 + Math.floor(r() * 10), id = `${x},${y}`;
            if (town.o[y * TOWN_W + x] !== O.NONE || town.g[y * TOWN_W + x] !== G.GRASS || s.picked.includes(id) || out.some((q) => q.id === id)) continue;
            out.push({ id, x, y, item: items[Math.floor(r() * 3)] });
        }
        return out;
    }

    // --- Loop ------------------------------------------------------------------------

    function dirHeld(): number {
        if (Math.hypot(pad.x, pad.y) > 0.35) return Math.abs(pad.x) > Math.abs(pad.y) ? (pad.x > 0 ? 1 : 3) : pad.y > 0 ? 2 : 0;
        const k = (...c: string[]): boolean => c.some((q) => held.has(q));
        if (k("ArrowUp", "KeyW")) return 0;
        if (k("ArrowDown", "KeyS")) return 2;
        if (k("ArrowLeft", "KeyA")) return 3;
        if (k("ArrowRight", "KeyD")) return 1;
        return -1;
    }

    function tick(): void {
        frames++;
        const sv = s!;
        if (note.t > 0) note.t--;
        for (const p of pops) { p.t--; p.y -= 0.6; }
        while (pops.length && pops[0].t <= 0) pops.shift();
        if (me.swing > 0) me.swing--;
        if (talking() || !popup.classList.contains("hidden")) return;
        sv.time += 60 / (HOUR_SECONDS * 60);
        if (sv.time >= DAY_END) { sleep(true); return; }
        if (++saveTimer > 600) { saveTimer = 0; store(); }
        if (me.move > 0) {
            me.move -= 1 / 8;
            if (me.move <= 0) me.move = 0;
            return;
        }
        const d = dirHeld();
        if (d < 0) { me.turn = 0; return; }
        if (d !== me.d && me.turn === 0) { me.d = d as Dir; me.turn = 6; return; }
        if (me.turn > 1) { me.turn--; return; }
        me.d = d as Dir;
        const nx = me.x + DX[d], ny = me.y + DY[d];
        // Leaving the map
        if (L === farm && nx >= FARM_W - 1 && (ny === 8)) { go(town, 1, 12, 1); return; }
        if (L === town && nx <= 0 && (ny === 12 || ny === 13)) { go(farm, FARM_W - 2, 8, 3); return; }
        const b = L.blds.find((q) => q.door[0] === nx && q.door[1] === ny);
        if (b && d === 0) { enterDoor(b); me.turn = 20; return; }
        if (!walkable(nx, ny)) return;
        me.fx = me.x;
        me.fy = me.y;
        me.x = nx;
        me.y = ny;
        me.move = 1;
    }

    function go(to: Land, x: number, y: number, d: Dir): void {
        L = to;
        Object.assign(me, { x, y, d, fx: x, fy: y, move: 0 });
        say(to === town ? "Willow Valley" : "Your farm");
        store();
    }

    function frame(now: number): void {
        rafId = requestAnimationFrame(frame);
        if (pause.paused || !playing) { last = 0; render(); return; }
        if (!last) last = now;
        acc += Math.min(now - last, 100);
        last = now;
        while (acc >= STEP_MS && playing) { tick(); acc -= STEP_MS; }
        render();
    }

    // --- Drawing -------------------------------------------------------------------------

    const TREE = [["#3f9a4a", "#55b45e"], ["#2f8a3e", "#3fa04e"], ["#d9822b", "#ef9b3a"], ["#7c8c96", "#a9b6be"]];

    function render(): void {
        if (!s || L === undefined) { ctx.fillStyle = "#3a5a2e"; ctx.fillRect(0, 0, W, H); return; }
        const sv = s, sn = season();
        const f = me.move, px = (me.x - (me.x - me.fx) * f) * TS, py = (me.y - (me.y - me.fy) * f) * TS;
        const cx = Math.max(0, Math.min(L.w * TS - W, px + TS / 2 - W / 2)), cy = Math.max(0, Math.min(L.h * TS - H, py + TS / 2 - H / 2));
        ctx.save();
        ctx.translate(-Math.round(cx), -Math.round(cy));
        const x0 = Math.max(0, Math.floor(cx / TS)), x1 = Math.min(L.w - 1, Math.ceil((cx + W) / TS));
        const y0 = Math.max(0, Math.floor(cy / TS)), y1 = Math.min(L.h - 1, Math.ceil((cy + H) / TS));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) floor(x, y, sn);
        // Plots waiting for a coop or barn
        if (L === farm) for (const k of ["coop", "barn"] as const) if (!sv.built[k]) {
            const b = FARM_BLDS[k];
            ctx.setLineDash([8, 6]);
            ctx.strokeStyle = "rgba(255,255,255,0.6)";
            ctx.lineWidth = 3;
            ctx.strokeRect(b.x * TS + 4, b.y * TS + 4, b.w * TS - 8, b.h * TS - 8);
            ctx.setLineDash([]);
            ctx.fillStyle = "rgba(255,255,255,0.75)";
            ctx.font = canvasFont(15);
            ctx.textAlign = "center";
            ctx.fillText(`${k === "coop" ? "Coop" : "Barn"} plot · ask Hollis`, (b.x + b.w / 2) * TS, (b.y + b.h / 2) * TS + 5);
        }
        const things: { y: number; draw: () => void }[] = [];
        for (const b of L.blds) things.push({ y: b.y + b.h - 1, draw: () => building(b) });
        for (const p of villagersHere()) things.push({ y: p.y, draw: () => { drawPerson(ctx, p.x * TS, p.y * TS, 2, p.v.color, 0); if (!sv.pals[p.v.id].talk) bubble(p.x * TS + 20, p.y * TS - 8); } });
        for (const fg of forage()) things.push({ y: fg.y, draw: () => forageItem(fg.x, fg.y, fg.item) });
        if (L === farm) sv.animals.forEach((a, i) => {
            const home = FARM_BLDS[ANIMALS[a.k].home], t = frames / 120 + i * 1.7, h = sv.time / 60;
            if (h > 19 || sv.rain || sn === 3) return;
            const ax = (home.x + home.w + 1.5 + Math.sin(t) * 1.4 + (i % 3)) * TS, ay = (home.y + 1 + (i % 2) * 1.4 + Math.cos(t * 0.7) * 0.6) * TS;
            things.push({ y: ay / TS, draw: () => animal(a.k, ax, ay, Math.cos(t) > 0) });
        });
        const step = me.move > 0 ? (Math.floor(frames / 5) % 2 ? 1 : -1) : 0;
        things.push({ y: me.y + 0.01, draw: () => { drawPerson(ctx, px, py, me.d, 0, step, true); if (me.swing > 0) toolSwing(px, py); } });
        things.sort((a, b) => a.y - b.y);
        let ti = 0;
        for (let y = y0; y <= y1; y++) {
            while (ti < things.length && things[ti].y < y) things[ti++].draw();
            for (let x = x0; x <= x1; x++) prop(x, y, sn);
            while (ti < things.length && things[ti].y <= y) things[ti++].draw();
        }
        while (ti < things.length) things[ti++].draw();
        // Target tile
        const [fx2, fy2] = front();
        if (inside(fx2, fy2)) { ctx.strokeStyle = "rgba(255,255,255,0.55)"; ctx.lineWidth = 2; ctx.strokeRect(fx2 * TS + 2, fy2 * TS + 2, TS - 4, TS - 4); }
        for (const p of pops) {
            ctx.globalAlpha = Math.min(1, p.t / 20);
            ctx.font = canvasFont(15);
            ctx.textAlign = "center";
            ctx.lineWidth = 4;
            ctx.strokeStyle = "#1b1530";
            ctx.strokeText(p.text, p.x, p.y);
            ctx.fillStyle = p.color;
            ctx.fillText(p.text, p.x, p.y);
            ctx.globalAlpha = 1;
        }
        ctx.restore();
        weather(sn);
        vignette(ctx, W, H, 0.22);
        const h = sv.time / 60;
        if (h > 18) { ctx.fillStyle = `rgba(20,16,60,${Math.min(0.5, (h - 18) / 8)})`; ctx.fillRect(0, 0, W, H); }
        hud();
    }

    // Season-tinted real surfaces (spring, summer, autumn, winter).
    const GROUND: { kind: TextureKind; tint?: string }[] = [{ kind: "grass" }, { kind: "grass", tint: "#d6f0a0" }, { kind: "grass", tint: "#f4d88a" }, { kind: "snow" }];
    const shadowBlob = (x: number, y: number, rx: number, ry: number, a = 0.28): void => {
        const g = ctx.createRadialGradient(x, y, 0, x, y, rx);
        g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    };

    const hlit = (x: number, w: number, c: string, n: number): CanvasGradient => { const g = ctx.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, shadeColor(c, n)); g.addColorStop(1, shadeColor(c, -n)); return g; };

    function floor(x: number, y: number, sn: number): void {
        const i = idx(x, y), g = L.g[i], X = x * TS, Y = y * TS, S = TS + 1;
        const gr = GROUND[sn];
        if (g === G.GRASS || g === G.TILLED) {
            ctx.fillStyle = texture(ctx, gr.kind, { tint: gr.tint, scale: 0.8 });
            ctx.fillRect(X, Y, S, S);
        }
        if (g === G.PATH) {
            ctx.fillStyle = sn === 3 ? texture(ctx, "snow", { tint: "#c8d4e4" }) : texture(ctx, "sand", { tint: "#e0c49a", scale: 0.7 });
            ctx.fillRect(X, Y, S, S);
        } else if (g === G.WATER) {
            ctx.fillStyle = texture(ctx, "water", { tint: sn === 3 ? "#d8f0ff" : undefined, scale: 2 });
            ctx.fillRect(X, Y, S, S);
            ctx.save();
            ctx.globalAlpha = 0.4;
            ctx.fillStyle = texture(ctx, "waves", { dx: frames * 0.25, dy: frames * 0.1 });
            ctx.fillRect(X, Y, S, S);
            ctx.restore();
            // Soft bank shading where water meets land
            ctx.fillStyle = "rgba(20,40,30,0.25)";
            if (y > 0 && L.g[idx(x, y - 1)] !== G.WATER) ctx.fillRect(X, Y, S, 5);
            if (x > 0 && L.g[idx(x - 1, y)] !== G.WATER) ctx.fillRect(X, Y, 4, S);
        } else if (g === G.TILLED) {
            const wet = L.f[i] & F.WET;
            ctx.fillStyle = texture(ctx, "dirt", { tint: wet ? "#8a6a52" : "#d8b490", scale: 0.6 });
            ctx.fillRect(X + 1, Y + 1, TS - 2, TS - 2);
            // Furrows: dark trough with a lit ridge beneath it
            for (let k = 0; k < 3; k++) {
                const fy = Y + 8 + k * 11;
                ctx.fillStyle = wet ? "rgba(30,15,5,0.45)" : "rgba(60,35,15,0.35)";
                ctx.fillRect(X + 3, fy, TS - 6, 3);
                ctx.fillStyle = "rgba(255,230,190,0.18)";
                ctx.fillRect(X + 3, fy + 3, TS - 6, 2);
            }
            if (wet) { ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fillRect(X + 1, Y + 1, TS - 2, TS - 2); }
            if (L.f[i] & F.FERT) { ctx.fillStyle = "#3f2a18"; for (const [a, b] of [[7, 6], [28, 24], [16, 30], [31, 9]]) { ctx.beginPath(); ctx.arc(X + a, Y + b, 2, 0, Math.PI * 2); ctx.fill(); } }
            ctx.strokeStyle = "rgba(40,25,10,0.35)"; ctx.lineWidth = 1;
            ctx.strokeRect(X + 1.5, Y + 1.5, TS - 3, TS - 3);
        } else if (g === G.FLOOR) {
            ctx.fillStyle = texture(ctx, "wood", { tint: "#e8c89a", scale: 0.7 });
            ctx.fillRect(X, Y, S, S);
        }
    }

    function prop(x: number, y: number, sn: number): void {
        const i = idx(x, y), o = L.o[i], X = x * TS, Y = y * TS;
        if (o === O.NONE || o === O.WALL || o === O.BIN && L !== farm) {
            if (L === town && x === BOARD[0] && y === BOARD[1]) {
                shadowBlob(X + 22, Y + 40, 22, 5);
                ctx.fillStyle = hlit(X + 6, 28, "#7a4a2b", 20);
                ctx.fillRect(X + 6, Y + 18, 5, 22); ctx.fillRect(X + 29, Y + 18, 5, 22);
                ctx.fillStyle = texture(ctx, "wood", { tint: "#d09a5c", scale: 0.6 });
                ctx.fillRect(X + 1, Y - 4, 38, 26);
                ctx.strokeStyle = "#4a2c18"; ctx.lineWidth = 2; ctx.strokeRect(X + 1, Y - 4, 38, 26);
                ctx.fillStyle = "#fff8e7"; ctx.fillRect(X + 6, Y, 12, 10); ctx.fillRect(X + 22, Y + 4, 12, 12);
                ctx.fillStyle = "#c0392b"; ctx.beginPath(); ctx.arc(X + 12, Y + 1, 1.6, 0, 7); ctx.arc(X + 28, Y + 5, 1.6, 0, 7); ctx.fill();
                if (s!.request && !s!.request.done) bubble(X + 20, Y - 10);
            }
            return;
        }
        if (o === O.WEED) {
            shadowBlob(X + 20, Y + 34, 15, 4, 0.2);
            const base = sn === 2 ? "#b8a040" : "#78c850";
            for (let k = 0; k < 5; k++) {
                const bx = X + 7 + k * 6.5, tip = Y + 10 + ((k * 7) % 5) * 3;
                const gg = ctx.createLinearGradient(0, tip, 0, Y + 34);
                gg.addColorStop(0, shadeColor(base, 25)); gg.addColorStop(1, shadeColor(base, -35));
                ctx.fillStyle = gg;
                ctx.beginPath(); ctx.moveTo(bx - 3, Y + 34); ctx.quadraticCurveTo(bx + (k % 2 ? 4 : -3), Y + 22, bx + (k % 2 ? 3 : -2), tip); ctx.lineTo(bx + 3, Y + 34); ctx.fill();
            }
        } else if (o === O.STONE) {
            shadowBlob(X + 22, Y + 32, 16, 5);
            ctx.fillStyle = "#a8aeb8";
            ctx.beginPath(); ctx.ellipse(X + 20, Y + 26, 13, 9, 0, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 0.5; ctx.fillStyle = texture(ctx, "rock", { scale: 0.6 }); ctx.fill(); ctx.globalAlpha = 1;
            const sg = ctx.createRadialGradient(X + 15, Y + 21, 1, X + 20, Y + 26, 15);
            sg.addColorStop(0, "rgba(255,255,255,0.6)"); sg.addColorStop(0.6, "rgba(0,0,0,0)"); sg.addColorStop(1, "rgba(0,0,0,0.4)");
            ctx.fillStyle = sg; ctx.fill();
        } else if (o === O.TWIG) {
            ctx.lineCap = "round";
            ctx.strokeStyle = "rgba(0,0,0,0.22)"; ctx.lineWidth = 5;
            ctx.beginPath(); ctx.moveTo(X + 10, Y + 33); ctx.lineTo(X + 34, Y + 25); ctx.stroke();
            ctx.strokeStyle = "#6b4227"; ctx.lineWidth = 4;
            ctx.beginPath(); ctx.moveTo(X + 8, Y + 30); ctx.lineTo(X + 32, Y + 22); ctx.moveTo(X + 18, Y + 27); ctx.lineTo(X + 22, Y + 16); ctx.stroke();
            ctx.strokeStyle = "#a0704a"; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.moveTo(X + 9, Y + 29); ctx.lineTo(X + 31, Y + 21); ctx.stroke();
            ctx.lineCap = "butt";
        } else if (o === O.TREE) {
            const shake = L.a[i] ? Math.sin(frames) * 1.5 : 0;
            shadowBlob(X + 26, Y + 36, 24, 8, 0.32);
            ctx.fillStyle = hlit(X + 15, 10, "#6b4227", 30);
            ctx.fillRect(X + 15, Y + 12, 10, 28);
            ctx.fillStyle = texture(ctx, "wood", { tint: "#8a5a3a", scale: 0.4, rotate: Math.PI / 2 });
            ctx.globalAlpha = 0.45; ctx.fillRect(X + 15, Y + 12, 10, 28); ctx.globalAlpha = 1;
            if (sn === 3 && L === farm && x > 0 && y > 0 && x < L.w - 1 && y < L.h - 1) { ctx.strokeStyle = "#6b4227"; ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(X + 20, Y + 14); ctx.lineTo(X + 8, Y - 6); ctx.moveTo(X + 20, Y + 10); ctx.lineTo(X + 32, Y - 8); ctx.moveTo(X + 13, Y + 2); ctx.lineTo(X + 6, Y + 4); ctx.stroke(); ctx.lineCap = "butt"; return; }
            const [dark, light] = TREE[sn];
            // Clumped canopy: several lit spheres, back to front
            const clumps: [number, number, number][] = [[20, 4, 20], [9, -2, 12], [31, -1, 12], [14, -12, 12], [27, -11, 11], [20, -6, 13]];
            for (const [cx2, cy2, r] of clumps) {
                const gx = X + cx2 + shake, gy = Y + cy2;
                const cg = ctx.createRadialGradient(gx - r * 0.4, gy - r * 0.45, r * 0.1, gx, gy, r * 1.05);
                cg.addColorStop(0, shadeColor(light, 22)); cg.addColorStop(0.5, light); cg.addColorStop(1, shadeColor(dark, -30));
                ctx.fillStyle = cg;
                ctx.beginPath(); ctx.arc(gx, gy, r, 0, Math.PI * 2); ctx.fill();
            }
            ctx.globalAlpha = 0.35;
            ctx.fillStyle = texture(ctx, "grass", { scale: 0.5 });
            ctx.beginPath(); for (const [cx2, cy2, r] of clumps) { ctx.moveTo(X + cx2 + shake + r, Y + cy2); ctx.arc(X + cx2 + shake, Y + cy2, r, 0, Math.PI * 2); } ctx.fill();
            ctx.globalAlpha = 1;
            if (sn === 3) { ctx.fillStyle = "rgba(255,255,255,0.92)"; for (const [cx2, cy2, r] of clumps) { ctx.beginPath(); ctx.ellipse(X + cx2 + shake, Y + cy2 - r * 0.55, r * 0.75, r * 0.35, 0, Math.PI, 0); ctx.fill(); } }
        } else if (o === O.BOULDER) {
            shadowBlob(X + 24, Y + 38, 24, 7, 0.35);
            ctx.fillStyle = texture(ctx, "rock", { tint: "#a8acb6", scale: 0.8 });
            ctx.beginPath(); ctx.moveTo(X + 3, Y + 36); ctx.lineTo(X + 1, Y + 18); ctx.lineTo(X + 10, Y + 4); ctx.lineTo(X + 26, Y + 1); ctx.lineTo(X + 38, Y + 12); ctx.lineTo(X + 39, Y + 34); ctx.lineTo(X + 28, Y + 39); ctx.lineTo(X + 10, Y + 39); ctx.closePath(); ctx.fill();
            const bg = ctx.createLinearGradient(X, Y, X + 40, Y + 40);
            bg.addColorStop(0, "rgba(255,255,255,0.3)"); bg.addColorStop(0.5, "rgba(0,0,0,0)"); bg.addColorStop(1, "rgba(0,0,0,0.45)");
            ctx.fillStyle = bg; ctx.fill();
            ctx.strokeStyle = "rgba(30,30,40,0.35)"; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.moveTo(X + 12, Y + 14); ctx.lineTo(X + 20, Y + 22); ctx.lineTo(X + 18, Y + 32); ctx.stroke();
        } else if (o === O.FENCE) {
            ctx.fillStyle = "rgba(0,0,0,0.2)"; ctx.fillRect(X + 3, Y + 36, TS, 4);
            ctx.fillStyle = texture(ctx, "wood", { tint: "#d8a868", scale: 0.5 });
            ctx.fillRect(X, Y + 18, TS, 5); ctx.fillRect(X, Y + 28, TS, 5);
            ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.fillRect(X, Y + 22, TS, 1); ctx.fillRect(X, Y + 32, TS, 1);
            for (const fx of [2, 32]) {
                ctx.fillStyle = hlit(X + fx, 6, "#a0703c", 25);
                ctx.fillRect(X + fx, Y + 12, 6, 26);
                ctx.fillStyle = "#6b4227"; ctx.beginPath(); ctx.moveTo(X + fx, Y + 12); ctx.lineTo(X + fx + 3, Y + 9); ctx.lineTo(X + fx + 6, Y + 12); ctx.fill();
            }
        } else if (o === O.SPRINKLER) {
            shadowBlob(X + 21, Y + 36, 10, 3);
            ctx.fillStyle = hlit(X + 14, 12, "#7c8aa0", 35);
            ctx.fillRect(X + 15, Y + 20, 10, 16);
            ctx.fillStyle = sphereGradient(ctx, X + 20, Y + 16, 6, "#94a3b8");
            ctx.beginPath(); ctx.arc(X + 20, Y + 16, 6, 0, Math.PI * 2); ctx.fill();
            // Spray drops
            ctx.fillStyle = "rgba(170,220,255,0.7)";
            for (let k = 0; k < 6; k++) { const a = frames * 0.05 + k * 1.05; ctx.beginPath(); ctx.arc(X + 20 + Math.cos(a) * 12, Y + 14 + Math.sin(a) * 5, 1.5, 0, 7); ctx.fill(); }
        } else if (o === O.BIN) {
            shadowBlob(X + 23, Y + 39, 24, 5, 0.35);
            ctx.fillStyle = texture(ctx, "wood", { tint: "#c48a50", scale: 0.6 });
            ctx.fillRect(X + 2, Y + 8, 36, 30);
            ctx.fillStyle = "rgba(0,0,0,0.25)"; for (const by of [17, 27]) ctx.fillRect(X + 2, Y + by, 36, 1);
            const lg = ctx.createLinearGradient(0, Y + 4, 0, Y + 12);
            lg.addColorStop(0, "#c08a50"); lg.addColorStop(1, "#7a5030");
            ctx.fillStyle = lg; ctx.fillRect(X, Y + 4, 40, 8);
            ctx.strokeStyle = "#3a2414"; ctx.lineWidth = 1.5; ctx.strokeRect(X + 2, Y + 8, 36, 30);
            ctx.fillStyle = "#fde68a"; ctx.font = canvasFont(10); ctx.textAlign = "center"; ctx.fillText("SHIP", X + 20, Y + 28);
            if (Object.keys(s!.bin).length) { ctx.fillStyle = sphereGradient(ctx, X + 34, Y + 6, 5, "#facc15"); ctx.beginPath(); ctx.arc(X + 34, Y + 6, 5, 0, Math.PI * 2); ctx.fill(); }
        } else if (o >= O.CROP) crop(X, Y, CROPS[o - O.CROP], L.a[i], !!(L.f[i] & F.DEAD));
    }

    function crop(X: number, Y: number, c: (typeof CROPS)[number], age: number, dead: boolean): void {
        const k = Math.min(1, age / c.days), ripe = age >= c.days && !dead;
        const leaf = dead ? "#8a6a3a" : c.c[0];
        shadowBlob(X + 22, Y + 35, 8 + k * 8, 3 + k, 0.25);
        const leafFill = (lx: number, ly: number): CanvasGradient => {
            const g = ctx.createLinearGradient(lx - 8, ly - 4, lx + 8, ly + 4);
            g.addColorStop(0, shadeColor(leaf, 28)); g.addColorStop(1, shadeColor(leaf, -28));
            return g;
        };
        if (k < 0.25) {
            ctx.fillStyle = shadeColor(leaf, -15); ctx.fillRect(X + 19, Y + 24, 2.5, 10);
            ctx.fillStyle = leafFill(X + 15, Y + 23); ctx.beginPath(); ctx.ellipse(X + 15, Y + 23, 5, 2.5, 0.4, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = leafFill(X + 25, Y + 21); ctx.beginPath(); ctx.ellipse(X + 25, Y + 21, 5, 2.5, -0.4, 0, Math.PI * 2); ctx.fill();
        } else {
            const h = 10 + k * 20;
            ctx.fillStyle = shadeColor(leaf, -20);
            ctx.fillRect(X + 18.5, Y + 36 - h, 3, h);
            for (let q = 0; q < 3; q++) {
                const lx = X + 20 + (q % 2 ? 8 : -8), ly = Y + 34 - h * (0.35 + q * 0.25);
                ctx.fillStyle = leafFill(lx, ly);
                ctx.beginPath(); ctx.ellipse(lx, ly, 8 * (0.6 + k * 0.4), 4, q % 2 ? -0.5 : 0.5, 0, Math.PI * 2); ctx.fill();
                ctx.strokeStyle = "rgba(0,0,0,0.18)"; ctx.lineWidth = 0.8;
                ctx.beginPath(); ctx.moveTo(X + 20, ly); ctx.lineTo(lx + (q % 2 ? 6 : -6), ly + (q % 2 ? -3 : -3)); ctx.stroke();
            }
        }
        if (ripe) {
            const bob = Math.sin(frames * 0.08 + X) * 1.5;
            const big = c.sell > 150;
            for (const [dx, dy] of big ? [[0, 0]] : [[-7, 0], [7, 4], [0, -8]]) {
                const r = big ? 11 : 5.5, fx = X + 20 + dx, fy = Y + 18 + dy + bob;
                ctx.fillStyle = sphereGradient(ctx, fx, fy, r, c.c[1]);
                ctx.beginPath(); ctx.arc(fx, fy, r, 0, Math.PI * 2); ctx.fill();
                ctx.strokeStyle = "rgba(27,21,48,0.55)"; ctx.lineWidth = 1; ctx.stroke();
            }
        }
    }

    function building(b: Bld): void {
        const x = b.x * TS, y = b.y * TS, w = b.w * TS, h = b.h * TS;
        const wallY = y + h * 0.4, wallH = h * 0.6;
        // Cast shadow to the lower right
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        ctx.beginPath(); ctx.moveTo(x + w - 4, wallY); ctx.lineTo(x + w + 16, wallY + 16); ctx.lineTo(x + w + 16, y + h + 12); ctx.lineTo(x + 20, y + h + 12); ctx.lineTo(x + 4, y + h); ctx.closePath(); ctx.fill();
        const barn = b.id === "barn";
        if (barn) ctx.fillStyle = texture(ctx, "wood", { tint: "#d05a46", scale: 0.8, rotate: Math.PI / 2 });
        else ctx.fillStyle = b.id === "coop" ? "#f2dcb0" : "#f4e6cc";
        ctx.fillRect(x + 4, wallY, w - 8, wallH);
        if (!barn) { ctx.globalAlpha = 0.35; ctx.fillStyle = texture(ctx, "sand", { scale: 0.5 }); ctx.fillRect(x + 4, wallY, w - 8, wallH); ctx.globalAlpha = 1; }
        if (barn) { // white X-braces on the barn wall
            ctx.strokeStyle = "rgba(255,250,240,0.85)"; ctx.lineWidth = 3;
            const bx0 = x + 10, bx1 = x + w * 0.4, by0 = wallY + 8, by1 = y + h - 4;
            ctx.strokeRect(bx0, by0, bx1 - bx0, by1 - by0);
            ctx.beginPath(); ctx.moveTo(bx0, by0); ctx.lineTo(bx1, by1); ctx.moveTo(bx1, by0); ctx.lineTo(bx0, by1); ctx.stroke();
        }
        // Wall shading: lit from the left, darker under the eaves
        const wl = ctx.createLinearGradient(x, 0, x + w, 0);
        wl.addColorStop(0, "rgba(255,255,255,0.12)"); wl.addColorStop(1, "rgba(0,0,0,0.2)");
        ctx.fillStyle = wl; ctx.fillRect(x + 4, wallY, w - 8, wallH);
        const eave = ctx.createLinearGradient(0, wallY, 0, wallY + 18);
        eave.addColorStop(0, "rgba(0,0,0,0.4)"); eave.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = eave; ctx.fillRect(x + 4, wallY, w - 8, 18);
        ctx.strokeStyle = "rgba(27,21,48,0.7)";
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 4, wallY, w - 8, wallH);
        // Roof: shingles over the base colour, ridge highlight, eave shadow
        ctx.beginPath();
        ctx.moveTo(x - 6, y + h * 0.46);
        ctx.lineTo(x + 14, y - 10);
        ctx.lineTo(x + w - 14, y - 10);
        ctx.lineTo(x + w + 6, y + h * 0.46);
        ctx.closePath();
        ctx.save();
        ctx.clip();
        const rg = ctx.createLinearGradient(0, y - 10, 0, y + h * 0.46);
        rg.addColorStop(0, shadeColor(b.roof, 18)); rg.addColorStop(1, shadeColor(b.roof, -22));
        ctx.fillStyle = rg;
        ctx.fillRect(x - 8, y - 12, w + 16, h * 0.46 + 14);
        const rowH = 7;
        for (let r = 0, ry = y - 10; ry < y + h * 0.46; r++, ry += rowH) {
            ctx.fillStyle = "rgba(0,0,0,0.22)"; ctx.fillRect(x - 8, ry + rowH - 1.5, w + 16, 1.5);
            ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fillRect(x - 8, ry, w + 16, 1);
            for (let sx = x - 8 + (r % 2 ? 5 : 0); sx < x + w + 8; sx += 10) { ctx.fillStyle = "rgba(0,0,0,0.15)"; ctx.fillRect(sx, ry, 1, rowH - 1); }
        }
        ctx.globalAlpha = 0.25; ctx.fillStyle = texture(ctx, "concrete", { scale: 0.6 }); ctx.fillRect(x - 8, y - 12, w + 16, h * 0.46 + 14); ctx.globalAlpha = 1;
        ctx.restore();
        ctx.strokeStyle = "rgba(27,21,48,0.75)";
        ctx.stroke();
        ctx.fillStyle = shadeColor(b.roof, -35);
        ctx.fillRect(x + 14, y - 12, w - 28, 3);
        // Door
        const [dx, dy] = b.door;
        ctx.fillStyle = texture(ctx, "wood", { tint: "#9a6038", scale: 0.5, rotate: Math.PI / 2 });
        ctx.fillRect(dx * TS + 7, dy * TS + 2, 26, 38);
        ctx.fillStyle = "rgba(0,0,0,0.3)"; ctx.fillRect(dx * TS + 7, dy * TS + 2, 26, 4);
        ctx.strokeStyle = "#3a2414"; ctx.lineWidth = 2;
        ctx.strokeRect(dx * TS + 7, dy * TS + 2, 26, 38);
        ctx.fillStyle = "#e8c050"; ctx.beginPath(); ctx.arc(dx * TS + 28, dy * TS + 22, 2, 0, 7); ctx.fill();
        if (b.w >= 5) for (const wx of [x + 14, x + w - 38]) {
            const wy = y + h * 0.55, night = s!.time > 18 * 60;
            const gg = ctx.createLinearGradient(wx, wy, wx + 24, wy + 18);
            if (night) { gg.addColorStop(0, "#fff2b0"); gg.addColorStop(1, "#f0b040"); }
            else { gg.addColorStop(0, "#d8f0ff"); gg.addColorStop(0.5, "#7ab8e0"); gg.addColorStop(1, "#3a6a9a"); }
            ctx.fillStyle = gg; ctx.fillRect(wx, wy, 24, 18);
            if (!night) { ctx.fillStyle = "rgba(255,255,255,0.45)"; ctx.beginPath(); ctx.moveTo(wx + 3, wy + 15); ctx.lineTo(wx + 12, wy + 3); ctx.lineTo(wx + 16, wy + 3); ctx.lineTo(wx + 7, wy + 15); ctx.fill(); }
            ctx.strokeStyle = "#f8f4ec"; ctx.lineWidth = 2.5;
            ctx.strokeRect(wx, wy, 24, 18);
            ctx.beginPath(); ctx.moveTo(wx + 12, wy); ctx.lineTo(wx + 12, wy + 18); ctx.moveTo(wx, wy + 9); ctx.lineTo(wx + 24, wy + 9); ctx.stroke();
            ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.fillRect(wx - 2, wy + 18, 28, 3);
        }
        if (b.label) {
            ctx.font = canvasFont(14);
            const tw = ctx.measureText(b.label).width + 16;
            ctx.fillStyle = texture(ctx, "wood", { tint: "#f0d8b0", scale: 0.5 });
            ctx.beginPath();
            ctx.roundRect(x + w / 2 - tw / 2, y + h * 0.14, tw, 22, 4);
            ctx.fill();
            ctx.strokeStyle = "#4a2c18"; ctx.lineWidth = 2;
            ctx.stroke();
            ctx.fillStyle = "#2a1a10";
            ctx.textAlign = "center";
            ctx.fillText(b.label, x + w / 2, y + h * 0.14 + 16);
        }
    }

    function animal(k: AnimalKind, x: number, y: number, right: boolean): void {
        shadowBlob(x + (right ? 2 : -2), y + 34, k === "chicken" ? 12 : 22, 4, 0.3);
        ctx.save();
        ctx.translate(x, y);
        if (!right) ctx.scale(-1, 1);
        const body = (cx: number, cy: number, r: number, color: string): CanvasGradient => sphereGradient(ctx, cx, cy, r, color);
        if (k === "chicken") {
            ctx.fillStyle = "#e0a030"; ctx.fillRect(-3, 27, 2, 7); ctx.fillRect(3, 27, 2, 7);
            ctx.fillStyle = body(0, 20, 11, "#fbfaf4"); ctx.beginPath(); ctx.ellipse(0, 20, 11, 9, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "rgba(0,0,0,0.12)"; ctx.beginPath(); ctx.ellipse(-3, 21, 6, 4, 0.3, 0, Math.PI * 2); ctx.fill(); // wing
            ctx.fillStyle = "#f4f2ea"; ctx.beginPath(); ctx.moveTo(-10, 18); ctx.lineTo(-16, 10); ctx.lineTo(-8, 14); ctx.fill(); // tail
            ctx.fillStyle = body(8, 10, 6, "#fbfaf4"); ctx.beginPath(); ctx.arc(8, 10, 6, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#e23a3a"; ctx.beginPath(); ctx.arc(6, 4, 2.2, 0, 7); ctx.arc(9, 3.5, 2.2, 0, 7); ctx.fill();
            ctx.beginPath(); ctx.ellipse(12, 15, 1.6, 2.4, 0, 0, 7); ctx.fill();
            ctx.fillStyle = "#f59e0b"; ctx.beginPath(); ctx.moveTo(13, 9); ctx.lineTo(18, 11); ctx.lineTo(13, 13); ctx.fill();
            ctx.fillStyle = "#1b1530"; ctx.beginPath(); ctx.arc(10, 8.5, 1.2, 0, 7); ctx.fill();
        } else {
            ctx.fillStyle = "#3a3030"; for (const lx of [-16, -8, 6, 12]) ctx.fillRect(lx, 26, 4, 10);
            ctx.fillStyle = "#222"; for (const lx of [-16, -8, 6, 12]) ctx.fillRect(lx, 34, 4, 2);
            ctx.fillStyle = "#f6f4ee"; ctx.beginPath(); ctx.roundRect(-20, 6, 36, 22, 9); ctx.fill();
            ctx.save(); ctx.clip();
            ctx.fillStyle = "#2a2226"; ctx.beginPath(); ctx.ellipse(-8, 13, 7, 6, 0.3, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.ellipse(7, 21, 5, 5, 0, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.ellipse(-18, 22, 4, 6, 0, 0, Math.PI * 2); ctx.fill();
            const cg = ctx.createLinearGradient(0, 6, 0, 28);
            cg.addColorStop(0, "rgba(255,255,255,0.25)"); cg.addColorStop(1, "rgba(0,0,0,0.3)");
            ctx.fillStyle = cg; ctx.fillRect(-20, 6, 36, 22);
            ctx.restore();
            ctx.fillStyle = "#f9b8d8"; ctx.beginPath(); ctx.ellipse(-4, 28, 4, 2.5, 0, 0, 7); ctx.fill(); // udder
            ctx.strokeStyle = "#3a3030"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-20, 10); ctx.quadraticCurveTo(-25, 16, -23, 22); ctx.stroke(); // tail
            ctx.fillStyle = body(19, 8, 8, "#f6f4ee"); ctx.beginPath(); ctx.roundRect(12, 0, 14, 16, 5); ctx.fill();
            ctx.fillStyle = "#2a2226"; ctx.beginPath(); ctx.ellipse(14, 2, 4, 3, -0.5, 0, 7); ctx.fill(); // ear
            ctx.fillStyle = "#e8d8b0"; ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(15, -4); ctx.lineTo(18, 0); ctx.fill(); // horn
            ctx.fillStyle = "#f2a8c8"; ctx.beginPath(); ctx.roundRect(17, 9, 10, 7, 3); ctx.fill();
            ctx.fillStyle = "#7a4060"; ctx.beginPath(); ctx.arc(21, 12.5, 0.9, 0, 7); ctx.arc(24, 12.5, 0.9, 0, 7); ctx.fill();
            ctx.fillStyle = "#1b1530"; ctx.beginPath(); ctx.arc(20, 5, 1.3, 0, 7); ctx.fill();
        }
        ctx.restore();
    }

    function forageItem(x: number, y: number, item: string): void {
        const X = x * TS + 20, Y = y * TS + 26 + Math.sin(frames * 0.06 + x) * 1.5;
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.beginPath(); ctx.arc(X, Y, 13, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = GOODS[item].color;
        ctx.strokeStyle = "#1b1530";
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(X, Y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    function bubble(x: number, y: number): void {
        ctx.fillStyle = "#fff";
        ctx.strokeStyle = "#1b1530";
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.roundRect(x - 10, y - 18, 20, 18, 6); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#1b1530";
        ctx.font = canvasFont(12);
        ctx.textAlign = "center";
        ctx.fillText("…", x, y - 6);
    }

    function toolSwing(px: number, py: number): void {
        const t = TOOLS[s!.slot], k = me.swing / 14;
        ctx.save();
        ctx.translate(px + 20 + DX[me.d] * 16, py + 16 + DY[me.d] * 12);
        ctx.rotate((1 - k) * 1.2 - 0.6);
        ctx.font = "22px serif";
        ctx.textAlign = "center";
        ctx.fillText(t.icon, 0, 0);
        ctx.restore();
    }

    function weather(sn: number): void {
        if (!s!.rain && sn !== 3) return;
        ctx.fillStyle = sn === 3 ? "rgba(255,255,255,0.85)" : "rgba(180,210,255,0.55)";
        for (let i = 0; i < (sn === 3 ? 60 : 90); i++) {
            const x = (i * 97 + frames * (sn === 3 ? 0.6 : 5)) % W, y = (i * 53 + frames * (sn === 3 ? 1 : 9)) % H;
            if (sn === 3) ctx.fillRect(x, y, 3, 3); else ctx.fillRect(x, y, 2, 10);
        }
        if (s!.rain && sn !== 3) { ctx.fillStyle = "rgba(40,60,90,0.15)"; ctx.fillRect(0, 0, W, H); }
    }

    function hud(): void {
        const sv = s!, k = Math.max(1, Math.min(1.6, 640 / (canvas.clientWidth || W)));
        ctx.save();
        ctx.scale(k, k);
        ctx.fillStyle = "rgba(27,21,48,0.82)";
        ctx.beginPath(); ctx.roundRect(10, 10, 214, 58, 12); ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.font = canvasFont(15);
        ctx.textAlign = "left";
        ctx.fillText(`${SEASONS[season()]} ${dayOf()} · ${WEEKDAYS[sv.day % 7]} · ${clock()}`, 20, 32);
        ctx.fillStyle = "#fbbf24";
        ctx.fillText(`${sv.coins} coins`, 20, 54);
        ctx.fillStyle = "#0b0816";
        ctx.fillRect(116, 44, 96, 12);
        const e = sv.energy / maxEnergy();
        ctx.fillStyle = e > 0.3 ? "#4ade80" : "#f43f5e";
        ctx.fillRect(116, 44, 96 * e, 12);
        ctx.fillStyle = "#fff";
        ctx.font = canvasFont(10);
        ctx.fillText("⚡", 104, 54);
        ctx.restore();
        if (note.t > 0) {
            ctx.save();
            ctx.globalAlpha = Math.min(1, note.t / 20);
            ctx.font = canvasFont(17 * k);
            ctx.textAlign = "center";
            const w = ctx.measureText(note.text).width + 30;
            ctx.fillStyle = "rgba(27,21,48,0.85)";
            ctx.beginPath(); ctx.roundRect(W / 2 - w / 2, 80 * k, w, 32 * k, 10); ctx.fill();
            ctx.fillStyle = "#fff";
            ctx.fillText(note.text, W / 2, 80 * k + 22 * k);
            ctx.restore();
        }
    }

    // --- Input -----------------------------------------------------------------------------

    const onKeyDown = (e: KeyboardEvent): void => {
        if (!s || !playing || e.ctrlKey || e.metaKey || e.altKey) return;
        if (!popup.classList.contains("hidden")) {
            if (e.code === "KeyB" || e.code === "Escape") { if (card.querySelector("[data-do=close]")) close(); }
            return;
        }
        held.add(e.code);
        if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
        if (e.repeat) return;
        if (talking()) { if (/^(Space|Enter|KeyE|KeyZ)$/.test(e.code)) nextTalk(); return; }
        if (me.move > 0 && !/^Digit/.test(e.code)) { if (e.code === "Space" || e.code === "KeyE") pendingAct = e.code; return; }
        if (e.code === "Space" || e.code === "KeyJ") useTool();
        else if (e.code === "KeyE" || e.code === "Enter" || e.code === "KeyK") interact();
        else if (/^Digit[1-7]$/.test(e.code)) { s.slot = Number(e.code[5]) - 1; syncBar(); }
        else if (e.code === "KeyQ") { s.slot = (s.slot + 1) % TOOLS.length; syncBar(); }
        else if (e.code === "KeyB" || e.code === "KeyI") bag();
    };
    let pendingAct = "";
    const onKeyUp = (e: KeyboardEvent): void => { held.delete(e.code); };
    const onBlur = (): void => held.clear();
    const touch = createTouchPad(shadow, wrap, {
        left: { stick: { onMove: (x, y) => { pad.x = x; pad.y = y; } } },
        right: {
            buttons: [
                { label: "USE", aria: "Use tool", size: "main", onDown: () => { if (talking()) nextTalk(); else if (me.move === 0 && playing) useTool(); } },
                { label: "ACT", aria: "Talk, harvest or open", onDown: () => { if (talking()) nextTalk(); else if (me.move === 0 && playing) interact(); } },
            ],
        },
    });
    // Finish a key press made mid-step once the step ends.
    const actTimer = setInterval(() => {
        if (!pendingAct || me.move > 0) return;
        const code = pendingAct;
        pendingAct = "";
        if (code === "Space") useTool(); else interact();
    }, 30);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    const sync = setInterval(() => wrap.classList.toggle("walking", playing && popup.classList.contains("hidden") && !talking()), 100);

    title();
    render();

    if (new URLSearchParams(location.search).has("demo")) {
        Object.assign(window, {
            __fl: {
                get s() { return s; }, get farm() { return farm; }, get L() { return L.name; }, me, tick, sleep, useTool, interact, idx: (x: number, y: number) => y * FARM_W + x,
                go: (where: "farm" | "town", x: number, y: number, d: Dir) => go(where === "farm" ? farm : town, x, y, d), syncBar,
            },
        });
    }

    return () => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        clearInterval(sync);
        clearInterval(actTimer);
        if (playing) store();
        pause.destroy();
        touch.destroy();
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
