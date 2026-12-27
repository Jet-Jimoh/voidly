// The two collections' front rooms. Each shows your overall rank and every
// game inside with its own rank; picking one goes to that game's page.

import { gamesIn } from "../../src/games-list";
import { openInside } from "../../src/router";
import { BOTS, botAt, suggestedLevel } from "../../shared/bots";
import { dailyState, getRecord, overallRating, rankOf, setDailyPool, shield, type CollectionId } from "../../shared/ranks";

// Block Fit and 2048 are played for score, not solved, so they are never set as dailies.
const NOT_DAILY = new Set(["2048", "block-fit"]);
setDailyPool(gamesIn("/puzzlemania").map((g) => g.path.slice(1)).filter((g) => !NOT_DAILY.has(g)));

function build(id: CollectionId, title: string, blurb: string, extra: () => string): (shadow: ShadowRoot) => void {
    return (shadow) => {
        const games = gamesIn(`/${id}`), overall = overallRating(id), rank = rankOf(overall);
        const records = games.map((g) => getRecord(id, g.path.slice(1)));
        const wins = records.reduce((a, r) => a + r.w, 0), played = records.reduce((a, r) => a + r.n, 0);
        const daily = id === "puzzlemania" ? dailyState() : null;
        const shell = document.createElement("div");
        shell.className = `page-shell lobby ${id}`;
        shell.dataset.noFit = "";
        shell.innerHTML = `
            <h1>${title}</h1>
            <p>${blurb}</p>
            <section class="lb-top">
                <div class="lb-rank" style="--tier:${rank.tier.color}">
                    ${shield(overall, 58)}
                    <div class="lb-rank-text">
                        <b>${rank.label}</b>
                        <span>${overall} · average of your best three</span>
                        <div class="lb-bar" role="img" aria-label="${rank.next ? `${rank.toNext} points to ${rank.next}` : "Top rank"}"><i style="width:${Math.round(rank.progress * 100)}%"></i></div>
                        <small>${rank.next ? `${rank.toNext} to ${rank.next}` : "Top rank reached"} · ${wins} won of ${played} played</small>
                    </div>
                </div>
                <div class="lb-side">${extra()}</div>
            </section>
            <div class="lb-games" style="--n:${games.length}">${games.map((g, i) => {
                const r = records[i], key = g.path.slice(1);
                const foes = id === "game-night" && key !== "solitaire";
                const beaten = BOTS.filter((b) => r.beat & (1 << (b.level - 1))).length;
                const note = !r.n ? "New" : foes ? `${beaten}/${BOTS.length} beaten` : `${r.w} solved${r.s > 1 ? ` · ${r.s} in a row` : ""}`;
                const today = daily?.set.includes(key) ? `<em class="${daily.done.includes(key) ? "done" : ""}">${daily.done.includes(key) ? "✓ Today" : "Today"}</em>` : "";
                return `<button type="button" class="lb-game" data-path="${g.path}">
                    <img src="${import.meta.env.BASE_URL}thumbs${g.path}.svg" alt="" draggable="false">${today}
                    <span class="lb-name">${g.label}</span>
                    <span class="lb-info">${shield(r.r, 15)}<b>${r.n ? r.r : "–"}</b><small>${note}</small></span>
                </button>`;
            }).join("")}</div>`;
        shell.querySelectorAll<HTMLElement>("[data-path]").forEach((el) => el.addEventListener("click", () => openInside(`/${id}`, el.dataset.path!)));
        shadow.appendChild(shell);
    };
}

export const mountGameNight = build("game-night", "Game Night", "Ten rivals, six games. Beat stronger ones to climb.", () => {
    // Suggest the game you're lowest in (or haven't tried), against someone about your size.
    const pick = gamesIn("/game-night").filter((g) => g.path !== "/solitaire")
        .map((g) => ({ g, r: getRecord("game-night", g.path.slice(1)) }))
        .sort((a, b) => a.r.n - b.r.n || a.r.r - b.r.r)[0].g;
    const bot = botAt(suggestedLevel(pick.path.slice(1)));
    return `<span>Good next match</span><b>${bot.icon} ${bot.name} at ${pick.label}</b><button type="button" class="btn-secondary" data-path="${pick.path}">Play ${pick.label}</button>`;
});

export const mountPuzzlemania = build("puzzlemania", "Puzzlemania", "Harder and faster solves are worth more.", () => {
    const d = dailyState();
    return `<span>Today's three</span><b>${d.done.length}/3 solved</b><small>${d.streak ? `🔥 ${d.streak} day${d.streak > 1 ? "s" : ""} in a row` : "Solve all three to start a streak"}</small>`;
});
