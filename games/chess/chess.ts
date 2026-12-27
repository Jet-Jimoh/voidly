// Chess: its own front page, and the way to everything else in here.

import { loadGame, saveGame } from "../../shared/saved-game";
import { getRecord, rankOf, shield } from "../../shared/ranks";
import { botAt } from "../../shared/bots";
import { openBotLine } from "../ask-bot";
import { takeOnlineRoom } from "../../shared/online";
import { button, dailyStreak, learned, playedGames, today, type Ctx, type ScreenBuilder } from "./app";
import { ALL_LESSONS } from "./lessons";
import { onlineScreen } from "./online";
import { OPENINGS } from "./openings";
import { gameScreen, savedMatch, setupScreen } from "./play";
import { puzzleScreen, puzzlesScreen, rushScreen } from "./puzzles";
import { gamesScreen, reviewScreen } from "./review";
import { learnScreen, lessonScreen, openingScreen, openingsScreen } from "./study";

function homeScreen(ctx: Ctx): void {
    const rec = getRecord("chess", "chess"), pz = getRecord("chess", "chess-puzzles"), rank = rankOf(rec.r), l = learned(), saved = savedMatch();
    const lines = OPENINGS.flatMap((o) => o.lines), known = lines.filter((x) => l.openings[x.id]).length, lessons = Object.keys(l.lessons).length, streak = dailyStreak(l);
    const box = document.createElement("div");
    box.className = "ch-home";
    box.innerHTML = `
        <h1>Chess</h1>
        <div class="ch-standing" style="--tier:${rank.tier.color}">${shield(rec.r, 46)}<div><b>${rank.label}</b><span>${rec.r} rating · ${rec.w} won, ${rec.l} lost</span><div class="ch-bar"><i style="width:${Math.round(rank.progress * 100)}%"></i></div></div></div>
        <div class="ch-tiles"></div>`;
    const tiles = box.querySelector(".ch-tiles")!;
    const tile = (icon: string, title: string, about: string, go: () => void, cls = ""): void => { tiles.appendChild(button(`<i>${icon}</i><b>${title}</b><small>${about}</small>`, go, `ch-tile ${cls}`)); };
    if (saved) tile("▶︎", "Continue", `Your game against ${saved.level ? botAt(saved.level).name : "a friend"}`, () => ctx.go("game"), "go");
    tile("♚︎", "Play", "Ten bots, or a friend here", () => ctx.go("setup"), saved ? "" : "go");
    tile("♞︎", "Puzzles", l.daily.date === today() ? `Rating ${pz.r}${streak > 1 ? ` · ${streak} days in a row` : ""}` : `Rating ${pz.r} · today's is waiting`, () => ctx.go("puzzles"));
    tile("♟︎", "Lessons", lessons ? `${lessons} of ${ALL_LESSONS.length} done` : "From the first move to winning endings", () => ctx.go("learn"));
    tile("♝︎", "Openings", known ? `${known} of ${lines.length} lines learned` : `${OPENINGS.length} openings, move by move`, () => ctx.go("openings"));
    tile("♜︎", "My games", playedGames().length ? "Look back and fix your mistakes" : "Reviews and records", () => ctx.go("games"));
    ctx.root.appendChild(box);
}

const SCREENS: Record<string, ScreenBuilder> = {
    home: homeScreen, setup: setupScreen, game: gameScreen, learn: learnScreen, lesson: lessonScreen, openings: openingsScreen, opening: openingScreen,
    puzzles: puzzlesScreen, puzzle: puzzleScreen, rush: rushScreen, games: gamesScreen, review: reviewScreen,
    online: onlineScreen,
};

// Where you were, so a reload brings you back to it.
const PLACE = "chess-place";

export function mount(shadow: ShadowRoot): () => void {
    const shell = document.createElement("div");
    shell.className = "page-shell ch-app";
    shell.dataset.noFit = "";
    const root = document.createElement("div");
    root.className = "ch-screen";
    shell.appendChild(root);
    shadow.appendChild(shell);

    const line = openBotLine();
    let cleanups: (() => void)[] = [];
    const leave = (): void => {
        line.cancel();
        cleanups.forEach((fn) => fn());
        cleanups = [];
    };
    const ctx: Ctx = {
        root, line,
        go(screen, arg) {
            leave();
            const name = SCREENS[screen] ? screen : "home";
            root.replaceChildren();
            shell.dataset.screen = name;
            // An online game is remembered by its room, and only while it lasts.
            saveGame(PLACE, name === "online" ? { screen: "home" } : { screen: name, arg });
            SCREENS[name](ctx, arg as never);
        },
        later(fn, ms) { const t = window.setTimeout(fn, ms); cleanups.push(() => window.clearTimeout(t)); },
        every(fn, ms) { const t = window.setInterval(fn, ms); cleanups.push(() => window.clearInterval(t)); },
        onLeave(fn) { cleanups.push(fn); },
    };
    const room = takeOnlineRoom("chess");
    const place = loadGame<{ screen: string; arg: unknown }>(PLACE);
    if (room) ctx.go("online", room);
    else ctx.go(place?.screen ?? (savedMatch() ? "game" : "home"), place?.arg);

    return () => {
        leave();
        line.close();
    };
}
