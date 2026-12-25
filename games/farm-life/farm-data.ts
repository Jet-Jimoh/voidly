// Farm Life's crops, goods, recipes and villagers.

export const SEASONS = ["Spring", "Summer", "Fall", "Winter"] as const;
export const SEASON_DAYS = 12;
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export interface Crop {
    id: string;
    name: string;
    seasons: number[];
    days: number;
    regrow?: number;
    seed: number;
    sell: number;
    /** Plant, ripe fruit */
    c: [string, string];
}

export const CROPS: Crop[] = [
    { id: "turnip", name: "Turnip", seasons: [0], days: 4, seed: 20, sell: 38, c: ["#6fbf4a", "#f5f0ff"] },
    { id: "potato", name: "Potato", seasons: [0], days: 6, seed: 40, sell: 85, c: ["#5aa845", "#c79a5b"] },
    { id: "strawberry", name: "Strawberry", seasons: [0], days: 8, regrow: 4, seed: 90, sell: 75, c: ["#4ea04a", "#ef4444"] },
    { id: "cauliflower", name: "Cauliflower", seasons: [0], days: 10, seed: 80, sell: 200, c: ["#5fae5a", "#fdf6e3"] },
    { id: "tomato", name: "Tomato", seasons: [1], days: 8, regrow: 3, seed: 50, sell: 48, c: ["#3f9a3a", "#e4422e"] },
    { id: "corn", name: "Corn", seasons: [1, 2], days: 11, regrow: 4, seed: 70, sell: 55, c: ["#7cb342", "#facc15"] },
    { id: "melon", name: "Melon", seasons: [1], days: 11, seed: 90, sell: 240, c: ["#4c9a3e", "#f472b6"] },
    { id: "blueberry", name: "Blueberry", seasons: [1], days: 11, regrow: 4, seed: 90, sell: 60, c: ["#46913f", "#4f6fe8"] },
    { id: "pumpkin", name: "Pumpkin", seasons: [2], days: 11, seed: 100, sell: 300, c: ["#5b9a3a", "#f97316"] },
    { id: "carrot", name: "Carrot", seasons: [2], days: 5, seed: 30, sell: 62, c: ["#5fb34a", "#fb923c"] },
    { id: "eggplant", name: "Eggplant", seasons: [2], days: 6, regrow: 4, seed: 30, sell: 50, c: ["#4c8f3d", "#7c3aed"] },
    { id: "cranberry", name: "Cranberry", seasons: [2], days: 7, regrow: 4, seed: 120, sell: 78, c: ["#4c8f3d", "#be123c"] },
    { id: "snowpea", name: "Snow Pea", seasons: [3], days: 7, regrow: 3, seed: 60, sell: 52, c: ["#6fbfa0", "#bbf7d0"] },
];
export const CROP = Object.fromEntries(CROPS.map((c) => [c.id, c]));

export interface Good { name: string; sell: number; energy?: number; color: string; kind: "crop" | "seed" | "animal" | "forage" | "food" | "stuff" }

export const GOODS: Record<string, Good> = {
    wood: { name: "Wood", sell: 2, color: "#a0703c", kind: "stuff" },
    stone: { name: "Stone", sell: 2, color: "#9ca3af", kind: "stuff" },
    fiber: { name: "Fiber", sell: 1, color: "#84cc16", kind: "stuff" },
    hay: { name: "Hay", sell: 10, color: "#e5c158", kind: "stuff" },
    fertilizer: { name: "Fertilizer", sell: 10, color: "#78563a", kind: "stuff" },
    sprinkler: { name: "Sprinkler", sell: 100, color: "#94a3b8", kind: "stuff" },
    egg: { name: "Egg", sell: 55, energy: 15, color: "#fff7e6", kind: "animal" },
    goldegg: { name: "Golden Egg", sell: 150, energy: 30, color: "#facc15", kind: "animal" },
    milk: { name: "Milk", sell: 125, energy: 20, color: "#ffffff", kind: "animal" },
    cream: { name: "Rich Milk", sell: 220, energy: 35, color: "#fef3c7", kind: "animal" },
    berry: { name: "Wild Berry", sell: 20, energy: 8, color: "#7c3aed", kind: "forage" },
    mushroom: { name: "Mushroom", sell: 45, energy: 10, color: "#d6a77a", kind: "forage" },
    leek: { name: "Wild Leek", sell: 40, energy: 10, color: "#a3e635", kind: "forage" },
    daffodil: { name: "Daffodil", sell: 30, color: "#fde047", kind: "forage" },
    hazelnut: { name: "Hazelnut", sell: 50, energy: 12, color: "#a16207", kind: "forage" },
    holly: { name: "Holly", sell: 60, color: "#dc2626", kind: "forage" },
    salad: { name: "Garden Salad", sell: 150, energy: 45, color: "#86efac", kind: "food" },
    omelet: { name: "Omelet", sell: 200, energy: 55, color: "#fde68a", kind: "food" },
    soup: { name: "Hearty Soup", sell: 230, energy: 70, color: "#fb923c", kind: "food" },
    pancakes: { name: "Berry Pancakes", sell: 260, energy: 65, color: "#fcd34d", kind: "food" },
    pie: { name: "Pumpkin Pie", sell: 520, energy: 90, color: "#ea580c", kind: "food" },
    stew: { name: "Winter Stew", sell: 300, energy: 80, color: "#b45309", kind: "food" },
};
for (const c of CROPS) {
    GOODS[c.id] = { name: c.name, sell: c.sell, energy: Math.round(c.sell / 8) + 5, color: c.c[1], kind: "crop" };
    GOODS[`s:${c.id}`] = { name: `${c.name} Seeds`, sell: Math.floor(c.seed / 2), color: "#c8a37a", kind: "seed" };
}

export const RECIPES: { id: string; needs: Record<string, number>; from?: string }[] = [
    { id: "salad", needs: { leek: 1, turnip: 1 } },
    { id: "omelet", needs: { egg: 2, milk: 1 } },
    { id: "soup", needs: { potato: 1, carrot: 1, mushroom: 1 }, from: "Tobias" },
    { id: "pancakes", needs: { egg: 1, milk: 1, strawberry: 2 }, from: "Rosa" },
    { id: "pie", needs: { pumpkin: 1, egg: 1, milk: 1 }, from: "Rosa" },
    { id: "stew", needs: { snowpea: 2, potato: 1, milk: 1 }, from: "Hollis" },
];

export interface Villager {
    id: string;
    name: string;
    job: string;
    color: number;
    loves: string[];
    likes: string[];
    hates: string[];
    /** One line per two hearts, the last one at full friendship. */
    lines: string[];
    /** What they give you at 3, 6 and 9 hearts. */
    gifts: [string, number][];
    /** Where they stand: morning, afternoon, evening. */
    spots: [number, number][];
}

export const VILLAGERS: Villager[] = [
    {
        id: "rosa", name: "Rosa", job: "the baker", color: 7, loves: ["strawberry", "pumpkin", "pancakes"], likes: ["egg", "milk", "berry", "blueberry"], hates: ["stone", "fiber"],
        lines: ["Oh, the new farmer! You smell like soil. That's a compliment.", "I saved you the burnt edges. They're the best bit.", "If you ever grow strawberries, I'll show you what they're for.", "The oven's warm, the bread's rising, and you're here. Good day.", "You're family now. Family gets free cake. Those are the rules."],
        gifts: [["pancakes", 1], ["s:strawberry", 10], ["pie", 2]], spots: [[9, 12], [18, 15], [9, 12]],
    },
    {
        id: "hollis", name: "Hollis", job: "the carpenter", color: 2, loves: ["pie", "corn", "hazelnut"], likes: ["potato", "wood", "soup"], hates: ["daffodil"],
        lines: ["Need something built? Bring wood. And coins. Mostly coins.", "That farmhouse of yours was my first job. Leaks a bit, eh?", "Measure twice, plant once. That's farming, isn't it?", "I carved you something. It's a duck. Or a boat. Hold it either way.", "Best neighbour I've had in forty years. Don't tell the others."],
        gifts: [["wood", 60], ["sprinkler", 2], ["sprinkler", 4]], spots: [[29, 12], [29, 12], [22, 15]],
    },
    {
        id: "mae", name: "Mae", job: "who runs the store", color: 4, loves: ["cauliflower", "melon", "salad"], likes: ["turnip", "tomato", "leek", "egg"], hates: ["holly"],
        lines: ["Seeds on the left, everything else on the right. Welcome!", "The old farmer bought turnip seeds every spring for fifty years.", "You've got that look. Busy, but happy. Suits you.", "I put a few seeds aside for you. Don't tell the till.", "This valley got brighter when you moved in, you know."],
        gifts: [["s:cauliflower", 6], ["fertilizer", 20], ["s:melon", 10]], spots: [[16, 12], [16, 12], [14, 20]],
    },
    {
        id: "tobias", name: "Tobias", job: "the old fisherman", color: 6, loves: ["soup", "mushroom", "stew"], likes: ["tomato", "carrot", "omelet"], hates: ["melon"],
        lines: ["Hmph. Another one who thinks farming is easy.", "The river's low this year. Fish are sulking.", "Your potatoes aren't bad. For potatoes.", "Sit. Watch the water a while. Nobody's in a hurry here.", "You remind me of my late wife. She could grow anything. Even me."],
        gifts: [["mushroom", 5], ["hay", 40], ["goldegg", 2]], spots: [[33, 22], [33, 22], [26, 20]],
    },
    {
        id: "juniper", name: "Juniper", job: "who paints everything", color: 1, loves: ["daffodil", "blueberry", "berry", "holly"], likes: ["strawberry", "carrot", "pancakes"], hates: ["eggplant"],
        lines: ["Hold still! I'm painting you. Okay, you can move. I'm done. It's a cow now.", "Did you know turnips are purple on top? Nature's showing off.", "I painted your farm from the hill! You were a tiny dot. A good dot.", "You're my favourite grown-up. Don't tell my mum.", "When I'm famous I'll paint you a castle. With a turnip on the flag."],
        gifts: [["daffodil", 3], ["s:blueberry", 8], ["s:pumpkin", 8]], spots: [[20, 7], [14, 15], [5, 20]],
    },
    {
        id: "imani", name: "Doc Imani", job: "the valley doctor", color: 5, loves: ["cranberry", "omelet", "leek"], likes: ["carrot", "milk", "salad", "turnip"], hates: ["pie"],
        lines: ["Eat your vegetables. Well, you grow them, so you have no excuse.", "Farmers' backs are my best customers. Stretch in the mornings!", "I've started a garden of my own. Three pots. It's going terribly.", "Your cooking's better than half my prescriptions.", "Whatever you're doing, keep doing it. It's healthy for all of us."],
        gifts: [["salad", 2], ["omelet", 3], ["soup", 3]], spots: [[24, 7], [24, 7], [18, 15]],
    },
];

export const HEART = 25;
export const MAX_HEARTS = 10;

export const ANIMALS = {
    chicken: { name: "Chicken", price: 800, makes: "egg", best: "goldegg", home: "coop" as const },
    cow: { name: "Cow", price: 1500, makes: "milk", best: "cream", home: "barn" as const },
};
export type AnimalKind = keyof typeof ANIMALS;

export const BUILD = {
    coop: { name: "Coop", coins: 3000, wood: 200, stone: 50, about: "Home for up to 6 chickens." },
    barn: { name: "Barn", coins: 6000, wood: 350, stone: 120, about: "Home for up to 6 cows." },
    house: { name: "Bigger House", coins: 8000, wood: 400, stone: 0, about: "+40 energy every day." },
    field: { name: "South Field", coins: 4000, wood: 100, stone: 100, about: "Opens the big field south of the farm." },
    tools: { name: "Copper Tools", coins: 2500, wood: 0, stone: 200, about: "Water three tiles at once and break things twice as fast." },
};
export type BuildId = keyof typeof BUILD;

/** Valley goals: finish them all to win the Golden Scarecrow. */
export const GOALS: { id: string; text: string }[] = [
    { id: "ship100", text: "Ship 100 crops" },
    { id: "allcrops", text: "Ship every kind of crop" },
    { id: "friends", text: "Reach 5 hearts with everyone" },
    { id: "animals", text: "Keep 4 chickens and 2 cows" },
    { id: "cook", text: "Cook every recipe" },
    { id: "rich", text: "Earn 60,000 coins in total" },
];
