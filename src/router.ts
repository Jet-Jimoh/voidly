// Minimal history-API router. No trailing slashes: "/breakout" not "/breakout/".

import { MOVED_PATHS } from "./moved-paths";
import { collectionOf } from "./games-list";

export type RouteHandler = () => void;

const routes = new Map<string, RouteHandler>();
let fallback: RouteHandler = () => {};

export function registerRoute(path: string, handler: RouteHandler): void {
    routes.set(path, handler);
}

export function setFallback(handler: RouteHandler): void {
    fallback = handler;
}

function normalize(path: string): string {
    if (path.length > 1 && path.endsWith("/")) return path.slice(0, -1);
    return path === "" ? "/" : path;
}

export function currentPath(): string {
    return normalize(location.pathname);
}

export function render(): void {
    const moved = MOVED_PATHS[currentPath()];
    if (moved) history.replaceState({}, "", moved + location.search + location.hash);
    // Games inside a collection have no address of their own: an old link opens it inside its collection.
    const inside = collectionOf(currentPath());
    if (inside) history.replaceState({ inner: currentPath() }, "", inside);
    const handler = routes.get(currentPath());
    (handler ?? fallback)();
}

export function navigate(path: string, replace = false): void {
    if (replace) history.replaceState({}, "", path);
    else history.pushState({}, "", path);
    render();
}

export function startRouter(): void {
    window.addEventListener("popstate", render);
    render();
}

/** Opens a game inside its collection's page; the address stays the collection's, and Back returns to it. */
export function openInside(collection: string, game: string): void {
    history.pushState({ inner: game }, "", collection);
    render();
}

/** The game open inside the current page, if any (survives a reload). */
export function innerGame(): string | null {
    const s = history.state as { inner?: unknown } | null;
    return s && typeof s.inner === "string" ? s.inner : null;
}
