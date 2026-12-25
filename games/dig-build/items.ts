// Dig & Build's items and crafting recipes.

import { Tile } from "./world";

export type Kind = "block" | "pick" | "sword" | "armor" | "mat" | "potion" | "summon";

export interface Item {
    name: string;
    kind: Kind;
    color: string;
    /** Tile it places, if any. */
    tile?: Tile;
    /** Pick: dig speed; sword: damage; armor: defence; potion: healing. */
    power?: number;
    /** Pick tier (what it can dig). */
    tier?: number;
    about?: string;
}

export const ITEMS: Record<string, Item> = {
    dirt: { name: "Dirt", kind: "block", color: "#8b5a35", tile: Tile.DIRT },
    stone: { name: "Stone", kind: "block", color: "#858a97", tile: Tile.STONE },
    sand: { name: "Sand", kind: "block", color: "#e5cf8a", tile: Tile.SAND },
    wood: { name: "Wood", kind: "mat", color: "#7a4a28" },
    planks: { name: "Planks", kind: "block", color: "#b9874f", tile: Tile.PLANKS },
    glass: { name: "Glass", kind: "block", color: "#bfe6f5", tile: Tile.GLASS },
    brick: { name: "Stone Brick", kind: "block", color: "#8d8f9c", tile: Tile.BRICK },
    torch: { name: "Torch", kind: "block", color: "#fbbf24", tile: Tile.TORCH },
    ladder: { name: "Ladder", kind: "block", color: "#b9874f", tile: Tile.LADDER, about: "Climb with up and down." },
    bench: { name: "Workbench", kind: "block", color: "#b9874f", tile: Tile.BENCH, about: "Place it to craft more things nearby." },
    furnace: { name: "Furnace", kind: "block", color: "#9ca3af", tile: Tile.FURNACE, about: "Smelts ore into bars." },
    anvil: { name: "Anvil", kind: "block", color: "#64748b", tile: Tile.ANVIL, about: "Forge tools, weapons and armour." },
    coal: { name: "Coal", kind: "mat", color: "#1f2228" },
    copper: { name: "Copper Ore", kind: "mat", color: "#e08a4a" },
    iron: { name: "Iron Ore", kind: "mat", color: "#d8c7b8" },
    gold: { name: "Gold Ore", kind: "mat", color: "#facc15" },
    crystal: { name: "Crystal", kind: "mat", color: "#c084fc" },
    cbar: { name: "Copper Bar", kind: "mat", color: "#e08a4a" },
    ibar: { name: "Iron Bar", kind: "mat", color: "#d8c7b8" },
    gbar: { name: "Gold Bar", kind: "mat", color: "#facc15" },
    gel: { name: "Gel", kind: "mat", color: "#60a5fa" },
    bone: { name: "Bone", kind: "mat", color: "#f5f0e1" },
    ember: { name: "Ember", kind: "mat", color: "#f97316" },
    mushroom: { name: "Mushroom", kind: "mat", color: "#f87171" },
    bottle: { name: "Bottle", kind: "mat", color: "#bfe6f5" },
    royal: { name: "Royal Gel", kind: "mat", color: "#2563eb", about: "Dropped by the Slime King." },
    ancient: { name: "Ancient Bone", kind: "mat", color: "#fde68a", about: "Dropped by the Bone Colossus." },
    heart: { name: "Life Heart", kind: "mat", color: "#f43f5e" },
    potion: { name: "Healing Potion", kind: "potion", color: "#f43f5e", power: 70, about: "Heals 70 health." },
    wpick: { name: "Wooden Pickaxe", kind: "pick", color: "#b9874f", power: 1, tier: 1 },
    cpick: { name: "Copper Pickaxe", kind: "pick", color: "#e08a4a", power: 1.7, tier: 2, about: "Digs iron." },
    ipick: { name: "Iron Pickaxe", kind: "pick", color: "#d8c7b8", power: 2.4, tier: 3, about: "Digs gold." },
    gpick: { name: "Gold Pickaxe", kind: "pick", color: "#facc15", power: 3.3, tier: 4, about: "Digs crystal." },
    drill: { name: "Crystal Drill", kind: "pick", color: "#c084fc", power: 5, tier: 5, about: "Digs anything, fast." },
    wsword: { name: "Wooden Sword", kind: "sword", color: "#b9874f", power: 9 },
    csword: { name: "Copper Sword", kind: "sword", color: "#e08a4a", power: 15 },
    isword: { name: "Iron Sword", kind: "sword", color: "#d8c7b8", power: 24 },
    gsword: { name: "Gold Sword", kind: "sword", color: "#facc15", power: 35 },
    xsword: { name: "Crystal Blade", kind: "sword", color: "#c084fc", power: 54 },
    carmor: { name: "Copper Armour", kind: "armor", color: "#e08a4a", power: 4 },
    iarmor: { name: "Iron Armour", kind: "armor", color: "#d8c7b8", power: 8 },
    garmor: { name: "Gold Armour", kind: "armor", color: "#facc15", power: 13 },
    xarmor: { name: "Crystal Armour", kind: "armor", color: "#c084fc", power: 20 },
    crown: { name: "Slime Crown", kind: "summon", color: "#60a5fa", about: "Use on the surface to call the Slime King." },
    idol: { name: "Bone Idol", kind: "summon", color: "#f5f0e1", about: "Use deep underground to wake the Bone Colossus." },
    emberheart: { name: "Ember Heart", kind: "summon", color: "#f97316", about: "Use near the lava at the bottom of the world to summon the Molten Wyrm." },
};

export type Station = "" | "bench" | "furnace" | "anvil";

export interface Recipe { out: string; n: number; needs: Record<string, number>; at: Station }

const R = (out: string, n: number, at: Station, needs: Record<string, number>): Recipe => ({ out, n, needs, at });

export const RECIPES: Recipe[] = [
    R("planks", 4, "", { wood: 1 }),
    R("bench", 1, "", { planks: 10 }),
    R("torch", 4, "", { wood: 1, coal: 1 }),
    R("torch", 3, "", { wood: 1, gel: 1 }),
    R("ladder", 4, "bench", { planks: 3 }),
    R("wsword", 1, "bench", { planks: 10 }),
    R("furnace", 1, "bench", { stone: 20, wood: 4, torch: 3 }),
    R("bottle", 2, "bench", { glass: 1 }),
    R("potion", 1, "bench", { mushroom: 2, gel: 2, bottle: 1 }),
    R("crown", 1, "bench", { gel: 20, cbar: 5 }),
    R("anvil", 1, "bench", { ibar: 5 }),
    R("glass", 1, "furnace", { sand: 2 }),
    R("brick", 2, "furnace", { stone: 2 }),
    R("cbar", 1, "furnace", { copper: 3 }),
    R("ibar", 1, "furnace", { iron: 3 }),
    R("gbar", 1, "furnace", { gold: 4 }),
    R("cpick", 1, "anvil", { cbar: 10, wood: 4 }),
    R("csword", 1, "anvil", { cbar: 8 }),
    R("carmor", 1, "anvil", { cbar: 25 }),
    R("ipick", 1, "anvil", { ibar: 12, wood: 4 }),
    R("isword", 1, "anvil", { ibar: 10 }),
    R("iarmor", 1, "anvil", { ibar: 30 }),
    R("gpick", 1, "anvil", { gbar: 14, royal: 1 }),
    R("gsword", 1, "anvil", { gbar: 12 }),
    R("garmor", 1, "anvil", { gbar: 30 }),
    R("idol", 1, "anvil", { bone: 20, gbar: 4 }),
    R("drill", 1, "anvil", { crystal: 15, gbar: 6, ancient: 1 }),
    R("xsword", 1, "anvil", { crystal: 14, ancient: 1 }),
    R("xarmor", 1, "anvil", { crystal: 30, ember: 4 }),
    R("emberheart", 1, "anvil", { crystal: 10, ember: 6, ancient: 1 }),
];
