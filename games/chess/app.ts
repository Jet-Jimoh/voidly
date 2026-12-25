// What the chess screens share: moving between them, the common page frame,
// what you've learned so far, and stepping through a set line of moves.

import type { BotLine } from "../ask-bot";
import { loadKeep, storeKeep } from "../../shared/keep-save";
import { playFail, playPop } from "../../shared/sound";
import { getRecord, onRankChange, rankOf, shield } from "../../shared/ranks";
import { createBoard, type BoardView, type View } from "./board";
import { applyMove, fromUci, inCheck, legalMoves, squareName, uci, type Color, type GameState, type Move } from "./rules";

export interface Ctx {
    root: HTMLElement;
    line: BotLine;
    go(screen: string, arg?: unknown): void;
    /** Timers and listeners that end when the screen does. */
    later(fn: () => void, ms: number): void;
    every(fn: () => void, ms: number): void;
    onLeave(fn: () => void): void;
}

export type ScreenBuilder = (ctx: Ctx, arg: never) => void;

export interface Frame {
    board: BoardView;
    panel: HTMLElement;
    /** The strips for the player above and the player below the board. */
    top: HTMLElement;
    bottom: HTMLElement;
}

/** The heading every inner screen has: the way back, a title, and a rating if it matters here. */
export function heading(ctx: Ctx, title: string, back: string, rating?: "chess" | "chess-puzzles"): HTMLElement {
    const head = document.createElement("header");
    head.className = "ch-head";
    head.innerHTML = `<button type="button" class="btn-secondary ch-back">‹ Back</button><h2></h2>${rating ? `<span class="ch-chip" role="status"></span>` : ""}`;
    head.querySelector("h2")!.textContent = title;
    head.querySelector("button")!.addEventListener("click", () => ctx.go(back));
    ctx.root.appendChild(head);
    const chip = head.querySelector<HTMLElement>(".ch-chip");
    if (chip) {
        const show = (delta?: number): void => {
            const { r } = getRecord("chess", rating!);
            chip.innerHTML = `${shield(r, 16)}<b>${rankOf(r).label}</b> ${r}${delta === undefined ? "" : ` <span class="${delta < 0 ? "down" : "up"}">${delta < 0 ? "−" : "+"}${Math.abs(delta)}</span>`}`;
        };
        show();
        ctx.onLeave(onRankChange((c) => { if (c.game === rating) show(c.delta); }));
    }
    return head;
}

export function frame(ctx: Ctx, strips = false): Frame {
    const main = document.createElement("main");
    main.className = `ch-main${strips ? " strips" : ""}`;
    const board = createBoard();
    const part = (cls: string): HTMLElement => {
        const d = document.createElement("div");
        d.className = cls;
        main.appendChild(d);
        return d;
    };
    const top = part("ch-strip ch-opp");
    main.appendChild(board.el);
    const bottom = part("ch-strip ch-me"), panel = part("ch-panel");
    ctx.root.appendChild(main);
    return { board, panel, top, bottom };
}

export const button = (label: string, onClick: () => void, cls = ""): HTMLButtonElement => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.innerHTML = label;
    b.addEventListener("click", onClick);
    return b;
};

// --- What you've learned -----------------------------------------------------

export interface Learned {
    lessons: Record<string, 1>;
    /** Times each opening line was played without a slip, up to 3. */
    openings: Record<string, number>;
    /** Puzzles solved, by number. */
    solved: number[];
    daily: { date: string; streak: number };
}

const day = (back = 0): string => {
    const d = new Date();
    d.setDate(d.getDate() - back);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
export const today = (): string => day();

export function learned(): Learned {
    return { lessons: {}, openings: {}, solved: [], daily: { date: "", streak: 0 }, ...loadKeep<Learned>("chess-learn") };
}
export function learn(change: (l: Learned) => void): void {
    const l = learned();
    change(l);
    storeKeep("chess-learn", l);
}
/** Days in a row, counting only if today's or yesterday's was done. */
export const dailyStreak = (l: Learned): number => (l.daily.date === day() || l.daily.date === day(1) ? l.daily.streak : 0);

// --- Finished games ----------------------------------------------------------

export interface PlayedGame { id: number; moves: string; /** 0 when it was between two people. */ level: number; me: Color; winner: Color | null; reason: string; ranked: boolean }

export const playedGames = (): PlayedGame[] => loadKeep<PlayedGame[]>("chess-games") ?? [];
export function keepGame(g: PlayedGame): void {
    storeKeep("chess-games", [g, ...playedGames()].slice(0, 20));
}

// --- Following a line --------------------------------------------------------

export interface LineRun {
    readonly state: GameState;
    /** The square your next right move starts from. */
    hint(): string;
    /** Plays out the rest by itself. */
    solve(): void;
}

/** You play the 1st, 3rd, 5th… move of `line`; the others are played back at you. */
export function runLine(ctx: Ctx, board: BoardView, o: {
    state: GameState; line: string[]; alts?: string[]; last?: Move | null;
    /** Any checkmate is as good as the one in the line. */
    anyMate?: boolean;
    extra?: (index: number) => Partial<View>;
    onWrong: (m: Move) => void;
    onStep?: (index: number) => void;
    onDone: (byYou: boolean) => void;
    /** Leave the wrong move on the board instead of taking it back. */
    oneTry?: boolean;
}): LineRun {
    let state = o.state, i = 0, last = o.last ?? null, over = false, solving = false;
    const wait = (): void => {
        board.show({ state, last, moves: legalMoves(state), ...o.extra?.(i) });
        o.onStep?.(i);
    };
    const make = (m: Move, slide: boolean): void => {
        state = applyMove(state, m);
        last = m;
        i++;
        playPop();
        board.show({ state, last }, slide ? m : null);
    };
    const reply = (): void => {
        if (i >= o.line.length) { over = true; o.onDone(!solving); return; }
        ctx.later(() => {
            make(fromUci(state, o.line[i])!, true);
            if (!solving) wait();
            else if (i < o.line.length) ctx.later(auto, 550);
            else reply();
        }, 420);
    };
    const auto = (): void => { make(fromUci(state, o.line[i])!, true); reply(); };
    board.onMove = (m) => {
        if (over || solving) return;
        const next = applyMove(state, m), mates = !!o.anyMate && inCheck(next, next.turn) && !legalMoves(next).length;
        if (uci(m) === o.line[i] || mates || (i === 0 && o.alts?.includes(uci(m)))) {
            make(m, false);
            if (mates || (i === 1 && uci(m) !== o.line[0])) i = o.line.length;
            reply();
            return;
        }
        board.show({ state: next, last: m });
        board.wrong(squareName(...m.to));
        playFail();
        if (o.oneTry) over = true;
        else ctx.later(() => { if (!over && !solving) wait(); }, 750);
        o.onWrong(m);
    };
    wait();
    return {
        get state() { return state; },
        hint: () => o.line[i]?.slice(0, 2) ?? "",
        solve() {
            if (over || solving) return;
            solving = true;
            board.show({ state, last });
            ctx.later(auto, 400);
        },
    };
}
