// Levels you build yourself. Each one is its own save under
// "voidly-progress:level:<game>:<key>", so it follows your account and
// "Reset progress" leaves it alone. Public copies live on the server.

import { cleanLevel, tidyLevelName, type LevelData, type LevelGame, type SharedLevel, type SharedLevels } from "../model/level.model";
import type { ApiResponse } from "../model/shared.model";
import { dropKeep, loadKeep, storeKeep } from "../shared/keep-save";
import { apiFetch } from "./api";
import { toUrl } from "./router";

/** How many levels you can keep in each game. */
export const MY_LEVELS_MAX = 20;

export interface MyLevel {
    key: string;
    name: string;
    data: LevelData;
    /** The public copy's id, while there is one. */
    publicId?: string;
    /** Changed since it was last made public. */
    dirty?: boolean;
    /** When it was last changed. */
    at: number;
}

const idOf = (game: LevelGame, key: string): string => `level:${game}:${key}`;

export function newKey(): string {
    return Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => (b % 36).toString(36)).join("");
}

/** Your own levels, newest first. */
export function myLevels(game: LevelGame): MyLevel[] {
    const out: MyLevel[] = [], start = `voidly-progress:${idOf(game, "")}`;
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k?.startsWith(start)) continue;
            const key = k.slice(start.length), raw = loadKeep<MyLevel>(idOf(game, key)), data = cleanLevel(game, raw?.data);
            if (raw && data) out.push({ ...raw, key, name: tidyLevelName(raw.name), data, at: Number(raw.at) || 0 });
        }
    } catch {
        // storage unavailable: nothing saved
    }
    return out.sort((a, b) => b.at - a.at);
}

/** False when the browser wouldn't store it. */
export const saveMyLevel = (game: LevelGame, level: MyLevel): boolean => storeKeep(idOf(game, level.key), level);
export const deleteMyLevel = (game: LevelGame, key: string): void => dropKeep(idOf(game, key));

/** The address that opens a public level. */
export const levelLink = (game: LevelGame, id: string): string => `${location.origin}${toUrl(`/${game}`)}?level=${id}`;

// --- The server's side ------------------------------------------------------------

const post = <T>(path: string, body: unknown): Promise<ApiResponse<T> | null> => apiFetch<T>(`/levels/${path}`, { method: "POST", body });

/** Leaves out anything this version of the game doesn't understand. */
function usable(l: SharedLevel | undefined | null): SharedLevel | null {
    const data = l && cleanLevel(l.game, l.data);
    return l && data ? { ...l, data } : null;
}

export async function publicLevels(game: LevelGame, sort: "new" | "top", page: number): Promise<SharedLevels | null> {
    const res = await apiFetch<SharedLevels>(`/levels?game=${game}&sort=${sort}&page=${page}`);
    if (!res?.success || !Array.isArray(res.data?.levels)) return null;
    return { ...res.data, levels: res.data.levels.map(usable).filter((l) => l !== null) };
}

export async function publicLevel(id: string): Promise<{ level: SharedLevel | null; msg: string }> {
    const res = await apiFetch<SharedLevel>(`/levels/one?id=${encodeURIComponent(id)}`);
    const level = res?.success ? usable(res.data) : null;
    return { level, msg: level ? "" : res?.msg || "Couldn't get that level. Try again in a moment." };
}

/** Your public levels as the server has them, or null when it can't say. */
export async function myPublicLevels(game: LevelGame): Promise<SharedLevel[] | null> {
    const res = await apiFetch<SharedLevel[]>(`/levels/mine?game=${game}`);
    return res?.success && Array.isArray(res.data) ? res.data.map(usable).filter((l) => l !== null) : null;
}

export const publishLevel = (game: LevelGame, l: MyLevel): Promise<ApiResponse<{ id: string }> | null> => post("publish", { game, key: l.key, name: l.name, data: l.data });
export const unpublishLevel = (id: string): Promise<ApiResponse<boolean> | null> => post("unpublish", { id });
export const countPlay = (id: string): void => { void post("played", { id }); };
export const likeLevel = (id: string, on: boolean): Promise<ApiResponse<boolean> | null> => post("like", { id, on });
export const reportLevel = (id: string): Promise<ApiResponse<boolean> | null> => post("report", { id });
