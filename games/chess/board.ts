// The chess board every screen uses: tap or drag to move, with arrows, marked
// squares, stars, a flipped view and the promotion chooser.

import {
    FILES, GLYPH, PIECE_NAME, SIZE, findKing, inCheck, isCapture, squareName,
    type Color, type GameState, type Move, type PieceType,
} from "./rules";

export interface Arrow { from: string; to: string; tone?: "good" | "bad" | "hint" }

export interface View {
    state: GameState;
    /** The moves the player may make now; none means the board is only for looking at. */
    moves?: Move[];
    last?: Move | null;
    arrows?: Arrow[];
    marks?: string[];
    stars?: string[];
    /** A small badge on one square, for a review verdict. */
    badge?: { square: string; text: string; tone: string };
}

export interface BoardView {
    el: HTMLElement;
    show(v: View, slide?: Move | null): void;
    flip(blackBelow: boolean): void;
    readonly flipped: boolean;
    /** Flashes a square red. */
    wrong(square: string): void;
    onMove: (m: Move) => void;
    close(): void;
}

const at = (square: string): [number, number] => [SIZE - Number(square[1]), FILES.indexOf(square[0])];
const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

export function createBoard(): BoardView {
    const el = document.createElement("div");
    el.className = "ch-board-wrap";
    el.innerHTML = `<div class="ch-board"></div><svg class="ch-arrows" viewBox="0 0 8 8" aria-hidden="true"></svg><div class="ch-promo hidden"><div class="ch-promo-card"><p>Promote to</p><div class="ch-promo-row"></div></div></div>`;
    const grid = el.querySelector<HTMLElement>(".ch-board")!, svg = el.querySelector("svg")!, promo = el.querySelector<HTMLElement>(".ch-promo")!, promoRow = el.querySelector<HTMLElement>(".ch-promo-row")!;
    let view: View | null = null, flipped = false, picked: [number, number] | null = null;

    // cells[i] is the i-th square on screen, whichever way round the board is.
    const cells = Array.from({ length: 64 }, (_, i) => {
        const cell = document.createElement("div");
        cell.className = `ch-cell ${((i >> 3) + i) % 2 === 0 ? "light" : "dark"}`;
        cell.innerHTML = `${i % 8 === 0 ? `<span class="ch-coord ch-rank"></span>` : ""}${i >= 56 ? `<span class="ch-coord ch-file"></span>` : ""}<span class="ch-piece"></span>`;
        grid.appendChild(cell);
        return { cell, piece: cell.querySelector<HTMLElement>(".ch-piece")! };
    });
    const spot = (r: number, c: number): number => (flipped ? 63 - (r * 8 + c) : r * 8 + c);
    const where = (i: number): [number, number] => (flipped ? [7 - (i >> 3), 7 - (i & 7)] : [i >> 3, i & 7]);
    const from = (p: [number, number]): Move[] => (view?.moves ?? []).filter((m) => m.from[0] === p[0] && m.from[1] === p[1]);

    function paint(): void {
        if (!view) return;
        const { state, last } = view;
        const targets = new Map(picked ? from(picked).map((m) => [squareName(...m.to), isCapture(state, m)]) : []);
        const king = inCheck(state, state.turn) ? findKing(state.board, state.turn) : null;
        cells.forEach(({ cell, piece }, i) => {
            const [r, c] = where(i), p = state.board[r][c], name = squareName(r, c);
            piece.textContent = p ? GLYPH[p.type] : "";
            piece.className = `ch-piece ${p ? (p.color === "w" ? "white" : "black") : ""}`;
            piece.style.transform = "";
            cell.setAttribute("aria-label", `${name}${p ? `, ${p.color === "w" ? "white" : "black"} ${PIECE_NAME[p.type]}` : ""}`);
            const rank = cell.querySelector(".ch-rank"), file = cell.querySelector(".ch-file");
            if (rank) rank.textContent = name[1];
            if (file) file.textContent = name[0];
            const set = (cls: string, on: boolean): void => { cell.classList.toggle(cls, on); };
            set("selected", !!picked && picked[0] === r && picked[1] === c);
            set("target", targets.get(name) === false);
            set("capture-target", targets.get(name) === true);
            set("last-move", !!last && (squareName(...last.from) === name || squareName(...last.to) === name));
            set("in-check", !!king && king[0] === r && king[1] === c);
            set("marked", !!view!.marks?.includes(name));
            set("star", !!view!.stars?.includes(name));
            set("can", from([r, c]).length > 0);
            cell.querySelector(".ch-badge")?.remove();
            if (view!.badge?.square === name) cell.insertAdjacentHTML("beforeend", `<span class="ch-badge ${view!.badge.tone}">${view!.badge.text}</span>`);
        });
        svg.innerHTML = (view.arrows ?? []).map((a) => {
            const [[y1, x1], [y2, x2]] = [a.from, a.to].map((s) => { const [r, c] = at(s), i = spot(r, c); return [(i >> 3) + 0.5, (i & 7) + 0.5]; });
            const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len, bx = x2 - ux * 0.34, by = y2 - uy * 0.34;
            const pt = (x: number, y: number): string => `${x.toFixed(2)},${y.toFixed(2)}`;
            return `<g class="${a.tone ?? "good"}"><line x1="${x1 + ux * 0.2}" y1="${y1 + uy * 0.2}" x2="${bx}" y2="${by}"/><polygon points="${pt(x2 + ux * 0.06, y2 + uy * 0.06)} ${pt(bx - uy * 0.24, by + ux * 0.24)} ${pt(bx + uy * 0.24, by - ux * 0.24)}"/></g>`;
        }).join("");
    }

    function slideIn(m: Move): void {
        if (calm.matches) return;
        const pairs: [[number, number], [number, number]][] = [[m.from, m.to]];
        if (m.castle) pairs.push(m.castle === "K" ? [[m.from[0], 7], [m.from[0], 5]] : [[m.from[0], 0], [m.from[0], 3]]);
        for (const [a, b] of pairs) {
            const i = spot(...a), j = spot(...b);
            cells[j].piece.animate([{ transform: `translate(${((i & 7) - (j & 7)) * 100}%, ${((i >> 3) - (j >> 3)) * 100}%)`, zIndex: 4 }, { transform: "none", zIndex: 4 }], { duration: 170, easing: "ease-out" });
        }
    }

    function askPromotion(options: Move[], color: Color): void {
        promoRow.innerHTML = "";
        for (const type of ["q", "r", "b", "n"] as PieceType[]) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `ch-promo-btn ${color === "w" ? "white" : "black"}`;
            btn.textContent = GLYPH[type];
            btn.setAttribute("aria-label", PIECE_NAME[type]);
            btn.addEventListener("click", () => {
                promo.classList.add("hidden");
                api.onMove(options.find((m) => m.promotion === type)!);
            });
            promoRow.appendChild(btn);
        }
        promo.classList.remove("hidden");
    }

    /** Makes the picked piece's move to this square, if it has one. */
    function tryMove(to: [number, number]): boolean {
        const options = picked ? from(picked).filter((m) => m.to[0] === to[0] && m.to[1] === to[1]) : [];
        if (!options.length) return false;
        const color = view!.state.turn;
        picked = null;
        paint();
        if (options.length > 1) askPromotion(options, color);
        else api.onMove(options[0]);
        return true;
    }

    let drag: { i: number; x: number; y: number; moved: boolean; wasPicked: boolean } | null = null;
    const under = (e: PointerEvent): number => {
        const b = grid.getBoundingClientRect(), edge = (b.width * grid.clientLeft) / grid.offsetWidth;
        const x = Math.floor(((e.clientX - b.left - edge) / (b.width - edge * 2)) * 8), y = Math.floor(((e.clientY - b.top - edge) / (b.height - edge * 2)) * 8);
        return x >= 0 && y >= 0 && x < 8 && y < 8 ? y * 8 + x : -1;
    };
    grid.addEventListener("pointerdown", (e) => {
        if (!view?.moves?.length || e.button > 0 || !promo.classList.contains("hidden")) return;
        const i = under(e);
        if (i < 0 || drag) return;
        const p = where(i);
        const wasPicked = !!picked && picked[0] === p[0] && picked[1] === p[1];
        if (!wasPicked && tryMove(p)) return;
        picked = from(p).length ? p : null;
        paint();
        if (!picked) return;
        drag = { i, x: e.clientX, y: e.clientY, moved: false, wasPicked };
        grid.setPointerCapture(e.pointerId);
    });
    grid.addEventListener("pointermove", (e) => {
        if (!drag) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y, { cell, piece } = cells[drag.i], size = cell.getBoundingClientRect().width;
        if (!drag.moved && Math.hypot(dx, dy) < size * 0.15) return;
        drag.moved = true;
        piece.classList.add("held");
        piece.style.transform = `translate(${(dx / size) * 100}%, ${(dy / size) * 100}%) scale(1.15)`;
    });
    const drop = (e: PointerEvent, cancelled = false): void => {
        if (!drag) return;
        const d = drag, i = cancelled ? -1 : under(e);
        drag = null;
        if (d.moved) {
            if (i >= 0 && i !== d.i && tryMove(where(i))) return;
            paint();
        } else if (d.wasPicked) {
            picked = null;
            paint();
        }
    };
    grid.addEventListener("pointerup", (e) => drop(e));
    grid.addEventListener("pointercancel", (e) => drop(e, true));

    const api: BoardView = {
        el,
        get flipped() { return flipped; },
        show(v, slide) {
            view = v;
            picked = null;
            drag = null;
            promo.classList.add("hidden");
            paint();
            if (slide) slideIn(slide);
        },
        flip(blackBelow) {
            flipped = blackBelow;
            paint();
        },
        wrong(square) {
            const { cell } = cells[spot(...at(square))];
            cell.classList.remove("wrong");
            void cell.offsetWidth;
            cell.classList.add("wrong");
        },
        onMove: () => {},
        close() { el.remove(); },
    };
    return api;
}
