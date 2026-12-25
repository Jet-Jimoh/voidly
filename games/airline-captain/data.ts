// Airline Captain: planes, places, people and prices, and your saved airline.

export type Part = "engine" | "wings" | "wheels" | "cabin";
export const PARTS: { id: Part; name: string; icon: string; about: string }[] = [
    { id: "engine", name: "Engines", icon: "⚙️", about: "Worn engines overheat in the air." },
    { id: "wings", name: "Wings", icon: "✈️", about: "Worn wings answer slowly." },
    { id: "wheels", name: "Wheels", icon: "🛬", about: "Worn wheels make landings rough." },
    { id: "cabin", name: "Cabin", icon: "💺", about: "Leaks, blocked toilets, power cuts." },
];

export interface PlaneType { id: string; name: string; seats: number; price: number; speed: number; /** Running costs, compared with the smallest. */ cost: number; range: number; body: string; stripe: string; about: string }
export const PLANES: PlaneType[] = [
    { id: "hopper", name: "Island Hopper", seats: 8, price: 0, speed: 1, cost: 1, range: 1500, body: "#fff7ea", stripe: "#f97316", about: "Small, old, and all yours." },
    { id: "city", name: "City Jet", seats: 12, price: 6500, speed: 1.12, cost: 1.7, range: 3200, body: "#ffffff", stripe: "#0ea5a4", about: "Room for more, and further to go." },
    { id: "long", name: "Long Ranger", seats: 17, price: 24000, speed: 1.25, cost: 2.6, range: 7500, body: "#f8fbff", stripe: "#2563eb", about: "Crosses an ocean without stopping." },
    { id: "jumbo", name: "Sky Palace", seats: 24, price: 68000, speed: 1.3, cost: 3.8, range: 13000, body: "#fffdf5", stripe: "#be123c", about: "You will need a full crew." },
];
export const planeOf = (id: string): PlaneType => PLANES.find((p) => p.id === id) ?? PLANES[0];

export type Upgrade = "seats" | "galley" | "radar" | "tray" | "shoes";
export const UPGRADES: { id: Upgrade; name: string; icon: string; about: string; price: number }[] = [
    { id: "seats", name: "Softer seats", icon: "🛋️", about: "Passengers stay patient longer", price: 900 },
    { id: "tray", name: "Bigger tray", icon: "🍽️", about: "Carry one more thing", price: 1200 },
    { id: "radar", name: "Weather radar", icon: "📡", about: "See trouble sooner", price: 1000 },
    { id: "galley", name: "Better food", icon: "🍱", about: "Bigger tips", price: 1100 },
    { id: "shoes", name: "Comfy shoes", icon: "👟", about: "Walk faster", price: 700 },
];
export const MAX_UPGRADE = 3;
export const upgradePrice = (id: Upgrade, level: number): number => UPGRADES.find((u) => u.id === id)!.price * (level + 1) ** 2;

export type Job = "copilot" | "attendant" | "mechanic";
export const JOBS: Record<Job, { name: string; icon: string; about: string; max: number }> = {
    copilot: { name: "Co-pilot", icon: "🧑‍✈️", about: "Flies while you're in the cabin", max: 1 },
    attendant: { name: "Flight attendant", icon: "🧑‍🍳", about: "Looks after passengers", max: 3 },
    mechanic: { name: "Mechanic", icon: "🧑‍🔧", about: "Fixes what breaks in the air", max: 1 },
};
export interface Crew { id: number; name: string; job: Job; /** 1 to 3. */ skill: number; wage: number; flights: number; skin: string; hair: string }

const NAMES = ["Ana", "Bo", "Cleo", "Dev", "Emi", "Finn", "Gia", "Hugo", "Ines", "Jonas", "Kemi", "Leo", "Mira", "Nils", "Omar", "Pia", "Quinn", "Rosa", "Sami", "Tess", "Uma", "Vik", "Wren", "Yuki", "Zane"];
export const SKINS = ["#f6d3b3", "#e8b48c", "#c98a5e", "#9a6240", "#6d4229"];
export const HAIRS = ["#2b1d16", "#5b3a22", "#a8652c", "#d9a441", "#777f8c", "#8a2f2f", "#1f2937"];
const any = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

export const wageOf = (job: Job, skill: number): number => ({ copilot: 70, attendant: 45, mechanic: 60 })[job] * [1, 1.7, 2.7][skill - 1];
export const signFee = (c: Crew): number => Math.round(c.wage * 4);
export function newCrew(rep: number, job: Job = any(["copilot", "attendant", "attendant", "mechanic"] as const)): Crew {
    const roll = Math.random() + rep * 0.09, skill = roll > 1.15 ? 3 : roll > 0.72 ? 2 : 1;
    return { id: Math.floor(Math.random() * 1e9), name: any(NAMES), job, skill, wage: Math.round(wageOf(job, skill)), flights: 0, skin: any(SKINS), hair: any(HAIRS) };
}

export interface City { name: string; code: string; x: number; y: number; /** Reputation stars needed. */ stars: number; sky: "day" | "sunset" | "night" | "snow" }
// x and y are kilometres on a flat map, close enough for fares.
export const CITIES: City[] = [
    { name: "Lisbon", code: "LIS", x: 0, y: 0, stars: 0, sky: "day" },
    { name: "Madrid", code: "MAD", x: 500, y: 60, stars: 0, sky: "sunset" },
    { name: "Marrakesh", code: "RAK", x: 60, y: 800, stars: 0, sky: "sunset" },
    { name: "Paris", code: "CDG", x: 1000, y: -1050, stars: 0, sky: "day" },
    { name: "Rome", code: "FCO", x: 1850, y: -150, stars: 1, sky: "day" },
    { name: "Oslo", code: "OSL", x: 1700, y: -2150, stars: 1.5, sky: "snow" },
    { name: "Cairo", code: "CAI", x: 3700, y: 700, stars: 2, sky: "sunset" },
    { name: "New York", code: "JFK", x: -5300, y: -200, stars: 2.5, sky: "night" },
    { name: "Nairobi", code: "NBO", x: 4400, y: 4300, stars: 2.5, sky: "day" },
    { name: "Dubai", code: "DXB", x: 6000, y: 950, stars: 3, sky: "night" },
    { name: "Rio", code: "GIG", x: -3400, y: 6900, stars: 3.5, sky: "sunset" },
    { name: "Tokyo", code: "HND", x: 10900, y: -300, stars: 4, sky: "night" },
    { name: "Sydney", code: "SYD", x: 11400, y: 5200, stars: 4.5, sky: "day" },
];
export const cityOf = (code: string): City => CITIES.find((c) => c.code === code) ?? CITIES[0];
export const distance = (a: City, b: City): number => Math.max(250, Math.round(Math.hypot(a.x - b.x, a.y - b.y) / 10) * 10);

export type Crowd = "mixed" | "family" | "business" | "nervous" | "sleepy";
export const CROWDS: Record<Crowd, { name: string; about: string; pay: number }> = {
    mixed: { name: "Regular flight", about: "A bit of everyone", pay: 1 },
    family: { name: "School trip", about: "Kids: hungry, and they want toys", pay: 1.15 },
    business: { name: "Business flight", about: "Big tips, no patience", pay: 1.3 },
    nervous: { name: "First-time flyers", about: "Avoid bumps, and keep them calm", pay: 1.2 },
    sleepy: { name: "Red-eye", about: "They want blankets and quiet", pay: 1.05 },
};
export interface Offer { to: string; km: number; crowd: Crowd; /** 0 calm, 1 cloudy, 2 stormy. */ weather: number; fare: number }
export const WEATHER = [{ name: "Clear", icon: "☀️" }, { name: "Cloudy", icon: "⛅" }, { name: "Storms", icon: "⛈️" }];

export interface Airline {
    v: 1;
    money: number;
    at: string;
    /** 0 to 5, a running average of how flights go. */
    rep: number;
    plane: string;
    owned: string[];
    parts: Record<Part, number>;
    /** 0 to 1. */
    fuel: number;
    up: Record<Upgrade, number>;
    crew: Crew[];
    pool: Crew[];
    offers: Offer[];
    flights: number;
    people: number;
    best: number;
    seen: string[];
}

export function newOffers(a: Pick<Airline, "at" | "rep" | "plane" | "flights">): Offer[] {
    const here = cityOf(a.at), range = planeOf(a.plane).range;
    const open = CITIES.filter((c) => c.code !== a.at && c.stars <= a.rep + 0.01 && distance(here, c) <= range);
    // Never strand a plane: there's always somewhere it can reach.
    const near = CITIES.filter((c) => c.code !== a.at).sort((x, y) => distance(here, x) - distance(here, y));
    const pool = open.length > 1 ? open : [...new Set([...open, ...near.slice(0, 2)])];
    return [...pool].sort(() => Math.random() - 0.5).slice(0, 4).map((c, i) => {
        const km = distance(here, c), crowd: Crowd = a.flights < 2 ? "mixed" : any(["mixed", "mixed", "family", "business", "nervous", "sleepy"] as const);
        const weather = a.flights < 1 ? 0 : a.flights < 3 ? i % 2 : Math.floor(Math.random() * 3);
        return { to: c.code, km, crowd, weather, fare: Math.round((34 + km ** 0.8 * 0.2) * CROWDS[crowd].pay * (1 + weather * 0.1)) };
    }).sort((x, y) => x.km - y.km);
}
/** Dollars to fill the tank. */
export const tankPrice = (a: Airline): number => Math.round(160 * planeOf(a.plane).cost * (planeOf(a.plane).range / 1500) ** 0.55);
/** The share of a full tank a trip uses. */
export const fuelFor = (a: Airline, km: number): number => 0.12 + (km / planeOf(a.plane).range) * 0.7;
/** Dollars per point of wear. */
export const partPrice = (a: Airline): number => 2.2 * planeOf(a.plane).cost;

export function newAirline(): Airline {
    const base = { at: "LIS", rep: 0.8, plane: "hopper", flights: 0 };
    return {
        v: 1, money: 600, ...base, owned: ["hopper"], parts: { engine: 90, wings: 95, wheels: 90, cabin: 85 }, fuel: 1,
        up: { seats: 0, galley: 0, radar: 0, tray: 0, shoes: 0 }, crew: [], pool: [newCrew(0, "attendant"), newCrew(0, "copilot"), newCrew(0, "mechanic")],
        offers: newOffers(base), people: 0, best: 0, seen: ["LIS"],
    };
}
export const money = (n: number): string => `${n < 0 ? "−" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
