import type { GameEntry } from "../../src/games-list";

/** A square button with the game's picture and its name along the bottom (styled in hub.css). */
export function gameTile(game: GameEntry, onPick: (path: string) => void): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.className = "game-btn";
    const art = document.createElement("img");
    art.className = "game-thumb";
    art.src = `${import.meta.env.BASE_URL}thumbs${game.path}.svg`;
    art.alt = ""; // the name right below says it
    art.draggable = false;
    const name = document.createElement("span");
    name.className = "game-name";
    name.textContent = game.label;
    btn.append(art, name);
    btn.addEventListener("click", () => onPick(game.path));
    return btn;
}
