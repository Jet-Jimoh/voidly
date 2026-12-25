// Creature Catcher's elements, moves and creatures. Everything here is data;
// battle.ts holds the rules and art.ts draws the creatures from `look`.

export type Elem = "plain" | "leaf" | "fire" | "water" | "spark" | "stone" | "wind" | "frost" | "shadow";

export const ELEM_COLOR: Record<Elem, string> = {
    plain: "#a8a29e", leaf: "#4ade80", fire: "#fb7185", water: "#38bdf8", spark: "#facc15",
    stone: "#b08968", wind: "#7dd3c0", frost: "#a5d8ff", shadow: "#a78bfa",
};

/** Each element beats the ones listed, and those hit it back weakly. */
export const BEATS: Record<Elem, Elem[]> = {
    plain: [], leaf: ["water", "stone"], fire: ["leaf", "frost"], water: ["fire", "stone"], spark: ["water", "wind"],
    stone: ["fire", "spark"], wind: ["leaf", "shadow"], frost: ["wind", "leaf"], shadow: ["spark", "frost"],
};

export function effect(move: Elem, target: Elem[]): number {
    let k = 1;
    for (const t of target) {
        if (BEATS[move].includes(t)) k *= 1.6;
        else if (BEATS[t].includes(move) || (t === move && move !== "plain")) k *= 0.62;
    }
    return k;
}

export type Ail = "burn" | "poison" | "sleep" | "numb";

export interface Move {
    name: string;
    elem: Elem;
    power: number;
    acc: number;
    /** Energy used. Creatures gain one energy a turn. */
    cost: number;
    note: string;
    ail?: [Ail, number];
    /** Stat steps: [who, stat, steps]. */
    stat?: ["me" | "foe", "atk" | "def" | "spd", number];
    heal?: number;
    drain?: number;
    first?: boolean;
}

const hit = (name: string, elem: Elem, power: number, cost: number, acc = 100, extra: Partial<Move> = {}, note = ""): Move => ({ name, elem, power, acc, cost, note, ...extra });

export const MOVES: Record<string, Move> = {
    strike: hit("Headbonk", "plain", 38, 0),
    slam: hit("Body Flop", "plain", 60, 1),
    leaf1: hit("Leaf Flick", "leaf", 40, 0),
    leaf2: hit("Sap Siphon", "leaf", 62, 2, 100, { drain: 0.5 }, "heals you"),
    leaf3: hit("Wildwood Crash", "leaf", 108, 4, 92),
    fire1: hit("Spark Spit", "fire", 40, 0),
    fire2: hit("Blaze Dash", "fire", 72, 2, 100, { ail: ["burn", 0.3] }, "may burn"),
    fire3: hit("Furnace Roar", "fire", 115, 4, 88),
    water1: hit("Splash Shot", "water", 40, 0),
    water2: hit("Undertow", "water", 68, 2, 100, { stat: ["foe", "spd", -1] }, "slows"),
    water3: hit("Tidal Slam", "water", 110, 4, 92),
    spark1: hit("Static Snap", "spark", 40, 0),
    spark2: hit("Volt Lash", "spark", 68, 2, 100, { ail: ["numb", 0.35] }, "may numb"),
    spark3: hit("Thunderhead", "spark", 115, 4, 88),
    stone1: hit("Pebble Toss", "stone", 42, 0, 95),
    stone2: hit("Bedrock Bash", "stone", 66, 2, 100, { stat: ["me", "def", 1] }, "raises guard"),
    stone3: hit("Landslide", "stone", 118, 4, 85),
    wind1: hit("Quick Gust", "wind", 36, 0, 100, { first: true }, "goes first"),
    wind2: hit("Slipstream", "wind", 64, 2, 100, { stat: ["me", "spd", 1] }, "speeds you up"),
    wind3: hit("Cyclone Dive", "wind", 110, 4, 92),
    frost1: hit("Snow Nip", "frost", 40, 0),
    frost2: hit("Icicle Fan", "frost", 68, 2, 100, { stat: ["foe", "atk", -1] }, "weakens"),
    frost3: hit("Whiteout", "frost", 112, 4, 90),
    shadow1: hit("Dusk Claw", "shadow", 40, 0),
    shadow2: hit("Dream Sip", "shadow", 62, 2, 100, { drain: 0.5 }, "heals you"),
    shadow3: hit("Midnight Maw", "shadow", 110, 4, 92),
    focus: hit("Psych Up", "plain", 0, 1, 100, { stat: ["me", "atk", 2] }, "attack up"),
    guard: hit("Hunker Down", "plain", 0, 1, 100, { stat: ["me", "def", 2] }, "guard up"),
    growl: hit("Big Growl", "plain", 0, 0, 100, { stat: ["foe", "atk", -1] }, "weakens"),
    dust: hit("Itchy Dust", "leaf", 0, 1, 90, { ail: ["poison", 1] }, "poisons"),
    lull: hit("Lullaby", "wind", 0, 2, 75, { ail: ["sleep", 1] }, "puts to sleep"),
    ember: hit("Hot Coals", "fire", 0, 1, 90, { ail: ["burn", 1] }, "burns"),
    jolt: hit("Pins & Needles", "spark", 0, 1, 90, { ail: ["numb", 1] }, "numbs"),
    nap: hit("Power Nap", "plain", 0, 3, 100, { heal: 0.45 }, "heals 45%"),
};

export type Plan = "quad" | "biped" | "bird" | "serpent" | "fish" | "blob" | "ghost" | "bug" | "shell" | "golem";

export interface Look {
    plan: Plan;
    /** Body, belly, accent. */
    c: [string, string, string];
    /** Extra parts: antler, horn, ears, cat, mane, leaf, flame, fin, bolt, spikes, wings, crest, cap, halo, fang. */
    f: string[];
}

export interface Species {
    id: number;
    name: string;
    elem: Elem[];
    base: [hp: number, atk: number, def: number, spd: number];
    stage: number;
    stages: number;
    evolve?: { at: number; into: number };
    /** 0 common, 1 uncommon, 2 rare, 3 one of a kind. */
    rare: number;
    look: Look;
    learn: [number, string][];
    about: string;
}

export const SPECIES: Species[] = [];

type Row = [name: string, elem: string, hp: number, atk: number, def: number, spd: number, about: string];

/** A family: shared looks, coverage element, two trick moves, evolution levels. */
function line(plan: Plan, c: [string, string, string], f: string[][], cover: Elem, tricks: [string, string], rare: number, evo: number[], rows: Row[]): number {
    const first = SPECIES.length;
    rows.forEach(([name, el, hp, atk, def, spd, about], i) => {
        const elem = el.split("/") as Elem[];
        const main = elem[0] === "plain" && elem[1] ? elem[1] : elem[0];
        const learn: [number, string][] = [[1, "strike"]];
        if (main === "plain") learn.push([1, "growl"], [8, tricks[0]], [12, "slam"], [18, `${cover}1`], [24, `${cover}2`], [32, tricks[1]], [38, `${cover}3`]);
        else learn.push([3, `${main}1`], [8, tricks[0]], [13, "slam"], [18, `${main}2`], [24, `${elem[1] ?? cover}2`], [30, tricks[1]], [36, `${main}3`], [44, `${elem[1] ?? cover}3`]);
        SPECIES.push({
            id: first + i, name, elem, base: [hp, atk, def, spd], stage: i, stages: rows.length, rare, about, learn,
            evolve: i < rows.length - 1 ? { at: evo[i], into: first + i + 1 } : undefined,
            look: { plan, c, f: f.slice(0, i + 1).flat() },
        });
    });
    return first;
}

// --- Starters ---
export const STARTERS = [
    line("quad", ["#65b96b", "#dcf5c8", "#8b5e34"], [["leaf", "ears"], ["antler"], ["mane", "big"]], "stone", ["guard", "nap"], 2, [16, 32], [
        ["Budlop", "leaf", 56, 54, 56, 48, "Naps in flowerbeds. The bud on its head opens when it trusts you."],
        ["Fernhart", "leaf", 68, 64, 70, 62, "Its antlers grow berries that it shares with smaller creatures."],
        ["Grovestag", "leaf/stone", 88, 88, 94, 74, "Moss, stones and nests gather on its back until it looks like a hill."],
    ]),
    line("quad", ["#f2793a", "#ffe1b3", "#b91c1c"], [["cat", "flame"], ["mane"], ["fang", "big"]], "wind", ["focus", "ember"], 2, [16, 32], [
        ["Cindle", "fire", 50, 58, 46, 62, "Its tail is a wick. It hates baths and loves toast."],
        ["Flarrow", "fire", 60, 72, 54, 78, "Runs in zigzags so the grass behind it only smokes."],
        ["Pyrelynx", "fire/wind", 76, 98, 68, 102, "Sprints up thermals made by its own burning mane."],
    ]),
    line("biped", ["#4aa8e0", "#e0f4ff", "#1e5fa8"], [["ears"], ["fin"], ["crest", "big"]], "frost", ["growl", "nap"], 2, [16, 32], [
        ["Plashy", "water", 58, 54, 52, 50, "Carries its favourite pebble everywhere and juggles it when nervous."],
        ["Rivulot", "water", 72, 64, 64, 64, "Builds dams in an hour, then rides them downstream when they break."],
        ["Torrenox", "water/frost", 96, 86, 86, 76, "One clap of its paws can hold back a whole river."],
    ]),
];

// --- Wild families ---
export const ID: Record<string, number> = {};
const wild: [string, number][] = [
    ["nibbin", line("quad", ["#c49a6c", "#f7e7cf", "#7c5a3a"], [["ears"], ["fang", "big"]], "stone", ["guard", "focus"], 0, [18], [
        ["Nibbin", "plain", 46, 48, 40, 54, "Will trade its best acorn for your worst snack."],
        ["Gnawbear", "plain", 92, 86, 72, 58, "Sharpens its teeth on fence posts. Farmers are not amused."],
    ])],
    ["flitter", line("bird", ["#8ecae6", "#ffffff", "#f59e0b"], [["crest"], ["big"]], "spark", ["growl", "focus"], 0, [17], [
        ["Flitter", "wind", 40, 46, 38, 64, "Always takes the long way round to show off."],
        ["Galewing", "wind", 70, 82, 62, 98, "Can nap while gliding. Often overshoots."],
    ])],
    ["wiggrub", line("bug", ["#a3d977", "#f2ffd6", "#7c3aed"], [["horn"], ["wings"]], "wind", ["dust", "lull"], 0, [13], [
        ["Wiggrub", "leaf", 44, 40, 46, 38, "Eats a hole in a leaf, then wears the leaf."],
        ["Mothmelow", "leaf/wind", 72, 70, 62, 82, "The dust from its wings smells like warm marshmallow."],
    ])],
    ["sporkin", line("blob", ["#f6d9b8", "#fff4e4", "#ef4444"], [["cap"], ["big"]], "shadow", ["dust", "nap"], 1, [22], [
        ["Sporkin", "leaf", 56, 44, 52, 30, "Its hat is not a hat. Do not try to take its hat."],
        ["Fungrove", "leaf/shadow", 98, 72, 84, 40, "Hums at night. Everyone nearby has the same dream."],
    ])],
    ["pebbun", line("golem", ["#a89078", "#d8c8b4", "#6b5744"], [["ears"], ["spikes"], ["crest", "big"]], "stone", ["guard", "focus"], 0, [20, 34], [
        ["Pebbun", "stone", 48, 52, 62, 30, "Pretends to be a rock. Gives itself away by sneezing."],
        ["Boulderam", "stone", 68, 74, 84, 38, "Settles arguments by headbutting. Wins most of them."],
        ["Cragolith", "stone", 90, 100, 112, 44, "Old ones have paths on their shoulders, and hikers on the paths."],
    ])],
    ["snailith", line("shell", ["#c9b6e4", "#f4ecff", "#7a5cc0"], [["horn"], ["spikes", "big"]], "water", ["guard", "nap"], 1, [25], [
        ["Snailith", "stone", 50, 40, 74, 18, "Grows one crystal a year and is proud of every one."],
        ["Shellgem", "stone/water", 82, 70, 120, 30, "Its shell rings like a bell when rain hits it."],
    ])],
    ["duskit", line("quad", ["#5b4b8a", "#c4b5fd", "#facc15"], [["cat"], ["fang", "big"]], "fire", ["growl", "focus"], 1, [27], [
        ["Duskit", "shadow", 46, 56, 42, 64, "Steals left socks. Only left socks."],
        ["Noctiger", "shadow", 78, 96, 66, 92, "Its stripes are windows to somewhere darker."],
    ])],
    ["finlet", line("fish", ["#f28ca5", "#ffe4ea", "#be3455"], [["fin"], ["fang", "big"]], "frost", ["growl", "focus"], 0, [21], [
        ["Finlet", "water", 44, 48, 42, 56, "Swims in a school of one and takes it very seriously."],
        ["Brinejaw", "water", 80, 92, 72, 78, "All that grin is for show. Nearly all of it."],
    ])],
    ["jellume", line("ghost", ["#67d5e8", "#e6fdff", "#f0abfc"], [["halo"], ["big"]], "spark", ["jolt", "nap"], 1, [26], [
        ["Jellume", "water", 54, 48, 46, 44, "Glows brighter the more people are watching."],
        ["Lumedusa", "water/spark", 92, 80, 74, 66, "Sailors steer by it, which is exactly what it wants."],
    ])],
    ["zippit", line("bug", ["#ffd84d", "#fff6cf", "#3b3b58"], [["bolt"], ["wings", "big"]], "leaf", ["jolt", "focus"], 0, [20], [
        ["Zippit", "spark", 38, 50, 38, 68, "Rubs its feet on carpets for fun."],
        ["Voltick", "spark", 66, 84, 60, 102, "A swarm of them can run a fridge."],
    ])],
    ["joltail", line("quad", ["#ffe27a", "#fffbe6", "#2563eb"], [["bolt", "ears"], ["mane", "big"]], "wind", ["focus", "jolt"], 1, [28], [
        ["Joltail", "spark", 48, 58, 44, 62, "Chases its own tail because its tail is the socket."],
        ["Stormane", "spark/wind", 82, 92, 68, 94, "Gallops ahead of bad weather, or perhaps it brings it."],
    ])],
    ["puffle", line("blob", ["#e8eefc", "#ffffff", "#8fb3ff"], [["ears"], ["wings", "big"]], "water", ["lull", "nap"], 0, [24], [
        ["Cloudle", "wind", 62, 38, 44, 46, "Rains a little when it laughs."],
        ["Cumulump", "wind/water", 106, 70, 76, 60, "Comfortable to lie on for about four minutes."],
    ])],
    ["magmite", line("blob", ["#e4572e", "#ffd166", "#5c1a1b"], [["flame"], ["horn", "big"]], "stone", ["ember", "guard"], 0, [26], [
        ["Magmite", "fire", 52, 52, 52, 34, "Warm, squishy, and bad for the furniture."],
        ["Lavaloth", "fire/stone", 90, 88, 92, 42, "Moves about a metre a day unless there is cake."],
    ])],
    ["ashling", line("bird", ["#ff9f5a", "#fff0d9", "#dc2626"], [["flame"], ["crest", "big"]], "wind", ["ember", "focus"], 2, [34], [
        ["Ashling", "fire", 48, 60, 42, 66, "Sneezes sparks. Apologises every time."],
        ["Emberoc", "fire/wind", 82, 104, 70, 100, "It nests in volcanoes because the view is better."],
    ])],
    ["icip", line("golem", ["#bfe6ff", "#ffffff", "#4d9de0"], [["spikes"], ["horn", "big"]], "water", ["guard", "growl"], 0, [30], [
        ["Icip", "frost", 50, 52, 54, 40, "Tastes like lemon. It will let you check once."],
        ["Glacimaw", "frost", 90, 94, 90, 54, "Yawns avalanches."],
    ])],
    ["chillow", line("bird", ["#e7eefc", "#ffffff", "#6d8fe0"], [["ears"], ["crest", "big"]], "wind", ["lull", "focus"], 1, [31], [
        ["Chillow", "frost", 50, 50, 48, 54, "Turns its head all the way round, then forgets which way is front."],
        ["Blizzowl", "frost/wind", 84, 88, 78, 86, "Silent in flight. Very loud about it afterwards."],
    ])],
    ["wisple", line("ghost", ["#8b7bd8", "#e9e4ff", "#5eead4"], [["horn"], ["halo"], ["crest", "big"]], "frost", ["lull", "dust"], 0, [25, 38], [
        ["Wisple", "shadow", 44, 52, 40, 58, "Lost. Happy about it."],
        ["Gloomantle", "shadow", 62, 72, 60, 72, "Borrows the shape of your shadow and returns it crumpled."],
        ["Phantiarch", "shadow/frost", 82, 102, 80, 88, "Keeps court in empty houses and serves invisible tea."],
    ])],
    ["coilet", line("serpent", ["#3dbfa6", "#d9fff4", "#f97316"], [["fin"], ["crest", "big"]], "water", ["growl", "guard"], 2, [35], [
        ["Coilet", "water", 54, 54, 52, 50, "Ties itself in knots to think."],
        ["Hydrail", "water/wind", 94, 98, 84, 84, "Swims up waterfalls, then up the rain."],
    ])],
    ["terravast", line("shell", ["#7c9a5e", "#e4efc8", "#5c4326"], [["spikes", "leaf", "big"]], "leaf", ["guard", "nap"], 3, [], [
        ["Terravast", "stone/leaf", 110, 92, 118, 50, "The first hill. The others copied it."],
    ])],
    ["aurorix", line("bird", ["#8be0f0", "#ffffff", "#e879f9"], [["crest", "halo", "big"]], "spark", ["jolt", "focus"], 3, [], [
        ["Aurorix", "frost/spark", 96, 108, 82, 112, "Where it flies, the night sky learns new colours."],
    ])],
    ["umbrawyrm", line("serpent", ["#3a2f5c", "#a78bfa", "#f43f5e"], [["wings", "horn", "crest", "big"]], "shadow", ["focus", "nap"], 3, [], [
        ["Umbrawyrm", "shadow/wind", 108, 114, 92, 98, "It swallowed the last light of every day, and keeps them safe."],
    ])],
];
for (const [k, v] of wild) ID[k] = v;

// --- Bag ---

export interface Item { name: string; price: number; kind: "bubble" | "heal" | "revive" | "cure"; power: number; about: string }

export const ITEMS: Record<string, Item> = {
    bubble: { name: "Bubble", price: 60, kind: "bubble", power: 1, about: "Catches wild creatures." },
    big: { name: "Big Bubble", price: 180, kind: "bubble", power: 1.6, about: "Catches more easily." },
    prism: { name: "Prism Bubble", price: 450, kind: "bubble", power: 2.6, about: "For the really stubborn ones." },
    berry: { name: "Berry", price: 50, kind: "heal", power: 30, about: "Heals 30 HP." },
    pie: { name: "Berry Pie", price: 160, kind: "heal", power: 90, about: "Heals 90 HP." },
    feast: { name: "Feast", price: 380, kind: "heal", power: 999, about: "Heals all HP." },
    tonic: { name: "Tonic", price: 70, kind: "cure", power: 0, about: "Cures burns, poison, sleep and numbness." },
    spring: { name: "Spring Water", price: 250, kind: "revive", power: 0.5, about: "Wakes a fainted creature at half health." },
};

export interface Mon {
    /** Species, level, experience within the level, health, chosen moves, knack (0–15). */
    s: number; l: number; x: number; hp: number; m: string[]; g: number;
    a?: Ail;
}

export function stats(m: Mon): { hp: number; atk: number; def: number; spd: number } {
    const b = SPECIES[m.s].base, k = 1 + m.g * 0.007;
    return {
        hp: Math.round(14 + m.l * 0.7 + (b[0] * k * m.l) / 42),
        atk: 5 + (b[1] * k * m.l) / 50,
        def: 5 + (b[2] * k * m.l) / 50,
        spd: 5 + (b[3] * k * m.l) / 50,
    };
}

export const xpNeed = (l: number): number => Math.round(14 + l * 8 + l * l * 0.3);
export const MAX_LEVEL = 70;

export const known = (m: Mon): string[] => [...new Set(SPECIES[m.s].learn.filter(([l]) => l <= m.l).map(([, k]) => k))];

/** A sensible set of four: the newest attacks plus a free one. */
export function pickMoves(m: Mon): string[] {
    const all = known(m), free = all.filter((k) => MOVES[k].power && !MOVES[k].cost), rest = all.filter((k) => !free.includes(k));
    const set = [...free.slice(-1), ...rest.slice(-3)];
    for (const k of all.slice().reverse()) if (set.length < 4 && !set.includes(k)) set.push(k);
    return set;
}

export function makeMon(s: number, l: number, g = Math.floor(Math.random() * 16)): Mon {
    const m: Mon = { s, l, x: 0, hp: 0, m: [], g };
    m.m = pickMoves(m);
    m.hp = stats(m).hp;
    return m;
}

/** The form a family member would have at this level. */
export function grown(s: number, l: number): number {
    while (SPECIES[s].evolve && l >= SPECIES[s].evolve!.at) s = SPECIES[s].evolve!.into;
    return s;
}
