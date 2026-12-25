// Zoo Keeper data: animals, buildings and the zoo's layout (a 4 × 4 grid of
// plots with paths between them). The world is 560 × 560.

export const W = 560;
export const H = 560;
export const COLS = 4;
export const ROWS = 4;
export const LANE = 20;
export const TOP = 36; // room for the bar at the top
export const PLOT_W = (W - LANE * (COLS + 1)) / COLS; // 115
export const PLOT_H = (H - TOP - LANE * (ROWS + 1)) / ROWS; // 106
export const laneX = (c: number): number => LANE / 2 + c * (PLOT_W + LANE);
export const laneY = (r: number): number => TOP + LANE / 2 + r * (PLOT_H + LANE);
export const plotX = (c: number): number => LANE + c * (PLOT_W + LANE);
export const plotY = (r: number): number => TOP + LANE + r * (PLOT_H + LANE);
export const GATE: [number, number] = [laneX(2), H];

export type Biome = "grass" | "savanna" | "ice" | "jungle" | "pond";
export type Food = "hay" | "fish" | "fruit" | "meat" | "bamboo";
export const FOOD_COST: Record<Food, number> = { hay: 2, fish: 3, fruit: 3, meat: 5, bamboo: 6 };

export type SpeciesId = "rabbit" | "goat" | "penguin" | "flamingo" | "zebra" | "monkey" | "kangaroo" | "lion" | "giraffe" | "tiger" | "panda" | "elephant" | "polar";
export interface Species {
    name: string;
    cost: number; // one animal; the enclosure costs the same again
    appeal: number;
    food: Food;
    biome: Biome;
    stars: number; // zoo rating needed to unlock
}
export const SPECIES: Record<SpeciesId, Species> = {
    rabbit: { name: "Rabbits", cost: 60, appeal: 4, food: "hay", biome: "grass", stars: 0 },
    goat: { name: "Goats", cost: 90, appeal: 5, food: "hay", biome: "grass", stars: 0 },
    penguin: { name: "Penguins", cost: 160, appeal: 8, food: "fish", biome: "ice", stars: 1 },
    flamingo: { name: "Flamingos", cost: 150, appeal: 7, food: "fish", biome: "pond", stars: 1 },
    zebra: { name: "Zebras", cost: 220, appeal: 9, food: "hay", biome: "savanna", stars: 2 },
    monkey: { name: "Monkeys", cost: 260, appeal: 11, food: "fruit", biome: "jungle", stars: 2 },
    kangaroo: { name: "Kangaroos", cost: 280, appeal: 10, food: "hay", biome: "savanna", stars: 2 },
    lion: { name: "Lions", cost: 450, appeal: 15, food: "meat", biome: "savanna", stars: 3 },
    giraffe: { name: "Giraffes", cost: 500, appeal: 16, food: "hay", biome: "savanna", stars: 3 },
    tiger: { name: "Tigers", cost: 700, appeal: 20, food: "meat", biome: "jungle", stars: 4 },
    panda: { name: "Pandas", cost: 800, appeal: 22, food: "bamboo", biome: "jungle", stars: 4 },
    elephant: { name: "Elephants", cost: 900, appeal: 24, food: "hay", biome: "savanna", stars: 4 },
    polar: { name: "Polar bears", cost: 850, appeal: 22, food: "fish", biome: "ice", stars: 5 },
};
export const SPECIES_IDS = Object.keys(SPECIES) as SpeciesId[];

export type StallId = "snack" | "drinks" | "gifts";
export const STALLS: Record<StallId, { name: string; cost: number; sale: number; color: string }> = {
    snack: { name: "Snack bar", cost: 300, sale: 4, color: "#f97316" },
    drinks: { name: "Drinks stand", cost: 250, sale: 3, color: "#0ea5e9" },
    gifts: { name: "Gift shop", cost: 500, sale: 8, color: "#d946ef" },
};
export type DecoId = "garden" | "fountain" | "playground";
export const DECOS: Record<DecoId, { name: string; cost: number; fun: number }> = {
    garden: { name: "Flower garden", cost: 120, fun: 3 },
    fountain: { name: "Fountain", cost: 300, fun: 6 },
    playground: { name: "Playground", cost: 450, fun: 8 },
};

/** Land you can buy: which plots each section adds ([col,row]). The first is yours from the start. */
export const LAND: { price: number; plots: [number, number][] }[] = [
    { price: 0, plots: [[1, 2], [2, 2], [1, 3], [2, 3]] },
    { price: 1500, plots: [[0, 2], [3, 2], [0, 3], [3, 3]] },
    { price: 4000, plots: [[1, 0], [2, 0], [1, 1], [2, 1]] },
    { price: 9000, plots: [[0, 0], [3, 0], [0, 1], [3, 1]] },
];
