// Levels made by players in the level builders (Rough Ride and Pixel Peak).
// Shared by the browser and the server: what a level may contain, so a
// shared one can never hold anything the games don't understand.

import type { PlayerTag } from "./profile.model";

export type LevelGame = "rough-ride" | "pixel-peak";
export const LEVEL_GAMES: LevelGame[] = ["rough-ride", "pixel-peak"];

export const LEVEL_NAME_MIN = 2;
export const LEVEL_NAME_MAX = 30;

interface Made {
    /** The maker's own best time in seconds; 0 until they've beaten it as it stands. */
    time: number;
}

// --- Pixel Peak: a grid of characters (see the legend in games/pixel-peak/pixel-peak.ts) ---

export const PEAK_ROWS = 14;
export const PEAK_COLS_MIN = 24;
export const PEAK_COLS_MAX = 160;
export const PEAK_GEMS = 3;
export const PEAK_WORLDS = 5;
const PEAK_ROW = /^[.#\-^oS*WPEIHV]+$/;

export interface PeakLevel extends Made { world: number; map: string[] }

// --- Rough Ride: road pieces, one after another ---------------------------------

export const RIDE_WORLDS = ["meadow", "canyon", "frost", "works", "void", "jungle"] as const;
export const RIDE_CARS = ["pickup", "bike", "hauler", "monster", "rocket", "hotrod", "bus", "tank", "limo", "house", "cart", "trike", "couch", "moon", "unicycle"] as const;
export const RIDE_PIECES = ["flat", "hill", "bumps", "up", "down", "steps", "jump", "bridge", "seesaw", "drawbridge", "crumble", "crates", "tnt", "junk", "logs", "boost", "loop", "spring", "ball", "mill", "lift", "ferry", "cannon", "crane", "fans"] as const;
export type RidePiece = (typeof RIDE_PIECES)[number];
export const RIDE_PARTS_MAX = 40;

export interface RidePart {
    p: RidePiece;
    /** Small, medium or large. */
    s: 1 | 2 | 3;
    ice?: boolean;
}

export interface RideLevel extends Made { world: (typeof RIDE_WORLDS)[number]; car: (typeof RIDE_CARS)[number]; moon: boolean; parts: RidePart[] }

export type LevelData = PeakLevel | RideLevel;

// --- Checking ---------------------------------------------------------------------

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);
const asTime = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 && v < 3600 ? Math.round(v * 100) / 100 : 0);

/** A tidy copy with only what belongs in a level, or null when it isn't one. (A draft may still lack a start or an exit.) */
export function cleanLevel(game: unknown, raw: unknown): LevelData | null {
    if (!raw || typeof raw !== "object") return null;
    const d = raw as Record<string, unknown>;
    const time = asTime(d.time);
    if (game === "pixel-peak") {
        const map = d.map;
        if (!Array.isArray(map) || map.length !== PEAK_ROWS || !Number.isInteger(d.world) || (d.world as number) < 0 || (d.world as number) >= PEAK_WORLDS) return null;
        const cols = typeof map[0] === "string" ? map[0].length : 0;
        if (cols < PEAK_COLS_MIN || cols > PEAK_COLS_MAX) return null;
        if (!map.every((r) => typeof r === "string" && r.length === cols && PEAK_ROW.test(r))) return null;
        return { time, world: d.world as number, map: map.slice() as string[] };
    }
    if (game === "rough-ride") {
        if (!oneOf(RIDE_WORLDS, d.world) || !oneOf(RIDE_CARS, d.car) || !Array.isArray(d.parts) || d.parts.length > RIDE_PARTS_MAX) return null;
        const parts: RidePart[] = [];
        for (const x of d.parts as Record<string, unknown>[]) {
            if (!x || !oneOf(RIDE_PIECES, x.p) || (x.s !== 1 && x.s !== 2 && x.s !== 3)) return null;
            parts.push({ p: x.p, s: x.s, ...(x.ice === true ? { ice: true } : {}) });
        }
        return { time, world: d.world, car: d.car, moon: d.moon === true, parts };
    }
    return null;
}

/** What still stops a level from being played, in plain words, or null when it's ready. */
export function levelProblem(game: LevelGame, data: LevelData): string | null {
    if (game === "pixel-peak") {
        const all = (data as PeakLevel).map.join("");
        const count = (ch: string): number => all.split(ch).length - 1;
        if (count("P") !== 1) return "Place the start (the hero) first.";
        if (count("E") !== 1) return "Place the exit portal first.";
        if (count("*") > PEAK_GEMS) return `A level can hide up to ${PEAK_GEMS} gems.`;
        return null;
    }
    return (data as RideLevel).parts.length ? null : "Add at least one piece of road first.";
}

export const tidyLevelName = (v: unknown): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, LEVEL_NAME_MAX) : "");

// --- What the server sends ----------------------------------------------------------

export interface SharedLevel {
    id: string;
    game: LevelGame;
    /** The maker's own id for it, so their copy and the public one stay matched. */
    key: string;
    name: string;
    by: PlayerTag;
    /** When it was last made public or updated. */
    at: number;
    plays: number;
    likes: number;
    liked: boolean;
    mine: boolean;
    data: LevelData;
}

export interface SharedLevels {
    levels: SharedLevel[];
    /** There's another page after this one. */
    more: boolean;
    /** You can take down anyone's level. */
    admin: boolean;
}
