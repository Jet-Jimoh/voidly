// Similar games down both sides of the one being played, in the empty margins
// next to it. Only shown when those margins are wide enough for a tile.

import { GAMES, similarGames } from "../../src/games-list";
import { navigate } from "../../src/router";
import { gameTile } from "../game-tile/game-tile";

const GAP = 8, SMALLEST = 96, BIGGEST = 170;
/** The menu card floats in the top left corner. */
const MENU_HEIGHT = 150;

/** The space beside a game: the same sum as .page-shell's width in theme.css. */
function margin(): number {
    const w = window.innerWidth;
    return (w - Math.min(w, Math.max(900, w - 240), 1240)) / 2;
}

export function showRelated(path: string): () => void {
    if (!GAMES.some((g) => g.path === path)) return () => {};
    const sides = ["right", "left"].map((side) => {
        const el = document.createElement("nav");
        el.className = `related ${side}`;
        el.setAttribute("aria-label", "Similar games");
        document.body.appendChild(el);
        return el;
    });
    const list = similarGames(path);
    let shown = "";
    const layout = (): void => {
        const room = margin() - GAP * 2;
        const cols = Math.max(1, Math.floor((room + GAP) / (BIGGEST + GAP)));
        const size = Math.floor(Math.min(BIGGEST, (room - GAP * (cols - 1)) / cols));
        const rows = (top: number): number => (size < SMALLEST ? 0 : Math.floor((window.innerHeight - top - GAP) / (size + GAP)));
        const counts = [rows(GAP) * cols, rows(MENU_HEIGHT) * cols];
        // How far in from each window edge the tiles reach (plus a little air), so a
        // game that wants to can spread out right up to them. Without tiles, the
        // usual page margin.
        const reach = size < SMALLEST ? margin() : Math.min(margin(), GAP * 2 + cols * size + (cols - 1) * GAP + 12);
        document.documentElement.style.setProperty("--related-edge", `${Math.max(0, Math.floor(reach))}px`);
        const key = `${cols} ${size} ${counts}`;
        if (key === shown) return;
        shown = key;
        let from = 0;
        sides.forEach((el, i) => {
            const top = i ? MENU_HEIGHT : GAP;
            el.style.cssText = `top:${top}px;grid-template-columns:repeat(${cols},${size}px);grid-auto-rows:${size}px`;
            el.replaceChildren(...list.slice(from, from + counts[i]).map((g) => gameTile(g, navigate)));
            from += counts[i];
        });
    };
    layout();
    window.addEventListener("resize", layout);
    return () => {
        window.removeEventListener("resize", layout);
        sides.forEach((el) => el.remove());
        document.documentElement.style.removeProperty("--related-edge");
    };
}
