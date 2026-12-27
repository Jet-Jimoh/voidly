// Playing a game: against one of the ten bots, or a friend on the same screen.

import { BOTS, botAt, botRating, suggestedLevel, tallyName } from "../../shared/bots";
import { getBotLevel, getRecord, reportMatch, setBotLevel } from "../../shared/ranks";
import { clearGame, loadGame, saveGame } from "../../shared/saved-game";
import { playFail, playPop, playSuccess } from "../../shared/sound";
import { button, frame, heading, keepGame, type Ctx } from "./app";
import { openingOf } from "./openings";
import {
    GLYPH, applyMove, fromUci, inCheck, initialState, legalMoves, matchReply, opposite, outcome, positionKey, san, toAsk, uci,
    type Color, type GameState, type Move, type PieceType,
} from "./rules";

const BOT_THINK_MS = 450;
const SAVE_ID = "chess";
const CLOCKS = [0, 1, 3, 5, 10, 15];

export interface Setup { /** 0 for two people. */ level: number; me: Color; /** Minutes each, 0 for no clock. */ clock: number }
interface Saved extends Setup { moves: string[]; unranked: boolean; left: Record<Color, number> }

export const savedMatch = (): Saved | null => {
    const s = loadGame<Saved>(SAVE_ID);
    return s && Array.isArray(s.moves) ? s : null;
};

// --- Wins and losses against each bot ----------------------------------------

interface Tally { p1: number; p2: number }
const tallyKey = (level: number): string => (level ? `ai-games:chess:tally:1p:${tallyName(level)}` : "ai-games:chess:tally:2p");
export function tallyOf(level: number): Tally {
    try {
        return { p1: 0, p2: 0, ...(JSON.parse(localStorage.getItem(tallyKey(level)) ?? "{}") as Partial<Tally>) };
    } catch {
        return { p1: 0, p2: 0 };
    }
}

// --- Choosing an opponent ----------------------------------------------------

export function setupScreen(ctx: Ctx): void {
    heading(ctx, "New game", "home", "chess");
    let level = getBotLevel("chess") ?? suggestedLevel("chess"), friend = false, side: Color | "?" = "w", clock = 0;
    const beat = getRecord("chess", "chess").beat, best = suggestedLevel("chess");
    const box = document.createElement("div");
    box.className = "ch-setup";
    box.innerHTML = `
        <div class="ch-seg" data-pick="who"><button type="button" data-v="bot">Play a bot</button><button type="button" data-v="friend">Play a friend</button></div>
        <div class="ch-bots">${BOTS.map((b) => `<button type="button" class="ch-bot" data-level="${b.level}"><span>${b.icon}</span><b>${b.name}${beat & (1 << (b.level - 1)) ? " ★" : ""}</b><small>${b.rating}</small></button>`).join("")}</div>
        <p class="ch-about"></p>
        <div class="ch-choices">
            <div class="ch-side"><span>You play</span><div class="ch-seg" data-pick="side"><button type="button" data-v="w">White</button><button type="button" data-v="?">Random</button><button type="button" data-v="b">Black</button></div></div>
            <div><span>Clock, minutes each</span><div class="ch-seg" data-pick="clock">${CLOCKS.map((m) => `<button type="button" data-v="${m}">${m || "Off"}</button>`).join("")}</div></div>
        </div>`;
    const about = box.querySelector<HTMLElement>(".ch-about")!;
    const paint = (): void => {
        const on = (pick: string, v: string): void => box.querySelectorAll<HTMLElement>(`[data-pick="${pick}"] button`).forEach((b) => b.classList.toggle("on", b.dataset.v === v));
        on("who", friend ? "friend" : "bot");
        on("side", side);
        on("clock", String(clock));
        box.classList.toggle("friend", friend);
        box.querySelectorAll<HTMLElement>(".ch-bot").forEach((b) => b.classList.toggle("on", Number(b.dataset.level) === level));
        const t = tallyOf(friend ? 0 : level), b = botAt(level);
        about.textContent = friend ? `Take turns on this screen, or play someone on their own device from your friends list. White has won ${t.p1}, Black ${t.p2}. Doesn't count for rank.`
            : `${b.about}${level === best ? " A good match for you." : ""}${t.p1 + t.p2 ? ` You ${t.p1}, ${b.name} ${t.p2}.` : ""}`;
    };
    box.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("button");
        if (!b) return;
        const pick = b.parentElement!.dataset.pick, v = b.dataset.v!;
        if (b.dataset.level) { level = Number(b.dataset.level); setBotLevel("chess", level); }
        if (pick === "who") friend = v === "friend";
        if (pick === "side") side = v as Color | "?";
        if (pick === "clock") clock = Number(v);
        paint();
    });
    box.appendChild(button("Start game", () => {
        clearGame(SAVE_ID);
        ctx.go("game", { level: friend ? 0 : level, me: friend ? "w" : side === "?" ? (Math.random() < 0.5 ? "w" : "b") : side, clock } satisfies Setup);
    }, "ch-big"));
    ctx.root.appendChild(box);
    paint();
}

// --- The game ----------------------------------------------------------------

const VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const FULL: [PieceType, number][] = [["q", 1], ["r", 2], ["b", 2], ["n", 2], ["p", 8]];

/** What `color` has taken, and how many points ahead they are. */
export function taken(s: GameState, color: Color): string {
    const count = (c: Color, t: PieceType): number => s.board.flat().filter((p) => p?.color === c && p.type === t).length;
    const icons = FULL.map(([t, n]) => GLYPH[t].repeat(Math.max(0, n - count(opposite(color), t)))).join("");
    const lead = s.board.flat().reduce((a, p) => a + (p ? VALUE[p.type] * (p.color === color ? 1 : -1) : 0), 0);
    return `<span class="ch-taken ${opposite(color) === "w" ? "white" : "black"}">${icons}</span>${lead > 0 ? `<small>+${lead}</small>` : ""}`;
}

const clockText = (ms: number): string => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return ms < 10_000 ? `0:0${(Math.max(0, ms) / 1000).toFixed(1)}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** A numbered move list; `mark` adds a class or badge to a move. */
export function moveList(sans: string[], current: number, onPick: (ply: number) => void, mark?: (ply: number) => string): HTMLElement {
    const list = document.createElement("div");
    list.className = "ch-moves";
    sans.forEach((text, i) => {
        if (i % 2 === 0) list.insertAdjacentHTML("beforeend", `<span>${i / 2 + 1}.</span>`);
        const b = button(`${text}${mark?.(i) ?? ""}`, () => onPick(i + 1), i + 1 === current ? "on" : "");
        list.appendChild(b);
    });
    return list;
}
/** Keeps the current move in sight without moving the page. */
export function followMove(list: HTMLElement): void {
    const on = list.querySelector<HTMLElement>(".on");
    if (!on) { list.scrollTo(0, 0); return; }
    const a = on.getBoundingClientRect(), b = list.getBoundingClientRect();
    if (a.top < b.top || a.bottom > b.bottom) list.scrollTop += a.top - b.top - b.height / 2 + a.height / 2;
    if (a.left < b.left || a.right > b.right) list.scrollLeft += a.left - b.left - b.width / 2 + a.width / 2;
}

export function gameScreen(ctx: Ctx, arg?: Setup): void {
    const saved = savedMatch();
    const set: Setup | null = saved ?? arg ?? null;
    if (!set) return ctx.go("setup");
    const { level, me, clock } = set, bot = level ? botAt(level) : null;

    heading(ctx, bot ? `${bot.icon} ${bot.name}` : "Two players", "home", bot ? "chess" : undefined);
    const { board, panel, top, bottom } = frame(ctx, true);
    panel.innerHTML = `<div class="ch-say" role="status"><b></b><small></small></div><div class="ch-list"></div><div class="ch-tools"></div>`;
    const say = panel.querySelector<HTMLElement>(".ch-say b")!, sub = panel.querySelector<HTMLElement>(".ch-say small")!, listBox = panel.querySelector<HTMLElement>(".ch-list")!, tools = panel.querySelector<HTMLElement>(".ch-tools")!;

    const states: GameState[] = [initialState()], moves: Move[] = [], sans: string[] = [];
    let view = 0, over: { winner: Color | null; reason: string } | null = null, unranked = saved?.unranked ?? false, thinking = false, arrow = "";
    const left: Record<Color, number> = saved?.left ? { ...saved.left } : { w: clock * 60_000, b: clock * 60_000 };

    const now = (): GameState => states[states.length - 1];
    const yours = (): boolean => !over && (!bot || now().turn === me);
    const push = (m: Move): void => {
        sans.push(san(now(), m));
        moves.push(m);
        states.push(applyMove(now(), m));
        view = moves.length;
        arrow = "";
    };
    const seen = (): number => states.filter((s) => positionKey(s) === positionKey(now())).length;

    function strips(): void {
        const s = states[view];
        for (const [el, color] of [[top, board.flipped ? "w" : "b"], [bottom, board.flipped ? "b" : "w"]] as [HTMLElement, Color][]) {
            const name = !bot ? (color === "w" ? "White" : "Black") : color === me ? "You" : `${bot.icon} ${bot.name}`;
            el.innerHTML = `<b>${name}</b>${taken(s, color)}${clock ? `<time class="${left[color] < 20_000 ? "low" : ""}">${clockText(left[color])}</time>` : ""}`;
            el.classList.toggle("turn", !over && now().turn === color);
        }
    }

    const act = {
        hint: button("Hint", () => {
            if (!yours() || thinking) return;
            unranked = true;
            thinking = true;
            sub.textContent = "Looking…";
            ctx.line.ask("look", { q: toAsk(now(), states.slice(0, -1), 10), ms: 700, depth: 20 }, 0, (a) => {
                thinking = false;
                const m = matchReply(legalMoves(now()), a);
                if (m) arrow = uci(m);
                paint();
            });
        }),
        undo: button("Undo", () => {
            if (!moves.length || over) return;
            ctx.line.cancel();
            thinking = false;
            unranked = true;
            // Against a bot, go back to your own last turn.
            do { states.pop(); moves.pop(); sans.pop(); } while (bot && moves.length && now().turn !== me);
            view = moves.length;
            arrow = "";
            paint();
            persist();
            if (!yours()) askBot();
        }),
        flip: button("Flip", () => { board.flip(!board.flipped); paint(); }),
        resign: button("Resign", () => {
            if (over) return;
            // Nothing is lost by leaving before both sides have moved.
            if (moves.length < 2) { clearGame(SAVE_ID); ctx.go("setup"); return; }
            if (act.resign.dataset.sure) finish(opposite(bot ? me : now().turn), "resignation");
            else {
                act.resign.dataset.sure = "1";
                act.resign.textContent = "Sure?";
                ctx.later(() => { delete act.resign.dataset.sure; act.resign.textContent = "Resign"; }, 2500);
            }
        }),
    };
    const back = button("‹", () => { view = Math.max(0, view - 1); paint(); }), fwd = button("›", () => { if (view < moves.length) { view++; paint(moves[view - 1]); } });
    back.setAttribute("aria-label", "Previous move");
    fwd.setAttribute("aria-label", "Next move");
    tools.append(back, fwd, act.hint, act.undo, act.flip, act.resign);

    function paint(slide?: Move | null): void {
        const live = view === moves.length;
        board.show({
            state: states[view], last: moves[view - 1] ?? null,
            moves: live && yours() ? legalMoves(now()) : undefined,
            arrows: live && arrow ? [{ from: arrow.slice(0, 2), to: arrow.slice(2, 4), tone: "hint" }] : [],
        }, slide);
        strips();
        const list = moveList(sans, view, (p) => { view = p; paint(); });
        listBox.replaceChildren(list);
        followMove(list);
        if (!over) {
            const check = inCheck(now(), now().turn);
            say.textContent = `${check ? "Check! " : ""}${!bot ? `${now().turn === "w" ? "White" : "Black"} to move` : yours() ? "Your move" : `${bot.name} is thinking…`}`;
            const name = openingOf(sans).name;
            sub.textContent = [name, bot && unranked ? "Not ranked: you used a hint or undo" : bot && !moves.length ? "Hints and undo make a game unranked" : ""].filter(Boolean).join(" · ");
        }
        back.disabled = view === 0;
        fwd.disabled = live;
        act.undo.disabled = !moves.length || !!over || (!!bot && moves.length === 1 && me === "b");
        act.hint.disabled = !yours() || !live;
    }

    function persist(): void {
        if (over || !moves.length) return clearGame(SAVE_ID);
        saveGame<Saved>(SAVE_ID, { level, me, clock, moves: moves.map(uci), unranked, left });
    }

    function finish(winner: Color | null, reason: string): void {
        over = { winner, reason };
        ctx.line.cancel();
        const won = winner === me;
        if (bot && !unranked) reportMatch("chess", level, botRating("chess", level), !winner ? 0.5 : won ? 1 : 0);
        if (winner) {
            const t = tallyOf(level);
            if (bot ? won : winner === "w") t.p1++;
            else t.p2++;
            try { localStorage.setItem(tallyKey(level), JSON.stringify(t)); } catch { /* the count just won't be kept */ }
        }
        const game = { id: Date.now(), moves: moves.map(uci).join(" "), level, me, winner, reason, ranked: !!bot && !unranked };
        keepGame(game);
        persist();
        paint();
        say.textContent = !winner ? "Draw" : !bot ? `${winner === "w" ? "White" : "Black"} wins` : won ? "You win!" : `${bot.name} wins`;
        sub.textContent = `By ${reason}${game.ranked || !bot ? "" : ". Not ranked: you used a hint or undo"}`;
        panel.classList.add("over");
        const again = { level, me: bot ? opposite(me) : me, clock } satisfies Setup;
        tools.replaceChildren(back, fwd, button("Review", () => ctx.go("review", game.id), "ch-go"), button("Rematch", () => ctx.go("game", again)), button("New game", () => ctx.go("setup")));
        if (!winner) playPop();
        else if (bot && !won) playFail();
        else playSuccess();
    }

    function play(m: Move, slide: boolean): void {
        push(m);
        playPop();
        const end = outcome(now(), seen());
        paint(slide ? m : null);
        if (end) return finish(end.winner, end.reason);
        persist();
        if (!yours()) askBot();
    }

    function askBot(): void {
        if (over || !bot) return;
        thinking = true;
        ctx.line.ask("chess", toAsk(now(), states.slice(0, -1), level), BOT_THINK_MS, (a) => {
            thinking = false;
            if (over) return;
            const legal = legalMoves(now());
            play(matchReply(legal, a) ?? legal[Math.floor(Math.random() * legal.length)], true);
        });
    }

    board.onMove = (m) => { if (yours()) { if (thinking) ctx.line.cancel(); thinking = false; play(m, false); } };

    if (clock) {
        let last = performance.now();
        ctx.every(() => {
            const t = performance.now(), gone = t - last;
            last = t;
            // The clock starts with the first move.
            if (over || !moves.length) return;
            const side = now().turn;
            left[side] -= gone;
            strips();
            if (Math.floor(left[side] / 1000) !== Math.floor((left[side] + gone) / 1000)) persist();
            if (left[side] > 0) return;
            const rest = now().board.flat().filter((p) => p?.color === opposite(side));
            finish(rest.length > 1 ? opposite(side) : null, rest.length > 1 ? "time" : "time, with only a king left to win");
        }, 100);
    }

    board.flip(me === "b");
    for (const u of saved?.moves ?? []) {
        const m = fromUci(now(), u);
        if (!m) break;
        push(m);
    }
    paint();
    if (!yours()) askBot();
}
