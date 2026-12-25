// Permanent saves for long games (careers, farms, worlds). Unlike
// saved-game.ts, these are kept when you go back to the homepage. They live
// under "voidly-progress:" so they follow the player's account; keep them
// small (the account holds about 400 KB for all games together).

const PREFIX = "voidly-progress:";

export function loadKeep<T>(id: string): T | null {
    try {
        const raw = localStorage.getItem(PREFIX + id);
        return raw ? (JSON.parse(raw) as T) : null;
    } catch {
        return null;
    }
}

/** Returns false when the browser refused to store it. */
export function storeKeep(id: string, state: unknown): boolean {
    try {
        localStorage.setItem(PREFIX + id, JSON.stringify(state));
        return true;
    } catch {
        return false;
    }
}

export function dropKeep(id: string): void {
    try {
        localStorage.removeItem(PREFIX + id);
    } catch {
        // storage unavailable
    }
}
