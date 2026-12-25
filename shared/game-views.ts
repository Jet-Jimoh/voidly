// Per-device count of how many times each game has been opened. The hub
// uses it to size tiles by popularity (see rankedTileSizes).

const KEY = "ai-games:game-views";

export function getViewCounts(): Record<string, number> {
    try {
        const raw = localStorage.getItem(KEY);
        if (!raw) return {};
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return {};
        const out: Record<string, number> = {};
        for (const [path, n] of Object.entries(parsed as Record<string, unknown>)) {
            if (typeof n === "number" && Number.isFinite(n)) out[path] = n;
        }
        return out;
    } catch {
        return {};
    }
}

export function recordGameView(path: string): void {
    try {
        const counts = getViewCounts();
        counts[path] = (counts[path] ?? 0) + 1;
        localStorage.setItem(KEY, JSON.stringify(counts));
    } catch {
        // localStorage unavailable — tiles just keep their default sizes
    }
}

export type TileSize = "lg" | "md" | undefined;

const LARGE_COUNT = 2;
const MEDIUM_COUNT = 6;

/**
 * Relative sizing: the 2 most-viewed games get 3x3 tiles, the next 6 get
 * 2x2, everyone else 1x1 — so tiles never all grow at once. Ties (including
 * a brand-new install with no views yet) fall back to each game's default
 * featured size, then to list order.
 */
export function rankedTileSizes(
    games: { path: string; size?: "md" | "lg" }[],
    counts: Record<string, number> = getViewCounts(),
): Map<string, TileSize> {
    const defaultRank = (size?: "md" | "lg"): number => (size === "lg" ? 2 : size === "md" ? 1 : 0);
    const ranked = games
        .map((g, index) => ({ g, index, views: counts[g.path] ?? 0 }))
        .sort((a, b) => b.views - a.views || defaultRank(b.g.size) - defaultRank(a.g.size) || a.index - b.index);
    const sizes = new Map<string, TileSize>();
    ranked.forEach(({ g }, i) => {
        sizes.set(g.path, i < LARGE_COUNT ? "lg" : i < LARGE_COUNT + MEDIUM_COUNT ? "md" : undefined);
    });
    return sizes;
}
