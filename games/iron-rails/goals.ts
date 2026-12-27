// Milestones along the way, each with a cash reward. The railway can start
// anywhere, so the first goals work everywhere and the famous routes come later.

import type { Railway } from "./sim";

export interface Goal {
    id: string;
    text: string;
    reward: number;
    done: (rw: Railway) => boolean;
}

const allOpen = (rw: Railway, test: (country: string) => boolean): boolean =>
    rw.world.regions.every((r) => !test(r.country) || rw.open.has(r.i));
const countries = (rw: Railway): number => new Set([...rw.open].map((r) => rw.world.regions[r].country)).size;
const link = (...names: string[]) => (rw: Railway): boolean => names.slice(1).every((n) => rw.linked(names[0], n));

export const GOALS: Goal[] = [
    { id: "first", text: "Lay your first line", reward: 20_000, done: (rw) => rw.edges.length > 0 },
    { id: "five", text: "Connect 5 cities", reward: 40_000, done: (rw) => rw.connectedCities() >= 5 },
    { id: "unlock", text: "Unlock a neighbouring region", reward: 60_000, done: (rw) => rw.save.open.length >= 2 },
    { id: "complete", text: "Connect every city in a region", reward: 80_000, done: (rw) => [...rw.open].some((r) => rw.complete(r)) },
    { id: "double", text: "Upgrade a line to double track", reward: 60_000, done: (rw) => rw.edges.some((e) => !e.ferry && e.lvl >= 2) },
    { id: "twentyfive", text: "Connect 25 cities", reward: 250_000, done: (rw) => rw.connectedCities() >= 25 },
    { id: "border", text: "Cross into another country", reward: 500_000, done: (rw) => countries(rw) >= 2 },
    { id: "bridge", text: "Build a bridge or tunnel over 25 km of water", reward: 400_000, done: (rw) => rw.edges.some((e) => !e.ferry && e.water >= 25) },
    { id: "ferry", text: "Start a ferry line", reward: 200_000, done: (rw) => rw.edges.some((e) => e.ferry) },
    { id: "electric", text: "Build an electric line", reward: 1_000_000, done: (rw) => rw.edges.some((e) => !e.ferry && e.lvl >= 3) },
    { id: "five-countries", text: "Run trains in 5 countries", reward: 2_000_000, done: (rw) => countries(rw) >= 5 },
    { id: "hundred", text: "Connect 100 cities", reward: 3_000_000, done: (rw) => rw.connectedCities() >= 100 },
    { id: "highspeed", text: "Build a high-speed line", reward: 15_000_000, done: (rw) => rw.edges.some((e) => !e.ferry && e.lvl >= 4) },
    { id: "chunnel", text: "Under the Channel: link London and Paris", reward: 20_000_000, done: link("London", "Paris") },
    { id: "shinkansen", text: "Bullet train: link Tokyo and Osaka", reward: 20_000_000, done: link("Tokyo", "Osaka") },
    { id: "jinghu", text: "Link Beijing and Shanghai", reward: 25_000_000, done: link("Beijing", "Shanghai") },
    { id: "india", text: "Link New Delhi and Mumbai", reward: 25_000_000, done: link("New Delhi", "Mumbai") },
    { id: "brazil", text: "Link São Paulo and Rio de Janeiro", reward: 20_000_000, done: link("São Paulo", "Rio de Janeiro") },
    { id: "maglev", text: "Build a maglev line", reward: 50_000_000, done: (rw) => rw.edges.some((e) => !e.ferry && e.lvl >= 5) },
    { id: "hydrofoil", text: "Run a hydrofoil", reward: 40_000_000, done: (rw) => rw.edges.some((e) => e.ferry && e.lvl >= 4) },
    { id: "nordic", text: "Link Oslo, Stockholm and Helsinki", reward: 40_000_000, done: link("Oslo", "Stockholm", "Helsinki") },
    { id: "coast", text: "Coast to coast: link New York and Los Angeles", reward: 60_000_000, done: link("New York", "Los Angeles") },
    { id: "canada", text: "Across Canada: link Vancouver and Halifax", reward: 60_000_000, done: link("Vancouver", "Halifax") },
    { id: "mexico", text: "Link Chicago and Mexico City", reward: 60_000_000, done: link("Chicago", "Mexico City") },
    { id: "north", text: "The far north: link Edmonton and Iqaluit", reward: 80_000_000, done: link("Edmonton", "Iqaluit") },
    { id: "orient", text: "The Orient Express: link Paris and Istanbul", reward: 80_000_000, done: link("Paris", "Istanbul") },
    { id: "australia", text: "Across Australia: link Sydney and Perth", reward: 80_000_000, done: link("Sydney", "Perth") },
    { id: "vacuum", text: "Build a vacuum train line", reward: 150_000_000, done: (rw) => rw.edges.some((e) => !e.ferry && e.lvl >= 6) },
    { id: "usa", text: "Unlock every US state", reward: 150_000_000, done: (rw) => allOpen(rw, (c) => c === "USA") },
    { id: "siberia", text: "The Trans-Siberian: link Moscow and Vladivostok", reward: 250_000_000, done: link("Moscow", "Vladivostok") },
    { id: "africa", text: "Cape to Cairo: link Cape Town and Cairo", reward: 300_000_000, done: link("Cape Town", "Cairo") },
    { id: "americas", text: "The Americas: link Vancouver and Buenos Aires", reward: 400_000_000, done: link("Vancouver", "Buenos Aires") },
    { id: "eurasia", text: "Across Eurasia: link Lisbon and Singapore", reward: 600_000_000, done: link("Lisbon", "Singapore") },
    { id: "pacific", text: "Across the Pacific: link Los Angeles, Honolulu and Tokyo", reward: 500_000_000, done: link("Los Angeles", "Honolulu", "Tokyo") },
    { id: "half", text: "Unlock half the world's regions", reward: 1_000_000_000, done: (rw) => rw.save.open.length * 2 >= rw.world.regions.length },
    { id: "billion", text: "Earn $10 billion in all", reward: 0, done: (rw) => rw.save.earned >= 10e9 },
    { id: "world", text: "Unlock the whole world", reward: 0, done: (rw) => rw.save.open.length >= rw.world.regions.length },
    { id: "all-done", text: "Connect every city on Earth", reward: 0, done: (rw) => rw.connectedCities() >= rw.world.cities.length },
];

