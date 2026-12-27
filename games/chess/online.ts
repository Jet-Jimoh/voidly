// Chess with a friend on another device. Whoever sent the invite plays White.
// The position is sent as the moves so far, so either side can reload.

import { OnlineMatch } from "../../shared/online-match";
import { playFail, playPop, playSuccess } from "../../shared/sound";
import { button, frame, keepGame, type Ctx } from "./app";
import { openingOf } from "./openings";
import { followMove, moveList, taken } from "./play";
import { applyMove, fromUci, inCheck, initialState, legalMoves, opposite, outcome, positionKey, san, uci, type Color, type GameState, type Move } from "./rules";

/** Every move so far, and who resigned (if anyone). */
interface OnlineChess { m: string; r?: Color }

export function onlineScreen(ctx: Ctx, room: string): void {
    const { board, panel, top, bottom } = frame(ctx, true);
    panel.innerHTML = `<div class="ch-say" role="status"><b></b><small></small></div><div class="ch-list"></div><div class="ch-tools"></div>`;
    const say = panel.querySelector<HTMLElement>(".ch-say b")!, sub = panel.querySelector<HTMLElement>(".ch-say small")!, listBox = panel.querySelector<HTMLElement>(".ch-list")!, tools = panel.querySelector<HTMLElement>(".ch-tools")!;

    let states: GameState[] = [initialState()], moves: Move[] = [], sans: string[] = [];
    let view = 0, me: Color = "w", over: { winner: Color | null; reason: string } | null = null, ended = "", kept = 0;

    const now = (): GameState => states[states.length - 1];
    const turn = (): 0 | 1 => (now().turn === "w" ? 0 : 1);
    const yours = (): boolean => !over && !ended && match.yours(turn());
    const push = (m: Move): void => {
        sans.push(san(now(), m));
        moves.push(m);
        states.push(applyMove(now(), m));
        view = moves.length;
    };
    const position = (r?: Color): OnlineChess => ({ m: moves.map(uci).join(" "), ...(r ? { r } : {}) });

    const back = button("‹", () => { view = Math.max(0, view - 1); paint(); }), fwd = button("›", () => { if (view < moves.length) { view++; paint(moves[view - 1]); } });
    back.setAttribute("aria-label", "Previous move");
    fwd.setAttribute("aria-label", "Next move");
    const flip = button("Flip", () => { board.flip(!board.flipped); paint(); });
    const resign = button("Resign", () => {
        if (!yours()) return;
        if (!resign.dataset.sure) {
            resign.dataset.sure = "1";
            resign.textContent = "Sure?";
            ctx.later(() => { delete resign.dataset.sure; resign.textContent = "Resign"; }, 2500);
            return;
        }
        match.settled(position(me), turn(), true);
        finish(opposite(me), "resignation");
    });

    function strips(): void {
        for (const [el, color] of [[top, board.flipped ? "w" : "b"], [bottom, board.flipped ? "b" : "w"]] as [HTMLElement, Color][]) {
            const name = document.createElement("b");
            name.textContent = color === me ? "You" : match.other; // a username: text, never HTML
            el.innerHTML = taken(states[view], color);
            el.prepend(name);
            el.classList.toggle("turn", !over && !ended && now().turn === color);
        }
    }

    function paint(slide?: Move | null): void {
        const live = view === moves.length;
        board.show({ state: states[view], last: moves[view - 1] ?? null, moves: live && yours() ? legalMoves(now()) : undefined, arrows: [] }, slide);
        strips();
        const list = moveList(sans, view, (p) => { view = p; paint(); });
        listBox.replaceChildren(list);
        followMove(list);
        match.status(turn());
        if (ended) {
            say.textContent = ended;
            sub.textContent = "";
        } else if (!over) {
            const check = inCheck(now(), now().turn) ? "Check! " : "";
            say.textContent = check + (now().turn === me ? "Your move" : `${match.other} to move`);
            sub.textContent = openingOf(sans).name || (moves.length ? "" : `You're ${me === "w" ? "White" : "Black"}`);
        }
        back.disabled = view === 0;
        fwd.disabled = live;
        resign.disabled = !yours();
    }

    function finish(winner: Color | null, reason: string): void {
        over = { winner, reason };
        kept = Date.now();
        if (moves.length > 1) keepGame({ id: kept, moves: moves.map(uci).join(" "), level: 0, me, winner, reason, ranked: false });
        paint();
        say.textContent = winner ? match.wins(winner === "w" ? 0 : 1) : "Draw";
        sub.textContent = `By ${reason}`;
        panel.classList.add("over");
        tools.replaceChildren(back, fwd, flip);
        if (moves.length > 1) tools.append(button("Review", () => ctx.go("review", kept), "ch-go"));
        if (!winner) playPop();
        else if (winner === me) playSuccess();
        else playFail();
    }

    /** Ends the game if this position does. */
    const check = (): { winner: Color | null; reason: string } | null => outcome(now(), states.filter((s) => positionKey(s) === positionKey(now())).length);

    const match = new OnlineMatch<never, OnlineChess>(ctx.root.getRootNode() as ShadowRoot, room, "chess", {
        start: () => {
            states = [initialState()];
            moves = [];
            sans = [];
            view = 0;
            over = null;
            ended = "";
            me = match.you === 0 ? "w" : "b";
            panel.classList.remove("over");
            tools.replaceChildren(back, fwd, flip, resign);
            board.flip(me === "b");
            paint();
        },
        state: ({ m, r }) => {
            const had = moves.length, list = m ? m.split(" ") : [];
            states = [initialState()];
            moves = [];
            sans = [];
            for (const u of list) {
                const move = fromUci(now(), u);
                if (!move) break;
                push(move);
            }
            view = moves.length;
            const one = moves.length === had + 1;
            if (one) playPop();
            paint(one ? moves[moves.length - 1] : null);
            const end = r ? { winner: opposite(r), reason: "resignation" } : check();
            if (end) finish(end.winner, end.reason);
        },
        changed: () => { if (!over) paint(); },
        stopped: (text) => {
            ended = text;
            paint();
        },
        left: () => ctx.go("home"),
    });

    board.onMove = (m) => {
        if (!yours()) return;
        push(m);
        playPop();
        const end = check();
        match.settled(position(), turn(), !!end);
        paint();
        if (end) finish(end.winner, end.reason);
    };
    ctx.onLeave(() => match.quit());
}
