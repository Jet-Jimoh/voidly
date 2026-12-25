// The strip along the top of every game that belongs to a collection: the way
// back to its lobby, and your rank in this game, updated live as results come in.

import { GAMES } from "./games-list";
import { navigate } from "./router";
import { getRecord, onRankChange, rankOf, shield, type CollectionId } from "../shared/ranks";

const CSS = `
.col-bar { display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap; width: 100%; margin: 2px 0 -6px; }
.col-bar button { margin: 0 0 5px; padding: 5px 14px; font-size: 0.85rem; }
.col-rank { display: inline-flex; align-items: center; gap: 7px; padding: 4px 12px; border-radius: 999px; background: var(--bg-panel); border: 2px solid var(--border-soft); font-size: 0.85rem; line-height: 1.2; }
.col-rank b { font-weight: 600; }
.col-rank .up { color: var(--success); font-weight: 700; }
.col-rank .down { color: var(--danger); font-weight: 700; }
.col-rank.bump { animation: col-bump 0.5s ease; }
@keyframes col-bump { 40% { transform: scale(1.12); } }
.bot-picker { flex-wrap: nowrap; }
.bot-picker.hidden { display: none; }
.bot-card { display: flex; align-items: center; gap: 10px; width: min(62vw, 290px); text-align: left; padding: 5px 12px; border-radius: 14px; background: var(--bg-panel); border: 2px solid var(--border-soft); }
.bot-icon { font-size: 1.6rem; line-height: 1; }
.bot-text { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
.bot-text b { font-weight: 600; white-space: nowrap; font-size: 0.95rem; }
.bot-text small { color: var(--text-secondary); font-size: 0.75rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bot-step { padding: 4px 14px; font-size: 1.15rem; }
.bot-step:disabled { opacity: 0.35; cursor: default; }
@media (pointer: coarse) and (max-width: 560px) { .col-bar { padding-left: 84px; justify-content: flex-end; } .col-bar button { padding: 5px 10px; } }
@media (pointer: coarse) and (max-width: 560px) { .col-bar ~ h1, .col-bar ~ h1 + p, .col-bar ~ h1 + .controls-row { padding-left: 76px; } }
@media (max-height: 480px) and (orientation: landscape) {
    /* Short, wide screens: no title, and the board on the left with everything else beside it. */
    .col-bar ~ h1, .col-bar ~ h1 + p, .col-bar ~ #modeHint { display: none; }
    .page-shell { padding-left: 108px; }
    .has-side { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 14px; justify-items: center; align-items: center; }
    .has-side > * { grid-column: 2; margin-block: 0; }
    .has-side > .side-board { grid-column: 1; grid-row: 1 / span 10; width: min(100vh - 34px, 46vw) !important; margin-top: 8px; }
    .has-side > .side-board > .su-board, .has-side > .side-board > .ms-board { width: 100%; margin: 0; }
    .has-side > .wordle-board { width: min(80vh, 38vw) !important; }
    .has-side > .hm-canvas-wrap { width: min(100vh - 60px, 32vw) !important; max-width: none; }
    .has-side > .board { --tile-size: min(5.2vw, 15vh); width: fit-content !important; }
    .has-side > .su-numpad, .has-side > .wordle-keyboard, .has-side > .hm-keyboard { width: 100%; }
    .has-side > #stats { display: none; }
    .has-side .bot-picker { gap: 2px; }
    .has-side .bot-card { width: auto; max-width: 200px; padding: 4px 9px; }
    .has-side .bot-step { padding: 4px 10px; }
    .page-shell:has(> .bs-boards) { flex-flow: row wrap; justify-content: center; column-gap: 14px; }
    .page-shell > .bs-boards { flex: 0 0 100%; margin: 0; }
    .page-shell > .bs-boards .bs-board, .page-shell > .bs-boards .bs-board.enemy { width: min(38vw, 100vh - 160px); }
    .page-shell:has(> .bs-boards) > * { margin-block: 0; }
}
@media (prefers-reduced-motion: reduce) { .col-rank.bump { animation: none; } }
`;

export function addCollectionBar(shadow: ShadowRoot, path: string): () => void {
    const entry = GAMES.find((g) => g.path === path);
    const shell = shadow.querySelector<HTMLElement>(".page-shell");
    if (!entry?.collection || !shell) return () => {};
    const home = GAMES.find((g) => g.path === entry.collection)!;
    const id = entry.collection.slice(1) as CollectionId, game = path.slice(1);

    const style = document.createElement("style");
    style.textContent = CSS;
    shadow.appendChild(style);
    const bar = document.createElement("div");
    bar.className = "col-bar";
    bar.innerHTML = `<button type="button" class="btn-secondary">‹ ${home.label}</button><span class="col-rank" role="status"></span>`;
    bar.querySelector("button")!.addEventListener("click", () => navigate(home.path));
    shell.prepend(bar);
    // On short, wide screens this board sits to the left of the controls (see CSS above).
    const board = shell.querySelector<HTMLElement>(":scope > .c4-board, :scope > .rv-board, :scope > .sp-board, :scope > .lo-board, :scope > .wordle-board, :scope > .hm-canvas-wrap, :scope > .board")
        ?? shell.querySelector<HTMLElement>(".su-board, .ms-board")?.parentElement;
    if (board) {
        shell.classList.add("has-side");
        board.classList.add("side-board");
    }

    const chip = bar.querySelector<HTMLElement>(".col-rank")!;
    const show = (delta?: number): void => {
        const { r } = getRecord(id, game);
        const change = delta === undefined ? "" : ` <span class="${delta < 0 ? "down" : "up"}">${delta < 0 ? "−" : "+"}${Math.abs(delta)}</span>`;
        chip.innerHTML = `${shield(r)}<b>${rankOf(r).label}</b> ${r}${change}`;
    };
    show();
    return onRankChange((c) => {
        if (c.game !== game) return;
        const before = rankOf(c.before).label, after = rankOf(c.after).label;
        show(c.delta);
        if (before !== after && c.delta > 0) chip.insertAdjacentHTML("beforeend", ` <span class="up">Rank up!</span>`);
        chip.classList.remove("bump");
        void chip.offsetWidth;
        chip.classList.add("bump");
    });
}
