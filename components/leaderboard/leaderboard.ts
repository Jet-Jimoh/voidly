// The leaderboards panel, opened from the trophy button in the corner card.
// Opened during a game it goes straight to that game's boards; otherwise it
// lists every game with a board: "Fastest finish" for games with an ending,
// and high scores for the rest.

import { $ } from "../../src/dom";
import { apiFetch } from "../../src/api";
import { getCurrentUser, isSignedIn, onAuthChange } from "../../src/auth";
import { currentPath, innerGame } from "../../src/router";
import { PAUSE_REQUEST } from "../../shared/pause";
import { getAllHighScoreEntries } from "../../shared/highscore";
import { FINISH_GAMES, FINISH_GOALS, boardGame, boardTitle, formatValue, gameLabel } from "../../src/leaderboards";
import type { BoardSummary, LeaderboardRow, LeaderboardView } from "../../model/social.model";
import { avatarEl, linkToProfile } from "../../src/profile";

const BEST_KEY = /^chess-rush$|:(best[a-z-]*|wins)(:|$)/;

export function initLeaderboardPanel(): void {
    const toggleBtn = $<HTMLButtonElement>(document, "#boardsToggle");
    const backdrop = document.createElement("div");
    backdrop.className = "menu-backdrop chat-backdrop";
    const panel = document.createElement("div");
    panel.className = "chat-panel lb-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Leaderboards");
    panel.setAttribute("aria-hidden", "true");
    panel.innerHTML = `
        <div class="account-panel-header">
            <button class="lb-back menu-hidden" aria-label="All games">‹</button>
            <h2 class="lb-title">Leaderboards</h2>
            <button class="menu-close" aria-label="Close leaderboards">&times;</button>
        </div>
        <div class="lb-body"></div>
        <p class="lb-foot"></p>`;
    document.body.append(backdrop, panel);
    const body = $<HTMLDivElement>(panel, ".lb-body");
    const title = $<HTMLHeadingElement>(panel, ".lb-title");
    const back = $<HTMLButtonElement>(panel, ".lb-back");
    const foot = $<HTMLParagraphElement>(panel, ".lb-foot");

    let summary: BoardSummary[] = [];
    let summaryAt = 0;
    let shown = ""; // game on screen ("" = the list)
    let search = "";

    const isOpen = (): boolean => panel.classList.contains("open");

    function renderFoot(): void {
        foot.textContent = isSignedIn() ? `Your bests go on the boards as ${getCurrentUser()?.username}.` : "Sign in to put your scores on the boards.";
    }

    async function loadSummary(): Promise<void> {
        if (Date.now() - summaryAt < 60000) return;
        const r = await apiFetch<BoardSummary[]>("/leaderboards");
        if (r?.success && r.data) {
            summary = r.data;
            summaryAt = Date.now();
        }
    }

    /** Every board for each game: ones with players, your own local bests, and finish boards. */
    function boardsByGame(): Map<string, Map<string, number>> {
        const out = new Map<string, Map<string, number>>();
        const add = (board: string, players: number): void => {
            const g = boardGame(board);
            if (!out.has(g)) out.set(g, new Map());
            const m = out.get(g)!;
            m.set(board, Math.max(m.get(board) ?? 0, players));
        };
        for (const g of FINISH_GAMES) add(`done:${g}`, 0);
        for (const key of Object.keys(getAllHighScoreEntries())) if (BEST_KEY.test(key)) add(key, 0);
        for (const s of summary) add(s.board, s.players);
        return out;
    }

    function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text) e.textContent = text;
        return e;
    }

    function renderList(): void {
        shown = "";
        title.textContent = "Leaderboards";
        back.classList.add("menu-hidden");
        body.innerHTML = "";
        const find = el("input", "account-input lb-search");
        find.placeholder = "Find a game…";
        find.value = search;
        find.addEventListener("input", () => {
            search = find.value;
            fill();
        });
        find.addEventListener("keydown", (e) => e.stopPropagation());
        const lists = el("div", "lb-lists");
        body.append(find, lists);
        function fill(): void {
            lists.innerHTML = "";
            const games = boardsByGame();
            const q = search.trim().toLowerCase();
            const match = (g: string): boolean => !q || gameLabel(g).toLowerCase().includes(q);
            const section = (name: string, hint: string, paths: string[], players: (g: string) => number, sub: (g: string) => string): void => {
                const list = paths.filter(match).sort((a, b) => players(b) - players(a) || gameLabel(a).localeCompare(gameLabel(b)));
                if (!list.length) return;
                lists.append(el("h3", "lb-section", name), el("p", "lb-hint", hint));
                for (const g of list) {
                    const row = el("button", "lb-game");
                    row.append(el("span", "lb-game-name", gameLabel(g)), el("span", "lb-game-sub", sub(g)));
                    row.addEventListener("click", () => void openGame(g));
                    lists.append(row);
                }
            };
            const finishPlayers = (g: string): number => games.get(g)?.get(`done:${g}`) ?? 0;
            section("Fastest finish", "Least time played to reach the ending.", FINISH_GAMES, finishPlayers, (g) => `${FINISH_GOALS[g]} · ${finishPlayers(g)} finished`);
            const scorePlayers = (g: string): number => Math.max(0, ...[...(games.get(g) ?? new Map<string, number>())].filter(([b]) => !b.startsWith("done:")).map(([, n]) => n));
            const scoreGames = [...games.keys()].filter((g) => [...games.get(g)!.keys()].some((b) => !b.startsWith("done:")));
            section("High scores", "Best scores, times and streaks.", scoreGames, scorePlayers, (g) => `${scorePlayers(g)} player${scorePlayers(g) === 1 ? "" : "s"}`);
            if (!lists.childElementCount) lists.append(el("p", "lb-empty", "No games match."));
        }
        fill();
        void loadSummary().then(() => { if (isOpen() && !shown) fill(); });
    }

    async function openGame(game: string, prefer?: string): Promise<void> {
        shown = game;
        title.textContent = gameLabel(game);
        back.classList.remove("menu-hidden");
        await loadSummary();
        if (shown !== game) return;
        const boards = [...(boardsByGame().get(game)?.keys() ?? [])].sort((a, b) => Number(b.startsWith("done:")) - Number(a.startsWith("done:")) || a.localeCompare(b));
        body.innerHTML = "";
        if (!boards.length) {
            body.append(el("p", "lb-empty", "No leaderboard for this game yet. Set a high score to start one!"));
            return;
        }
        const tabs = el("div", "lb-tabs");
        const table = el("div", "lb-table");
        body.append(tabs, table);
        const pick = async (board: string): Promise<void> => {
            tabs.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.board === board));
            table.innerHTML = "";
            table.append(el("p", "lb-empty", "Loading…"));
            const r = await apiFetch<LeaderboardView>(`/leaderboard?board=${encodeURIComponent(board)}`);
            if (shown !== game) return;
            table.innerHTML = "";
            if (board.startsWith("done:")) table.append(el("p", "lb-hint", `Goal: ${FINISH_GOALS[game] ?? "reach the ending"}. Ranked by time played.`));
            if (!r) {
                table.append(el("p", "lb-empty", "Can't reach the server right now. It may be waking up: try again in a minute."));
                return;
            }
            const v = r.data;
            if (!v || !v.top.length) {
                table.append(el("p", "lb-empty", board.startsWith("done:") ? "Nobody has finished yet. Be the first!" : "No scores yet. Be the first!"));
                return;
            }
            const me = getCurrentUser()?.username;
            const isMe = (t: LeaderboardRow): boolean => !!me && (t.user ? t.user === me : t.name === me);
            const row = (t: LeaderboardRow, mine: boolean): HTMLElement => {
                const rank = t.rank ?? 0;
                const tr = el("div", `lb-row${mine ? " me" : ""}${rank <= 3 ? " top" + rank : ""}`);
                const who = el("span", "lb-name");
                who.append(avatarEl(t, 22), el("span", "lb-name-text", t.name));
                linkToProfile(who, t.user);
                tr.append(el("span", "lb-rank", rank <= 3 ? ["🥇", "🥈", "🥉"][rank - 1] : String(rank)), who, el("span", "lb-value", formatValue(board, t.value)));
                return tr;
            };
            for (const t of v.top) table.append(row(t, isMe(t)));
            if (v.me && !v.top.some(isMe)) {
                table.append(el("div", "lb-gap", "⋯"), row(v.me, true));
            }
            table.append(el("p", "lb-hint", `${v.players} player${v.players === 1 ? "" : "s"} on this board.`));
        };
        for (const b of boards) {
            const t = el("button", "lb-tab", boardTitle(b));
            t.dataset.board = b;
            t.addEventListener("click", () => void pick(b));
            tabs.append(t);
        }
        tabs.classList.toggle("menu-hidden", boards.length < 2);
        void pick(prefer && boards.includes(prefer) ? prefer : boards[0]);
    }

    function open(): void {
        panel.classList.add("open");
        backdrop.classList.add("visible");
        panel.setAttribute("aria-hidden", "false");
        document.dispatchEvent(new Event(PAUSE_REQUEST));
        renderFoot();
        const here = innerGame() ?? currentPath();
        if (here !== "/" && boardsByGame().has(here)) void openGame(here);
        else renderList();
    }

    function close(): void {
        panel.classList.remove("open");
        backdrop.classList.remove("visible");
        panel.setAttribute("aria-hidden", "true");
    }

    toggleBtn.addEventListener("click", () => (isOpen() ? close() : open()));
    $<HTMLButtonElement>(panel, ".menu-close").addEventListener("click", close);
    backdrop.addEventListener("click", close);
    back.addEventListener("click", renderList);
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && isOpen()) close();
    });
    onAuthChange(renderFoot);
}
