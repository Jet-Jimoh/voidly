// A loading screen shown the moment a game is clicked. Building a game can take a
// while (big maps, level generation), and it all happens on the main thread, so
// without this the page would just sit frozen on the old screen. The loader is
// painted first, then the game is built underneath it. Its spinner is a pure CSS
// transform animation, which keeps turning even while the game is busy building.

import { GAMES } from "./games-list";

let pending = 0;

/** Shows the loading screen for `path` in `app`. */
function showLoader(app: HTMLElement, path: string, label?: string): void {
    document.body.classList.remove("hub-open");
    document.body.classList.add("game-open");
    const name = label ?? GAMES.find((g) => g.path === path)?.label ?? "";
    const box = document.createElement("div");
    box.className = "game-loading";
    box.setAttribute("role", "status");
    box.setAttribute("aria-live", "polite");
    const art = document.createElement("img");
    art.className = "game-loading-art";
    art.alt = "";
    art.src = `${import.meta.env.BASE_URL}thumbs${path}.svg`;
    art.onerror = () => art.remove();
    const spin = document.createElement("div");
    spin.className = "game-loading-spin";
    const title = document.createElement("div");
    title.className = "game-loading-name";
    title.textContent = name;
    const text = document.createElement("div");
    text.className = "game-loading-text";
    text.textContent = "Loading…";
    box.append(art, spin, title, text);
    app.innerHTML = "";
    app.appendChild(box);
}

/**
 * Shows the loading screen, waits until the browser has actually painted it, then
 * runs `build` (which replaces it with the game). If another page is opened in the
 * meantime the build is skipped.
 */
export function buildBehindLoader(app: HTMLElement, path: string, build: () => void, label?: string): void {
    const ticket = ++pending;
    showLoader(app, path, label);
    // One frame to lay out and paint the loader, then a task after that frame.
    requestAnimationFrame(() => setTimeout(() => {
        if (ticket !== pending) return;
        build();
    }, 0));
}

/** Cancels a build that hasn't started yet (another page is opening instead). */
export function cancelPendingBuild(): void {
    pending++;
}
