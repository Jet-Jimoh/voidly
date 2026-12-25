// Puzzles: rated ones near your level, one a day, by theme, and a timed rush.

import { getHighScore, updateHighScore } from "../../shared/highscore";
import { getRecord, reportMatch } from "../../shared/ranks";
import { playFail, playPop, playSuccess } from "../../shared/sound";
import { button, dailyStreak, frame, heading, learn, learned, runLine, today, type Ctx } from "./app";
import { PUZZLES, type Puzzle } from "./puzzles-data";
import { fromFen, legalMoves } from "./rules";

const THEMES: { id: string; name: string; about: string; has: (p: Puzzle) => boolean }[] = [
    { id: "m1", name: "Mate in 1", about: "Find the move that ends it.", has: (p) => p.t === "m1" },
    { id: "m2", name: "Mate in 2", about: "Force it in two moves.", has: (p) => p.t === "m2" },
    { id: "m3", name: "Mate in 3+", about: "Look further ahead.", has: (p) => /^m[3-9]$/.test(p.t) },
    { id: "fork", name: "Forks", about: "Two targets, one move.", has: (p) => p.t === "fork" },
    { id: "hang", name: "Free pieces", about: "Something isn't guarded.", has: (p) => p.t === "hang" },
    { id: "win", name: "Combinations", about: "A few forced moves that win something.", has: (p) => p.t === "win" || p.t === "promo" },
];

const goal = (p: Puzzle): string => (p.t[0] === "m" ? `mate in ${p.t.slice(1)}` : p.t === "promo" ? "get a pawn through" : "win material");
const dailyIndex = (): number => {
    const pool = PUZZLES.flatMap((p, i) => (p.r > 900 && p.r < 1700 ? [i] : []));
    let h = 2166136261;
    for (const ch of today()) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    return pool[h % pool.length];
};
const rand = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

/** An unsolved puzzle close to your rating, from this theme if there is one. */
function choose(theme?: string): number {
    const solved = new Set(learned().solved), { r } = getRecord("chess", "chess-puzzles"), has = THEMES.find((t) => t.id === theme)?.has;
    const pool = PUZZLES.flatMap((p, i) => (!has || has(p) ? [i] : []));
    const fresh = pool.filter((i) => !solved.has(i));
    const near = (fresh.length ? fresh : pool).sort((a, b) => Math.abs(PUZZLES[a].r - r) - Math.abs(PUZZLES[b].r - r));
    return rand(near.slice(0, 8));
}

export function puzzlesScreen(ctx: Ctx): void {
    heading(ctx, "Puzzles", "home", "chess-puzzles");
    const l = learned(), rec = getRecord("chess", "chess-puzzles"), solved = new Set(l.solved), streak = dailyStreak(l), done = l.daily.date === today();
    const box = document.createElement("div");
    box.className = "ch-tiles";
    const tile = (icon: string, title: string, about: string, go: () => void, cls = ""): void => { box.appendChild(button(`<i>${icon}</i><b>${title}</b><small>${about}</small>`, go, `ch-tile ${cls}`)); };
    tile("♟︎", "Rated puzzles", `Picked for your level. ${rec.n ? `${rec.w} of ${rec.n} right first time` : "Get it right first time to climb"}`, () => ctx.go("puzzle", { kind: "rated" }), "wide");
    tile("☀︎", "Today's puzzle", done ? `Solved. ${streak} day${streak === 1 ? "" : "s"} in a row` : streak ? `${streak} day${streak === 1 ? "" : "s"} in a row so far` : "A new one every day", () => ctx.go("puzzle", { kind: "daily", id: dailyIndex() }));
    tile("⏱︎", "Puzzle rush", `3 minutes, 3 misses. Best: ${getHighScore("chess-rush") ?? 0}`, () => ctx.go("rush"));
    for (const t of THEMES) {
        const all = PUZZLES.flatMap((p, i) => (t.has(p) ? [i] : []));
        if (all.length) tile("", t.name, `${t.about} ${all.filter((i) => solved.has(i)).length}/${all.length}`, () => ctx.go("puzzle", { kind: "theme", theme: t.id }), "small");
    }
    ctx.root.appendChild(box);
}

export interface PuzzleArg { kind: "rated" | "daily" | "theme"; theme?: string; id?: number }

export function puzzleScreen(ctx: Ctx, arg: PuzzleArg): void {
    // A reload must bring back the same puzzle, so settle on one first.
    const id = arg?.id ?? choose(arg?.theme), p = PUZZLES[id];
    if (!arg || !p) return ctx.go("puzzles");
    if (arg.id === undefined) return ctx.go("puzzle", { ...arg, id });
    const rated = arg.kind === "rated";
    heading(ctx, rated ? "Rated puzzle" : arg.kind === "daily" ? "Today's puzzle" : THEMES.find((t) => t.id === arg.theme)?.name ?? "Puzzle", "puzzles", rated ? "chess-puzzles" : undefined);
    const { board, panel } = frame(ctx);
    const start = fromFen(p.f), white = start.turn === "w";
    panel.innerHTML = `<div class="ch-say" role="status"><b>${white ? "White" : "Black"} to move: ${goal(p)}</b><small>Puzzle rating ${p.r}${rated ? "" : " · not rated here"}</small></div><p class="ch-note"></p><div class="ch-tools"></div>`;
    const say = panel.querySelector<HTMLElement>(".ch-say b")!, note = panel.querySelector<HTMLElement>(".ch-note")!, tools = panel.querySelector<HTMLElement>(".ch-tools")!;
    board.flip(!white);
    let clean = true, over = false;
    const tell = (t: string, tone = ""): void => { note.textContent = t; note.className = `ch-note ${tone}`; };
    const miss = (): void => {
        if (clean && rated) reportMatch("chess-puzzles", 1, p.r, 0);
        clean = false;
    };
    const run = runLine(ctx, board, {
        state: start, line: p.m.split(" "), anyMate: p.t[0] === "m",
        onStep: (i) => { if (i) tell("Right! Keep going.", "good"); },
        onWrong: () => { miss(); tell("Not that. Try again.", "bad"); },
        onDone: (byYou) => {
            over = true;
            if (byYou && clean && rated) reportMatch("chess-puzzles", 1, p.r, 1);
            if (byYou) {
                learn((l) => {
                    if (!l.solved.includes(id)) l.solved.push(id);
                    if (arg.kind === "daily" && l.daily.date !== today()) l.daily = { date: today(), streak: dailyStreak(l) + 1 };
                });
                playSuccess();
            }
            say.textContent = !byYou ? "That's the answer" : clean ? "Solved first time!" : "Solved";
            tell(arg.kind === "daily" && byYou ? `${learned().daily.streak} day${learned().daily.streak === 1 ? "" : "s"} in a row. Come back tomorrow.` : "", "good");
            tools.replaceChildren(
                ...(arg.kind === "daily" ? [button("More puzzles", () => ctx.go("puzzles"), "ch-go")] : [button("Next puzzle", () => ctx.go("puzzle", { ...arg, id: undefined }), "ch-go")]),
                button("Try it again", () => ctx.go("puzzle", { ...arg, kind: rated ? "theme" : arg.kind })),
            );
        },
    });
    tools.append(
        button("Hint", () => {
            if (over) return;
            miss();
            board.show({ state: run.state, moves: legalMoves(run.state), marks: [run.hint()] });
            tell(rated ? "Move the marked piece. A hint counts as a miss." : "Move the marked piece.");
        }),
        button("Show the answer", () => { if (over) return; miss(); tell("Watch."); run.solve(); }),
    );
}

const RUSH_MS = 3 * 60_000;

export function rushScreen(ctx: Ctx): void {
    heading(ctx, "Puzzle rush", "puzzles");
    const { board, panel } = frame(ctx);
    panel.innerHTML = `<div class="ch-rush"><b>0</b><time></time><span></span></div><div class="ch-say" role="status"><b></b><small></small></div><div class="ch-tools"></div>`;
    const score = panel.querySelector<HTMLElement>(".ch-rush b")!, time = panel.querySelector("time")!, misses = panel.querySelector<HTMLElement>(".ch-rush span")!, say = panel.querySelector<HTMLElement>(".ch-say b")!, small = panel.querySelector<HTMLElement>(".ch-say small")!, tools = panel.querySelector<HTMLElement>(".ch-tools")!;
    let right = 0, wrong = 0, left = RUSH_MS, going = false, last = 0;
    const used = new Set<number>(), order = PUZZLES.map((p, i) => ({ i, r: p.r })).sort((a, b) => a.r - b.r);
    const count = (): void => {
        const s = Math.ceil(left / 1000);
        time.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
        time.className = left < 20_000 ? "low" : "";
        score.textContent = String(right);
        misses.textContent = "✕".repeat(wrong) + "·".repeat(3 - wrong);
    };
    function end(): void {
        going = false;
        board.onMove = () => {};
        const { best, isNewRecord } = updateHighScore("chess-rush", right);
        say.textContent = `${right} solved`;
        small.textContent = isNewRecord && right ? "A new best!" : `${wrong >= 3 ? "Three misses" : "Time's up"}. Your best is ${best}`;
        tools.replaceChildren(button("Go again", () => ctx.go("rush"), "ch-go"));
        if (!isNewRecord) playFail();
    }
    function next(): void {
        if (!going) return;
        // They get harder as you go: a window sliding up through the puzzles.
        const from = Math.min(order.length - 12, right * Math.max(3, Math.floor(order.length / 40)));
        const pick = order.slice(from).filter((o) => !used.has(o.i)).slice(0, 12);
        const { i } = rand(pick.length ? pick : order), p = PUZZLES[i], s = fromFen(p.f);
        used.add(i);
        board.flip(s.turn === "b");
        say.textContent = `${s.turn === "w" ? "White" : "Black"}: ${goal(p)}`;
        small.textContent = `Rated ${p.r}`;
        runLine(ctx, board, {
            state: s, line: p.m.split(" "), anyMate: p.t[0] === "m", oneTry: true,
            onWrong: () => { if (!going) return; wrong++; count(); if (wrong >= 3) end(); else ctx.later(next, 700); },
            onDone: () => { if (!going) return; right++; count(); playPop(); ctx.later(next, 350); },
        });
    }
    ctx.every(() => {
        if (!going) return;
        const t = performance.now();
        left = Math.max(0, left - (t - last));
        last = t;
        count();
        if (left <= 0) end();
    }, 200);
    say.textContent = "How many in 3 minutes?";
    small.textContent = `They start easy and get harder. Three misses and it's over. Best: ${getHighScore("chess-rush") ?? 0}`;
    board.show({ state: fromFen("8/8/8/8/8/8/8/8 w - -") });
    count();
    tools.append(button("Start", () => { going = true; last = performance.now(); tools.replaceChildren(); next(); }, "ch-go"));
}
