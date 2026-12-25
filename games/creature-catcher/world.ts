// The land of Creature Catcher: nine towns joined by nine wild routes. Maps are
// generated from fixed seeds, so they're the same for everyone and cost
// nothing to save. Routes always have a clear way through.

import { ID, SPECIES, STARTERS, grown, makeMon, type Elem, type Mon } from "./data";

export type Biome = "meadow" | "cave" | "beach" | "gold" | "ash" | "snow" | "cliff" | "gloom";
/** Tiles. Anything from TREE up blocks the way. */
export const T = { GROUND: 0, PATH: 1, TALL: 2, FLOWER: 3, TREE: 10, WATER: 11, ROCK: 12, HOUSE: 13, FENCE: 14 } as const;
export const solid = (t: number): boolean => t >= 10;

export type Dir = 0 | 1 | 2 | 3; // up, right, down, left
export const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];

export interface Keeper { id: string; x: number; y: number; dir: Dir; name: string; look: number; before: string; after: string; team: () => Mon[]; smart: number; prize: number; rival?: boolean }
export interface Talker { x: number; y: number; dir: Dir; look: number; lines: string[] }
export interface Pickup { id: string; x: number; y: number; item: string; n: number }
export interface Building { kind: "heal" | "shop" | "hall" | "home"; x: number; y: number; w: number; h: number; door: [number, number]; say?: string[] }
export interface Legend { id: string; x: number; y: number; s: number; l: number }

export interface Area {
    i: number;
    name: string;
    town: boolean;
    biome: Biome;
    w: number;
    h: number;
    t: Uint8Array;
    /** Spots just inside the two exits, and which edge each one is on. */
    start: [number, number];
    end: [number, number];
    startSide: Dir;
    endSide: Dir;
    wild: [species: number, weight: number][];
    level: [number, number];
    keepers: Keeper[];
    talkers: Talker[];
    pickups: Pickup[];
    buildings: Building[];
    legend?: Legend;
    champion?: Champion;
}

export interface Champion { name: string; elem: Elem; crest: string; hello: string; bye: string; team: [number, number][]; look: number }

function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const s = (name: string): number => ID[name];
/** Team shorthand: the right form of a family for its level. */
const team = (list: [number, number][]): (() => Mon[]) => () => list.map(([sp, l]) => makeMon(grown(sp, l), l, 9));

// --- Champions, one per town from the second on ---
const CHAMPIONS: Champion[] = [
    { name: "Fern", elem: "leaf", crest: "Leaf Crest", look: 3, hello: "Everything in this hall grew from one seed. Let's see what you've grown.", bye: "You water your friends well. Take the Leaf Crest.", team: [[s("sporkin"), 9], [s("wiggrub"), 11]] },
    { name: "Brock-Ann", elem: "stone", crest: "Stone Crest", look: 5, hello: "I don't move for anyone. Neither do they.", bye: "Huh. I moved. Here, the Stone Crest is yours.", team: [[s("pebbun"), 16], [s("snailith"), 16], [s("pebbun"), 19]] },
    { name: "Marlow", elem: "water", crest: "Tide Crest", look: 1, hello: "The sea has two moods. You'll be meeting the second one.", bye: "Swept off my own feet! The Tide Crest suits you.", team: [[s("finlet"), 22], [s("jellume"), 22], [s("coilet"), 25]] },
    { name: "Ampère", elem: "spark", crest: "Spark Crest", look: 4, hello: "Don't touch the floor. Or the walls. Ready?", bye: "What a rush! The Spark Crest is yours, it might tingle.", team: [[s("zippit"), 27], [s("jellume"), 28], [s("joltail"), 31]] },
    { name: "Cinda", elem: "fire", crest: "Ember Crest", look: 2, hello: "Careful. Everything here is hot, and that includes my temper.", bye: "You kept your cool. Take the Ember Crest.", team: [[s("magmite"), 33], [STARTERS[1], 33], [s("ashling"), 36]] },
    { name: "Old Nils", elem: "frost", crest: "Frost Crest", look: 6, hello: "Shut the door, you're letting the warm in.", bye: "Well, I'm thawed. The Frost Crest is yours.", team: [[s("icip"), 37], [s("chillow"), 38], [s("coilet"), 38], [s("icip"), 41]] },
    { name: "Skye", elem: "wind", crest: "Gale Crest", look: 1, hello: "I was told to wait up here for someone good. I hope it's you.", bye: "It was you! Let the Gale Crest lift you.", team: [[s("flitter"), 43], [s("puffle"), 44], [s("ashling"), 45], [s("joltail"), 47]] },
    { name: "Madam Vesper", elem: "shadow", crest: "Dusk Crest", look: 5, hello: "I already know how this ends. Do you?", bye: "Not the ending I saw. Keep the Dusk Crest, and surprise them all.", team: [[s("duskit"), 48], [s("sporkin"), 49], [s("wisple"), 50], [s("duskit"), 52]] },
];

/** The last challenge: fought one after another, healing in between is up to you. */
export const COUNCIL: Champion[] = [
    { name: "Elder Moss", elem: "leaf", crest: "", look: 6, hello: "Four battles. No rest but what you carry. I am the first.", bye: "Go on, then.", team: [[STARTERS[0], 51], [s("wiggrub"), 51], [s("sporkin"), 52], [s("snailith"), 53]] },
    { name: "Elder Flint", elem: "fire", crest: "", look: 2, hello: "Moss went easy on you. I won't.", bye: "Hah! Good. Onward.", team: [[s("magmite"), 52], [s("ashling"), 53], [s("pebbun"), 53], [STARTERS[1], 54]] },
    { name: "Elder Rime", elem: "frost", crest: "", look: 3, hello: "Breathe slowly. It will all be still soon.", bye: "…And yet you move.", team: [[s("icip"), 52], [s("coilet"), 53], [s("chillow"), 53], [s("wisple"), 54]] },
    { name: "Grand Keeper Sol", elem: "plain", crest: "", look: 4, hello: "I've held this chair for thirty years. Show me why I should give it up.", bye: "Thirty years, and that was the best battle of them all. The chair is yours, Grand Keeper.", team: [[s("nibbin"), 54], [s("jellume"), 55], [s("duskit"), 55], [s("joltail"), 56], [STARTERS[2], 58]] },
];

const TOWNS: [string, Biome, string[][]][] = [
    ["Mossford", "meadow", [["Creatures with the same element as a move hit harder with it."], ["Tall grass rustles when you walk through it. That's where the wild ones are!"]]],
    ["Fernwick", "meadow", [["Weaken a wild creature first. A tired one stays in the bubble."], ["Strong moves cost energy. You get one back every turn."]]],
    ["Deepdelve", "cliff", [["You can travel between towns you've visited by balloon. Ask at any Rest House."], ["Stone shrugs off fire and spark. Water wears it down, though."]]],
    ["Saltmere", "beach", [["A sleeping creature is much easier to catch."], ["My cousin swears there's a hill on Cinder Road that breathes."]]],
    ["Goldenrod Plains", "gold", [["Your friends on the bench learn too, just more slowly."], ["Spare creatures wait for you at the Rest House."]]],
    ["Ashgate", "ash", [["Burned creatures hit more softly."], ["A numb creature is slow and sometimes can't move at all."]]],
    ["Frostholm", "snow", [["On clear nights a bird made of colours crosses Windscar Pass."], ["Spring Water wakes a creature that has fainted."]]],
    ["Highperch", "cliff", [["Wind moves are quick. Quick Gust always goes first."], ["Something sleeps on the Summit Road. Nobody walks past it twice."]]],
    ["Vesperhollow", "gloom", [["The Summit Council never turns anyone away. They don't need to."], ["Stock up before the council. There's no shop between the four of them."]]],
    ["Crown Summit", "snow", [["This is as high as it goes. Unless you count the sky."], ["Win or lose, everyone remembers their first climb."]]],
];

const n = (x: string, w: number): [number, number] => [s(x), w];
interface RouteDef { name: string; biome: Biome; dir: "E" | "N"; wild: [number, number][]; lv: [number, number]; keepers: number; legend?: [number, number] }
const ROUTES: RouteDef[] = [
    { name: "Dewdrop Trail", biome: "meadow", dir: "E", lv: [2, 5], keepers: 3, wild: [n("nibbin", 4), n("flitter", 4), n("wiggrub", 4), n("puffle", 1)] },
    { name: "Hollow Caves", biome: "cave", dir: "N", lv: [10, 15], keepers: 4, wild: [n("pebbun", 5), n("snailith", 2), n("wisple", 2), n("magmite", 2), n("sporkin", 1)] },
    { name: "Seabreeze Shore", biome: "beach", dir: "E", lv: [16, 21], keepers: 4, wild: [n("finlet", 5), n("jellume", 3), n("puffle", 3), n("snailith", 2), n("coilet", 1)] },
    { name: "Amber Fields", biome: "gold", dir: "N", lv: [21, 26], keepers: 5, wild: [n("zippit", 5), n("joltail", 2), n("nibbin", 3), n("flitter", 3), n("duskit", 1)] },
    { name: "Cinder Road", biome: "ash", dir: "E", lv: [27, 32], keepers: 5, wild: [n("magmite", 5), n("ashling", 1), n("pebbun", 3), n("duskit", 2)], legend: [s("terravast"), 38] },
    { name: "Shiver Pass", biome: "snow", dir: "N", lv: [33, 37], keepers: 5, wild: [n("icip", 5), n("chillow", 3), n("wisple", 2), n("coilet", 1)] },
    { name: "Windscar Pass", biome: "cliff", dir: "E", lv: [38, 42], keepers: 5, wild: [n("flitter", 3), n("puffle", 3), n("joltail", 3), n("chillow", 2), n("ashling", 1)], legend: [s("aurorix"), 48] },
    { name: "Murkwood", biome: "gloom", dir: "N", lv: [43, 47], keepers: 6, wild: [n("wisple", 5), n("duskit", 3), n("sporkin", 3), n("wiggrub", 2)] },
    { name: "Summit Road", biome: "snow", dir: "E", lv: [48, 53], keepers: 6, wild: [n("icip", 3), n("chillow", 3), n("pebbun", 3), n("joltail", 2), n("wisple", 2)], legend: [s("umbrawyrm"), 56] },
];

const FOLK = ["Camper Theo", "Picnicker Wren", "Hiker Bo", "Student Ilse", "Fisher Otto", "Birdwatcher Nia", "Twins Pip & Pop", "Baker Suki", "Runner Ade", "Painter Lou", "Gardener Tam", "Drummer Kai", "Sailor Ines", "Scout Remy", "Poet Juniper", "Mechanic Gus"];
const BEFORE = ["Hey! Our eyes met. You know what that means.", "I've been training all morning for this!", "You look strong. Let's find out.", "One quick battle, then lunch.", "My creatures have been so bored. Help me out!", "Nobody gets by without a battle. I checked the rules. I wrote the rules."];
const AFTER = ["Good one. I learned something.", "I'm going to need a longer lunch.", "Next time I'll bring snacks for everybody.", "Wow. You two really understand each other.", "Keep going! The next town is worth it."];

export const ALL_AREAS = TOWNS.length + ROUTES.length;
export const townAt = (k: number): number => k * 2;
export const TOWN_NAMES = TOWNS.map((t) => t[0]);

const cache = new Map<number, Area>();
/** Areas alternate: even numbers are towns, odd ones the routes between them. */
export function area(i: number): Area {
    let a = cache.get(i);
    if (!a) cache.set(i, (a = i % 2 ? makeRoute((i - 1) / 2) : makeTown(i / 2)));
    return a;
}

const sides = (dir: "E" | "N"): [Dir, Dir] => (dir === "E" ? [3, 1] : [2, 0]);

function makeRoute(r: number): Area {
    const d = ROUTES[r], rnd = rng(7919 * (r + 3)), [startSide, endSide] = sides(d.dir);
    const long = 58 + r * 2, wide = 26, w = d.dir === "E" ? long : wide, h = d.dir === "E" ? wide : long;
    const t = new Uint8Array(w * h).fill(d.biome === "cave" || d.biome === "cliff" || d.biome === "ash" ? T.ROCK : T.TREE);
    // Work along the route: u runs from start to end, v across it.
    const at = (u: number, v: number): [number, number] => (d.dir === "E" ? [u, v] : [v, h - 1 - u]);
    const set = (u: number, v: number, k: number, edge = 1): void => {
        if (v < edge || v >= wide - edge || u < 0 || u >= long) return;
        const [x, y] = at(u, v);
        t[y * w + x] = k;
    };
    const get = (u: number, v: number): number => { const [x, y] = at(u, v); return t[y * w + x]; };
    const blob = (u: number, v: number, ru: number, rv: number, k: number, only?: (k: number) => boolean): void => {
        for (let a = -ru; a <= ru; a++) for (let b = -rv; b <= rv; b++) {
            if (u + a < 2 || u + a > long - 3 || v + b < 2 || v + b > wide - 3) continue;
            if ((a * a) / (ru * ru + 0.5) + (b * b) / (rv * rv + 0.5) <= 0.75 + rnd() * 0.4 && (!only || only(get(u + a, v + b)))) set(u + a, v + b, k);
        }
    };
    // The way through: zig-zag between waypoints.
    const mid = wide >> 1, way: [number, number][] = [[0, mid]];
    const legs = 6 + (r >> 1);
    for (let i = 1; i < legs; i++) way.push([Math.round((long * i) / legs), i % 2 === Math.floor(rnd() * 1.4) ? 5 + Math.floor(rnd() * 5) : wide - 10 + Math.floor(rnd() * 5)]);
    way.push([long - 1, mid]);
    const trail: [number, number][] = [];
    for (let i = 0; i < way.length - 1; i++) {
        let [u, v] = way[i];
        const [u2, v2] = way[i + 1], turn = u + Math.round((u2 - u) * (0.3 + rnd() * 0.4));
        while (u !== u2 || v !== v2) {
            trail.push([u, v]);
            if (u < turn || v === v2) u++; else v += Math.sign(v2 - v);
        }
    }
    trail.push([long - 1, mid]);
    for (const [u, v] of trail) blob(u, v, 2, 2, T.GROUND);
    for (const [u, v] of way) blob(u, v, 5, 4, T.GROUND);
    // Side clearings, each joined to the trail.
    const nooks: [number, number][] = [];
    for (let i = 0; i < 7 + r; i++) {
        const [u, v] = trail[Math.floor(trail.length * ((i + 0.5 + rnd() * 0.6) / (7.6 + r)))];
        const v2 = v < mid ? Math.min(wide - 5, v + 9 + Math.floor(rnd() * 5)) : Math.max(4, v - 9 - Math.floor(rnd() * 5));
        for (let q = v; q !== v2; q += Math.sign(v2 - v)) { set(u, q, T.GROUND, 2); set(u + 1, q, T.GROUND, 2); }
        blob(u, v2, 3, 2, T.GROUND);
        nooks.push([Math.max(3, Math.min(long - 4, u)), v2]);
    }
    const near = new Set(trail.map(([u, v]) => u * 100 + v));
    const open = (k: number): boolean => k === T.GROUND;
    for (let i = 0; i < 12 + r; i++) { const [u, v] = trail[Math.floor(rnd() * trail.length)]; blob(u + Math.floor(rnd() * 9) - 4, v + Math.floor(rnd() * 7) - 3, 3, 2, T.TALL, open); }
    for (const [u, v] of nooks) if (rnd() < 0.7) blob(u, v, 3, 2, T.TALL, open);
    for (let i = 0; i < 40; i++) blob(Math.floor(rnd() * long), Math.floor(rnd() * wide), 1, 1, T.FLOWER, (k) => open(k) && rnd() < 0.5);
    // Water replaces forest, never floor, so nothing gets cut off.
    for (let i = 0; i < (d.biome === "beach" ? 26 : 8); i++) blob(Math.floor(rnd() * long), Math.floor(rnd() * wide), 4, 3, T.WATER, (k) => solid(k));
    // The trail itself, with grass left growing across two stretches.
    trail.forEach(([u, v], i) => {
        const f = i / trail.length, wildBit = (f > 0.2 && f < 0.3) || (f > 0.58 && f < 0.68);
        set(u, v, wildBit ? T.TALL : T.PATH);
        if (wildBit) { set(u, v + 1, T.TALL); set(u, v - 1, T.TALL); }
    });

    const taken = new Set<string>();
    const free = (u: number, v: number): boolean => { const k = at(u, v).join(); if (taken.has(k) || solid(get(u, v))) return false; taken.add(k); return true; };
    const keepers: Keeper[] = [], rival = r === 1 || r === 4 || r === 8;
    const count = d.keepers + (rival ? 1 : 0);
    for (let i = 0; i < count; i++) {
        const isRival = rival && i === count - 1;
        const from = Math.floor(trail.length * (isRival ? 0.93 : 0.12 + (0.76 * i) / d.keepers));
        // Stand one to three steps off the trail, looking at it.
        for (let j = from, done = false; !done && j < trail.length - 1; j++) {
            const [u, v] = trail[j], straight = trail[j + 1][1] === v && trail[j - 1]?.[1] === v;
            if (!straight) continue;
            for (const off of [2, -2, 1, -1]) {
                const q = v + off;
                if (near.has(u * 100 + q) || solid(get(u, q)) || (Math.abs(off) === 2 && solid(get(u, v + off / 2)))) continue;
                if (!free(u, q)) continue;
                const [x, y] = at(u, q), [tx, ty] = at(u, v);
                const dir = (tx > x ? 1 : tx < x ? 3 : ty > y ? 2 : 0) as Dir;
                const id = `k${r}.${i}`, lo = d.lv[0], hi = d.lv[1];
                if (isRival) {
                    keepers.push({ id, x, y, dir, name: "Juno", look: 7, rival: true, smart: 0.7, prize: 200 + r * 120, before: ["There you are! I've been catching non-stop. Battle me!", "You again! Good. My team's been asking about yours.", "One more, for old times' sake. Then we both climb."][r === 1 ? 0 : r === 4 ? 1 : 2], after: "Ugh! Okay, okay. Next time!", team: () => [] });
                } else {
                    const size = Math.min(4, 1 + (r > 0 ? 1 : 0) + (r > 5 ? 1 : 0) + (rnd() < 0.35 ? 1 : 0)), list: [number, number][] = [];
                    for (let q2 = 0; q2 < size; q2++) list.push([d.wild[Math.floor(rnd() * d.wild.length)][0], Math.max(4, Math.round(lo + (hi - lo) * (0.2 + (0.75 * i) / d.keepers) + rnd() * 1.5))]);
                    const who = (r * 5 + i * 3) % FOLK.length;
                    keepers.push({ id, x, y, dir, name: FOLK[who], look: who % 7, smart: 0.2 + r * 0.035, prize: 40 + Math.round(hi * 9), before: BEFORE[(r + i) % BEFORE.length], after: AFTER[(r * 2 + i) % AFTER.length], team: team(list) });
                }
                done = true;
                break;
            }
        }
    }
    const loot = ["berry", "bubble", "pie", "big", "tonic", "spring", "prism", "feast"];
    const pickups: Pickup[] = [];
    let legend: Legend | undefined;
    nooks.forEach(([u, v], i) => {
        if (d.legend && !legend && i >= nooks.length - 3 && free(u, v)) { const [x, y] = at(u, v); legend = { id: `g${r}`, x, y, s: d.legend[0], l: d.legend[1] }; return; }
        if (!free(u, v)) return;
        const [x, y] = at(u, v), item = loot[Math.min(loot.length - 1, Math.floor(rnd() * (3 + r * 0.8)))];
        pickups.push({ id: `p${r}.${i}`, x, y, item, n: item === "bubble" ? 3 : 1 });
    });
    return {
        i: r * 2 + 1, name: d.name, town: false, biome: d.biome, w, h, t, start: at(0, mid), end: at(long - 1, mid), startSide, endSide,
        wild: d.wild, level: d.lv, keepers, talkers: [], pickups, buildings: [], legend,
    };
}

function makeTown(k: number): Area {
    const [name, biome, chat] = TOWNS[k], rnd = rng(104729 * (k + 2)), w = 30, h = 24;
    const t = new Uint8Array(w * h);
    const put = (x: number, y: number, v: number): void => { if (x >= 0 && y >= 0 && x < w && y < h) t[y * w + x] = v; };
    for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) put(x, y, biome === "cliff" || biome === "ash" ? T.ROCK : T.TREE);
    const startSide: Dir = k ? (ROUTES[k - 1].dir === "E" ? 3 : 2) : 3, endSide: Dir = k < ROUTES.length ? (ROUTES[k].dir === "E" ? 1 : 0) : 1;
    const edge = (side: Dir): [number, number] => (side === 3 ? [0, 12] : side === 1 ? [w - 1, 12] : side === 0 ? [15, 0] : [15, h - 1]);
    const road = (x0: number, y0: number, x1: number, y1: number): void => {
        for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) put(x, y0, T.PATH);
        for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) put(x1, y, T.PATH);
    };
    for (let i = 0; i < 36; i++) { const x = 2 + Math.floor(rnd() * (w - 4)), y = 2 + Math.floor(rnd() * (h - 4)); put(x, y, T.FLOWER); }
    road(4, 12, w - 5, 12);
    const buildings: Building[] = [];
    const build = (kind: Building["kind"], x: number, y: number, bw: number, bh: number, say?: string[]): void => {
        for (let a = 0; a < bw; a++) for (let b = 0; b < bh; b++) put(x + a, y + b, T.HOUSE);
        const door: [number, number] = [x + (bw >> 1), y + bh - 1];
        buildings.push({ kind, x, y, w: bw, h: bh, door, say });
        road(door[0], door[1] + 1, door[0], 12);
    };
    build("heal", 5, 6, 5, 4);
    build("shop", 20, 6, 5, 4);
    if (k > 0) build("hall", 4, 15, 7, 5); else build("home", 5, 15, 5, 4, ["Your bed. Still warm.", "You packed everything. Even the spare socks."]);
    build("home", 20, 15, 4, 4, ["Somebody's cooking something with far too much garlic.", "A note on the door: gone catching, back by supper."]);
    for (const b of buildings) if (b.y > 12) road(b.door[0], b.door[1] + 1, b.door[0] + (b.w >> 1) + 1, 12);
    // A pond to look at
    for (let x = 13; x < 18; x++) for (let y = 16; y < 19; y++) if (!((x === 13 || x === 17) && (y === 16 || y === 18))) put(x, y, biome === "ash" ? T.ROCK : T.WATER);
    for (const side of [startSide, endSide]) {
        const [x, y] = edge(side);
        if ((side === startSide && k === 0) || (side === endSide && k === ROUTES.length)) continue;
        if (x === 0) road(0, 12, 5, 12);
        else if (x === w - 1) road(w - 6, 12, w - 1, 12);
        else if (y === 0) road(15, 0, 15, 12);
        else { road(18, h - 1, 18, 12); road(15, h - 1, 18, h - 1); for (let q = h - 3; q < h; q++) { put(15, q, T.PATH); put(18, q, T.PATH); } for (let q = 15; q <= 18; q++) put(q, h - 3, T.PATH); for (const q of [16, 17]) { put(q, h - 2, T.FENCE); put(q, h - 1, T.FENCE); } put(18, h - 1, T.FENCE); put(18, h - 2, T.FENCE); }
    }
    const talkers: Talker[] = [
        { x: 12, y: 10, dir: 2, look: (k * 3) % 7, lines: chat[0] },
        { x: 25, y: 14, dir: 3, look: (k * 3 + 4) % 7, lines: chat[1] },
    ];
    return {
        i: k * 2, name, town: true, biome, w, h, t, start: edge(startSide), end: edge(endSide), startSide, endSide,
        wild: [], level: [1, 1], keepers: [], talkers, pickups: [], buildings, champion: k > 0 && k <= CHAMPIONS.length ? CHAMPIONS[k - 1] : undefined,
    };
}

/** Juno picks the starter that beats yours. */
export function rivalTeam(route: number, starter: number): Mon[] {
    const mine = STARTERS.indexOf(starter), theirs = STARTERS[(mine + 1) % 3];
    const list: [number, number][] = route === 1 ? [[s("flitter"), 14], [theirs, 16]]
        : route === 4 ? [[s("flitter"), 31], [s("zippit"), 31], [s("nibbin"), 32], [theirs, 34]]
            : [[s("flitter"), 51], [s("zippit"), 51], [s("nibbin"), 52], [s("icip"), 52], [theirs, 55]];
    return team(list)();
}

export const champTeam = (c: Champion): Mon[] => team(c.team)();
export const totalSpecies = SPECIES.length;
