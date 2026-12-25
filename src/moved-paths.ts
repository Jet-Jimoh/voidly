import { collectionOf } from "./games-list";

// Games whose web address changed when they were renamed. Old links, bookmarks
// and the recent-games list still lead to the right game. Saved progress is
// stored under each game's own id, not its address, so nothing is lost.
export const MOVED_PATHS: Record<string, string> = {
    "/bastion-line": "/tower-defense",
    "/red-haven": "/red-colony",
    "/iron-meridian": "/iron-rails",
    "/star-forge": "/star-clicker",
    "/last-light": "/night-survivors",
    "/endless-runner": "/void-runner",
};

/** The address a path lives at now. */
export function currentAddress(path: string): string {
    const moved = MOVED_PATHS[path] ?? path;
    return collectionOf(moved) ?? moved;
}
