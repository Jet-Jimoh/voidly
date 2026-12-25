// Learning: the interactive lessons, and the openings trainer.

import { playFail, playPop, playSuccess } from "../../shared/sound";
import { button, frame, heading, learn, learned, runLine, type Ctx } from "./app";
import { ALL_LESSONS, LESSONS, type Step } from "./lessons";
import { OPENINGS, readLine } from "./openings";
import { GLYPH, applyMove, fromFen, initialState, legalMoves, matchReply, outcome, squareName, toAsk, uci, type GameState, type Move, type PieceType } from "./rules";

const words = (s?: string): string[] => (s ? s.split(" ").filter(Boolean) : []);

export function learnScreen(ctx: Ctx): void {
    heading(ctx, "Lessons", "home");
    const done = learned().lessons, next = ALL_LESSONS.find((l) => !done[l.id])?.id;
    const box = document.createElement("div");
    box.className = "ch-lessons";
    for (const g of LESSONS) {
        const s = document.createElement("section");
        s.innerHTML = `<h3>${g.title}</h3><div></div>`;
        for (const l of g.lessons) {
            const b = button(`<i>${done[l.id] ? "✓" : GLYPH[l.icon as PieceType]}</i>${l.title}`, () => ctx.go("lesson", l.id), `ch-lesson${done[l.id] ? " done" : ""}${l.id === next ? " next" : ""}`);
            s.querySelector("div")!.appendChild(b);
        }
        box.appendChild(s);
    }
    ctx.root.appendChild(box);
}

export function lessonScreen(ctx: Ctx, id: string): void {
    const n = ALL_LESSONS.findIndex((l) => l.id === id), lesson = ALL_LESSONS[n];
    if (!lesson) return ctx.go("learn");
    heading(ctx, lesson.title, "learn");
    const { board, panel } = frame(ctx);
    panel.innerHTML = `<div class="ch-dots">${lesson.steps.map(() => "<i></i>").join("")}</div><p class="ch-text"></p><p class="ch-note" role="status"></p><div class="ch-tools"></div>`;
    const dots = panel.querySelectorAll(".ch-dots i"), text = panel.querySelector<HTMLElement>(".ch-text")!, note = panel.querySelector<HTMLElement>(".ch-note")!, tools = panel.querySelector<HTMLElement>(".ch-tools")!;
    let at = 0, run = 0;

    const tell = (t: string, tone = ""): void => { note.textContent = t; note.className = `ch-note ${tone}`; };
    const next = (): void => { at++; open(); };
    function passed(t: string): void {
        dots[at].className = "done";
        tell(t, "good");
        const last = at === lesson.steps.length - 1;
        if (last) {
            learn((l) => { l.lessons[lesson.id] = 1; });
            playSuccess();
            const more = ALL_LESSONS[n + 1];
            tools.replaceChildren(more ? button(`Next: ${more.title}`, () => ctx.go("lesson", more.id), "ch-go") : button("All lessons done", () => ctx.go("learn"), "ch-go"));
        } else tools.replaceChildren(button("Continue", next, "ch-go"));
    }

    function open(): void {
        const step = lesson.steps[at], mine = ++run;
        const live = (): boolean => mine === run;
        ctx.line.cancel();
        dots.forEach((d, i) => { d.className = i < at ? "done" : i === at ? "now" : ""; });
        text.textContent = step.say;
        tell("");
        const start = fromFen(step.fen);
        board.flip(step.kind === "line" && start.turn === "b");
        const again = button("Start again", open);
        tools.replaceChildren();
        if (step.kind === "read") {
            board.show({ state: start, arrows: words(step.arrows).map((a) => ({ from: a.slice(0, 2), to: a.slice(2) })), marks: words(step.marks) });
            if (at === lesson.steps.length - 1) passed("");
            else tools.replaceChildren(button("Continue", next, "ch-go"));
        } else if (step.kind === "stars") collect(step, start, again);
        else if (step.kind === "line") {
            const line = words(step.line);
            const follow = runLine(ctx, board, {
                state: start, line, alts: words(step.alts), anyMate: line.length === 1,
                onStep: (i) => { if (i) { text.textContent = step.says?.[i / 2 - 1] ?? step.say; tell(""); } },
                onWrong: () => tell(step.wrong ?? "Not that one. Try again.", "bad"),
                onDone: (byYou) => { if (live()) passed(byYou ? step.done : `${step.done} Try it yourself next time.`); },
            });
            tools.replaceChildren(button("Show me", () => { board.show({ state: follow.state, moves: legalMoves(follow.state), marks: [follow.hint()] }); tell("Start with the marked piece."); }));
        } else against(step, start, again, live);
    }

    function collect(step: Extract<Step, { kind: "stars" }>, start: GameState, again: HTMLElement): void {
        let state = start, who = step.who, count = 0;
        let rest = words(step.stars);
        const show = (last?: Move): void => board.show({ state, stars: rest, last, moves: rest.length ? legalMoves(state).filter((m) => squareName(...m.from) === who) : [] });
        const best = `Best is ${step.par}.`;
        board.onMove = (m) => {
            state = { ...applyMove(state, m), turn: "w", enPassant: null };
            who = squareName(...m.to);
            rest = rest.filter((s) => s !== who);
            count++;
            playPop();
            show(m);
            tell(`${count} move${count === 1 ? "" : "s"}. ${best}`);
            if (rest.length) return;
            passed(count <= step.par ? `${count} moves: as few as possible.` : `Done in ${count} moves. ${best}`);
            if (count > step.par) tools.prepend(again);
        };
        show();
        tools.replaceChildren(again);
    }

    function against(step: Extract<Step, { kind: "play" }>, start: GameState, again: HTMLElement, live: () => boolean): void {
        const states = [start];
        let count = 0;
        const now = (): GameState => states[states.length - 1];
        const failed = (t: string): void => { board.show({ state: now() }); tell(t, "bad"); playFail(); };
        const settled = (byYou: boolean): boolean => {
            const end = outcome(now());
            if (end?.winner === "w") { board.show({ state: now() }); passed(`Checkmate in ${count} moves. ${step.done}`); return true; }
            if (end) { failed(`A draw by ${end.reason}. Start again.`); return true; }
            const queen = now().board.flat().some((p) => p?.type === "q" && p.color === "w");
            if (step.goal === "queen" && queen && !byYou) { board.show({ state: now() }); passed(step.done); return true; }
            return false;
        };
        board.onMove = (m) => {
            states.push(applyMove(now(), m));
            count++;
            playPop();
            board.show({ state: now(), last: m });
            tell(`Move ${count}`);
            if (settled(true)) return;
            ctx.line.ask("look", { q: toAsk(now(), states.slice(0, -1), 10), ms: 250, depth: 12 }, 350, (a) => {
                if (!live()) return;
                const legal = legalMoves(now()), reply = matchReply(legal, a) ?? legal[0];
                states.push(applyMove(now(), reply));
                playPop();
                board.show({ state: now(), last: reply, moves: legalMoves(now()) }, reply);
                settled(false);
            });
        };
        board.show({ state: start, moves: legalMoves(start) });
        tools.replaceChildren(again);
    }
    open();
}

// --- Openings ----------------------------------------------------------------

export function openingsScreen(ctx: Ctx): void {
    heading(ctx, "Openings", "home");
    const got = learned().openings, box = document.createElement("div");
    box.className = "ch-openings";
    for (const side of ["w", "b"]) {
        const s = document.createElement("section");
        s.innerHTML = `<h3>As ${side === "w" ? "White" : "Black"}</h3><div></div>`;
        for (const o of OPENINGS.filter((x) => x.side === side)) {
            const card = document.createElement("div");
            card.className = "ch-opening";
            card.innerHTML = `<b>${o.name}</b><small>${o.about}</small><div></div>`;
            for (const l of o.lines) {
                const k = got[l.id] ?? 0;
                card.querySelector("div")!.appendChild(button(`${l.name} <i>${"★".repeat(k)}${"☆".repeat(3 - k)}</i>`, () => ctx.go("opening", l.id), k ? "got" : ""));
            }
            s.querySelector("div")!.appendChild(card);
        }
        box.appendChild(s);
    }
    ctx.root.appendChild(box);
}

/** Which way the next opening screen should start, when you've just chosen. */
let practising: boolean | null = null;

export function openingScreen(ctx: Ctx, id: string): void {
    const opening = OPENINGS.find((o) => o.lines.some((l) => l.id === id)), line = opening?.lines.find((l) => l.id === id);
    if (!opening || !line) return ctx.go("openings");
    heading(ctx, opening.name, "openings");
    const { board, panel } = frame(ctx);
    panel.innerHTML = `<div class="ch-say"><b></b><small></small></div><p class="ch-text"></p><p class="ch-note" role="status"></p><div class="ch-tools"></div>`;
    const head = panel.querySelector<HTMLElement>(".ch-say b")!, small = panel.querySelector<HTMLElement>(".ch-say small")!, text = panel.querySelector<HTMLElement>(".ch-text")!, note = panel.querySelector<HTMLElement>(".ch-note")!, tools = panel.querySelector<HTMLElement>(".ch-tools")!;
    const book = readLine(line), black = opening.side === "b";
    board.flip(black);

    function start(practice: boolean): void {
        let slips = 0;
        const shift = black ? 1 : 0;
        head.textContent = practice ? "From memory" : "Follow the arrow";
        small.textContent = line!.name;
        note.textContent = "";
        // As Black, White's first move comes before yours.
        let state = initialState(), last: Move | null = null;
        if (black) { last = book[0].move; state = applyMove(state, last); }
        // Lines that end on the other side's move still play it.
        const follow = runLine(ctx, board, {
            state, last, line: book.slice(shift).map((b) => uci(b.move)),
            extra: (i) => (practice ? {} : { arrows: [{ from: uci(book[i + shift].move).slice(0, 2), to: uci(book[i + shift].move).slice(2, 4) }] }),
            onStep: (i) => {
                const b = book[i + shift], before = book[i + shift - 2];
                text.textContent = practice ? `${before?.note ? `${before.san}: ${before.note} ` : ""}What's your move?` : `${b.san}: ${b.note ?? ""}`;
            },
            onWrong: (m) => {
                slips++;
                note.textContent = practice ? `Not in this line. Slips: ${slips}` : "Follow the arrow for now.";
                note.className = "ch-note bad";
                if (practice && slips % 2 === 0) board.show({ state: follow.state, moves: legalMoves(follow.state), marks: [follow.hint()], last: m });
            },
            onDone: () => {
                const perfect = practice && !slips;
                if (perfect) learn((l) => { l.openings[line!.id] = Math.min(3, (l.openings[line!.id] ?? 0) + 1); });
                const k = learned().openings[line!.id] ?? 0;
                const mine = book.filter((_, i) => (i % 2 === 1) === black && !!book[i].note);
                text.textContent = mine[mine.length - 1].note ?? "";
                head.textContent = practice ? (perfect ? "Perfect!" : `Done, with ${slips} slip${slips === 1 ? "" : "s"}`) : "That's the line";
                note.textContent = practice ? `${"★".repeat(k)}${"☆".repeat(3 - k)}${k < 3 ? " Play it without a slip to earn a star." : " You know this one."}` : "Now try it without the arrows.";
                note.className = "ch-note good";
                playSuccess();
                const lines = OPENINGS.flatMap((o) => o.lines), more = lines[lines.findIndex((l) => l.id === line!.id) + 1];
                tools.replaceChildren(button(practice ? "Practise again" : "Practise", () => start(true), "ch-go"), button("Watch again", () => start(false)), ...(more ? [button("Next line", () => ctx.go("opening", more.id))] : []));
            },
        });
        tools.replaceChildren(button(practice ? "Show the arrows" : "Skip to practice", () => restart(!practice)));
    }
    // Restarting mid-line has to drop the replies still on their way, so reopen the screen.
    const restart = (practice: boolean): void => { practising = practice; ctx.go("opening", line.id); };
    const first = practising ?? (learned().openings[line.id] ?? 0) > 0;
    practising = null;
    start(first);
}
