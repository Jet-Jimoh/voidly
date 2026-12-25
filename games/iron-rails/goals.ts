// Milestones along the way, each with a cash reward.

import type { Railway } from "./sim";
import { EUROPE_NEEDS } from "./sim";

export interface Goal {
    id: string;
    text: string;
    reward: number;
    done: (rw: Railway) => boolean;
}

const regionsIn = (rw: Railway, test: (country: string, map: string) => boolean): number =>
    [...rw.open].filter((r) => test(rw.world.regions[r].country, rw.world.regions[r].map)).length;
const allOpen = (rw: Railway, test: (country: string, map: string) => boolean): boolean =>
    rw.world.regions.every((r) => !test(r.country, r.map) || rw.open.has(r.i));
const countries = (rw: Railway, map: string): number => new Set([...rw.open].filter((r) => rw.world.regions[r].map === map).map((r) => rw.world.regions[r].country)).size;
const link = (...names: string[]) => (rw: Railway): boolean => names.slice(1).every((n) => rw.linked(names[0], n));

export const GOALS: Goal[] = [
    { id: "first", text: "Lay your first line", reward: 20_000, done: (rw) => rw.edges.length > 0 },
    { id: "five", text: "Connect 5 cities", reward: 40_000, done: (rw) => rw.connectedCities() >= 5 },
    { id: "unlock", text: "Unlock a neighbouring region", reward: 60_000, done: (rw) => rw.save.open.length >= 2 },
    { id: "complete", text: "Connect every city in a region", reward: 80_000, done: (rw) => [...rw.open].some((r) => rw.complete(r)) },
    { id: "double", text: "Upgrade a line to double track", reward: 60_000, done: (rw) => rw.edges.some((e) => e.lvl >= 2) },
    { id: "twentyfive", text: "Connect 25 cities", reward: 250_000, done: (rw) => rw.connectedCities() >= 25 },
    { id: "border", text: "Cross into another country", reward: 500_000, done: (rw) => countries(rw, "na") >= 2 || countries(rw, "eu") >= 2 },
    { id: "bridge", text: "Build a bridge or tunnel over 25 km of water", reward: 400_000, done: (rw) => rw.edges.some((e) => e.water >= 25) },
    { id: "keys", text: "The Overseas Railroad: link Miami and Key West", reward: 600_000, done: link("na:Miami", "na:Key West") },
    { id: "electric", text: "Build an electric line", reward: 1_000_000, done: (rw) => rw.edges.some((e) => e.lvl >= 3) },
    { id: "hundred", text: "Connect 100 cities", reward: 3_000_000, done: (rw) => rw.connectedCities() >= 100 },
    { id: "coast", text: "Coast to coast: link New York and Los Angeles", reward: 8_000_000, done: link("na:New York", "na:Los Angeles") },
    { id: "canada", text: "Across Canada: link Vancouver and Halifax", reward: 10_000_000, done: link("na:Vancouver", "na:Halifax") },
    { id: "mexico", text: "Link Chicago and Mexico City", reward: 10_000_000, done: link("na:Chicago", "na:Mexico City") },
    { id: "cuba", text: "Link Havana to the mainland", reward: 6_000_000, done: (rw) => { const h = rw.world.city.get("na:Havana")!; return [...rw.reach(h)].some((c) => rw.world.regions[rw.world.cities[c].region].country !== "Cuba"); } },
    { id: "highspeed", text: "Build a high-speed line", reward: 15_000_000, done: (rw) => rw.edges.some((e) => e.lvl >= 4) },
    { id: "usa", text: "Unlock every US state", reward: 40_000_000, done: (rw) => allOpen(rw, (c) => c === "USA") },
    { id: "panam", text: "Link Vancouver and Panama City", reward: 60_000_000, done: link("na:Vancouver", "na:Panama City") },
    { id: "america", text: "Unlock all of North America", reward: 120_000_000, done: (rw) => allOpen(rw, (_c, m) => m === "na") },
    { id: "europe", text: `Open Europe (after ${EUROPE_NEEDS} regions)`, reward: 0, done: (rw) => rw.save.europe },
    { id: "chunnel", text: "Under the Channel: link London and Paris", reward: 40_000_000, done: link("eu:London", "eu:Paris") },
    { id: "orient", text: "The Orient Express: link Paris and Athens", reward: 80_000_000, done: link("eu:Paris", "eu:Athens") },
    { id: "nordic", text: "Link Oslo, Stockholm and Helsinki", reward: 80_000_000, done: link("eu:Oslo", "eu:Stockholm", "eu:Helsinki") },
    { id: "ends", text: "End to end: link Lisbon and Kyiv", reward: 120_000_000, done: link("eu:Lisbon", "eu:Kyiv") },
    { id: "eu-all", text: "Unlock all of Europe", reward: 400_000_000, done: (rw) => allOpen(rw, (_c, m) => m === "eu") },
    { id: "billion", text: "Earn $10 billion in all", reward: 0, done: (rw) => rw.save.earned >= 10e9 },
    { id: "all-done", text: "Connect every city on both maps", reward: 0, done: (rw) => rw.connectedCities() >= rw.world.cities.length },
];

/** Regions open on a map (for the "x of y" counters). */
export function openOn(rw: Railway, map: string): number {
    return regionsIn(rw, (_c, m) => m === map);
}
