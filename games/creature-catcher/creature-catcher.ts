import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { playBoing, playFail, playPop, playSuccess, playThud } from "../../shared/sound";
import { createPause } from "../../shared/pause";
import { createTouchPad } from "../../shared/touch-pad";
import { loadKeep, storeKeep } from "../../shared/keep-save";
import { ELEM_COLOR, ITEMS, effect, MOVES, SPECIES, STARTERS, grown, known, makeMon, stats, xpNeed, type Mon } from "./data";
import { Battle, MAX_ENERGY, evolve, itemHelps, useItem, type Ev } from "./battle";
import { ALL_AREAS, COUNCIL, DX, DY, T, TOWN_NAMES, area, champTeam, rivalTeam, solid, townAt, type Area, type Champion, type Dir, type Keeper } from "./world";
import { PAL, TS, battleGround, drawBuilding, drawCreature, drawFloor, drawPerson, drawProp } from "./art";
import { shadeColor, softShadow, texture } from "../../shared/realism";
import { markComplete } from "../../src/completion";

// Creature Catcher: explore nine towns and the wild routes between them,
// catch and raise creatures, beat the eight champions and the Summit Council.
// The adventure is kept even when you leave for the homepage.

// Flexible view: reshaped to fit the screen (see FlexShape).
let W = 800;
let H = 450;
const STEP_MS = 1000 / 60;
const SAVE_ID = "creature-catcher";
const BOX_MAX = 150;

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const touchy = (): boolean => matchMedia("(pointer: coarse)").matches;

interface Save {
    v: 1;
    a: number; x: number; y: number; d: Dir;
    team: Mon[]; box: Mon[];
    bag: Record<string, number>;
    coins: number;
    crests: number;
    beat: string[]; got: string[];
    seen: number[]; caught: number[];
    starter: number;
    rest: number;
    visited: number[];
    won: boolean;
    steps: number;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Creature Catcher</h1>
    <p id="hint">Arrows / WASD walk · Space talk & confirm · Shift run · M menu</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <button id="menuBtn" class="corner" aria-label="Menu">☰</button>
        <div id="panel" class="panel hidden"></div>
        <div class="game-popup" id="popup"><div class="game-popup-card" id="card"></div></div>
    </div>
</div>
`;

type Mode = "title" | "walk" | "talk" | "battle" | "menu" | "cutscene";

interface Fight {
    b: Battle;
    kind: "wild" | "keeper" | "champ" | "legend" | "council";
    keeper?: Keeper;
    champ?: Champion;
    legendId?: string;
    queue: Ev[];
    wait: number;
    text: string;
    at: [number, number];
    hp: [number, number];
    shownHp: [number, number];
    shake: [number, number];
    lunge: [number, number];
    gone: [boolean, boolean];
    bubble: { item: string; wobbles: number; caught: boolean; t: number } | null;
    menu: "main" | "moves" | "bag" | "team" | "swap" | "none";
    bagItem?: string;
    intro: number;
}

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const wrap = $<HTMLDivElement>(shadow, ".canvas-wrap");
    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render(), { min: 0.6, max: 2.1, keep: "area", onShape: (w, h) => { W = w; H = h; } });
    const panel = $<HTMLDivElement>(shadow, "#panel");
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const card = $<HTMLDivElement>(shadow, "#card");
    const menuBtn = $<HTMLButtonElement>(shadow, "#menuBtn");

    let save = loadKeep<Save>(SAVE_ID);
    let mode: Mode = "title";
    let here: Area = area(0);
    let rafId: number | null = null;
    let lastTime = 0;
    let acc = 0;
    let time = 0;
    const me = { x: 0, y: 0, d: 2 as Dir, from: [0, 0] as [number, number], move: 0, speed: 9, frame: 0 };
    const held = new Set<string>();
    const pad = { x: 0, y: 0 };
    let banner = { text: "", t: 0 };
    let flash = 0;
    let fight: Fight | null = null;
    let talkQueue: string[] = [];
    let talkDone: (() => void) | null = null;
    let walker: { k: Keeper; x: number; y: number; t: number } | null = null;
    let council = -1;

    const pause = createPause(shadow, wrap, { isActive: () => mode === "walk" });
    const store = (): void => {
        if (!save) return;
        Object.assign(save, { a: here.i, x: me.x, y: me.y, d: me.d });
        storeKeep(SAVE_ID, save);
    };

    // --- Helpers -------------------------------------------------------------

    const name = (m: Mon): string => SPECIES[m.s].name;
    const has = (list: string[], id: string): boolean => list.includes(id);
    const see = (s: number): void => { if (save && !save.seen.includes(s)) save.seen.push(s); };
    const healAll = (): void => { for (const m of save!.team) { m.hp = stats(m).hp; m.a = undefined; } };
    const addItem = (id: string, n: number): void => { save!.bag[id] = (save!.bag[id] ?? 0) + n; };

    function screen(html: string, acts: Record<string, (el: HTMLElement) => void>, keepScroll = false): void {
        const top = popup.scrollTop;
        card.innerHTML = html;
        popup.classList.remove("hidden");
        popup.scrollTop = keepScroll ? top : 0;
        card.querySelectorAll<HTMLElement>("[data-do]").forEach((el) => el.addEventListener("click", () => { playPop(); acts[el.dataset.do!]?.(el); }));
        paintArt(card);
    }
    const closeScreen = (): void => popup.classList.add("hidden");

    /** Draws the creature into every <canvas data-s> in a block of HTML. */
    function paintArt(root: HTMLElement): void {
        root.querySelectorAll<HTMLCanvasElement>("canvas[data-s]").forEach((c) => {
            const g = c.getContext("2d")!, sp = SPECIES[Number(c.dataset.s)], k = c.width / 100;
            g.clearRect(0, 0, c.width, c.height);
            drawCreature(g, sp, c.width / 2, c.height - 8 * k, (62 + sp.stage * 10) * k, 1, 0, c.dataset.shade === "1");
        });
    }
    const art = (s: number, size = 64, shade = false): string => `<canvas class="art" width="${size * 2}" height="${size * 2}" style="width:${size}px;height:${size}px" data-s="${s}" data-shade="${shade ? 1 : 0}"></canvas>`;
    const elems = (s: number): string => SPECIES[s].elem.map((e) => `<span class="el" style="--c:${ELEM_COLOR[e]}">${e}</span>`).join("");
    const hpBar = (m: Mon): string => { const max = stats(m).hp, f = m.hp / max; return `<span class="bar"><i style="width:${f * 100}%;background:${f > 0.5 ? "#4ade80" : f > 0.2 ? "#facc15" : "#f43f5e"}"></i></span><small>${Math.max(0, m.hp)}/${max}</small>`; };

    // --- Title & start -------------------------------------------------------

    function title(): void {
        mode = "title";
        panel.classList.add("hidden");
        screen(`
            <p class="big">Creature Catcher</p>
            <p class="small">Catch, train and evolve 50 creatures across nine towns. Beat eight champions and the Summit Council.</p>
            ${save ? `<p>${save.team.length} creatures · ${save.crests} crest${save.crests === 1 ? "" : "s"} · ${save.caught.length} caught${save.won ? " · ★ Grand Keeper" : ""}</p>
            <div class="row"><button class="btn-danger" data-do="go">Continue</button><button data-do="fresh">New adventure</button></div>`
                : `<div class="row"><button class="btn-danger" data-do="fresh">New adventure</button></div>`}`, {
            go: () => enterArea(save!.a, save!.x, save!.y, save!.d),
            fresh: () => (save ? sure() : starters()),
        });
        function sure(): void {
            screen(`<p class="big">Start over?</p><p>Your current adventure will be erased for good.</p><div class="row"><button class="btn-danger" data-do="yes">Erase and start</button><button data-do="no">Keep it</button></div>`, { yes: starters, no: title });
        }
    }

    function starters(): void {
        screen(`
            <p class="big">Choose your first friend</p>
            <p class="small">Professor Alder holds out three sleepy creatures. They're all yours to choose from, but only one gets to come along.</p>
            <div class="pick">${STARTERS.map((s) => `<button class="starter" data-do="pick" data-s="${s}">${art(s, 96)}<b>${SPECIES[s].name}</b>${elems(s)}<small>${esc(SPECIES[s].about)}</small></button>`).join("")}</div>`, {
            pick: (el) => {
                const s = Number(el.dataset.s);
                const t0 = area(0);
                save = {
                    v: 1, a: 0, x: 6, y: 11, d: 2, team: [makeMon(s, 5, 10)], box: [], bag: { bubble: 5, berry: 3 }, coins: 300, crests: 0,
                    beat: [], got: [], seen: [s], caught: [s], starter: s, rest: 0, visited: [0], won: false, steps: 0,
                };
                playSuccess();
                enterArea(0, t0.buildings[0].door[0], t0.buildings[0].door[1] + 1, 2);
                say([`Professor Alder: ${SPECIES[s].name}! A fine choice. Look after each other.`,
                    "Wild creatures hide in tall grass. Weaken one, then throw a Bubble to catch it.",
                    "The Rest House heals your team for free. The champion in each town gives a crest. Collect all eight!",
                    touchy() ? "Tap A to talk, ☰ for your team. Off you go!" : "Space talks, Shift runs, M opens your team. Off you go!"]);
            },
        });
    }

    // --- Moving around -------------------------------------------------------

    function enterArea(i: number, x: number, y: number, d: Dir): void {
        here = area(i);
        Object.assign(me, { x, y, d, move: 0, from: [x, y] });
        closeScreen();
        panel.classList.add("hidden");
        mode = "walk";
        walker = null;
        banner = { text: here.name, t: 150 };
        if (here.town && !save!.visited.includes(here.i)) save!.visited.push(here.i);
        store();
        start();
    }

    const blockedBy = (x: number, y: number): boolean =>
        here.keepers.some((k) => k.x === x && k.y === y) || here.talkers.some((k) => k.x === x && k.y === y) ||
        here.pickups.some((p) => p.x === x && p.y === y && !has(save!.got, p.id)) || (!!here.legend && here.legend.x === x && here.legend.y === y && !has(save!.beat, here.legend.id));

    function tryStep(d: Dir): void {
        me.d = d;
        const nx = me.x + DX[d], ny = me.y + DY[d];
        if (nx < 0 || ny < 0 || nx >= here.w || ny >= here.h) return;
        const atEdge = (p: [number, number]): boolean => p[0] === nx && p[1] === ny;
        if (atEdge(here.end) && here.i < ALL_AREAS - 1) {
            const k = here.i / 2;
            if (here.town && here.champion && save!.crests < k) { say([`A guard: The road ahead is only for keepers with the ${here.champion.crest}. Beat ${here.champion.name} in the Hall first!`]); return; }
            const next = area(here.i + 1);
            enterArea(here.i + 1, next.start[0] - DX[next.startSide], next.start[1] - DY[next.startSide], d);
            return;
        }
        if (atEdge(here.start) && here.i > 0) {
            const prev = area(here.i - 1);
            enterArea(here.i - 1, prev.end[0] - DX[prev.endSide], prev.end[1] - DY[prev.endSide], d);
            return;
        }
        const b = here.buildings.find((q) => q.door[0] === nx && q.door[1] === ny);
        if (b && d === 0) { visit(b.kind, b.say); return; }
        if (solid(here.t[ny * here.w + nx]) || blockedBy(nx, ny)) { if (me.frame % 20 === 0) playThud(); me.frame++; return; }
        me.from = [me.x, me.y];
        me.x = nx;
        me.y = ny;
        me.move = 1;
    }

    function arrived(): void {
        save!.steps++;
        if (spotted()) return;
        const tile = here.t[me.y * here.w + me.x];
        if (tile === T.TALL && Math.random() < 0.1) wildBattle();
    }

    /** A keeper who can see you walks over for a battle. */
    function spotted(): boolean {
        for (const k of here.keepers) {
            if (has(save!.beat, k.id)) continue;
            for (let i = 1; i <= 4; i++) {
                const x = k.x + DX[k.dir] * i, y = k.y + DY[k.dir] * i;
                if (solid(here.t[y * here.w + x]) || (i > 1 && blockedBy(x, y))) break;
                if (x === me.x && y === me.y) {
                    walker = { k, x: k.x, y: k.y, t: 40 };
                    me.d = ((k.dir + 2) % 4) as Dir;
                    mode = "cutscene";
                    playBoing();
                    return true;
                }
            }
        }
        return false;
    }

    function act(): void {
        const x = me.x + DX[me.d], y = me.y + DY[me.d];
        const t = here.talkers.find((q) => q.x === x && q.y === y);
        if (t) { t.dir = ((me.d + 2) % 4) as Dir; say(t.lines); return; }
        const k = here.keepers.find((q) => q.x === x && q.y === y);
        if (k) {
            k.dir = ((me.d + 2) % 4) as Dir;
            if (has(save!.beat, k.id)) say([`${k.name}: ${k.after}`]);
            else keeperBattle(k);
            return;
        }
        const p = here.pickups.find((q) => q.x === x && q.y === y && !has(save!.got, q.id));
        if (p) {
            save!.got.push(p.id);
            addItem(p.item, p.n);
            playSuccess();
            say([`You found ${p.n > 1 ? `${p.n} ${ITEMS[p.item].name}s` : `a ${ITEMS[p.item].name}`}!`]);
            store();
            return;
        }
        const L = here.legend;
        if (L && L.x === x && L.y === y && !has(save!.beat, L.id)) {
            say([`${SPECIES[L.s].name} is watching you. The air goes very still…`], () => startFight([makeMon(L.s, L.l, 12)], "legend", { legendId: L.id }));
            return;
        }
        const b = here.buildings.find((q) => q.door[0] === x && q.door[1] === y);
        if (b) visit(b.kind, b.say);
    }

    function say(lines: string[], then?: () => void): void {
        talkQueue = [...lines];
        talkDone = then ?? null;
        mode = "talk";
        nextLine();
    }
    function nextLine(): void {
        const line = talkQueue.shift();
        if (line === undefined) {
            panel.classList.add("hidden");
            mode = "walk";
            const f = talkDone;
            talkDone = null;
            f?.();
            return;
        }
        panel.classList.remove("hidden");
        panel.innerHTML = `<button class="talk" data-next>${esc(line)}<span class="more">▼</span></button>`;
        panel.querySelector("[data-next]")!.addEventListener("click", nextLine);
    }

    // --- Buildings -------------------------------------------------------------

    function visit(kind: "heal" | "shop" | "hall" | "home", lines?: string[]): void {
        mode = "menu";
        if (kind === "heal") restHouse();
        else if (kind === "shop") shop();
        else if (kind === "hall") hall();
        else {
            if (here.i === 0) healAll();
            screen(`<p class="big">${here.i === 0 ? "Home" : "A cosy house"}</p><p>${esc(lines?.[Math.floor(Math.random() * lines.length)] ?? "")}</p>${here.i === 0 ? "<p>You have a nap. Your team feels great!</p>" : ""}<div class="row"><button data-do="out">Leave</button></div>`, { out: leave });
        }
    }
    const leave = (): void => { closeScreen(); mode = "walk"; store(); };

    function restHouse(): void {
        healAll();
        save!.rest = here.i;
        store();
        playSuccess();
        screen(`
            <p class="big">Rest House</p>
            <p>Your team is rested and ready! ${save!.team.map((m) => art(m.s, 40)).join("")}</p>
            <div class="row"><button data-do="ranch">Ranch (${save!.box.length})</button><button data-do="fly">Balloon</button><button class="btn-danger" data-do="out">Leave</button></div>`, {
            ranch: ranch, fly: balloon, out: leave,
        });
    }

    function ranch(): void {
        const s = save!;
        const row = (m: Mon, i: number, side: "t" | "b"): string => `<button class="mini" data-do="${side}" data-i="${i}">${art(m.s, 40)}<b>${name(m)}</b><small>Lv ${m.l}</small></button>`;
        screen(`
            <p class="big">Ranch</p>
            <p class="small">Tap a creature to move it between your team (up to six) and the ranch.</p>
            <p class="label">Team</p><div class="grid">${s.team.map((m, i) => row(m, i, "t")).join("")}</div>
            <p class="label">Ranch</p><div class="grid">${s.box.map((m, i) => row(m, i, "b")).join("") || "<p class='small'>Nobody here yet.</p>"}</div>
            <div class="row"><button data-do="back">Back</button></div>`, {
            t: (el) => { if (s.team.length > 1) { s.box.push(...s.team.splice(Number(el.dataset.i), 1)); store(); } ranch(); },
            b: (el) => { if (s.team.length < 6) { const m = s.box.splice(Number(el.dataset.i), 1)[0]; m.hp = stats(m).hp; m.a = undefined; s.team.push(m); store(); } ranch(); },
            back: restHouse,
        }, true);
    }

    function balloon(): void {
        screen(`
            <p class="big">Balloon</p><p class="small">Float to any town you've been to.</p>
            <div class="row">${save!.visited.slice().sort((a, b) => a - b).map((i) => `<button data-do="fly" data-i="${i}"${i === here.i ? " disabled" : ""}>${TOWN_NAMES[i / 2]}</button>`).join("")}</div>
            <div class="row"><button data-do="back">Back</button></div>`, {
            fly: (el) => { const i = Number(el.dataset.i), d = area(i).buildings[0].door; save!.rest = i; enterArea(i, d[0], d[1] + 1, 2); },
            back: restHouse,
        });
    }

    function stock(): string[] {
        const c = save!.crests, list = ["bubble", "berry", "tonic"];
        if (c >= 2) list.push("big", "pie");
        if (c >= 3) list.push("spring");
        if (c >= 5) list.push("prism", "feast");
        return list;
    }

    function shop(): void {
        const s = save!;
        screen(`
            <p class="big">Shop</p><p class="cash">${s.coins} coins</p>
            <div class="list">${stock().map((id) => `<div class="item"><b>${ITEMS[id].name}</b><small>${ITEMS[id].about} You have ${s.bag[id] ?? 0}.</small>
                <button data-do="buy" data-id="${id}" data-n="1"${s.coins < ITEMS[id].price ? " disabled" : ""}>${ITEMS[id].price}</button>
                <button data-do="buy" data-id="${id}" data-n="5"${s.coins < ITEMS[id].price * 5 ? " disabled" : ""}>5 for ${ITEMS[id].price * 5}</button></div>`).join("")}</div>
            <p class="small">More stock arrives as you earn crests.</p>
            <div class="row"><button class="btn-danger" data-do="out">Leave</button></div>`, {
            buy: (el) => { const id = el.dataset.id!, n = Number(el.dataset.n); s.coins -= ITEMS[id].price * n; addItem(id, n); store(); shop(); },
            out: leave,
        }, true);
    }

    function hall(): void {
        const s = save!, k = here.i / 2;
        if (here.i === ALL_AREAS - 1) return summit();
        const c = here.champion!;
        if (s.crests >= k) {
            screen(`<p class="big">${c.name}'s Hall</p><p>${c.name}: You've already earned the ${c.crest}. Go and show it off!</p><div class="row"><button data-do="out">Leave</button></div>`, { out: leave });
            return;
        }
        screen(`
            <p class="big">${c.name}'s Hall</p><p class="small">${c.elem[0].toUpperCase() + c.elem.slice(1)} champion · ${c.team.length} creatures</p>
            <p>“${esc(c.hello)}”</p>
            <div class="row"><button class="btn-danger" data-do="go">Battle!</button><button data-do="out">Not yet</button></div>`, {
            go: () => { closeScreen(); startFight(champTeam(c), "champ", { champ: c }); },
            out: leave,
        });
    }

    function summit(): void {
        const s = save!;
        const step = council < 0 ? 0 : council;
        const c = COUNCIL[step];
        screen(`
            <p class="big">The Summit Council</p>
            <p class="small">Four battles in a row. You may use items between them, but there's no resting until it's over.${s.won ? " You are the Grand Keeper, but they'd love a rematch." : ""}</p>
            <div class="council">${COUNCIL.map((q, i) => `<span class="${i < step ? "done" : i === step ? "now" : ""}">${q.name}</span>`).join("")}</div>
            <p><b>${c.name}:</b> “${esc(c.hello)}”</p>
            <div class="row"><button class="btn-danger" data-do="go">Battle!</button>${council < 0 ? `<button data-do="out">Not yet</button>` : `<button data-do="bag">Bag</button>`}</div>`, {
            go: () => { council = step; closeScreen(); startFight(champTeam(c), "council", { champ: c }); },
            bag: () => bagMenu(summit),
            out: leave,
        });
    }

    // --- Battles -------------------------------------------------------------

    function wildBattle(): void {
        const tot = here.wild.reduce((s, w) => s + w[1], 0);
        let q = Math.random() * tot, sp = here.wild[0][0];
        for (const [s, w] of here.wild) if ((q -= w) < 0) { sp = s; break; }
        const l = here.level[0] + Math.floor(Math.random() * (here.level[1] - here.level[0] + 1));
        startFight([makeMon(grown(sp, l), l)], "wild");
    }

    function keeperBattle(k: Keeper): void {
        say([`${k.name}: ${k.before}`], () => startFight(k.rival ? rivalTeam((here.i - 1) / 2, save!.starter) : k.team(), "keeper", { keeper: k }));
    }

    function startFight(foe: Mon[], kind: Fight["kind"], extra: Partial<Fight> = {}): void {
        const s = save!;
        if (!s.team.some((m) => m.hp > 0)) healAll();
        const smart = kind === "champ" ? 0.6 : kind === "council" ? 0.7 : kind === "keeper" ? extra.keeper!.smart : 0.15;
        const b = new Battle([s.team, foe], kind === "wild" || kind === "legend", smart);
        foe.forEach((m) => see(m.s));
        const who = kind === "wild" ? `A wild ${name(foe[0])} appeared!` : kind === "legend" ? `${name(foe[0])} rises up!` : `${extra.champ?.name ?? extra.keeper!.name} wants to battle!`;
        fight = {
            b, kind, ...extra, queue: [{ t: "say", text: who }, { t: "say", text: `Go, ${name(s.team[b.at[0]])}!` }], wait: 0, text: "",
            at: [b.at[0], 0], hp: [s.team[b.at[0]].hp, foe[0].hp], shownHp: [s.team[b.at[0]].hp, foe[0].hp], shake: [0, 0], lunge: [0, 0], gone: [false, false],
            bubble: null, menu: "none", intro: 50,
        };
        flash = 30;
        mode = "battle";
        playBoing();
        panel.classList.remove("hidden");
        battlePanel();
    }

    function battlePanel(): void {
        const f = fight!, b = f.b, mon = b.mon(0);
        const busy = f.queue.length > 0 || f.wait > 0 || f.intro > 0 || f.menu === "none";
        const msg = `<div class="msg">${esc(f.text || `What will ${name(mon)} do?`)}</div>`;
        let btns = "";
        if (busy) btns = `<button class="talk skip" data-do="skip" aria-label="Next">▼</button>`;
        else if (f.menu === "main") btns = `<div class="acts"><button class="btn-danger" data-do="moves">Fight</button><button data-do="bag">Bag</button><button data-do="team">Team</button><button data-do="run">${f.kind === "wild" || f.kind === "legend" ? "Run" : "Rest +1⚡"}</button></div>`;
        else if (f.menu === "moves") {
            const en = b.sit[0].energy;
            btns = `<div class="acts moves">${mon.m.map((k, i) => {
                const mv = MOVES[k], eff = mv.power ? effectHint(k) : "";
                return `<button data-do="move" data-i="${i}" style="--c:${ELEM_COLOR[mv.elem]}"${mv.cost > en ? " disabled" : ""}><b>${mv.name}</b><small>${mv.power ? `Power ${mv.power}` : esc(mv.note)}${eff} · ${mv.cost ? "⚡".repeat(mv.cost) : "free"}</small></button>`;
            }).join("")}<button class="back" data-do="main">Back</button></div>`;
        } else if (f.menu === "bag") {
            const items = Object.entries(save!.bag).filter(([id, n]) => n > 0 && (ITEMS[id].kind !== "bubble" || f.kind === "wild" || f.kind === "legend"));
            btns = `<div class="acts list">${items.map(([id, n]) => `<button data-do="item" data-id="${id}"><b>${ITEMS[id].name}</b><small>×${n}${ITEMS[id].kind === "bubble" ? ` · ${Math.round(b.catchChance(id) * 100)}%` : ""}</small></button>`).join("") || "<span class='small'>Your bag is empty.</span>"}<button class="back" data-do="main">Back</button></div>`;
        } else if (f.menu === "team" || f.menu === "swap") {
            const forItem = f.bagItem;
            btns = `<div class="acts list">${save!.team.map((m, i) => {
                const ok = forItem ? itemHelps(m, forItem) : m.hp > 0 && i !== b.at[0];
                return `<button data-do="pick" data-i="${i}"${ok ? "" : " disabled"}>${art(m.s, 30)}<b>${name(m)}</b><small>Lv ${m.l} · ${Math.max(0, m.hp)}/${stats(m).hp}${m.a ? ` · ${m.a}` : ""}</small></button>`;
            }).join("")}${f.menu === "swap" ? "" : `<button class="back" data-do="main">Back</button>`}</div>`;
        }
        panel.innerHTML = msg + btns;
        panel.classList.toggle("choosing", !busy);
        panel.querySelectorAll<HTMLElement>("[data-do]").forEach((el) => el.addEventListener("click", () => battleClick(el)));
        paintArt(panel);
    }

    function effectHint(k: string): string {
        const b = fight!.b, foe = b.mon(1), mv = MOVES[k];
        if (!save!.caught.includes(foe.s) && !save!.seen.includes(foe.s)) return "";
        const n = effect(mv.elem, SPECIES[foe.s].elem);
        return n > 1.3 ? " · <em class='good'>strong!</em>" : n < 0.8 ? " · <em class='bad'>weak</em>" : "";
    }

    function battleClick(el: HTMLElement): void {
        const f = fight!, b = f.b, d = el.dataset.do!;
        if (d === "skip") { f.wait = Math.min(f.wait, 1); f.intro = Math.min(f.intro, 1); return; }
        playPop();
        if (d === "main" || d === "moves" || d === "bag" || d === "team") { f.menu = d; f.bagItem = undefined; return battlePanel(); }
        if (d === "run") return play(b.wild ? { k: "run" } : { k: "rest" });
        if (d === "move") return play({ k: "move", i: Number(el.dataset.i) });
        if (d === "item") {
            const id = el.dataset.id!;
            if (ITEMS[id].kind === "bubble") { save!.bag[id]--; return play({ k: "item", id, at: 0 }); }
            f.bagItem = id;
            f.menu = "team";
            return battlePanel();
        }
        if (d === "pick") {
            const i = Number(el.dataset.i);
            if (f.bagItem) { save!.bag[f.bagItem]--; const id = f.bagItem; f.bagItem = undefined; return play({ k: "item", id, at: i }); }
            if (f.menu === "swap") { b.send(i); f.menu = "none"; take(); return battlePanel(); }
            return play({ k: "swap", i });
        }
    }

    function play(a: Parameters<Battle["turn"]>[0]): void {
        const f = fight!;
        f.menu = "none";
        f.b.turn(a);
        take();
        battlePanel();
    }
    const take = (): void => { const f = fight!; f.queue.push(...f.b.ev); f.b.ev.length = 0; };

    /** One step of battle playback. */
    function battleTick(): void {
        const f = fight!;
        for (const s of [0, 1] as const) {
            f.shownHp[s] += Math.sign(f.hp[s] - f.shownHp[s]) * Math.min(Math.abs(f.hp[s] - f.shownHp[s]), Math.max(0.5, Math.abs(f.hp[s] - f.shownHp[s]) * 0.08));
            f.shake[s] *= 0.85;
            f.lunge[s] *= 0.82;
        }
        if (f.bubble) f.bubble.t++;
        if (f.intro > 0) { f.intro--; if (f.intro === 0) battlePanel(); return; }
        if (f.wait > 0) { f.wait--; if (f.wait > 0) return; }
        const e = f.queue.shift();
        if (!e) {
            if (f.menu !== "none") return;
            if (f.b.result) return endFight();
            f.text = "";
            if (f.b.mustSwap) { f.menu = "swap"; f.text = "Who will you send out?"; }
            else f.menu = "main";
            battlePanel();
            return;
        }
        switch (e.t) {
            case "say": f.text = e.text; f.wait = 60; battlePanel(); break;
            case "use": f.lunge[e.side] = 1; f.wait = 12; playPop(); break;
            case "hit": f.hp[e.side] = e.hp; f.shake[e.side] = e.k > 1.3 ? 14 : 8; f.wait = 22; playThud(); break;
            case "heal": f.hp[e.side] = e.hp; f.wait = 14; break;
            case "faint": f.gone[e.side] = true; f.wait = 26; if (e.side === 0) playFail(); break;
            case "enter": {
                f.at[e.side] = e.i; f.gone[e.side] = false; f.bubble = null;
                const m = f.b.team[e.side][e.i];
                f.hp[e.side] = f.shownHp[e.side] = m.hp;
                if (e.side) see(m.s);
                f.wait = 16;
                break;
            }
            case "bubble": f.bubble = { item: e.item, wobbles: e.wobbles, caught: e.caught, t: 0 }; f.wait = 50 + e.wobbles * 28; break;
            case "level": if (e.i === f.at[0]) f.hp[0] = f.shownHp[0] = save!.team[e.i].hp; playSuccess(); f.wait = 6; break;
        }
    }

    function endFight(): void {
        const f = fight!, s = save!, r = f.b.result!;
        fight = null;
        panel.classList.add("hidden");
        const after: string[] = [];
        let then: (() => void) | undefined;
        if (r === "caught") {
            const m = f.b.mon(1);
            m.a = undefined;
            see(m.s);
            if (!s.caught.includes(m.s)) s.caught.push(m.s);
            if (f.legendId) s.beat.push(f.legendId);
            if (s.team.length < 6) s.team.push(m);
            else if (s.box.length < BOX_MAX) { s.box.push(m); after.push(`${name(m)} went to the ranch. Visit any Rest House to swap.`); }
            playSuccess();
        } else if (r === "win") {
            if (f.kind === "keeper") {
                const k = f.keeper!;
                s.beat.push(k.id);
                s.coins += k.prize;
                after.push(`${k.name}: ${k.after}`, `You got ${k.prize} coins.`);
            } else if (f.kind === "champ") {
                const c = f.champ!;
                s.crests = Math.max(s.crests, here.i / 2);
                s.coins += 400 + s.crests * 150;
                after.push(`${c.name}: ${c.bye}`, `You got the ${c.crest} and ${400 + s.crests * 150} coins!`, s.crests < 8 ? `The road out of ${here.name} is open.` : "That's all eight! Crown Summit waits at the end of the Summit Road.");
                playSuccess();
            } else if (f.kind === "council") {
                const c = f.champ!;
                after.push(`${c.name}: ${c.bye}`);
                council++;
                if (council >= COUNCIL.length) {
                    council = -1;
                    s.coins += 5000;
                    const first = !s.won;
                    s.won = true;
                    markComplete();
                    then = () => finale(first);
                } else then = () => { mode = "menu"; summit(); };
            } else if (f.kind === "legend") after.push(`${name(f.b.mon(1))} slips away into the mist. It will be back after you rest.`);
        } else if (r === "lose") {
            const lost = Math.floor(s.coins * 0.1);
            s.coins -= lost;
            council = -1;
            healAll();
            const town = area(s.rest), d = town.buildings[0].door;
            after.push(`Your team is worn out! You hurry back to the Rest House${lost ? ` and drop ${lost} coins on the way` : ""}.`);
            Object.assign(me, { x: d[0], y: d[1] + 1 });
            here = town;
        }
        for (const m of s.team) if (m.hp > 0 && m.a === "sleep") m.a = undefined;
        // Evolutions and moves to remember
        const grownUp: string[] = [];
        for (const m of s.team) {
            const before = name(m), now = evolve(m);
            if (now) { grownUp.push(`What's this? ${before} is changing… It became ${now}!`); see(m.s); if (!s.caught.includes(m.s)) s.caught.push(m.s); }
        }
        if (grownUp.length) playSuccess();
        mode = "walk";
        if (r === "lose") enterArea(here.i, me.x, me.y, 2);
        store();
        const lines = [...after, ...grownUp];
        if (lines.length) say(lines, then);
        else then?.();
    }

    function finale(first: boolean): void {
        mode = "menu";
        playSuccess();
        screen(`
            <p class="big">Grand Keeper!</p>
            <div class="row">${save!.team.map((m) => art(m.s, 72)).join("")}</div>
            <p>${first ? "You beat the Summit Council. Your team's names are carved into the summit stone." : "The council bows again. Your names are carved a little deeper."}</p>
            <p class="small">${save!.caught.length} of ${SPECIES.length} creatures caught. Three creatures of legend still roam Cinder Road, Windscar Pass and Summit Road, if you haven't met them yet.</p>
            <div class="row"><button class="btn-danger" data-do="out">Keep exploring</button></div>`, { out: () => { const t = area(save!.rest).buildings[0].door; enterArea(save!.rest, t[0], t[1] + 1, 2); } });
    }

    // --- Menu ------------------------------------------------------------------

    function openMenu(tab: "team" | "bag" | "guide" | "crests" = "team"): void {
        if (mode !== "walk" || !save) return;
        mode = "menu";
        menu(tab);
    }

    function menu(tab: "team" | "bag" | "guide" | "crests"): void {
        const s = save!;
        const tabs = (["team", "bag", "guide", "crests"] as const).map((t) => `<button class="tab${t === tab ? " active" : ""}" data-do="tab" data-t="${t}">${{ team: "Team", bag: "Bag", guide: "Guide", crests: "Crests" }[t]}</button>`).join("");
        let body = "";
        if (tab === "team") {
            body = `<div class="list">${s.team.map((m, i) => `
                <div class="mon">${art(m.s, 56)}<div><b>${name(m)}</b> <small>Lv ${m.l}</small> ${elems(m.s)}${m.a ? `<span class="el ail">${m.a}</span>` : ""}
                <div>${hpBar(m)}</div><span class="bar xp"><i style="width:${(m.x / xpNeed(m.l)) * 100}%"></i></span></div>
                <div class="ops">${i ? `<button data-do="lead" data-i="${i}">Lead</button>` : "<span class='small'>Leader</span>"}<button data-do="moves" data-i="${i}">Moves</button></div></div>`).join("")}</div>`;
        } else if (tab === "bag") {
            body = bagList();
        } else if (tab === "guide") {
            body = `<p class="small">${s.seen.length} seen · ${s.caught.length} caught of ${SPECIES.length}</p><div class="dex">${SPECIES.map((sp) => {
                const c = s.caught.includes(sp.id), seen = s.seen.includes(sp.id);
                return `<button class="${c ? "" : "unknown"}" data-do="info" data-s="${sp.id}"${seen ? "" : " disabled"}>${seen ? art(sp.id, 52, !c) : `<span class="qm">?</span>`}<small>${seen ? sp.name : "???"}</small></button>`;
            }).join("")}</div>`;
        } else {
            const names = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => area(townAt(k)).champion!);
            body = `<div class="crests">${names.map((c, i) => `<div class="crest${i < s.crests ? " got" : ""}" style="--c:${ELEM_COLOR[c.elem]}"><span></span><small>${i < s.crests ? c.crest : "?"}</small></div>`).join("")}</div>
                <p>${s.coins} coins · ${s.steps} steps${s.won ? " · ★ Grand Keeper" : ""}</p>`;
        }
        screen(`<div class="row tabs">${tabs}<button class="tab" data-do="close">Close ✕</button></div>${body}`, {
            tab: (el) => menu(el.dataset.t as "team"),
            close: () => { closeScreen(); mode = "walk"; store(); },
            lead: (el) => { const [m] = s.team.splice(Number(el.dataset.i), 1); s.team.unshift(m); store(); menu("team"); },
            moves: (el) => moveEditor(Number(el.dataset.i)),
            use: (el) => pickTarget(el.dataset.id!, () => menu("bag")),
            info: (el) => dexEntry(Number(el.dataset.s)),
        }, tab === "team");
    }

    function bagList(): string {
        const s = save!, items = Object.entries(s.bag).filter(([, n]) => n > 0);
        return `<div class="list">${items.map(([id, n]) => `<div class="item"><b>${ITEMS[id].name} ×${n}</b><small>${ITEMS[id].about}</small>${ITEMS[id].kind === "bubble" ? "" : `<button data-do="use" data-id="${id}">Use</button>`}</div>`).join("") || "<p>Empty.</p>"}</div>`;
    }

    function bagMenu(back: () => void): void {
        screen(`<p class="big">Bag</p>${bagList()}<div class="row"><button data-do="back">Back</button></div>`, {
            use: (el) => pickTarget(el.dataset.id!, () => bagMenu(back)), back,
        });
    }

    function pickTarget(id: string, back: () => void): void {
        const s = save!;
        screen(`<p class="big">${ITEMS[id].name}</p><p class="small">Who gets it?</p><div class="grid">${s.team.map((m, i) => `<button class="mini" data-do="give" data-i="${i}"${itemHelps(m, id) ? "" : " disabled"}>${art(m.s, 40)}<b>${name(m)}</b><small>${Math.max(0, m.hp)}/${stats(m).hp}</small></button>`).join("")}</div><div class="row"><button data-do="back">Back</button></div>`, {
            give: (el) => { useItem(s.team[Number(el.dataset.i)], id); s.bag[id]--; playSuccess(); store(); back(); },
            back,
        });
    }

    function moveEditor(i: number): void {
        const m = save!.team[i], all = known(m);
        screen(`
            <p class="big">${name(m)}'s moves</p><p class="small">Pick up to four to use in battle. Strong ones cost energy ⚡: you get one each turn, up to ${MAX_ENERGY}.</p>
            <div class="list">${all.map((k) => { const mv = MOVES[k], on = m.m.includes(k); return `<button class="movepick${on ? " on" : ""}" data-do="flip" data-k="${k}" style="--c:${ELEM_COLOR[mv.elem]}"><b>${mv.name}</b><small>${mv.elem} · ${mv.power ? `power ${mv.power}` : ""} ${esc(mv.note)} · ${mv.cost ? "⚡".repeat(mv.cost) : "free"}</small><span>${on ? "✓" : ""}</span></button>`; }).join("")}</div>
            <div class="row"><button data-do="back">Done</button></div>`, {
            flip: (el) => {
                const k = el.dataset.k!;
                if (m.m.includes(k)) { if (m.m.length > 1) m.m = m.m.filter((q) => q !== k); }
                else if (m.m.length < 4) m.m.push(k);
                store();
                moveEditor(i);
            },
            back: () => menu("team"),
        }, true);
    }

    function dexEntry(sp: number): void {
        const d = SPECIES[sp], c = save!.caught.includes(sp), [hp, atk, def, spd] = d.base;
        const ev = d.evolve ? `Grows into ${save!.seen.includes(d.evolve.into) ? SPECIES[d.evolve.into].name : "something new"} at level ${d.evolve.at}.` : "";
        screen(`${art(sp, 120, !c)}<p class="big">${d.name}</p><p>${elems(sp)}</p><p>${c ? esc(d.about) : "Catch one to learn more."}</p>
            ${c ? `<p class="small">Health ${hp} · Attack ${atk} · Guard ${def} · Speed ${spd}</p><p class="small">${ev}</p>` : ""}<div class="row"><button data-do="back">Back</button></div>`, { back: () => menu("guide") });
    }

    // --- Loop ------------------------------------------------------------------

    function dirHeld(): Dir | -1 {
        if (Math.hypot(pad.x, pad.y) > 0.35) return Math.abs(pad.x) > Math.abs(pad.y) ? (pad.x > 0 ? 1 : 3) : pad.y > 0 ? 2 : 0;
        const k = (...c: string[]): boolean => c.some((q) => held.has(q));
        if (k("ArrowUp", "KeyW")) return 0;
        if (k("ArrowDown", "KeyS")) return 2;
        if (k("ArrowLeft", "KeyA")) return 3;
        if (k("ArrowRight", "KeyD")) return 1;
        return -1;
    }

    function tick(): void {
        time++;
        if (banner.t > 0) banner.t--;
        if (flash > 0) flash--;
        if (mode === "battle" && fight) return battleTick();
        if (mode === "cutscene" && walker) {
            const w = walker;
            if (w.t > 0) { w.t--; return; }
            const tx = me.x + DX[me.d], ty = me.y + DY[me.d];
            const dx = Math.sign(tx - w.x), dy = Math.sign(ty - w.y);
            if (dx || dy) { w.x += dx * 0.125; w.y += dy * 0.125; if (Math.abs(w.x - Math.round(w.x)) < 0.01 && Math.abs(w.y - Math.round(w.y)) < 0.01) { w.x = Math.round(w.x); w.y = Math.round(w.y); } return; }
            w.k.x = tx;
            w.k.y = ty;
            walker = null;
            keeperBattle(w.k);
            return;
        }
        if (mode !== "walk") return;
        if (me.move > 0) {
            me.move -= 1 / me.speed;
            me.frame++;
            if (me.move <= 0) { me.move = 0; arrived(); }
            return;
        }
        const d = dirHeld();
        if (d >= 0) {
            me.speed = held.has("ShiftLeft") || held.has("ShiftRight") || Math.hypot(pad.x, pad.y) > 0.9 ? 6 : 10;
            tryStep(d as Dir);
        }
    }

    function frame(now: number): void {
        rafId = requestAnimationFrame(frame);
        if (pause.paused) { lastTime = 0; return; }
        if (!lastTime) lastTime = now;
        acc += Math.min(now - lastTime, 100);
        lastTime = now;
        while (acc >= STEP_MS) { tick(); acc -= STEP_MS; }
        render();
    }
    function start(): void { if (rafId === null) { lastTime = 0; rafId = requestAnimationFrame(frame); } }

    // --- Drawing ----------------------------------------------------------------

    function render(): void {
        ctx.save();
        if (fight) drawBattle(fight);
        else if (save && mode !== "title") drawWorld();
        else { ctx.fillStyle = "#2a2142"; ctx.fillRect(0, 0, W, H); }
        if (flash > 0) { ctx.fillStyle = `rgba(255,255,255,${(flash % 10) / 12})`; ctx.fillRect(0, 0, W, H); }
        ctx.restore();
    }

    function drawWorld(): void {
        const a = here, p = PAL[a.biome];
        const f = me.move, px = (me.x - (me.x - me.from[0]) * f) * TS, py = (me.y - (me.y - me.from[1]) * f) * TS;
        const cx = a.w * TS <= W ? (a.w * TS - W) / 2 : Math.max(0, Math.min(a.w * TS - W, px + TS / 2 - W / 2));
        const cy = a.h * TS <= H ? (a.h * TS - H) / 2 : Math.max(0, Math.min(a.h * TS - H, py + TS / 2 - H / 2));
        ctx.fillStyle = p.tree;
        ctx.fillRect(0, 0, W, H);
        ctx.save();
        ctx.translate(-Math.round(cx), -Math.round(cy));
        const x0 = Math.max(0, Math.floor(cx / TS) - 1), x1 = Math.min(a.w - 1, Math.ceil((cx + W) / TS) + 1);
        const y0 = Math.max(0, Math.floor(cy / TS) - 1), y1 = Math.min(a.h - 1, Math.ceil((cy + H) / TS) + 1);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) drawFloor(ctx, a, x, y, time);
        const people: { y: number; draw: () => void }[] = [];
        for (const b of a.buildings) people.push({ y: b.y + b.h - 1, draw: () => drawBuilding(ctx, b, a.champion ? ELEM_COLOR[a.champion.elem] : undefined) });
        const s = save!;
        for (const p2 of a.pickups) if (!has(s.got, p2.id)) people.push({ y: p2.y, draw: () => drawPickup(p2.x, p2.y) });
        for (const t of a.talkers) people.push({ y: t.y, draw: () => drawPerson(ctx, t.x * TS, t.y * TS, t.dir, t.look, 0) });
        for (const k of a.keepers) {
            const w = walker?.k === k ? walker : null, kx = w ? w.x : k.x, ky = w ? w.y : k.y;
            people.push({ y: ky, draw: () => {
                drawPerson(ctx, kx * TS, ky * TS, k.dir, k.rival ? 7 : k.look, w && w.t === 0 ? (Math.floor(time / 6) % 2 ? 1 : -1) : 0);
                if (w && w.t > 0) bubbleText(kx * TS + 20, ky * TS - 14, "!");
            } });
        }
        const L = a.legend;
        if (L && !has(s.beat, L.id)) people.push({ y: L.y, draw: () => drawCreature(ctx, SPECIES[L.s], L.x * TS + 20, L.y * TS + 38, 62, 1, time) });
        const step = me.move > 0 ? (Math.floor(me.frame / 5) % 2 ? 1 : -1) : 0;
        people.push({ y: me.y - (me.move > 0 && me.y > me.from[1] ? 0.5 : 0), draw: () => drawPerson(ctx, px, py, me.d, 0, step, true) });
        people.sort((q, r) => q.y - r.y);
        let pi = 0;
        for (let y = y0; y <= y1; y++) {
            while (pi < people.length && people[pi].y < y) people[pi++].draw();
            for (let x = x0; x <= x1; x++) drawProp(ctx, a, x, y, time);
            while (pi < people.length && people[pi].y <= y) people[pi++].draw();
        }
        while (pi < people.length) people[pi++].draw();
        // Grass in front of your legs
        if (a.t[me.y * a.w + me.x] === T.TALL && me.move === 0) { ctx.fillStyle = p.tall; ctx.fillRect(px + 6, py + 26, 28, 12); }
        ctx.restore();
        if (a.biome === "cave" || a.biome === "gloom") {
            const g = ctx.createRadialGradient(px - cx + 20, py - cy + 20, 90, px - cx + 20, py - cy + 20, 420);
            g.addColorStop(0, "rgba(10,5,25,0)");
            g.addColorStop(1, "rgba(10,5,25,0.6)");
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, W, H);
        }
        const hud = Math.max(1, Math.min(1.6, 640 / (canvas.clientWidth || W)));
        if (banner.t > 0) {
            ctx.globalAlpha = Math.min(1, banner.t / 20);
            ctx.font = canvasFont(20 * hud);
            const w = ctx.measureText(banner.text).width + 30;
            ctx.fillStyle = "rgba(27,21,48,0.85)";
            ctx.beginPath();
            ctx.roundRect(12, 12, w, 36 * hud, 10);
            ctx.fill();
            ctx.fillStyle = "#fff";
            ctx.textAlign = "left";
            ctx.fillText(banner.text, 27, 12 + 25 * hud);
            ctx.globalAlpha = 1;
        }
    }

    function drawPickup(x: number, y: number): void {
        const bx = x * TS + 20, by = y * TS + 24 + Math.sin(time * 0.08 + x) * 2;
        ctx.fillStyle = "rgba(0,0,0,0.2)";
        ctx.beginPath();
        ctx.ellipse(x * TS + 20, y * TS + 36, 10, 3, 0, 0, Math.PI * 2);
        ctx.fill();
        orb(bx, by, 11, "#f472b6");
    }

    function orb(x: number, y: number, r: number, tint: string, squish = 0): void {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(1 + squish, 1 - squish);
        const g = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r);
        g.addColorStop(0, "#ffffff");
        g.addColorStop(0.45, tint + "aa");
        g.addColorStop(1, tint);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#1b1530";
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.restore();
    }

    function bubbleText(x: number, y: number, s: string): void {
        ctx.fillStyle = "#fff";
        ctx.strokeStyle = "#1b1530";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(x - 12, y - 16, 24, 26, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ef4444";
        ctx.font = canvasFont(20);
        ctx.textAlign = "center";
        ctx.fillText(s, x, y + 4);
    }

    function drawBattle(f: Fight): void {
        const p = PAL[here.biome], narrow = canvas.clientWidth < 560, wide = !narrow;
        const sky = ctx.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, here.biome === "cave" || here.biome === "gloom" ? "#2b2440" : here.biome === "ash" ? "#7a4a3a" : here.biome === "snow" ? "#cfe3f6" : "#9fd8f5");
        sky.addColorStop(0.55, p.ground);
        sky.addColorStop(1, p.ground2);
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);
        // Ground from the horizon down, in the area's real surface, fading
        // into haze toward the horizon.
        const horizon = H * 0.36;
        ctx.save();
        ctx.beginPath(); ctx.rect(0, horizon, W, H - horizon); ctx.clip();
        ctx.fillStyle = battleGround(ctx, here.biome);
        ctx.fillRect(0, horizon, W, H - horizon);
        const haze = ctx.createLinearGradient(0, horizon, 0, horizon + H * 0.3);
        haze.addColorStop(0, "rgba(220,235,255,0.55)");
        haze.addColorStop(1, "rgba(220,235,255,0)");
        ctx.fillStyle = haze;
        ctx.fillRect(0, horizon, W, H * 0.3);
        ctx.restore();
        const baseMe = wide ? 300 : 400, baseFoe = wide ? 180 : 196;
        const plate = (x: number, y: number, rx: number): void => {
            // A raised patch of turf: shadow, earthy side, then the grassy top.
            softShadow(ctx, () => { ctx.fillStyle = shadeColor(p.tall2, -40); ctx.beginPath(); ctx.ellipse(x, y, rx, rx * 0.22, 0, 0, Math.PI * 2); ctx.fill(); }, { blur: 16, dx: 10, dy: 10, color: "rgba(0,0,0,0.35)" });
            ctx.fillStyle = texture(ctx, "dirt", { scale: 0.6 });
            ctx.beginPath(); ctx.ellipse(x, y, rx, rx * 0.22, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = battleGround(ctx, here.biome, true);
            ctx.beginPath(); ctx.ellipse(x, y - 4, rx * 0.95, rx * 0.18, 0, 0, Math.PI * 2); ctx.fill();
            const lit = ctx.createLinearGradient(x - rx, 0, x + rx, 0);
            lit.addColorStop(0, "rgba(255,255,230,0.18)"); lit.addColorStop(1, "rgba(0,0,0,0.25)");
            ctx.fillStyle = lit; ctx.fill();
        };
        plate(580, baseFoe, 120);
        plate(210, baseMe, 140);
        for (const side of [1, 0] as const) {
            const m = f.b.team[side][f.at[side]], sp = SPECIES[m.s];
            if (f.gone[side] && f.wait <= 0) continue;
            const caughtNow = side === 1 && f.bubble;
            const x = (side ? 580 : 210) + (Math.random() - 0.5) * f.shake[side] + (side ? -1 : 1) * f.lunge[side] * 40 + (f.intro > 0 ? (side ? 1 : -1) * f.intro * 8 : 0);
            const y = side ? baseFoe : baseMe;
            const size = (side ? 92 : 128) + sp.stage * (side ? 14 : 18);
            if (caughtNow) {
                const bt = f.bubble!.t, tint = ITEMS[f.bubble!.item].power > 2 ? "#a78bfa" : ITEMS[f.bubble!.item].power > 1 ? "#38bdf8" : "#f472b6";
                if (bt < 26) {
                    const k = bt / 26, bx = 210 + (580 - 210) * k, by = baseMe - 120 - Math.sin(k * Math.PI) * 120 + (baseFoe - 60 - (baseMe - 120)) * k;
                    drawCreature(ctx, sp, x, y, size, -1, time);
                    orb(bx, by, 16, tint);
                } else {
                    const wob = Math.floor((bt - 34) / 28), inside = f.bubble!.caught || wob < f.bubble!.wobbles;
                    if (!inside && bt > 34 + f.bubble!.wobbles * 28) drawCreature(ctx, sp, x, y, size, -1, time);
                    else {
                        ctx.save();
                        ctx.globalAlpha = 0.85;
                        drawCreature(ctx, sp, x, y - 20, size * 0.45, -1, time);
                        ctx.restore();
                        orb(x, y - 36, 34, tint, bt > 34 && wob < f.bubble!.wobbles ? Math.sin((bt - 34) * 0.45) * 0.12 : 0);
                        if (f.bubble!.caught && bt > 34 + f.bubble!.wobbles * 28) for (let i = 0; i < 5; i++) { ctx.fillStyle = "#fde047"; ctx.fillRect(x - 40 + i * 20, y - 90 - ((bt * 2 + i * 13) % 30), 5, 5); }
                    }
                }
            } else {
                ctx.save();
                if (f.gone[side]) { ctx.globalAlpha = Math.max(0, f.wait / 26); ctx.translate(0, (26 - f.wait) * 3); }
                drawCreature(ctx, sp, x, y, size, side ? -1 : 1, time + side * 40);
                ctx.restore();
            }
        }
        const hud = Math.max(1, Math.min(1.8, 640 / (canvas.clientWidth || W)));
        statusCard(f, 1, 20, 18, hud);
        statusCard(f, 0, wide ? W - 20 - 290 * hud : W - 20 - 290 * hud, wide ? 196 : 230, hud);
    }

    function statusCard(f: Fight, side: 0 | 1, x: number, y: number, hud: number): void {
        const m = f.b.team[side][f.at[side]], max = stats(m).hp, w = 290, h = side ? 66 : 80;
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(hud, hud);
        ctx.fillStyle = "rgba(27,21,48,0.88)";
        ctx.beginPath();
        ctx.roundRect(0, 0, w, h, 12);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.font = canvasFont(18);
        ctx.textAlign = "left";
        ctx.fillText(SPECIES[m.s].name, 12, 24);
        ctx.textAlign = "right";
        ctx.font = canvasFont(15);
        ctx.fillText(`Lv ${m.l}`, w - 12, 24);
        if (side === 1 && save!.caught.includes(m.s)) { ctx.fillStyle = "#f472b6"; ctx.beginPath(); ctx.arc(w - 62, 18, 6, 0, Math.PI * 2); ctx.fill(); }
        const frac = Math.max(0, f.shownHp[side]) / max;
        ctx.fillStyle = "#0b0816";
        ctx.fillRect(12, 34, w - 24, 10);
        ctx.fillStyle = frac > 0.5 ? "#4ade80" : frac > 0.2 ? "#facc15" : "#f43f5e";
        ctx.fillRect(12, 34, (w - 24) * frac, 10);
        ctx.textAlign = "left";
        ctx.font = canvasFont(12);
        let tx = 12;
        const tags = [...SPECIES[m.s].elem.map((e) => [e, ELEM_COLOR[e]] as const), ...(m.a ? [[m.a, "#f43f5e"] as const] : [])];
        for (const [label, color] of tags) {
            const tw = ctx.measureText(label).width + 12;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.roundRect(tx, 49, tw, 15, 6);
            ctx.fill();
            ctx.fillStyle = "#1b1530";
            ctx.fillText(label, tx + 6, 60);
            tx += tw + 5;
        }
        const en = f.b.sit[side].energy;
        for (let i = 0; i < MAX_ENERGY; i++) {
            ctx.fillStyle = i < en ? "#facc15" : "rgba(255,255,255,0.18)";
            ctx.beginPath();
            ctx.moveTo(w - 16 - i * 13, 50);
            ctx.lineTo(w - 22 - i * 13, 58);
            ctx.lineTo(w - 17 - i * 13, 58);
            ctx.lineTo(w - 20 - i * 13, 65);
            ctx.lineTo(w - 12 - i * 13, 55);
            ctx.lineTo(w - 17 - i * 13, 55);
            ctx.closePath();
            ctx.fill();
        }
        if (side === 0) {
            ctx.fillStyle = "#fff";
            ctx.font = canvasFont(12);
            ctx.textAlign = "left";
            ctx.fillText(`${Math.max(0, Math.round(f.shownHp[0]))} / ${max}`, 12, 77);
            ctx.fillStyle = "#0b0816";
            ctx.fillRect(110, 71, w - 122, 5);
            ctx.fillStyle = "#38bdf8";
            ctx.fillRect(110, 71, (w - 122) * (m.x / xpNeed(m.l)), 5);
        }
        ctx.restore();
    }

    // --- Input -----------------------------------------------------------------

    function confirm(): void {
        if (mode === "walk" && me.move === 0) act();
        else if (mode === "talk") nextLine();
        else if (mode === "battle" && fight) {
            if (fight.wait > 0 || fight.intro > 0) { fight.wait = Math.min(fight.wait, 1); fight.intro = Math.min(fight.intro, 1); }
        }
    }

    const onKeyDown = (e: KeyboardEvent): void => {
        if (e.ctrlKey || e.metaKey || e.altKey || !save || mode === "title") return;
        if ((e.target as HTMLElement)?.tagName === "INPUT") return;
        held.add(e.code);
        if (/^Arrow/.test(e.code) && mode === "walk") e.preventDefault();
        if (e.repeat) return;
        if (e.code === "Space" || e.code === "Enter" || e.code === "KeyZ") {
            if (mode === "walk" || mode === "talk" || (mode === "battle" && fight && fight.menu === "none")) { e.preventDefault(); confirm(); }
        }
        if (e.code === "KeyM" || e.code === "KeyX") {
            if (mode === "walk") openMenu();
            else if (mode === "menu" && !popup.classList.contains("hidden") && card.querySelector("[data-do=close]")) { closeScreen(); mode = "walk"; store(); }
        }
        if (mode === "battle" && fight && fight.menu === "moves" && /^Digit[1-4]$/.test(e.code)) {
            const b = panel.querySelector<HTMLButtonElement>(`[data-do=move][data-i="${Number(e.code[5]) - 1}"]`);
            if (b && !b.disabled) b.click();
        }
    };
    const onKeyUp = (e: KeyboardEvent): void => { held.delete(e.code); };
    const onBlur = (): void => held.clear();
    menuBtn.addEventListener("click", () => openMenu());

    const touch = createTouchPad(shadow, wrap, {
        left: { stick: { onMove: (x, y) => { pad.x = x; pad.y = y; } } },
        right: { buttons: [{ label: "A", aria: "Talk or confirm", size: "main", onDown: confirm }] },
    });
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    // The touch controls and menu button only make sense while walking.
    const sync = setInterval(() => { wrap.classList.toggle("walking", mode === "walk" || mode === "talk" || mode === "cutscene"); }, 100);

    title();
    start();

    if (new URLSearchParams(location.search).has("demo")) {
        Object.assign(window, {
            __cc: {
                get save() { return save; }, get mode() { return mode; }, get fight() { return fight; }, get here() { return here; }, me, tick,
                go: (i: number, x: number, y: number) => enterArea(i, x, y, 2), wild: wildBattle, openMenu, held,
            },
        });
    }

    return () => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        clearInterval(sync);
        store();
        pause.destroy();
        touch.destroy();
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
