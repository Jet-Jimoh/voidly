// Minimal history-API router. No trailing slashes: "/breakout" not "/breakout/".

import { MOVED_PATHS } from "./moved-paths";
import { collectionOf } from "./games-list";

export type RouteHandler = () => void;

// The site may live in a sub-folder (e.g. GitHub Pages serves it at /Voidly/). Routes are written
// without it ("/snake"); it's added to the address bar and stripped back off here.
const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
/** The real address for a route, including the sub-folder the site lives in. */
export const toUrl = (path: string): string => BASE + path;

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
    let p = location.pathname;
    if (BASE && (p === BASE || p.startsWith(BASE + "/"))) p = p.slice(BASE.length);
    return normalize(p);
}

export function render(): void {
    const moved = MOVED_PATHS[currentPath()];
    if (moved) history.replaceState({}, "", toUrl(moved) + location.search + location.hash);
    // Games inside a collection have no address of their own: an old link opens it inside its collection.
    const inside = collectionOf(currentPath());
    if (inside) history.replaceState({ inner: currentPath() }, "", toUrl(inside));
    const handler = routes.get(currentPath());
    (handler ?? fallback)();
}

export function navigate(path: string, replace = false): void {
    if (replace) history.replaceState({}, "", toUrl(path));
    else history.pushState({}, "", toUrl(path));
    render();
}

export function startRouter(): void {
    window.addEventListener("popstate", render);
    render();
}

/** Opens a game inside its collection's page; the address stays the collection's, and Back returns to it. */
export function openInside(collection: string, game: string): void {
    history.pushState({ inner: game }, "", toUrl(collection));
    render();
}

/** The game open inside the current page, if any (survives a reload). */
export function innerGame(): string | null {
    const s = history.state as { inner?: unknown } | null;
    return s && typeof s.inner === "string" ? s.inner : null;
}
