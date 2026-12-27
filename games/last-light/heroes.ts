// The heroes of Night Survivors: each starts with a different weapon and has
// their own strengths. All but the first are earned.

import { loadKeep, storeKeep } from "../../shared/keep-save";
import { getHighScore } from "../../shared/highscore";

export type WeaponId = "bolt" | "orbit" | "nova" | "chain" | "frost" | "fire" | "star" | "glaive" | "wisp" | "rune";
export type HeroId = "keeper" | "warden" | "knight" | "caller" | "hunter" | "sage";

/** What's remembered between nights. */
export interface HeroStats {
    pick: HeroId;
    /** Monsters defeated, all nights together. */
    kills: number;
    /** Beat the first boss. */
    boss: boolean;
    /** Nights survived, by hero. */
    wins: Partial<Record<HeroId, number>>;
}

export interface HeroDef {
    id: HeroId;
    name: string;
    icon: string;
    weapon: WeaponId;
    about: string;
    /** Added to starting health. */
    hp: number;
    /** Multipliers. */
    speed: number;
    damage: number;
    /** Time between shots (lower is faster). */
    cooldown: number;
    area: number;
    pull: number;
    cloak: [string, string];
    /** How to earn them. */
    goal: string;
    open: (s: HeroStats) => boolean;
}

const KEY = "last-light-heroes";
const BASE = { hp: 0, speed: 1, damage: 1, cooldown: 1, area: 1, pull: 1 };

export function heroStats(): HeroStats {
    const s: HeroStats = { pick: "keeper", kills: 0, boss: false, wins: {}, ...loadKeep<Partial<HeroStats>>(KEY) };
    // Nights won before heroes existed were the Lantern Keeper's.
    if (!Object.keys(s.wins).length && loadKeep<{ done?: number }>("last-light:clock")?.done !== undefined) s.wins = { keeper: 1 };
    if (Object.keys(s.wins).length) s.boss = true;
    return s;
}

export function updateHeroStats(change: (s: HeroStats) => void): HeroStats {
    const s = heroStats();
    change(s);
    storeKeep(KEY, s);
    return s;
}

export const nightsWon = (s: HeroStats): number => Object.values(s.wins).reduce((a, n) => a + (n ?? 0), 0);

export const HEROES: HeroDef[] = [
    { ...BASE, id: "keeper", name: "Lantern Keeper", icon: "🏮", weapon: "bolt", about: "Steady all-rounder. Starts with Arc Bolt.", cloak: ["#475569", "#1e293b"], goal: "", open: () => true },
    // Best times are kept in game seconds, which run 1.5x the clock: 270 is 3:00.
    { ...BASE, id: "warden", name: "Frost Warden", icon: "❄️", weapon: "frost", about: "Weapons 15% bigger. Starts with Frost Shards.", area: 1.15, cloak: ["#38bdf8", "#1e3a8a"], goal: "Last 3:00 in one night", open: () => (getHighScore("last-light:best-seconds") ?? 0) >= 270 },
    { ...BASE, id: "knight", name: "Ember Knight", icon: "🔥", weapon: "fire", about: "+50 health and 10% more damage, but slower. Starts with Ember Trail.", hp: 50, damage: 1.1, speed: 0.92, cloak: ["#dc2626", "#7f1d1d"], goal: "Beat the boss that comes at 3:20", open: (s) => s.boss },
    { ...BASE, id: "caller", name: "Storm Caller", icon: "⚡", weapon: "chain", about: "Fires 15% faster, with 20 less health. Starts with Chain Spark.", hp: -20, cooldown: 0.85, cloak: ["#facc15", "#854d0e"], goal: "Defeat 3,000 monsters in all", open: (s) => s.kills >= 3000 },
    { ...BASE, id: "sage", name: "Rune Sage", icon: "🔮", weapon: "rune", about: "Pulls in crystals from twice as far. Starts with Rune Traps.", pull: 2, cloak: ["#a855f7", "#4c1d95"], goal: "Defeat 8,000 monsters in all", open: (s) => s.kills >= 8000 },
    { ...BASE, id: "hunter", name: "Moon Hunter", icon: "🌙", weapon: "glaive", about: "Moves 15% faster and hits 10% harder. Starts with Moon Glaive.", speed: 1.15, damage: 1.1, cloak: ["#e2e8f0", "#64748b"], goal: "Survive a whole night", open: (s) => nightsWon(s) > 0 },
];
