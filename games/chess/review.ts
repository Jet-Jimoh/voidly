// Going back over a finished game: the engine checks every move, and you get
// to try your mistakes again.

import { botAt } from "../../shared/bots";
import { getRecord, rankOf, shield } from "../../shared/ranks";
import { playFail, playSuccess } from "../../shared/sound";
import { BOTS } from "../../shared/bots";
import { button, frame, heading, learned, playedGames, type Ctx, type PlayedGame } from "./app";
import type { Arrow } from "./board";
import { mateIn, type ChessLook } from "./chess-bot";
import { ALL_LESSONS } from "./lessons";
import { openingOf } from "./openings";
import { followMove, moveList } from "./play";
import { applyMove, fromUci, inCheck, initialState, legalMoves, matchReply, san, squareName, toAsk, uci, type Color, type GameState, type Move } from "./rules";

const opponent = (g: PlayedGame): string => (g.level ? `${botAt(g.level).icon} ${botAt(g.level).name}` : "Two players");
const result = (g: PlayedGame): string => (!g.winner ? "Draw" : g.level ? (g.winner === g.me ? "Won" : "Lost") : g.winner === "w" ? "White won" : "Black won");

export function gamesScreen(ctx: Ctx): void {
    heading(ctx, "My games", "home", "chess");
    const rec = getRecord("chess", "chess"), pz = getRecord("chess", "chess-puzzles"), games = playedGames();
    const beaten = BOTS.filter((b) => rec.beat & (1 << (b.level - 1)));
    const box = document.createElement("div");
    box.className = "ch-record";
    const stat = (big: string | number, small: string): string => `<div><b>${big}</b><small>${small}</small></div>`;
    box.innerHTML = `
        <div class="ch-stats">
            ${stat(`${shield(rec.r, 18)} ${rec.r}`, `${rankOf(rec.r).label}, best ${rec.best}`)}
            ${stat(`${rec.w}–${rec.d}–${rec.l}`, "won, drawn, lost")}
            ${stat(`${beaten.length}/${BOTS.length}`, "bots beaten")}
            ${stat(pz.r, `puzzle rating, ${pz.w} right`)}
            ${stat(`${Object.keys(learned().lessons).length}/${ALL_LESSONS.length}`, "lessons done")}
        </div>
        <div class="ch-games"></div>`;
    const list = box.querySelector<HTMLElement>(".ch-games")!;
    if (!games.length) list.innerHTML = `<p>Games you finish show up here, so you can look back over them.</p>`;
    for (const g of games) {
        const n = Math.ceil(g.moves.split(" ").length / 2);
        list.appendChild(button(`<b class="${!g.level || !g.winner ? "" : g.winner === g.me ? "up" : "down"}">${result(g)}</b><span>${opponent(g)}</span><small>${n} moves · ${new Date(g.id).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</small><em>Review ›</em>`, () => ctx.go("review", g.id), "ch-game"));
    }
    ctx.root.appendChild(box);
}

// --- Judging moves -----------------------------------------------------------

interface Verdict { name: string; tone: string; text: string }
const V: Record<string, Verdict> = {
    book: { name: "Book move", tone: "book", text: "≡" },
    best: { name: "Best move", tone: "best", text: "★" },
    good: { name: "Good move", tone: "good", text: "✓" },
    slip: { name: "Inaccuracy", tone: "slip", text: "?!" },
    mistake: { name: "Mistake", tone: "mistake", text: "?" },
    blunder: { name: "Blunder", tone: "blunder", text: "??" },
};

/** An engine score as a winning chance from 0 to 100. */
const chance = (cp: number): number => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, cp)))) - 1);
const scoreText = (cp: number): string => { const m = mateIn(cp); return m !== null ? `${m < 0 ? "−" : ""}M${Math.abs(m)}` : `${cp < 0 ? "−" : "+"}${(Math.abs(cp) / 100).toFixed(1)}`; };

// Reviews already worked out, so coming back to one is instant.
const known = new Map<number, (ChessLook | null)[]>();

export function reviewScreen(ctx: Ctx, id: number): void {
    const game = playedGames().find((g) => g.id === id);
    if (!game) return ctx.go("games");
    heading(ctx, `${result(game)}: ${opponent(game)}`, "games");
    const { board, panel } = frame(ctx);
    panel.classList.add("review");
    panel.innerHTML = `<div class="ch-acc"></div><svg class="ch-graph" viewBox="0 0 100 30" preserveAspectRatio="none" role="img" aria-label="Who was winning, move by move"></svg><div class="ch-say" role="status"><b></b><small></small></div><div class="ch-list"></div><div class="ch-tools"></div>`;
    const acc = panel.querySelector<HTMLElement>(".ch-acc")!, graph = panel.querySelector<SVGSVGElement>(".ch-graph")!, say = panel.querySelector<HTMLElement>(".ch-say b")!, small = panel.querySelector<HTMLElement>(".ch-say small")!, listBox = panel.querySelector<HTMLElement>(".ch-list")!, tools = panel.querySelector<HTMLElement>(".ch-tools")!;

    const states: GameState[] = [initialState()], moves: Move[] = [], sans: string[] = [];
    for (const u of game.moves.split(" ").filter(Boolean)) {
        const s = states[states.length - 1], m = fromUci(s, u);
        if (!m) break;
        moves.push(m);
        sans.push(san(s, m));
        states.push(applyMove(s, m));
    }
    const opening = openingOf(sans), looks = known.get(id) ?? [];
    known.set(id, looks);
    let view = 0;

    /** The score of position i for White. */
    const white = (i: number): number => {
        const s = states[i], l = looks[i];
        if (!l) return !legalMoves(s).length && inCheck(s, s.turn) ? (s.turn === "w" ? -30000 : 30000) : 0;
        return s.turn === "w" ? l.score : -l.score;
    };
    const drop = (ply: number): number => {
        const sign = ply % 2 === 0 ? 1 : -1;
        return Math.max(0, chance(sign * white(ply)) - chance(sign * white(ply + 1)));
    };
    const bestAt = (i: number): Move | undefined => matchReply(legalMoves(states[i]), looks[i]);
    const verdict = (ply: number): Verdict | null => {
        if (looks.length <= ply + 1) return null;
        if (ply < opening.book) return V.book;
        const best = bestAt(ply), d = drop(ply);
        if (best && uci(best) === uci(moves[ply])) return V.best;
        return d < 5 ? V.good : d < 10 ? V.slip : d < 20 ? V.mistake : V.blunder;
    };
    const mine = (ply: number): boolean => !game.level || (ply % 2 === 0) === (game.me === "w");

    function paint(slide?: Move): void {
        const v = view ? verdict(view - 1) : null, best = view ? bestAt(view - 1) : undefined, m = moves[view - 1];
        const arrows: Arrow[] = v && best && v !== V.best && v !== V.book && v !== V.good ? [{ from: squareName(...best.from), to: squareName(...best.to), tone: "good" }] : [];
        board.show({ state: states[view], last: m ?? null, arrows, badge: v && m ? { square: squareName(...m.to), text: v.text, tone: v.tone } : undefined }, slide);
        const list = moveList(sans, view, (p) => { view = p; paint(); }, (i) => { const x = verdict(i); return x && x !== V.good && x !== V.book ? ` <i class="${x.tone}">${x.text}</i>` : ""; });
        listBox.replaceChildren(list);
        followMove(list);
        if (!view) {
            say.textContent = opening.name || "Start of the game";
            small.textContent = `Ended by ${game!.reason}. Step through with the arrows.`;
        } else {
            say.textContent = `${sans[view - 1]}${v ? `: ${v.name.toLowerCase()}` : ""}`;
            small.textContent = looks.length > view ? `${arrows.length && best ? `${san(states[view - 1], best)} was better. ` : v === V.book && opening.name ? `${opening.name}. ` : ""}${legalMoves(states[view]).length ? `Score ${scoreText(white(view))}` : "Game over"}` : "Not checked yet";
        }
        back.disabled = !view;
        fwd.disabled = view === moves.length;
        drawGraph();
    }

    function drawGraph(): void {
        const n = Math.max(1, moves.length), pts = looks.length ? states.slice(0, Math.min(states.length, looks.length)).map((_, i) => [(i / n) * 100, 30 - chance(white(i)) * 0.3]) : [];
        const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
        const dots = pts.map(([x, y], i) => { const v = i && mine(i - 1) ? verdict(i - 1) : null; return v === V.blunder || v === V.mistake ? `<line class="${v.tone}" x1="${x}" x2="${x}" y1="${y}" y2="${y}"/>` : ""; }).join("");
        graph.innerHTML = `<rect width="100" height="30"/>${pts.length ? `<polygon points="0,30 ${line} ${pts[pts.length - 1][0].toFixed(1)},30"/>` : ""}<line class="mid" x1="0" x2="100" y1="15" y2="15"/>${dots}<line class="now" x1="${(view / n) * 100}" x2="${(view / n) * 100}" y1="0" y2="30"/>`;
    }
    graph.addEventListener("click", (e) => { const b = graph.getBoundingClientRect(); view = Math.round(((e.clientX - b.left) / b.width) * moves.length); paint(); });

    const accuracy = (side: 0 | 1): number => {
        const all = moves.map((_, i) => i).filter((i) => i % 2 === side).map((i) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * drop(i)) - 3.1669)));
        return all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length) : 100;
    };
    const errors = (): number[] => moves.map((_, i) => i).filter((i) => mine(i) && (verdict(i) === V.mistake || verdict(i) === V.blunder) && !!bestAt(i));

    const back = button("‹", () => { if (view) { view--; paint(); } }), fwd = button("›", () => { if (view < moves.length) { view++; paint(moves[view - 1]); } });
    back.setAttribute("aria-label", "Previous move");
    fwd.setAttribute("aria-label", "Next move");

    function ready(): void {
        const name = (c: Color): string => (!game!.level ? (c === "w" ? "White" : "Black") : c === game!.me ? "You" : botAt(game!.level).name);
        const tally = (side: number, v: Verdict): number => moves.filter((_, i) => i % 2 === side && verdict(i) === v).length;
        acc.innerHTML = ([0, 1] as const).map((s) => `<div><b>${accuracy(s)}%</b><span>${name(s ? "b" : "w")}</span><small>${[V.best, V.slip, V.mistake, V.blunder].map((v) => `<i class="${v.tone}">${v.text}</i>${tally(s, v)}`).join(" ")}</small></div>`).join("");
        const bad = errors();
        tools.replaceChildren(back, fwd, ...(bad.length ? [button(`Retry ${bad.length} mistake${bad.length === 1 ? "" : "s"}`, () => retry(bad, 0), "ch-go")] : []), button("New game", () => ctx.go("setup")));
        paint();
    }

    function check(): void {
        const i = looks.length;
        if (i >= states.length) return ready();
        acc.innerHTML = `<div class="busy"><span>Checking move ${i} of ${moves.length}…</span><progress max="${states.length}" value="${i}"></progress></div>`;
        const got = (l: ChessLook | null): void => { looks[i] = l; if (view >= i - 1 || i % 4 === 0) paint(); check(); };
        if (!legalMoves(states[i]).length) got(null);
        else ctx.line.ask("look", { q: toAsk(states[i], states.slice(0, i), 10), ms: Math.max(90, Math.min(250, 14_000 / states.length)), depth: 14 }, 0, got);
    }

    /** Your mistakes as puzzles: find something that doesn't throw the game away. */
    function retry(list: number[], k: number): void {
        const ply = list[k], s = states[ply], best = bestAt(ply)!, before = chance(looks[ply]!.score);
        view = ply;
        panel.classList.add("retry");
        let busy = false;
        const show = (marks?: string[]): void => board.show({ state: s, last: moves[ply - 1] ?? null, moves: legalMoves(s), marks });
        board.flip(ply % 2 === 1);
        say.textContent = `Mistake ${k + 1} of ${list.length}`;
        small.textContent = `You played ${sans[ply]}. Find something better.`;
        const stop = (): void => { board.onMove = () => {}; panel.classList.remove("retry"); board.flip(game!.me === "b"); view = 0; ready(); };
        const solved = (text: string): void => {
            say.textContent = text;
            board.onMove = () => {};
            tools.replaceChildren(k + 1 < list.length ? button("Next mistake", () => retry(list, k + 1), "ch-go") : button("Done", stop, "ch-go"), ...(k + 1 < list.length ? [button("Back to the game", stop)] : []));
        };
        tools.replaceChildren(
            button("Hint", () => { if (!busy) show([squareName(...best.from)]); }),
            button("Show me", () => { if (busy) return; board.show({ state: s, arrows: [{ from: squareName(...best.from), to: squareName(...best.to), tone: "good" }] }); small.textContent = `${san(s, best)} was the move.`; solved("Here it is"); }),
            button("Back to the game", () => { ctx.line.cancel(); stop(); }),
        );
        board.onMove = (m) => {
            const next = applyMove(s, m), wrote = san(s, m);
            busy = true;
            board.show({ state: next, last: m });
            const judge = (after: number): void => {
                busy = false;
                if (uci(m) === uci(best) || before - after < 5) { playSuccess(); small.textContent = uci(m) === uci(best) ? `${wrote} is the best move.` : `${wrote} works too. The engine likes ${san(s, best)}.`; solved("That's better!"); return; }
                playFail();
                small.textContent = `${wrote} isn't it. Try again.`;
                show();
            };
            if (uci(m) === uci(best)) return judge(before);
            if (!legalMoves(next).length) return judge(inCheck(next, next.turn) ? 100 : 50);
            small.textContent = "Checking…";
            ctx.line.ask("look", { q: toAsk(next, states.slice(0, ply + 1), 10), ms: 300, depth: 14 }, 300, (l) => judge(l ? 100 - chance(l.score) : 50));
        };
        show();
    }

    board.flip(game.me === "b");
    tools.append(back, fwd);
    paint();
    check();
}
