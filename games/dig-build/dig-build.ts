import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { playBoom, playFail, playPop, playSuccess, playThud } from "../../shared/sound";
import { createPause } from "../../shared/pause";
import { createTouchPad } from "../../shared/touch-pad";
import { loadKeep, storeKeep } from "../../shared/keep-save";
import { ITEMS, RECIPES, type Recipe } from "./items";
import { sphereGradient, texture, type TextureKind } from "../../shared/realism";
import { TILES, Tile, WH, WW, applyDiff, columnTop, diff, generate, solidAt, type World } from "./world";
import { markComplete } from "../../src/completion";

// Dig & Build: a side-on world to dig through, build in and survive. Craft
// better tools from deeper ores and beat the three bosses. The world is kept
// when you leave (only the tiles you change are saved).

// Flexible view: reshaped to fit the screen (see FlexShape).
let W = 800;
let H = 450;
const T = 20;
const STEP_MS = 1000 / 60;
const SAVE_ID = "dig-build";
const DAY = 60 * 60 * 6; // frames in a whole day
const REACH = 6 * T;
const SLOTS = 40;
const HOTBAR = 8;

type Slot = [string, number] | null;

interface Save {
    v: 1;
    seed: number;
    d: string;
    inv: Slot[];
    sel: number;
    armor: string;
    x: number; y: number;
    hp: number; max: number;
    time: number;
    beat: string[];
    won: boolean;
}

type EnemyKind = "slime" | "shambler" | "bat" | "skeleton" | "imp" | "king" | "colossus" | "wyrm" | "bone";
interface Enemy {
    k: EnemyKind;
    x: number; y: number; vx: number; vy: number; w: number; h: number;
    hp: number; max: number; ground: boolean; t: number; hurt: number;
    seg?: [number, number][];
}

const SPECS: Record<EnemyKind, { hp: number; dmg: number; w: number; h: number; fly: boolean; color: string; drop?: [string, number, number] }> = {
    slime: { hp: 22, dmg: 9, w: 22, h: 16, fly: false, color: "#60a5fa", drop: ["gel", 1, 3] },
    shambler: { hp: 50, dmg: 15, w: 16, h: 34, fly: false, color: "#65a30d" },
    bat: { hp: 18, dmg: 10, w: 18, h: 12, fly: true, color: "#6b5b95" },
    skeleton: { hp: 75, dmg: 21, w: 16, h: 34, fly: false, color: "#f5f0e1", drop: ["bone", 1, 3] },
    imp: { hp: 95, dmg: 27, w: 20, h: 22, fly: true, color: "#f97316", drop: ["ember", 1, 2] },
    king: { hp: 800, dmg: 22, w: 64, h: 50, fly: false, color: "#2563eb" },
    colossus: { hp: 1800, dmg: 32, w: 70, h: 70, fly: true, color: "#f5f0e1" },
    wyrm: { hp: 3400, dmg: 40, w: 30, h: 30, fly: true, color: "#ea580c" },
    bone: { hp: 1, dmg: 18, w: 12, h: 12, fly: true, color: "#f5f0e1" },
};
const BOSSES: Record<string, { kind: EnemyKind; name: string; drops: [string, number][] }> = {
    crown: { kind: "king", name: "Slime King", drops: [["royal", 1], ["gel", 30]] },
    idol: { kind: "colossus", name: "Bone Colossus", drops: [["ancient", 1], ["bone", 25]] },
    emberheart: { kind: "wyrm", name: "Molten Wyrm", drops: [["crystal", 20]] },
};

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const touchy = (): boolean => matchMedia("(pointer: coarse)").matches;

const TEMPLATE = `
<div class="page-shell">
    <h1>Dig &amp; Build</h1>
    <p id="hint">A / D move · W or Space jump · hold the mouse to dig, build or fight · 1–8 pick an item · E bag &amp; crafting</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div id="bar" class="bar hidden"></div>
        <div class="game-popup" id="popup"><div class="game-popup-card" id="card"></div></div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const wrap = $<HTMLDivElement>(shadow, ".canvas-wrap");
    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render(), { min: 0.6, max: 2.1, keep: "area", onShape: (w, h) => { W = w; H = h; } });
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const card = $<HTMLDivElement>(shadow, "#card");
    const bar = $<HTMLDivElement>(shadow, "#bar");

    let s = loadKeep<Save>(SAVE_ID);
    let world: World | null = null;
    let playing = false;
    let rafId: number | null = null;
    let last = 0;
    let acc = 0;
    let frames = 0;
    const me = { x: 0, y: 0, vx: 0, vy: 0, w: 14, h: 34, ground: false, face: 1, hurt: 0, swing: 0, calm: 0, climbing: false };
    let foes: Enemy[] = [];
    let boss: { e: Enemy; item: string } | null = null;
    const keys = new Set<string>();
    const pad = { x: 0, y: 0, jump: false };
    const aim = { x: 0, y: 0, down: false, on: false };
    let dig = { i: -1, t: 0 };
    let cool = 0;
    let note = { text: "", t: 0 };
    const pops: { x: number; y: number; text: string; t: number; color: string }[] = [];
    let cam = { x: 0, y: 0 };
    let zoom = 1.2;
    let saveTimer = 0;

    const pause = createPause(shadow, wrap, { isActive: () => playing && popup.classList.contains("hidden") });

    // --- Inventory ---------------------------------------------------------------

    const inv = (): Slot[] => s!.inv;
    const count = (id: string): number => inv().reduce((n, q) => n + (q && q[0] === id ? q[1] : 0), 0);
    function give(id: string, n = 1): boolean {
        const list = inv();
        for (const q of list) if (q && q[0] === id && ITEMS[id].kind !== "pick" && ITEMS[id].kind !== "sword" && ITEMS[id].kind !== "armor") { q[1] += n; return true; }
        const free = list.findIndex((q) => !q);
        if (free < 0) { say("Your bag is full!"); return false; }
        list[free] = [id, n];
        return true;
    }
    function take(id: string, n = 1): boolean {
        if (count(id) < n) return false;
        const list = inv();
        for (let i = list.length - 1; i >= 0 && n > 0; i--) {
            const q = list[i];
            if (!q || q[0] !== id) continue;
            const k = Math.min(n, q[1]);
            q[1] -= k;
            n -= k;
            if (!q[1]) list[i] = null;
        }
        return true;
    }
    const held = (): Slot => inv()[s!.sel];
    const say = (text: string): void => { note = { text, t: 160 }; };
    const pop = (x: number, y: number, text: string, color = "#fff"): void => { pops.push({ x, y, text, t: 55, color }); };
    const defence = (): number => (s!.armor ? ITEMS[s!.armor].power ?? 0 : 0);

    // --- Saving ------------------------------------------------------------------

    function store(): void {
        if (!s || !world) return;
        Object.assign(s, { d: diff(world), x: Math.round(me.x), y: Math.round(me.y) });
        storeKeep(SAVE_ID, s);
    }

    function newWorld(): void {
        const seed = Math.floor(Math.random() * 1e9);
        world = generate(seed);
        ground = null;
        const [sx, sy] = world.spawn;
        const list: Slot[] = new Array(SLOTS).fill(null);
        list[0] = ["wpick", 1];
        list[1] = ["wsword", 1];
        list[2] = ["torch", 8];
        s = { v: 1, seed, d: "", inv: list, sel: 0, armor: "", x: sx * T, y: (sy + 1) * T - me.h, hp: 100, max: 100, time: DAY * 0.3, beat: [], won: false };
        begin();
        say(touchy() ? "Hold a block to dig it. Chop a tree for wood, then open the bag 🎒 to craft." : "Hold the mouse on a block to dig it. Chop a tree for wood, then press E to craft.");
    }

    function loadWorld(): void {
        world = generate(s!.seed);
        ground = null;
        applyDiff(world, s!.d);
        begin();
    }

    function begin(): void {
        Object.assign(me, { x: s!.x, y: s!.y, vx: 0, vy: 0 });
        foes = [];
        boss = null;
        popup.classList.add("hidden");
        playing = true;
        syncBar();
        if (rafId === null) { last = 0; rafId = requestAnimationFrame(frame); }
    }

    // --- Menus ---------------------------------------------------------------------

    function screen(html: string, acts: Record<string, (el: HTMLElement) => void>, keep = false): void {
        const top = popup.scrollTop;
        card.innerHTML = html;
        popup.classList.remove("hidden");
        popup.scrollTop = keep ? top : 0;
        card.querySelectorAll<HTMLElement>("[data-do]").forEach((el) => el.addEventListener("click", () => { playPop(); acts[el.dataset.do!]?.(el); }));
    }
    const close = (): void => { popup.classList.add("hidden"); syncBar(); store(); };

    function title(): void {
        playing = false;
        bar.classList.add("hidden");
        screen(`
            <p class="big">Dig &amp; Build</p>
            <p class="small">Dig down, build up, craft better gear from deeper ores and beat the Slime King, the Bone Colossus and the Molten Wyrm.</p>
            ${s ? `<p>${s.beat.length} of 3 bosses beaten${s.won ? " · 🏆 World conquered" : ""}</p><div class="row"><button class="btn-danger" data-do="go">Continue</button><button data-do="new">New world</button></div>`
                : `<div class="row"><button class="btn-danger" data-do="new">Make a world</button></div>`}`, {
            go: loadWorld,
            new: () => (s ? sure() : newWorld()),
        });
        function sure(): void {
            screen(`<p class="big">Make a new world?</p><p>Your current world and everything in it will be erased.</p><div class="row"><button class="btn-danger" data-do="yes">Erase and start</button><button data-do="no">Keep it</button></div>`, { yes: newWorld, no: title });
        }
    }

    function icon(id: string): string {
        const it = ITEMS[id], k = it.kind;
        const sym = k === "pick" ? "⛏" : k === "sword" ? "🗡" : k === "armor" ? "🛡" : k === "potion" ? "🧪" : k === "summon" ? "✨" : "";
        return `<i class="ic ${k}" style="--c:${it.color}">${sym}</i>`;
    }

    function syncBar(): void {
        if (!s || !playing) { bar.classList.add("hidden"); return; }
        bar.classList.remove("hidden");
        bar.innerHTML = inv().slice(0, HOTBAR).map((q, i) => `<button class="slot${i === s!.sel ? " on" : ""}" data-slot="${i}" aria-label="${q ? esc(ITEMS[q[0]].name) : "Empty"}" title="${q ? esc(ITEMS[q[0]].name) : ""}">${q ? icon(q[0]) : ""}${q && q[1] > 1 ? `<small>${q[1]}</small>` : ""}</button>`).join("")
            + `<button class="slot bag" data-bag aria-label="Bag and crafting">🎒</button>`;
        bar.querySelectorAll<HTMLElement>("[data-slot]").forEach((el) => el.addEventListener("click", () => { s!.sel = Number(el.dataset.slot); syncBar(); }));
        bar.querySelector("[data-bag]")!.addEventListener("click", bag);
    }

    function nearStations(): Set<string> {
        const out = new Set<string>([""]), w = world!, cx = Math.floor((me.x + me.w / 2) / T), cy = Math.floor((me.y + me.h / 2) / T);
        for (let y = cy - 6; y <= cy + 6; y++) for (let x = cx - 6; x <= cx + 6; x++) {
            if (x < 0 || y < 0 || x >= WW || y >= WH) continue;
            const v = w.t[y * WW + x];
            if (v === Tile.BENCH) out.add("bench");
            if (v === Tile.FURNACE) out.add("furnace");
            if (v === Tile.ANVIL) out.add("anvil");
        }
        return out;
    }

    function bag(): void {
        if (!s || !playing) return;
        const sv = s, near = nearStations();
        const can = (r: Recipe): boolean => near.has(r.at) && Object.entries(r.needs).every(([k, n]) => count(k) >= n);
        const at = { "": "", bench: "Workbench", furnace: "Furnace", anvil: "Anvil" };
        const recipes = RECIPES.map((r, i) => ({ r, i })).sort((a, b) => Number(can(b.r)) - Number(can(a.r)));
        screen(`
            <div class="row"><b>❤ ${Math.ceil(sv.hp)}/${sv.max}</b><span>🛡 ${s.armor ? ITEMS[s.armor].name : "no armour"}</span><button data-do="close">Close ✕</button></div>
            <p class="small">Tap an item to swap it into the highlighted toolbar slot (${sv.sel + 1}).</p>
            <div class="inv">${inv().map((q, i) => `<button class="slot${i === sv.sel ? " on" : ""}${i < HOTBAR ? " hot" : ""}" data-do="slot" data-i="${i}" title="${q ? esc(ITEMS[q[0]].name) : ""}">${q ? icon(q[0]) : ""}${q && q[1] > 1 ? `<small>${q[1]}</small>` : ""}</button>`).join("")}</div>
            <div class="row">${held() && ITEMS[held()![0]].kind === "armor" ? `<button data-do="wear">Wear ${ITEMS[held()![0]].name}</button>` : ""}${held() ? `<button data-do="drop">Throw away ${ITEMS[held()![0]].name}</button>` : ""}</div>
            <p class="label">Crafting ${[...near].filter(Boolean).length ? `· near a ${[...near].filter(Boolean).map((q) => at[q as "bench"]).join(", ")}` : "· place a Workbench for more"}</p>
            <div class="craft">${recipes.map(({ r, i }) => {
                const ok = can(r), stationOk = near.has(r.at);
                return `<div class="rc${ok ? "" : " no"}">${icon(r.out)}<b>${ITEMS[r.out].name}${r.n > 1 ? ` ×${r.n}` : ""}</b>
                    <small>${Object.entries(r.needs).map(([k, n]) => `<span class="${count(k) >= n ? "" : "miss"}">${n} ${ITEMS[k].name}</span>`).join(", ")}${r.at ? ` · <span class="${stationOk ? "" : "miss"}">at ${at[r.at]}</span>` : ""}${ITEMS[r.out].about ? ` · ${ITEMS[r.out].about}` : ""}</small>
                    <button data-do="make" data-i="${i}"${ok ? "" : " disabled"}>Craft</button></div>`;
            }).join("")}</div>`, {
            close,
            slot: (el) => { const i = Number(el.dataset.i), list = inv(); [list[i], list[sv.sel]] = [list[sv.sel], list[i]]; if (i < HOTBAR && i !== sv.sel) sv.sel = i; bag(); },
            wear: () => { const q = held()!; const old = sv.armor; sv.armor = q[0]; inv()[sv.sel] = old ? [old, 1] : null; playSuccess(); bag(); },
            drop: () => { inv()[sv.sel] = null; bag(); },
            make: (el) => {
                const r = RECIPES[Number(el.dataset.i)];
                if (!can(r)) return;
                for (const [k, n] of Object.entries(r.needs)) take(k, n);
                give(r.out, r.n);
                playSuccess();
                bag();
            },
        }, true);
    }

    // --- World helpers ---------------------------------------------------------------

    const tileAt = (x: number, y: number): number => (x < 0 || y < 0 || x >= WW || y >= WH ? Tile.BEDROCK : world!.t[y * WW + x]);
    const solid = (x: number, y: number): boolean => solidAt(world!.t, x, y);
    function setTile(x: number, y: number, v: number): void {
        world!.t[y * WW + x] = v;
        world!.top[x] = columnTop(world!.t, x);
    }
    const boxHits = (x: number, y: number, w: number, h: number): boolean => {
        for (let ty = Math.floor(y / T); ty <= Math.floor((y + h - 0.01) / T); ty++) for (let tx = Math.floor(x / T); tx <= Math.floor((x + w - 0.01) / T); tx++) if (solid(tx, ty)) return true;
        return false;
    };
    const touches = (x: number, y: number, w: number, h: number, tile: number): boolean => {
        for (let ty = Math.floor(y / T); ty <= Math.floor((y + h - 0.01) / T); ty++) for (let tx = Math.floor(x / T); tx <= Math.floor((x + w - 0.01) / T); tx++) if (tileAt(tx, ty) === tile) return true;
        return false;
    };

    /** Moves a box through the world. Returns whether it hit a wall sideways. */
    function moveBox(b: { x: number; y: number; vx: number; vy: number; w: number; h: number; ground: boolean }, step: boolean): boolean {
        let wall = false;
        b.x += b.vx;
        if (boxHits(b.x, b.y, b.w, b.h)) {
            // Walk up single steps
            if (step && b.ground && !boxHits(b.x, b.y - T - 1, b.w, b.h)) b.y -= T + 0.5;
            else {
                if (b.vx > 0) b.x = Math.floor((b.x + b.w) / T) * T - b.w - 0.01;
                else b.x = Math.floor(b.x / T + 1) * T + 0.01;
                b.vx = 0;
                wall = true;
            }
        }
        b.y += b.vy;
        b.ground = false;
        if (boxHits(b.x, b.y, b.w, b.h)) {
            if (b.vy > 0) { b.y = Math.floor((b.y + b.h) / T) * T - b.h - 0.01; b.ground = true; }
            else b.y = Math.floor(b.y / T + 1) * T + 0.01;
            b.vy = 0;
        }
        b.x = Math.max(0, Math.min(WW * T - b.w, b.x));
        return wall;
    }

    // --- Player ------------------------------------------------------------------------

    function hurt(n: number, from: number): void {
        if (me.hurt > 0 || !s) return;
        const dmg = Math.max(1, Math.round(n - defence()));
        s.hp -= dmg;
        me.hurt = 40;
        me.calm = 0;
        me.vx = Math.sign(me.x - from || 1) * 5;
        me.vy = -4;
        pop(me.x + 7, me.y - 6, `-${dmg}`, "#f87171");
        playThud();
        if (s.hp <= 0) die();
    }

    function die(): void {
        const sv = s!, [sx, sy] = world!.spawn;
        playFail();
        sv.hp = sv.max;
        Object.assign(me, { x: sx * T, y: (sy + 1) * T - me.h - 40, vx: 0, vy: 0, hurt: 90 });
        // Make sure the spawn point is free.
        for (let y = sy - 2; y <= sy; y++) if (solid(sx, y)) setTile(sx, y, Tile.AIR);
        foes = [];
        if (boss) say(`The ${BOSSES[boss.item].name} got away…`);
        boss = null;
        screen(`<p class="big">You fainted!</p><p>You wake up back where you started. Everything you carry is safe.</p><div class="row"><button class="btn-danger" data-do="go">Get up</button></div>`, { go: close });
    }

    function physics(): void {
        const sv = s!;
        const left = keys.has("KeyA") || keys.has("ArrowLeft") || pad.x < -0.3, right = keys.has("KeyD") || keys.has("ArrowRight") || pad.x > 0.3;
        const up = keys.has("KeyW") || keys.has("ArrowUp") || keys.has("Space") || pad.jump || pad.y < -0.6, down = keys.has("KeyS") || keys.has("ArrowDown") || pad.y > 0.6;
        const run = 2.7;
        if (left) { me.vx = Math.max(-run, me.vx - 0.5); me.face = -1; }
        else if (right) { me.vx = Math.min(run, me.vx + 0.5); me.face = 1; }
        else me.vx *= me.ground ? 0.6 : 0.92;
        if (Math.abs(me.vx) < 0.05) me.vx = 0;
        const ladder = touches(me.x, me.y, me.w, me.h, Tile.LADDER);
        me.climbing = ladder && (up || down || me.climbing);
        if (!ladder) me.climbing = false;
        if (me.climbing) {
            me.vy = up ? -2.6 : down ? 2.6 : 0;
        } else {
            if (up && me.ground) { me.vy = -8.4; me.ground = false; }
            me.vy = Math.min(14, me.vy + 0.42);
        }
        const fall = me.vy;
        moveBox(me, true);
        if (me.ground && fall > 12.5 && !me.climbing) hurt((fall - 12.5) * 7 + defence(), me.x);
        if (touches(me.x, me.y, me.w, me.h, Tile.LAVA) && frames % 20 === 0) { me.hurt = 0; hurt(25 + defence(), me.x); }
        if (me.hurt > 0) me.hurt--;
        if (++me.calm > 180 && frames % 40 === 0 && sv.hp < sv.max) sv.hp = Math.min(sv.max, sv.hp + 1);
    }

    // --- Using things ----------------------------------------------------------------------

    function targetTile(): [number, number] | null {
        if (aim.on) return [Math.floor(aim.x / T), Math.floor(aim.y / T)];
        if (!keys.has("KeyJ") && !keys.has("KeyK")) return null;
        // Keyboard: the block in front, or below-front if that's empty.
        const tx = Math.floor((me.x + me.w / 2) / T) + me.face, ty = Math.floor((me.y + me.h - 4) / T);
        if (keys.has("ArrowDown") || keys.has("KeyS")) return [Math.floor((me.x + me.w / 2) / T), ty + 1];
        if (keys.has("ArrowUp") || keys.has("KeyW")) return [Math.floor((me.x + me.w / 2) / T), ty - 2];
        if (tileAt(tx, ty - 1) !== Tile.AIR) return [tx, ty - 1];
        if (tileAt(tx, ty) !== Tile.AIR) return [tx, ty];
        return [tx, ty + 1];
    }

    const acting = (): boolean => aim.down || keys.has("KeyJ") || keys.has("KeyK");

    function act(): void {
        if (cool > 0) cool--;
        if (me.swing > 0) me.swing--;
        if (!acting()) { dig.i = -1; return; }
        const q = held(), kind = q ? ITEMS[q[0]].kind : "sword";
        const tt = targetTile();
        if (!tt) return;
        const [tx, ty] = tt, cx = me.x + me.w / 2, cy = me.y + me.h / 2;
        const px = tx * T + T / 2, py = ty * T + T / 2;
        if (aim.on) me.face = aim.x < cx ? -1 : 1;
        if (kind === "sword" || (kind !== "pick" && foeNear(aim.on ? aim.x : cx + me.face * 30, aim.on ? aim.y : cy))) return swing(q ? ITEMS[q[0]].power ?? 5 : 4);
        if (kind === "pick") {
            if (Math.hypot(px - cx, py - cy) > REACH) { dig.i = -1; return; }
            if (foeNear(px, py)) return swing(4);
            const v = tileAt(tx, ty), info = TILES[v], i = ty * WW + tx, tool = ITEMS[q![0]];
            if (v === Tile.AIR || v === Tile.LAVA) { dig.i = -1; return; }
            if (!info.hard || info.tier > (tool.tier ?? 1)) { if (cool === 0) { say(info.hard ? `${info.name} needs a better pickaxe.` : `${info.name} can't be dug.`); cool = 60; } return; }
            if (dig.i !== i) dig = { i, t: 0 };
            dig.t += (tool.power ?? 1) / 60;
            me.swing = me.swing || 16;
            if (frames % 12 === 0) playPop();
            if (dig.t >= info.hard) {
                dig.i = -1;
                setTile(tx, ty, Tile.AIR);
                if (v === Tile.HEART) {
                    if (s!.max < 200) { s!.max += 20; s!.hp = s!.max; pop(px, py, "+20 max health!", "#f43f5e"); playSuccess(); }
                    else give("heart");
                } else if (info.drop && give(info.drop)) pop(px, py, `+1 ${ITEMS[info.drop].name}`, "#fde68a");
                // Things standing on the block fall with it.
                const above = tileAt(tx, ty - 1);
                if (([Tile.TORCH, Tile.MUSHROOM, Tile.BENCH, Tile.FURNACE, Tile.ANVIL] as number[]).includes(above)) { setTile(tx, ty - 1, Tile.AIR); give(TILES[above].drop); }
                syncBar();
                playThud();
            }
            return;
        }
        if (cool > 0) return;
        if (kind === "block") {
            if (Math.hypot(px - cx, py - cy) > REACH) return;
            const v = tileAt(tx, ty);
            if (v !== Tile.AIR && v !== Tile.LAVA) return;
            const tile = ITEMS[q![0]].tile!;
            const needsFloor = tile === Tile.TORCH || tile === Tile.BENCH || tile === Tile.FURNACE || tile === Tile.ANVIL;
            const touching = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => { const n = tileAt(tx + a, ty + b); return n !== Tile.AIR && n !== Tile.LAVA; });
            if (!touching || (needsFloor && !solid(tx, ty + 1) && !(tile === Tile.TORCH && (solid(tx - 1, ty) || solid(tx + 1, ty))))) { say("It needs something to rest against."); cool = 20; return; }
            if (TILES[tile].solid) {
                const box = { x: tx * T, y: ty * T, w: T, h: T }, hit = (o: { x: number; y: number; w: number; h: number }): boolean => o.x < box.x + box.w && o.x + o.w > box.x && o.y < box.y + box.h && o.y + o.h > box.y;
                if (hit(me) || foes.some(hit)) return;
            }
            setTile(tx, ty, tile);
            take(q![0]);
            cool = 7;
            syncBar();
            playPop();
        } else if (kind === "potion") {
            if (s!.hp >= s!.max) { say("You're already at full health."); cool = 40; return; }
            take(q![0]);
            s!.hp = Math.min(s!.max, s!.hp + (ITEMS[q![0]].power ?? 50));
            pop(cx, me.y - 8, `+${ITEMS[q![0]].power}`, "#4ade80");
            playSuccess();
            cool = 50;
            syncBar();
        } else if (kind === "summon") {
            cool = 60;
            summon(q![0]);
        } else if (kind === "armor") {
            cool = 30;
            const old = s!.armor;
            s!.armor = q![0];
            inv()[s!.sel] = old ? [old, 1] : null;
            say(`You put on the ${ITEMS[q![0]].name}.`);
            syncBar();
        } else { cool = 40; say(`${ITEMS[q![0]].name} is for crafting. Open the bag to make things.`); }
    }

    function foeNear(x: number, y: number): boolean {
        return foes.some((f) => x > f.x - 12 && x < f.x + f.w + 12 && y > f.y - 12 && y < f.y + f.h + 12) || (!!boss?.e.seg && boss.e.seg.some(([a, b]) => Math.hypot(a - x, b - y) < 24));
    }

    function swing(dmg: number): void {
        if (me.swing > 0) return;
        me.swing = 18;
        const cx = me.x + me.w / 2, cy = me.y + me.h / 2, r = 56;
        playPop();
        for (const f of foes) {
            const fx = f.x + f.w / 2, fy = f.y + f.h / 2;
            let close = Math.hypot(fx - cx, fy - cy) < r + Math.max(f.w, f.h) / 2 && Math.sign(fx - cx || me.face) === me.face;
            if (f.seg) for (const [a, b] of f.seg) if (Math.hypot(a - cx, b - cy) < r + 16) close = true;
            if (!close || f.hurt > 0) continue;
            const hit = Math.round(dmg * (0.9 + Math.random() * 0.2));
            f.hp -= hit;
            f.hurt = 10;
            if (!f.seg && f.k !== "king" && f.k !== "colossus") { f.vx = me.face * 4; f.vy = -3; }
            pop(fx, f.y, `${hit}`, "#fff");
            if (f.hp <= 0) kill(f);
        }
        foes = foes.filter((f) => f.hp > 0);
    }

    function kill(f: Enemy): void {
        const spec = SPECS[f.k];
        playThud();
        if (spec.drop) { const [id, a, b] = spec.drop; const n = a + Math.floor(Math.random() * (b - a + 1)); give(id, n); pop(f.x + f.w / 2, f.y - 10, `+${n} ${ITEMS[id].name}`, "#fde68a"); }
        if (boss && boss.e === f) {
            const b = BOSSES[boss.item];
            for (const [id, n] of b.drops) give(id, n);
            if (!s!.beat.includes(boss.item)) s!.beat.push(boss.item);
            boss = null;
            foes = foes.filter((q) => q.k !== "bone");
            playBoom();
            playSuccess();
            if (f.k === "wyrm") {
                const first = !s!.won;
                s!.won = true;
                store();
                markComplete();
                screen(`<p class="big">🏆 World conquered!</p><p>The Molten Wyrm crumbles into glowing crystal. ${first ? "You've beaten all three bosses: the world is yours." : "Beaten again!"}</p><p class="small">Keep building. The world is saved.</p><div class="row"><button class="btn-danger" data-do="go">Keep playing</button></div>`, { go: close });
            } else say(`You beat the ${b.name}! It dropped ${b.drops.map(([id, n]) => `${n} ${ITEMS[id].name}`).join(" and ")}.`);
            syncBar();
        }
    }

    function summon(item: string): void {
        const ty = (me.y + me.h) / T, b = BOSSES[item];
        if (boss) { say(`The ${BOSSES[boss.item].name} is already here!`); return; }
        if (item === "crown" && ty > world!.top[Math.floor(me.x / T)] + 3) { say("Use the Slime Crown up on the surface."); return; }
        if (item === "idol" && ty < 90) { say("The Bone Idol only wakes deep underground."); return; }
        if (item === "emberheart" && ty < WH - 35) { say("Take the Ember Heart down to the lava at the bottom of the world."); return; }
        take(item);
        const k = b.kind, spec = SPECS[k];
        const e: Enemy = { k, x: me.x + (Math.random() < 0.5 ? -1 : 1) * 260, y: me.y - (spec.fly ? 160 : 120), vx: 0, vy: 0, w: spec.w, h: spec.h, hp: spec.hp, max: spec.hp, ground: false, t: 0, hurt: 0 };
        if (k === "king") { e.x = me.x + 200; e.y = me.y - 200; while (boxHits(e.x, e.y, e.w, e.h) && e.y > 0) e.y -= T; }
        if (k === "wyrm") { e.y = me.y + 300; e.seg = Array.from({ length: 16 }, () => [e.x, e.y]); }
        foes.push(e);
        boss = { e, item };
        playBoom();
        say(`${b.name} has awoken!`);
        syncBar();
    }

    // --- Enemies ----------------------------------------------------------------------------

    const night = (): boolean => { const f = (s!.time % DAY) / DAY; return f > 0.7 || f < 0.05; };

    function spawn(): void {
        if (frames % 70 || foes.filter((f) => f.k !== "bone" && f !== boss?.e).length >= 6) return;
        const side = Math.random() < 0.5 ? -1 : 1, tx = Math.floor((me.x + side * (W / zoom / 2 + 60 + Math.random() * 120)) / T);
        if (tx < 1 || tx >= WW - 1) return;
        const pty = Math.floor(me.y / T), depth = pty - world!.top[Math.floor(me.x / T)];
        let k: EnemyKind;
        if (depth < 8) k = night() ? (Math.random() < 0.7 ? "shambler" : "slime") : Math.random() < 0.55 ? "slime" : "slime";
        else if (pty < 95) k = Math.random() < 0.5 ? "bat" : "slime";
        else if (pty < WH - 35) k = Math.random() < 0.55 ? "skeleton" : "bat";
        else k = Math.random() < 0.55 ? "imp" : "skeleton";
        if (depth < 8 && !night() && Math.random() < 0.5) return;
        const spec = SPECS[k];
        // Find standing room near the player's height.
        for (let dy = -8; dy <= 8; dy++) {
            const ty = pty + dy;
            if (ty < 1 || ty >= WH - 2) continue;
            const air = !solid(tx, ty) && !solid(tx, ty - 1) && tileAt(tx, ty) !== Tile.LAVA;
            if (air && (spec.fly || solid(tx, ty + 1))) {
                if (depth >= 8 && world!.top[tx] > ty) continue; // don't drop surface monsters into caves from the sky
                foes.push({ k, x: tx * T + 2, y: (ty + 1) * T - spec.h - 0.5, vx: 0, vy: 0, w: spec.w, h: spec.h, hp: spec.hp, max: spec.hp, ground: false, t: Math.floor(Math.random() * 100), hurt: 0 });
                return;
            }
        }
    }

    function foesStep(): void {
        const cx = me.x + me.w / 2, cy = me.y + me.h / 2;
        for (const f of foes) {
            f.t++;
            if (f.hurt > 0) f.hurt--;
            const fx = f.x + f.w / 2, fy = f.y + f.h / 2, dx = cx - fx, dy = cy - fy, dist = Math.hypot(dx, dy), dir = Math.sign(dx) || 1;
            switch (f.k) {
                case "slime":
                case "king": {
                    if (f.ground) {
                        f.vx *= 0.7;
                        const every = f.k === "king" ? 80 : 70;
                        if (f.t % every === 0 && dist < 700) { f.vx = dir * (f.k === "king" ? 4.2 : 2.4); f.vy = f.k === "king" ? -11 : -7; }
                    }
                    f.vy = Math.min(14, f.vy + 0.4);
                    moveBox(f, false);
                    if (f.k === "king" && (f.hp < f.max * 0.66 && f.t % 400 === 0)) for (let i = 0; i < 2; i++) foes.push({ k: "slime", x: f.x + i * 30, y: f.y, vx: (i ? 3 : -3), vy: -6, w: 22, h: 16, hp: 22, max: 22, ground: false, t: 0, hurt: 0 });
                    break;
                }
                case "shambler":
                case "skeleton": {
                    const speed = f.k === "skeleton" ? 1.6 : 1.1;
                    if (dist < 600) f.vx += (dir * speed - f.vx) * 0.1;
                    f.vy = Math.min(14, f.vy + 0.42);
                    const wall = moveBox(f, true);
                    if (wall && f.ground) f.vy = -7.5;
                    break;
                }
                case "bat":
                case "imp": {
                    const sp = f.k === "imp" ? 2.4 : 2;
                    f.vx += ((dx / (dist || 1)) * sp - f.vx) * 0.05;
                    f.vy += ((dy / (dist || 1)) * sp + Math.sin(f.t * 0.1) * 1.2 - f.vy) * 0.05;
                    f.ground = false;
                    moveBox(f, false);
                    break;
                }
                case "colossus": {
                    const phase = f.t % 300;
                    if (phase < 220) { f.vx += ((cx + Math.sin(f.t * 0.02) * 150 - fx) * 0.02 - f.vx) * 0.05; f.vy += ((cy - 85 - fy) * 0.02 - f.vy) * 0.05; }
                    else if (phase === 220) { f.vx = (dx / dist) * 9; f.vy = (dy / dist) * 9; }
                    f.x += f.vx;
                    f.y += f.vy;
                    if (f.t % 80 === 0) for (const a of [-0.25, 0, 0.25]) {
                        const ang = Math.atan2(dy, dx) + a;
                        foes.push({ k: "bone", x: fx, y: fy, vx: Math.cos(ang) * 5, vy: Math.sin(ang) * 5, w: 12, h: 12, hp: 1, max: 1, ground: false, t: 0, hurt: 0 });
                    }
                    break;
                }
                case "wyrm": {
                    const want = Math.atan2(dy, dx), cur = Math.atan2(f.vy, f.vx);
                    let turn = want - cur;
                    while (turn > Math.PI) turn -= Math.PI * 2;
                    while (turn < -Math.PI) turn += Math.PI * 2;
                    const ang = cur + Math.max(-0.05, Math.min(0.05, turn)), sp = f.hp < f.max / 2 ? 7.5 : 6;
                    f.vx = Math.cos(ang) * sp;
                    f.vy = Math.sin(ang) * sp;
                    if (!f.vx && !f.vy) f.vy = -sp;
                    f.x += f.vx;
                    f.y += f.vy;
                    let [px, py] = [f.x + f.w / 2, f.y + f.h / 2];
                    for (const sg of f.seg!) {
                        const d = Math.hypot(sg[0] - px, sg[1] - py);
                        if (d > 24) { sg[0] = px + ((sg[0] - px) / d) * 24; sg[1] = py + ((sg[1] - py) / d) * 24; }
                        [px, py] = sg;
                    }
                    if (f.t % 6 === 0 && Math.random() < 0.5) pops.push({ x: f.x + 15, y: f.y + 15, text: "•", t: 20, color: "#fb923c" });
                    break;
                }
                case "bone":
                    f.x += f.vx;
                    f.y += f.vy;
                    if (f.t > 200 || boxHits(f.x, f.y, f.w, f.h)) f.hp = 0;
                    break;
            }
            // Touching the player
            const hitMe = (x: number, y: number, w: number, h: number): boolean => x < me.x + me.w && x + w > me.x && y < me.y + me.h && y + h > me.y;
            if (hitMe(f.x, f.y, f.w, f.h) || (f.seg && f.seg.some(([a, b]) => hitMe(a - 13, b - 13, 26, 26)))) {
                hurt(SPECS[f.k].dmg, fx);
                if (f.k === "bone") f.hp = 0;
            }
            if (touches(f.x, f.y, f.w, f.h, Tile.LAVA) && !["imp", "wyrm", "colossus", "bone"].includes(f.k) && f.t % 20 === 0) f.hp -= 10;
        }
        // Wander off or despawn when far away.
        foes = foes.filter((f) => f.hp > 0 && (f === boss?.e || Math.hypot(f.x - me.x, f.y - me.y) < 1400));
        if (boss && Math.hypot(boss.e.x - me.x, boss.e.y - me.y) > 2400) { say(`The ${BOSSES[boss.item].name} lost interest.`); foes = foes.filter((f) => f !== boss!.e); boss = null; }
    }

    // --- Loop ------------------------------------------------------------------------------

    function tick(): void {
        frames++;
        const sv = s!;
        sv.time++;
        if (note.t > 0) note.t--;
        for (const p of pops) { p.t--; p.y -= 0.5; }
        while (pops.length && pops[0].t <= 0) pops.shift();
        physics();
        act();
        spawn();
        foesStep();
        if (++saveTimer > 600) { saveTimer = 0; store(); }
    }

    function frame(now: number): void {
        rafId = requestAnimationFrame(frame);
        const running = playing && popup.classList.contains("hidden") && !pause.paused;
        if (!running) { last = 0; if (world) render(); return; }
        if (!last) last = now;
        acc += Math.min(now - last, 100);
        last = now;
        while (acc >= STEP_MS && playing && popup.classList.contains("hidden")) { tick(); acc -= STEP_MS; }
        render();
    }

    // --- Drawing ---------------------------------------------------------------------------

    const light = new Float32Array(80 * 60);
    let ground: Int16Array | null = null;
    /** The original ground line, for drawing the dark wall behind tunnels. */
    const groundAt = (x: number): number => {
        if (!ground) { ground = new Int16Array(WW); for (let i = 0; i < WW; i++) { let y = columnTop(world!.base, i); while (y < WH && !TILES[world!.base[y * WW + i]].solid) y++; ground[i] = y; } }
        return ground[x];
    };

    const shadeCan = document.createElement("canvas"), shadeCtx = shadeCan.getContext("2d")!;

    function render(): void {
        if (!world || !s) { ctx.fillStyle = "#1b1530"; ctx.fillRect(0, 0, W, H); return; }
        zoom = canvas.clientWidth && canvas.clientWidth < 600 ? 1.55 : 1.25;
        const vw = W / zoom, vh = H / zoom;
        cam.x = Math.max(0, Math.min(WW * T - vw, me.x + me.w / 2 - vw / 2));
        cam.y = Math.max(0, Math.min(WH * T - vh, me.y + me.h / 2 - vh / 2));
        const day = (s.time % DAY) / DAY, sun = day < 0.05 ? day / 0.05 : day < 0.65 ? 1 : day < 0.75 ? 1 - (day - 0.65) / 0.1 : 0;
        const sky = ctx.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, sun > 0.5 ? "#7cc3f0" : sun > 0 ? "#e98a6b" : "#0f1638");
        sky.addColorStop(1, sun > 0.5 ? "#c8e9fb" : sun > 0 ? "#f4c08a" : "#232a52");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);
        if (sun > 0) { // soft sun glow and two layers of hazy hills, scrolling slower than the world
            ctx.save();
            ctx.globalAlpha = sun;
            const sg = ctx.createRadialGradient(W * 0.78, H * 0.18, 0, W * 0.78, H * 0.18, 160);
            sg.addColorStop(0, "rgba(255,250,220,0.9)"); sg.addColorStop(0.15, "rgba(255,240,200,0.5)"); sg.addColorStop(1, "rgba(255,240,200,0)");
            ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H);
            const horizon = (world.top[Math.floor((me.x + 7) / T)] * T - cam.y) * zoom;
            for (const [par, amp, col, off] of [[0.15, 50, "rgba(120,160,190,0.55)", 0], [0.35, 34, "rgba(90,140,110,0.6)", 40]] as const) {
                ctx.fillStyle = col;
                ctx.beginPath(); ctx.moveTo(0, H);
                for (let px = 0; px <= W; px += 8) { const wx = px + cam.x * zoom * par; ctx.lineTo(px, horizon - off + 10 - amp * (0.5 + 0.3 * Math.sin(wx * 0.006) + 0.2 * Math.sin(wx * 0.017 + 1))); }
                ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
            }
            ctx.restore();
        }
        ctx.save();
        ctx.scale(zoom, zoom);
        ctx.translate(-Math.round(cam.x), -Math.round(cam.y));
        const x0 = Math.max(0, Math.floor(cam.x / T)), x1 = Math.min(WW - 1, Math.ceil((cam.x + vw) / T));
        const y0 = Math.max(0, Math.floor(cam.y / T)), y1 = Math.min(WH - 1, Math.ceil((cam.y + vh) / T));
        computeLight(x0, y0, x1, y1, 4 + sun * 11);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) drawTile(x, y);
        // Digging cracks and the target box
        const tt = targetTile();
        if (tt && playing) {
            const [tx, ty] = tt, cx = me.x + me.w / 2, cy = me.y + me.h / 2, far = Math.hypot(tx * T + 10 - cx, ty * T + 10 - cy) > REACH;
            ctx.strokeStyle = far ? "rgba(255,255,255,0.25)" : "rgba(255,255,255,0.8)";
            ctx.lineWidth = 1.5;
            ctx.strokeRect(tx * T + 0.5, ty * T + 0.5, T - 1, T - 1);
            if (dig.i === ty * WW + tx) {
                const k = dig.t / TILES[tileAt(tx, ty)].hard;
                ctx.strokeStyle = "rgba(0,0,0,0.7)";
                ctx.beginPath();
                for (let i = 0; i < Math.ceil(k * 5); i++) { ctx.moveTo(tx * T + 10, ty * T + 10); ctx.lineTo(tx * T + 10 + Math.cos(i * 2.4) * 9, ty * T + 10 + Math.sin(i * 2.4) * 9); }
                ctx.stroke();
            }
        }
        for (const f of foes) drawFoe(f);
        drawMe();
        for (const p of pops) {
            ctx.globalAlpha = Math.min(1, p.t / 15);
            ctx.font = canvasFont(11);
            ctx.textAlign = "center";
            ctx.lineWidth = 3;
            ctx.strokeStyle = "#1b1530";
            ctx.strokeText(p.text, p.x, p.y);
            ctx.fillStyle = p.color;
            ctx.fillText(p.text, p.x, p.y);
        }
        ctx.globalAlpha = 1;
        // Darkness
        const lw = x1 - x0 + 1;
        // One pixel per tile, scaled up with smoothing: soft light falloff, no seams.
        const lh = y1 - y0 + 1;
        if (shadeCan.width !== lw || shadeCan.height !== lh) { shadeCan.width = lw; shadeCan.height = lh; }
        const img = shadeCtx.createImageData(lw, lh);
        for (let i = 0; i < lw * lh; i++) {
            const a = Math.pow(1 - Math.min(15, light[i]) / 15, 1.3) * 0.96;
            img.data[i * 4] = 6; img.data[i * 4 + 1] = 4; img.data[i * 4 + 2] = 14; img.data[i * 4 + 3] = Math.round(a * 255);
        }
        shadeCtx.putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(shadeCan, x0 * T, y0 * T, lw * T, lh * T);
        ctx.restore();
        hud();
    }

    function computeLight(x0: number, y0: number, x1: number, y1: number, sky: number): void {
        const w = world!, lw = x1 - x0 + 1, lh = y1 - y0 + 1;
        const at = (x: number, y: number): number => (y - y0) * lw + (x - x0);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const v = w.t[y * WW + x];
            light[at(x, y)] = Math.max(TILES[v].light, y < w.top[x] ? sky : 0);
        }
        const px = Math.floor((me.x + me.w / 2) / T), py = Math.floor((me.y + me.h / 2) / T);
        if (px >= x0 && px <= x1 && py >= y0 && py <= y1) light[at(px, py)] = Math.max(light[at(px, py)], 9);
        const cost = (x: number, y: number): number => (TILES[w.t[y * WW + x]].solid ? 3 : 1);
        for (let pass = 0; pass < 2; pass++) {
            for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
                const i = at(x, y), c = cost(x, y);
                if (x > x0) light[i] = Math.max(light[i], light[i - 1] - c);
                if (y > y0) light[i] = Math.max(light[i], light[i - lw] - c);
            }
            for (let y = y1; y >= y0; y--) for (let x = x1; x >= x0; x--) {
                const i = at(x, y), c = cost(x, y);
                if (x < x1) light[i] = Math.max(light[i], light[i + 1] - c);
                if (y < y1) light[i] = Math.max(light[i], light[i + lw] - c);
            }
        }
        void lh;
    }

    // Real material per block: texture (world-anchored so blocks join up) and tint.
    const MAT: Partial<Record<number, { kind: TextureKind; tint?: string; scale?: number; rotate?: number }>> = {
        [Tile.DIRT]: { kind: "dirt", tint: "#e0a878", scale: 0.45 },
        [Tile.GRASS]: { kind: "dirt", tint: "#e0a878", scale: 0.45 },
        [Tile.STONE]: { kind: "rock", tint: "#d0d4dc", scale: 0.5 },
        [Tile.SAND]: { kind: "sand", scale: 0.45 },
        [Tile.LOG]: { kind: "wood", tint: "#e8b080", scale: 0.35, rotate: Math.PI / 2 },
        [Tile.PLANKS]: { kind: "wood", tint: "#f0c080", scale: 0.35 },
        [Tile.COAL]: { kind: "rock", tint: "#b8bcc4", scale: 0.5 },
        [Tile.COPPER]: { kind: "rock", tint: "#d0d4dc", scale: 0.5 },
        [Tile.IRON]: { kind: "rock", tint: "#d0d4dc", scale: 0.5 },
        [Tile.GOLD]: { kind: "rock", tint: "#d0d4dc", scale: 0.5 },
        [Tile.CRYSTAL]: { kind: "rock", tint: "#a090d0", scale: 0.5 },
        [Tile.BEDROCK]: { kind: "rock", tint: "#504c5c", scale: 0.6 },
        [Tile.BRICK]: { kind: "rock", tint: "#e0e0e8", scale: 0.35 },
    };
    const ORE: Partial<Record<number, string>> = { [Tile.COAL]: "#22252c", [Tile.COPPER]: "#e08a4a", [Tile.IRON]: "#e0cbb8", [Tile.GOLD]: "#facc15", [Tile.CRYSTAL]: "#c084fc" };
    const openAt = (x: number, y: number): boolean => x >= 0 && x < WW && y >= 0 && y < WH && !TILES[world!.t[y * WW + x]].solid;

    function drawTile(x: number, y: number): void {
        const w = world!, v = w.t[y * WW + x], X = x * T, Y = y * T, info = TILES[v], h = (x * 73856093) ^ (y * 19349663);
        const S = T + 0.5; // a hair of overlap hides seams at fractional zoom
        // Back wall underground: dim earth or stone
        if (!info.solid && y > groundAt(x)) {
            ctx.fillStyle = texture(ctx, y > 95 ? "rock" : "dirt", { tint: y > 95 ? "#5a5464" : "#7a5a48", scale: 0.45 });
            ctx.fillRect(X, Y, S, S);
            ctx.fillStyle = "rgba(10,6,16,0.45)";
            ctx.fillRect(X, Y, S, S);
        }
        if (v === Tile.AIR) return;
        const mat = MAT[v];
        if (mat) {
            ctx.fillStyle = texture(ctx, mat.kind, { tint: mat.tint, scale: mat.scale, rotate: mat.rotate });
            ctx.fillRect(X, Y, S, S);
            const ore = ORE[v];
            if (ore) { // gem-like nuggets with a glint
                for (let k = 0; k < 4; k++) {
                    const ox = X + 3 + ((h >>> (k * 5)) & 13), oy = Y + 3 + ((h >>> (k * 5 + 3)) & 13), r = 1.8 + ((h >>> (k * 3)) & 1);
                    ctx.fillStyle = "rgba(0,0,0,0.35)";
                    ctx.beginPath(); ctx.arc(ox + 0.7, oy + 0.9, r + 0.6, 0, Math.PI * 2); ctx.fill();
                    ctx.fillStyle = v === Tile.COAL ? ore : sphereGradient(ctx, ox, oy, r + 0.5, ore);
                    ctx.beginPath(); ctx.moveTo(ox - r, oy); ctx.lineTo(ox - r * 0.3, oy - r); ctx.lineTo(ox + r, oy - r * 0.4); ctx.lineTo(ox + r * 0.6, oy + r); ctx.lineTo(ox - r * 0.5, oy + r * 0.8); ctx.closePath(); ctx.fill();
                }
                if (v === Tile.CRYSTAL) { ctx.fillStyle = `rgba(200,150,255,${0.12 + Math.sin(frames * 0.05 + x) * 0.06})`; ctx.fillRect(X, Y, S, S); }
            }
            if (v === Tile.PLANKS) {
                ctx.fillStyle = "rgba(60,30,10,0.4)"; ctx.fillRect(X, Y + 9.5, T, 1); ctx.fillRect(X, Y + T - 0.5, T, 0.5);
                ctx.fillRect(X + ((x & 1) ? 6 : 14), Y, 1, 9.5); ctx.fillRect(X + ((x & 1) ? 15 : 3), Y + 10.5, 1, 9.5);
                ctx.fillStyle = "rgba(255,230,180,0.2)"; ctx.fillRect(X, Y + 10.5, T, 1);
                ctx.fillStyle = "#3a2414"; ctx.fillRect(X + 2, Y + 2, 1, 1); ctx.fillRect(X + 17, Y + 12, 1, 1);
            } else if (v === Tile.BRICK) {
                ctx.fillStyle = "rgba(40,40,50,0.55)";
                ctx.fillRect(X, Y + 9.5, T, 1); ctx.fillRect(X, Y + T - 0.5, T, 0.5);
                const off = (y & 1) ? 0 : 10;
                ctx.fillRect(X + off, Y, 1, 9.5); ctx.fillRect(X + ((off + 10) % 20), Y + 10, 1, 10);
                ctx.fillStyle = "rgba(255,255,255,0.15)"; ctx.fillRect(X, Y, T, 1); ctx.fillRect(X, Y + 10.5, T, 1);
            } else if (v === Tile.LOG) {
                ctx.fillStyle = "rgba(40,20,8,0.35)"; for (const lx of [3, 9, 15]) ctx.fillRect(X + lx, Y, 1.2, S);
                const lg = ctx.createLinearGradient(X, 0, X + T, 0);
                lg.addColorStop(0, "rgba(255,220,180,0.15)"); lg.addColorStop(1, "rgba(0,0,0,0.35)");
                ctx.fillStyle = lg; ctx.fillRect(X, Y, S, S);
            }
            if (v === Tile.GRASS) {
                const gg = ctx.createLinearGradient(0, Y, 0, Y + 7);
                gg.addColorStop(0, "#7ad65a"); gg.addColorStop(1, "#3f8f34");
                ctx.fillStyle = gg;
                ctx.beginPath(); ctx.moveTo(X, Y);
                for (let k = 0; k <= 5; k++) ctx.lineTo(X + k * 4, Y + 5 + (((h >>> k) & 3) * 1.2));
                ctx.lineTo(X + S, Y); ctx.closePath(); ctx.fill();
                if (openAt(x, y - 1)) { // blades poking up
                    ctx.strokeStyle = "#5ab842"; ctx.lineWidth = 1;
                    ctx.beginPath();
                    for (let k = 0; k < 4; k++) { const bx = X + 2 + ((h >>> (k * 4)) & 15); ctx.moveTo(bx, Y + 1); ctx.lineTo(bx + (k % 2 ? 1 : -1), Y - 2 - (k & 1) * 1.5); }
                    ctx.stroke();
                }
            }
            // Edges that face open air: lit from above-left, shaded below-right
            if (info.solid) {
                if (openAt(x, y - 1) && v !== Tile.GRASS) { ctx.fillStyle = "rgba(255,255,255,0.22)"; ctx.fillRect(X, Y, S, 1.5); }
                if (openAt(x - 1, y)) { ctx.fillStyle = "rgba(255,255,255,0.12)"; ctx.fillRect(X, Y, 1.5, S); }
                if (openAt(x, y + 1)) { ctx.fillStyle = "rgba(0,0,0,0.35)"; ctx.fillRect(X, Y + T - 2, S, 2); }
                if (openAt(x + 1, y)) { ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.fillRect(X + T - 1.5, Y, 1.5, S); }
            }
            return;
        }
        if (v === Tile.GLASS) {
            ctx.fillStyle = "rgba(190,230,245,0.35)"; ctx.fillRect(X, Y, S, S);
            ctx.strokeStyle = "rgba(230,250,255,0.85)"; ctx.lineWidth = 1; ctx.strokeRect(X + 0.5, Y + 0.5, T - 1, T - 1);
            ctx.fillStyle = "rgba(255,255,255,0.55)";
            ctx.beginPath(); ctx.moveTo(X + 3, Y + 12); ctx.lineTo(X + 10, Y + 3); ctx.lineTo(X + 13, Y + 3); ctx.lineTo(X + 6, Y + 12); ctx.fill();
            return;
        }
        if (v === Tile.LAVA) {
            const lg = ctx.createLinearGradient(0, Y, 0, Y + T);
            lg.addColorStop(0, "#ffb02e"); lg.addColorStop(1, "#c8341a");
            ctx.fillStyle = lg; ctx.fillRect(X, Y, S, S);
            ctx.save(); ctx.globalAlpha = 0.55; ctx.globalCompositeOperation = "lighter";
            ctx.fillStyle = texture(ctx, "caustics", { tint: "#ff9a40", scale: 0.6, dx: frames * 0.15, dy: frames * 0.05 });
            ctx.fillRect(X, Y, S, S);
            ctx.restore();
            if (y === 0 || w.t[(y - 1) * WW + x] !== Tile.LAVA) {
                ctx.fillStyle = "#fff3b0"; ctx.fillRect(X, Y, S, 1.5);
            }
            return;
        }
        switch (v) {
            case Tile.TORCH: {
                ctx.fillStyle = "#7a4a28"; ctx.fillRect(X + 9, Y + 8, 3, 12);
                ctx.fillStyle = "#4a2a14"; ctx.fillRect(X + 11, Y + 8, 1, 12);
                const fl = Math.sin(frames * 0.3 + x) * 0.8;
                const glow = ctx.createRadialGradient(X + 10.5, Y + 7, 0, X + 10.5, Y + 7, 14);
                glow.addColorStop(0, "rgba(255,200,80,0.45)"); glow.addColorStop(1, "rgba(255,140,40,0)");
                ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(X + 10.5, Y + 7, 14, 0, Math.PI * 2); ctx.fill();
                const fg = ctx.createRadialGradient(X + 10.5, Y + 8, 0, X + 10.5, Y + 6, 5);
                fg.addColorStop(0, "#fffbe0"); fg.addColorStop(0.5, "#fbbf24"); fg.addColorStop(1, "#f97316");
                ctx.fillStyle = fg;
                ctx.beginPath(); ctx.moveTo(X + 7.5, Y + 8); ctx.quadraticCurveTo(X + 8 + fl, Y + 2, X + 10.5 + fl, Y + 0.5); ctx.quadraticCurveTo(X + 13 + fl, Y + 3, X + 13.5, Y + 8); ctx.closePath(); ctx.fill();
                break;
            }
            case Tile.BENCH:
                ctx.fillStyle = texture(ctx, "wood", { tint: "#e0a868", scale: 0.35 });
                ctx.fillRect(X, Y + 6, T, 5); ctx.fillRect(X + 2, Y + 11, 3, 9); ctx.fillRect(X + 15, Y + 11, 3, 9);
                ctx.fillStyle = "rgba(0,0,0,0.3)"; ctx.fillRect(X, Y + 10, T, 1);
                ctx.fillStyle = "#475569"; ctx.fillRect(X + 4, Y + 3, 6, 3); ctx.fillStyle = "#94a3b8"; ctx.fillRect(X + 4, Y + 2, 6, 1);
                ctx.fillStyle = "#7a4a28"; ctx.fillRect(X + 12, Y + 4, 6, 2);
                break;
            case Tile.FURNACE: {
                ctx.fillStyle = texture(ctx, "rock", { tint: "#c8c8d0", scale: 0.35 });
                ctx.fillRect(X + 1, Y + 2, 18, 18);
                ctx.fillStyle = "rgba(30,30,40,0.5)"; for (const by of [7, 12, 17]) ctx.fillRect(X + 1, Y + by, 18, 0.8);
                ctx.fillStyle = "rgba(255,255,255,0.18)"; ctx.fillRect(X + 1, Y + 2, 18, 1);
                ctx.fillStyle = "#1a1418"; ctx.beginPath(); ctx.roundRect(X + 5, Y + 10, 10, 8, [4, 4, 0, 0]); ctx.fill();
                const fire = ctx.createRadialGradient(X + 10, Y + 18, 0, X + 10, Y + 16, 6);
                fire.addColorStop(0, "#fff0a0"); fire.addColorStop(0.5, frames % 30 < 15 ? "#f97316" : "#fbbf24"); fire.addColorStop(1, "rgba(200,60,20,0.2)");
                ctx.fillStyle = fire; ctx.fillRect(X + 6, Y + 12, 8, 6);
                break;
            }
            case Tile.ANVIL: {
                const ag = ctx.createLinearGradient(0, Y + 8, 0, Y + 20);
                ag.addColorStop(0, "#94a3b8"); ag.addColorStop(0.3, "#475569"); ag.addColorStop(1, "#1e293b");
                ctx.fillStyle = ag;
                ctx.beginPath(); ctx.moveTo(X, Y + 8); ctx.lineTo(X + 19, Y + 8); ctx.lineTo(X + 17, Y + 13); ctx.lineTo(X + 14, Y + 13); ctx.lineTo(X + 14, Y + 17); ctx.lineTo(X + 17, Y + 20); ctx.lineTo(X + 3, Y + 20); ctx.lineTo(X + 6, Y + 17); ctx.lineTo(X + 6, Y + 13); ctx.lineTo(X + 4, Y + 13); ctx.closePath(); ctx.fill();
                ctx.fillStyle = "rgba(255,255,255,0.5)"; ctx.fillRect(X + 1, Y + 8, 17, 1);
                break;
            }
            case Tile.LADDER:
                ctx.fillStyle = texture(ctx, "wood", { tint: "#e0a868", scale: 0.3, rotate: Math.PI / 2 });
                ctx.fillRect(X + 3, Y, 3, S); ctx.fillRect(X + 14, Y, 3, S);
                for (let k = 0; k < 3; k++) { ctx.fillStyle = texture(ctx, "wood", { tint: "#e0a868", scale: 0.3 }); ctx.fillRect(X + 3, Y + 3 + k * 7, 14, 2); ctx.fillStyle = "rgba(0,0,0,0.35)"; ctx.fillRect(X + 3, Y + 5 + k * 7, 14, 0.8); }
                ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.fillRect(X + 5, Y, 1, S); ctx.fillRect(X + 16, Y, 1, S);
                break;
            case Tile.LEAVES: {
                const clumps: [number, number, number][] = [[6, 7, 7], [14, 6, 7], [10, 13, 8], [4, 14, 5], [16, 14, 5]];
                for (const [cx, cy, r] of clumps) {
                    const g = ctx.createRadialGradient(X + cx - r * 0.4, Y + cy - r * 0.4, 0.5, X + cx, Y + cy, r);
                    g.addColorStop(0, "#7ccf6a"); g.addColorStop(0.6, "#3f9a4a"); g.addColorStop(1, "#24662f");
                    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X + cx, Y + cy, r, 0, Math.PI * 2); ctx.fill();
                }
                ctx.fillStyle = "rgba(200,255,170,0.5)"; ctx.fillRect(X + 3 + (h & 7), Y + 2 + ((h >>> 3) & 7), 1.5, 1.5);
                break;
            }
            case Tile.MUSHROOM: {
                ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.beginPath(); ctx.ellipse(X + 10, Y + 20, 6, 1.5, 0, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = "#efe6d0"; ctx.fillRect(X + 8, Y + 12, 4, 8);
                ctx.fillStyle = "rgba(0,0,0,0.15)"; ctx.fillRect(X + 11, Y + 12, 1, 8);
                ctx.fillStyle = sphereGradient(ctx, X + 10, Y + 11, 8, "#e04848");
                ctx.beginPath(); ctx.arc(X + 10, Y + 12, 7, Math.PI, 0); ctx.closePath(); ctx.fill();
                ctx.fillStyle = "#fff6ea"; for (const [a, b] of [[7, 9], [12, 8], [10, 6]]) { ctx.beginPath(); ctx.arc(X + a, Y + b, 1, 0, Math.PI * 2); ctx.fill(); }
                break;
            }
            case Tile.HEART: {
                const b = Math.sin(frames * 0.08) * 1.5;
                const glow = ctx.createRadialGradient(X + 10, Y + 11 + b, 0, X + 10, Y + 11 + b, 14);
                glow.addColorStop(0, "rgba(255,90,120,0.35)"); glow.addColorStop(1, "rgba(255,90,120,0)");
                ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(X + 10, Y + 11 + b, 14, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = sphereGradient(ctx, X + 10, Y + 10 + b, 9, "#f43f5e");
                ctx.beginPath(); ctx.arc(X + 7, Y + 8 + b, 5, 0, Math.PI * 2); ctx.arc(X + 13, Y + 8 + b, 5, 0, Math.PI * 2); ctx.fill();
                ctx.beginPath(); ctx.moveTo(X + 2, Y + 10 + b); ctx.lineTo(X + 10, Y + 19 + b); ctx.lineTo(X + 18, Y + 10 + b); ctx.fill();
                break;
            }
        }
    }

    function drawMe(): void {
        if (me.hurt > 0 && Math.floor(me.hurt / 4) % 2) return;
        const x = Math.round(me.x), y = Math.round(me.y), f = me.face, armor = s!.armor ? ITEMS[s!.armor].color : "#3b82f6";
        const leg = me.ground && Math.abs(me.vx) > 0.3 ? Math.round(Math.sin(frames * 0.3) * 3) : 0;
        const r = (a: number, b: number, w: number, h: number, c: string): void => { ctx.fillStyle = c; ctx.fillRect(x + a, y + b, w, h); };
        r(2, 24, 4, 10 + Math.min(0, leg), "#334155");
        r(8, 24, 4, 10 - Math.max(0, leg), "#334155");
        r(1, 12, 12, 13, "#1b1530");
        r(2, 13, 10, 11, armor);
        r(1, 0, 12, 12, "#1b1530");
        r(2, 1, 10, 10, "#f1c7a0");
        r(2, 1, 10, 4, "#3b2314");
        r(f > 0 ? 2 : 8, 1, 4, 7, "#3b2314");
        r(f > 0 ? 9 : 3, 5, 2, 2, "#1b1530");
        // Held item
        const q = held();
        if (!q) return;
        const it = ITEMS[q[0]], hx = x + 7 + f * 6, hy = y + 18;
        ctx.save();
        ctx.translate(hx, hy);
        const k = me.swing / 18;
        ctx.rotate(f * (-1.2 + (1 - k) * 2.2) * (me.swing > 0 ? 1 : 0.3));
        ctx.fillStyle = it.color;
        if (it.kind === "sword") ctx.fillRect(-1.5, -18, 3, 16);
        else if (it.kind === "pick") { ctx.fillStyle = "#7a4a28"; ctx.fillRect(-1, -14, 2, 14); ctx.fillStyle = it.color; ctx.fillRect(-7, -16, 14, 3); }
        else ctx.fillRect(-3, -6, 6, 6);
        ctx.restore();
    }

    function drawFoe(f: Enemy): void {
        const spec = SPECS[f.k], x = f.x, y = f.y;
        ctx.fillStyle = f.hurt > 0 ? "#fff" : spec.color;
        ctx.strokeStyle = "#1b1530";
        ctx.lineWidth = 2;
        const eyes = (ex: number, ey: number, s2 = 2): void => { ctx.fillStyle = "#1b1530"; ctx.fillRect(ex, ey, s2, s2); ctx.fillRect(ex + s2 * 2.5, ey, s2, s2); };
        switch (f.k) {
            case "slime":
            case "king": {
                const sq = f.ground ? 1 + Math.sin(f.t * 0.2) * 0.06 : 0.9;
                ctx.beginPath();
                ctx.ellipse(x + f.w / 2, y + f.h - (f.h * sq) / 2, f.w / 2 * (2 - sq), (f.h * sq) / 2, 0, 0, Math.PI * 2);
                ctx.globalAlpha = 0.85; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
                eyes(x + f.w / 2 - (f.k === "king" ? 9 : 4), y + f.h / 2, f.k === "king" ? 5 : 2);
                if (f.k === "king") { ctx.fillStyle = "#facc15"; ctx.beginPath(); ctx.moveTo(x + 18, y + 6); ctx.lineTo(x + 22, y - 8); ctx.lineTo(x + 28, y + 2); ctx.lineTo(x + 32, y - 10); ctx.lineTo(x + 36, y + 2); ctx.lineTo(x + 42, y - 8); ctx.lineTo(x + 46, y + 6); ctx.closePath(); ctx.fill(); ctx.stroke(); }
                break;
            }
            case "shambler":
            case "skeleton":
                ctx.fillRect(x + 2, y + 12, f.w - 4, 14); ctx.strokeRect(x + 2, y + 12, f.w - 4, 14);
                ctx.fillRect(x + 1, y, f.w - 2, 12); ctx.strokeRect(x + 1, y, f.w - 2, 12);
                ctx.fillRect(x + 3, y + 26, 4, 8); ctx.fillRect(x + 9, y + 26, 4, 8);
                ctx.fillStyle = f.k === "skeleton" ? "#1b1530" : "#ef4444"; ctx.fillRect(x + 4, y + 4, 3, 3); ctx.fillRect(x + 10, y + 4, 3, 3);
                break;
            case "bat":
            case "imp": {
                const flap = Math.sin(f.t * 0.4) * 6;
                ctx.beginPath(); ctx.moveTo(x + f.w / 2, y + f.h / 2); ctx.lineTo(x - 8, y + flap); ctx.lineTo(x + 2, y + f.h / 2 + 4); ctx.moveTo(x + f.w / 2, y + f.h / 2); ctx.lineTo(x + f.w + 8, y + flap); ctx.lineTo(x + f.w - 2, y + f.h / 2 + 4); ctx.fill();
                ctx.fillStyle = f.hurt > 0 ? "#fff" : spec.color;
                ctx.beginPath(); ctx.arc(x + f.w / 2, y + f.h / 2, f.h / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                eyes(x + f.w / 2 - 4, y + f.h / 2 - 2);
                break;
            }
            case "colossus":
                ctx.beginPath(); ctx.roundRect(x, y, f.w, f.h * 0.8, 20); ctx.fill(); ctx.stroke();
                ctx.fillRect(x + 12, y + f.h * 0.7, f.w - 24, f.h * 0.3); ctx.strokeRect(x + 12, y + f.h * 0.7, f.w - 24, f.h * 0.3);
                ctx.fillStyle = "#1b1530"; ctx.beginPath(); ctx.arc(x + 22, y + 28, 9, 0, Math.PI * 2); ctx.arc(x + f.w - 22, y + 28, 9, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = "#ef4444"; ctx.fillRect(x + 20, y + 26, 4, 4); ctx.fillRect(x + f.w - 24, y + 26, 4, 4);
                for (let i = 0; i < 4; i++) { ctx.fillStyle = "#1b1530"; ctx.fillRect(x + 18 + i * 9, y + f.h * 0.76, 5, 10); }
                break;
            case "wyrm": {
                const segs = f.seg!;
                for (let i = segs.length - 1; i >= 0; i--) {
                    const [a, b] = segs[i];
                    ctx.fillStyle = f.hurt > 0 ? "#fff" : i % 2 ? "#c2410c" : "#ea580c";
                    ctx.beginPath(); ctx.arc(a, b, 13 - i * 0.35, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                }
                ctx.fillStyle = f.hurt > 0 ? "#fff" : "#9a3412";
                ctx.beginPath(); ctx.arc(x + 15, y + 15, 17, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                ctx.fillStyle = "#fde047"; ctx.fillRect(x + 8, y + 9, 5, 5); ctx.fillRect(x + 18, y + 9, 5, 5);
                break;
            }
            case "bone":
                ctx.save(); ctx.translate(x + 6, y + 6); ctx.rotate(f.t * 0.3); ctx.fillRect(-8, -2, 16, 4); ctx.fillRect(-9, -4, 4, 8); ctx.fillRect(5, -4, 4, 8); ctx.restore();
                break;
        }
        if (f.hp < f.max && f !== boss?.e && f.k !== "bone") {
            ctx.fillStyle = "#1b1530"; ctx.fillRect(x, y - 7, f.w, 4);
            ctx.fillStyle = "#4ade80"; ctx.fillRect(x, y - 7, f.w * (f.hp / f.max), 4);
        }
    }

    function hud(): void {
        const sv = s!, k = Math.max(1, Math.min(1.6, 640 / (canvas.clientWidth || W)));
        ctx.save();
        ctx.scale(k, k);
        ctx.fillStyle = "rgba(27,21,48,0.8)";
        ctx.beginPath(); ctx.roundRect(10, 10, 200, 46, 10); ctx.fill();
        ctx.fillStyle = "#0b0816"; ctx.fillRect(20, 20, 180, 12);
        ctx.fillStyle = "#f43f5e"; ctx.fillRect(20, 20, 180 * Math.max(0, sv.hp / sv.max), 12);
        ctx.fillStyle = "#fff"; ctx.font = canvasFont(11); ctx.textAlign = "left";
        ctx.fillText(`❤ ${Math.ceil(sv.hp)} / ${sv.max}`, 24, 30);
        const depth = Math.round((me.y + me.h) / T - world!.top[Math.floor((me.x + 7) / T)]);
        const day = (sv.time % DAY) / DAY, isNight = day > 0.72 || day < 0.04;
        ctx.fillText(`${isNight ? "🌙 Night" : "☀ Day"} · ${depth > 2 ? `${depth} m down` : "surface"}${sv.armor ? ` · 🛡${ITEMS[sv.armor].power}` : ""}`, 20, 49);
        ctx.restore();
        if (boss) {
            const e = boss.e, bw = 300;
            ctx.fillStyle = "rgba(27,21,48,0.85)"; ctx.beginPath(); ctx.roundRect(W / 2 - bw / 2 - 10, 10, bw + 20, 38, 10); ctx.fill();
            ctx.fillStyle = "#fff"; ctx.font = canvasFont(13); ctx.textAlign = "center"; ctx.fillText(BOSSES[boss.item].name, W / 2, 26);
            ctx.fillStyle = "#0b0816"; ctx.fillRect(W / 2 - bw / 2, 32, bw, 9);
            ctx.fillStyle = "#ef4444"; ctx.fillRect(W / 2 - bw / 2, 32, bw * Math.max(0, e.hp / e.max), 9);
        }
        if (note.t > 0) {
            ctx.save();
            ctx.globalAlpha = Math.min(1, note.t / 20);
            ctx.font = canvasFont(16 * k);
            ctx.textAlign = "center";
            const w = Math.min(W - 20, ctx.measureText(note.text).width + 30);
            ctx.fillStyle = "rgba(27,21,48,0.85)";
            ctx.beginPath(); ctx.roundRect(W / 2 - w / 2, 64 * k, w, 30 * k, 10); ctx.fill();
            ctx.fillStyle = "#fff";
            ctx.fillText(note.text, W / 2, 64 * k + 20 * k, W - 40);
            ctx.restore();
        }
    }

    // --- Input -----------------------------------------------------------------------------

    function toWorld(e: PointerEvent): void {
        const r = canvas.getBoundingClientRect();
        aim.x = cam.x + (((e.clientX - r.left) / r.width) * W) / zoom;
        aim.y = cam.y + (((e.clientY - r.top) / r.height) * H) / zoom;
        aim.on = true;
    }
    const onDown = (e: PointerEvent): void => { if (!playing) return; toWorld(e); aim.down = true; canvas.setPointerCapture?.(e.pointerId); e.preventDefault(); };
    const onMove = (e: PointerEvent): void => { if (e.pointerType === "mouse" || aim.down) toWorld(e); };
    const onUp = (): void => { aim.down = false; if (touchy()) aim.on = false; };
    const onLeave = (): void => { if (!aim.down) aim.on = false; };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());

    const onKeyDown = (e: KeyboardEvent): void => {
        if (!s || !playing || e.ctrlKey || e.metaKey || e.altKey) return;
        if (!popup.classList.contains("hidden")) { if ((e.code === "KeyE" || e.code === "KeyI" || e.code === "Escape") && card.querySelector("[data-do=close]")) close(); return; }
        keys.add(e.code);
        if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
        if (e.repeat) return;
        if (/^Digit[1-8]$/.test(e.code)) { s.sel = Number(e.code[5]) - 1; syncBar(); }
        if (e.code === "KeyQ") { s.sel = (s.sel + 1) % HOTBAR; syncBar(); }
        if (e.code === "KeyE" || e.code === "KeyI") bag();
    };
    const onKeyUp = (e: KeyboardEvent): void => { keys.delete(e.code); };
    const onWheel = (e: WheelEvent): void => { if (!s || !playing || !popup.classList.contains("hidden")) return; e.preventDefault(); s.sel = (s.sel + (e.deltaY > 0 ? 1 : HOTBAR - 1)) % HOTBAR; syncBar(); };
    const onBlur = (): void => { keys.clear(); aim.down = false; };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    const touch = createTouchPad(shadow, wrap, {
        left: { stick: { onMove: (x, y) => { pad.x = x; pad.y = y; } } },
        right: { buttons: [{ label: "JUMP", aria: "Jump", size: "main", onDown: () => { pad.jump = true; }, onUp: () => { pad.jump = false; } }] },
    });
    const sync = setInterval(() => wrap.classList.toggle("walking", playing && popup.classList.contains("hidden")), 100);

    title();
    render();

    if (new URLSearchParams(location.search).has("demo")) {
        Object.assign(window, {
            __db: {
                get s() { return s; }, get world() { return world; }, get foes() { return foes; }, get boss() { return boss; }, me, aim, keys, tick, give, summon, store, syncBar,
                tp: (tx: number, ty: number) => { me.x = tx * T; me.y = ty * T - me.h; me.vx = me.vy = 0; },
            },
        });
    }

    return () => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        clearInterval(sync);
        if (playing) store();
        pause.destroy();
        touch.destroy();
        canvas.removeEventListener("pointerdown", onDown);
        canvas.removeEventListener("pointermove", onMove);
        canvas.removeEventListener("pointerup", onUp);
        canvas.removeEventListener("pointercancel", onUp);
        canvas.removeEventListener("pointerleave", onLeave);
        canvas.removeEventListener("wheel", onWheel);
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
