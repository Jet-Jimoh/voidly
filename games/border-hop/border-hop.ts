import { $ } from "../../src/dom";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { wireDifficultyButtons, type Difficulty } from "../../shared/difficulty";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { LANDS, findLand, norm, suggestLands, type Land } from "../globe-glow/globe-data";
import { BORDERS, TOO_SMALL, hopsFrom, isOddBorder, shortestWay } from "./borders";
import { GlobeView, type Label, type LandStyle } from "./globe-view";

// Border Hop: travel overland from one country to another by naming a
// neighbour of wherever you are, one hop at a time. Wrong neighbours cost a
// heart; journeys get longer until the hearts run out.

const SAVE_ID = "border-hop";
const MAX_HINTS = 3;
const START = "#22c55e", GOAL = "#fbbf24", HERE = "#22d3ee", BEEN = "#3b82f6", NEAR = "#8b7bd8", WRONG = "#dc2626";

interface Level { hearts: number; tier: number; hops: [number, number]; grow: number; points: number }
const LEVELS: Record<Difficulty, Level> = {
    easy: { hearts: 5, tier: 1, hops: [2, 2], grow: 5, points: 100 },
    medium: { hearts: 4, tier: 2, hops: [3, 4], grow: 8, points: 150 },
    hard: { hearts: 3, tier: 3, hops: [4, 6], grow: 12, points: 200 },
};

const TEMPLATE = `
<div class="page-shell">
    <h1>Border Hop</h1>
    <p id="hint">Get to the gold country over land · name a country that touches the one you're in, then hop again · a wrong neighbour costs a heart</p>
    <div class="gg-board" id="board">
        <div class="gg-top">
            <span id="scoreText">Score 0</span>
            <span id="heartsText" class="bh-hearts"></span>
            <span id="bestText" class="high-score">Best --</span>
        </div>
        <div class="bh-trip">
            <span class="bh-end bh-from" id="fromText"></span>
            <span class="bh-count" id="hopsText"></span>
            <span class="bh-end bh-to" id="toText"></span>
        </div>
        <div class="gg-globe-wrap">
            <canvas id="globe" width="600" height="600" aria-label="Globe. Drag to spin, pinch or scroll to zoom."></canvas>
            <div class="gg-tip" id="tip" role="status"></div>
        </div>
        <p class="bh-now" id="nowText"></p>
        <div class="gg-guess-row">
            <div class="gg-input-wrap">
                <input id="guessInput" type="text" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="A country next door…" aria-label="Country to hop to">
                <div class="gg-suggest" id="suggest"></div>
            </div>
            <button id="guessBtn">Hop</button>
        </div>
        <div class="gg-actions">
            <button id="hintBtn" class="gg-small"></button>
            <button id="giveUpBtn" class="gg-small btn-danger">Give up</button>
        </div>
        <ul class="gg-guesses" id="log"></ul>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupTitle" class="gg-popup-title">Border Hop</p>
                <p id="popupMessage"></p>
                <p id="popupBest" class="high-score"></p>
                <div class="controls-row">
                    <button id="diffEasyBtn" class="mode-btn">Easy</button>
                    <button id="diffMediumBtn" class="mode-btn">Medium</button>
                    <button id="diffHardBtn" class="mode-btn">Hard</button>
                </div>
                <p id="diffText" class="bh-diff"></p>
                <button id="startBtn" class="btn-danger">Start</button>
            </div>
        </div>
    </div>
</div>
`;

const DIFF_TEXT: Record<Difficulty, string> = {
    easy: "Well-known countries, 5 hearts. The neighbours light up, and tapping one shows its first letter.",
    medium: "Longer journeys, 4 hearts. The neighbours light up.",
    hard: "Anywhere on Earth, 3 hearts, and nothing lights up.",
};

interface State {
    difficulty: Difficulty;
    score: number;
    hearts: number;
    hints: number;
    trip: number; // journeys finished in this run
    route: string[]; // from the start country to where you are
    goal: string;
    par: number;
    wrong: string[]; // tried and wrong from the country you're in
    slips: number; // wrong tries on this journey
    helped: boolean; // used a hint on this journey
    hintName: string; // the hinted next country, until you move
    record: boolean; // this run has beaten the old best
    earned: number; // points for this journey once you've arrived (0 = still travelling)
}

const byName = new Map(LANDS.map((l) => [l.name, l]));
const land = (name: string): Land => byName.get(name)!;
const neighbours = (name: string): readonly string[] => BORDERS.get(name) ?? [];
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const el = <T extends HTMLElement = HTMLElement>(id: string): T => $<T>(shadow, `#${id}`);
    const input = el<HTMLInputElement>("guessInput");
    const suggestEl = el("suggest"), tip = el("tip"), log = el("log"), popup = el("popup"), nowText = el("nowText");
    const guessBtn = el<HTMLButtonElement>("guessBtn"), hintBtn = el<HTMLButtonElement>("hintBtn"), giveUpBtn = el<HTMLButtonElement>("giveUpBtn");

    let difficulty: Difficulty = "medium";
    let s: State | null = null; // null: no run going (the menu is showing)
    let tapped: Label | null = null;
    let pick = -1;
    let flashTimer = 0, focusTimer = 0;

    const here = (): string => s!.route[s!.route.length - 1];
    const travelling = (): boolean => !!s && !s.earned;

    // --- Globe ---------------------------------------------------------------

    const globe = new GlobeView(el<HTMLCanvasElement>("globe"), {
        style(l): LandStyle | null {
            if (!s) return null;
            if (l.name === here()) return { fill: HERE, bold: true };
            if (l.name === s.goal) return { fill: GOAL, bold: true };
            if (l.name === s.route[0]) return { fill: START, bold: true };
            if (s.wrong.includes(l.name)) return { fill: WRONG };
            const near = s.difficulty !== "hard" && !s.earned && neighbours(here()).includes(l.name);
            if (s.route.includes(l.name)) return { fill: BEEN, bold: near };
            return near ? { fill: NEAR, bold: true } : null;
        },
        route: () => (s ? s.route.map(land) : []),
        labels() {
            if (!s) return [];
            const out: Label[] = [];
            if (here() !== s.goal) out.push({ land: land(s.goal), text: s.goal, color: GOAL, arrow: true });
            out.push({ land: land(here()), text: here(), color: HERE });
            if (tapped) out.push(tapped);
            return out;
        },
        onTap(l) {
            tapped = null;
            if (!s || !l || l.name === here() || l.name === s.goal) return;
            if (s.route.includes(l.name) || s.wrong.includes(l.name)) tapped = { land: l, text: l.name, color: "#fff" };
            else if (travelling() && s.difficulty === "easy" && neighbours(here()).includes(l.name)) tapped = { land: l, text: `${l.name[0]}… (${plural(l.name.replace(/[^\p{L}]/gu, "").length, "letter")})`, color: NEAR };
        },
    });
    const lookAround = (): void => {
        tapped = null;
        globe.aim(land(here()), neighbours(here()).map(land), true);
    };

    // --- What's on screen ------------------------------------------------------

    const bestKey = (d: Difficulty): string => `border-hop:best-score:${d}`;
    const highlight = wireDifficultyButtons(
        { easy: el<HTMLButtonElement>("diffEasyBtn"), medium: el<HTMLButtonElement>("diffMediumBtn"), hard: el<HTMLButtonElement>("diffHardBtn") },
        (d) => { difficulty = d; showMenuLevel(); },
    );
    function showMenuLevel(): void {
        highlight(difficulty);
        const best = getHighScore(bestKey(difficulty));
        el("popupBest").textContent = `Best (${difficulty}): ${best ?? "--"}`;
        el("bestText").textContent = `Best ${best ?? "--"}`;
        el("diffText").textContent = DIFF_TEXT[difficulty];
    }

    function row(text: string, className = ""): HTMLLIElement {
        const li = document.createElement("li");
        li.className = `bh-row ${className}`;
        li.textContent = text;
        log.append(li);
        return li;
    }

    function render(): void {
        const on = travelling();
        for (const b of [input, guessBtn, giveUpBtn]) b.disabled = !on;
        hintBtn.disabled = !on || !s!.hints || !!s!.hintName;
        hintBtn.textContent = `Hint (${s?.hints ?? MAX_HINTS} left)`;
        globe.redraw();
        log.replaceChildren();
        if (!s) return;
        el("scoreText").textContent = `Score ${s.score}`;
        const max = LEVELS[s.difficulty].hearts;
        const hearts = el("heartsText");
        hearts.textContent = "♥".repeat(s.hearts) + "♡".repeat(Math.max(0, max - s.hearts));
        hearts.setAttribute("aria-label", plural(s.hearts, "heart"));
        el("fromText").textContent = s.route[0];
        el("toText").textContent = s.goal;
        const hops = s.route.length - 1;
        el("hopsText").textContent = `${plural(hops, "hop")} · shortest ${s.par}`;
        nowText.replaceChildren();
        const b = document.createElement("b");
        b.textContent = here();
        if (s.earned) nowText.append("You made it to ", b, "!");
        else {
            const left = s.difficulty === "easy" ? ` · ${plural(hopsFrom(s.goal).get(here()) ?? 0, "hop")} to go` : "";
            nowText.append("You're in ", b, ` · touches ${neighbours(here()).length === 1 ? "1 country" : `${neighbours(here()).length} countries`}${left}`);
        }
        if (s.earned) {
            const extra = hops - s.par;
            const li = row(`+${s.earned} · ${extra ? plural(extra, "extra hop") : "shortest way"}${s.slips ? `, ${plural(s.slips, "slip")}` : ""}`, "gg-result");
            const next = document.createElement("button");
            next.id = "nextBtn";
            next.textContent = "Next journey";
            next.addEventListener("click", nextTrip);
            li.append(next);
            focusTimer = window.setTimeout(() => next.focus(), 250);
        }
        if (s.hintName) row(`Hint: try ${s.hintName}`, "bh-hint");
        for (let i = s.route.length - 1; i >= 0; i--) row(`${i === 0 ? "Start" : i}. ${s.route[i]}`.replace("Start.", "Start:"), i === s.route.length - 1 ? "bh-here" : "");
    }

    function flash(text: string): void {
        tip.textContent = text;
        tip.classList.add("show");
        window.clearTimeout(flashTimer);
        flashTimer = window.setTimeout(() => tip.classList.remove("show"), 2600);
    }
    function shake(text: string): void {
        input.classList.remove("gg-shake");
        void input.offsetWidth;
        input.classList.add("gg-shake");
        flash(text);
    }

    const persist = (): void => { if (s) saveGame<State>(SAVE_ID, s); else clearGame(SAVE_ID); };

    // --- Playing -----------------------------------------------------------------

    /** A start and goal the right number of hops apart, growing as the run goes on. */
    function chooseTrip(d: Difficulty, trip: number, avoid: string[]): { from: string; to: string; par: number } {
        const lv = LEVELS[d];
        const known = LANDS.filter((l) => l.target && l.tier <= lv.tier && BORDERS.has(l.name)).map((l) => l.name);
        const low = Math.min(lv.grow, lv.hops[0] + Math.floor(trip / 3)), high = Math.min(lv.grow, lv.hops[1] + Math.floor(trip / 2));
        // Every pair in range, sampled by start so big continents don't crowd out small ones.
        for (let min = low; min >= 1; min--) {
            const starts = known.filter((n) => !avoid.includes(n)).sort(() => Math.random() - 0.5);
            for (const from of starts) {
                const dist = hopsFrom(from);
                const ends = known.filter((n) => !avoid.includes(n) && (dist.get(n) ?? 0) >= Math.max(1, min) && dist.get(n)! <= high);
                if (ends.length) {
                    const to = ends[Math.floor(Math.random() * ends.length)];
                    return { from, to, par: dist.get(to)! };
                }
            }
        }
        return { from: "Portugal", to: "Germany", par: 3 };
    }

    function begin(base: Pick<State, "difficulty" | "score" | "hearts" | "hints" | "trip" | "record">, avoid: string[]): void {
        const t = chooseTrip(base.difficulty, base.trip, avoid);
        s = { ...base, route: [t.from], goal: t.to, par: t.par, wrong: [], slips: 0, helped: false, hintName: "", earned: 0 };
        window.clearTimeout(focusTimer);
        input.value = "";
        popup.classList.add("hidden");
        lookAround();
        render();
        persist();
        input.focus({ preventScroll: true });
    }

    function nextTrip(): void {
        if (!s?.earned) return;
        begin({ difficulty: s.difficulty, score: s.score, hearts: s.hearts, hints: s.hints, trip: s.trip, record: s.record }, [s.route[0], s.goal]);
    }

    function endRun(gaveUp: boolean): void {
        if (!s) return;
        if (s.record) playSuccess();
        else playFail();
        el("popupTitle").textContent = s.record ? "New best!" : gaveUp ? "Journey over" : "Out of hearts";
        el("popupMessage").textContent = `Score ${s.score}, ${plural(s.trip, "journey")} finished. From ${here()} you could have gone: ${shortestWay(here(), s.goal).slice(1).join(" → ")}.`;
        difficulty = s.difficulty;
        s = null;
        render();
        persist();
        showMenuLevel();
        el("startBtn").textContent = "Play again";
        popup.classList.remove("hidden");
    }

    function arrive(): void {
        if (!s) return;
        const lv = LEVELS[s.difficulty], extra = s.route.length - 1 - s.par;
        const clean = !extra && !s.slips && !s.helped;
        const full = s.par * lv.points;
        s.earned = Math.max(Math.round(full * 0.25), full - Math.round(lv.points * (extra * 0.5 + s.slips * 0.5 + (s.helped ? 0.5 : 0))));
        s.score += s.earned;
        s.trip++;
        s.hintName = "";
        if (updateHighScore(bestKey(s.difficulty), s.score).isNewRecord) s.record = true;
        else playSuccess();
        el("bestText").textContent = `Best ${getHighScore(bestKey(s.difficulty))}`;
        const notes: string[] = [];
        if (clean && s.hearts < lv.hearts) { s.hearts++; notes.push("a heart back"); }
        if (s.trip % 3 === 0 && s.hints < MAX_HINTS) { s.hints++; notes.push("an extra hint"); }
        flash(clean ? `Perfect!${notes.length ? ` You get ${notes.join(" and ")}.` : ""}` : `You made it!${notes.length ? ` You get ${notes.join(" and ")}.` : ""}`);
        tapped = null;
        // Step back to show the whole journey.
        const trip = s.route.map(land);
        globe.aim(trip[Math.floor(trip.length / 2)], trip);
    }

    function submit(text: string): void {
        if (!s || !travelling()) return;
        hideSuggest();
        const to = findLand(text), from = here();
        if (!to) {
            shake(!text.trim() ? "Type a country first." : TOO_SMALL.has(norm(text)) ? "That one is too small to be on this map." : "I don't know that country. Check the spelling.");
            return;
        }
        input.value = "";
        if (to.name === from) { shake(`You're already in ${from}.`); return; }
        if (!neighbours(from).includes(to.name)) {
            if (isOddBorder(from, to.name)) { shake("Those two only meet through a faraway or disputed territory. It doesn't count here."); return; }
            if (s.wrong.includes(to.name)) { shake(`You already tried ${to.name}.`); return; }
            s.wrong.push(to.name);
            s.slips++;
            s.hearts--;
            if (!s.hearts) { endRun(false); return; }
            playFail();
            shake(BORDERS.has(to.name) ? `${to.name} doesn't touch ${from}.` : `${to.name} has no land neighbours.`);
            render();
            persist();
            return;
        }
        s.route.push(to.name);
        s.wrong = [];
        s.hintName = "";
        if (to.name === s.goal) arrive();
        else {
            playPop();
            lookAround();
        }
        render();
        persist();
        if (travelling()) input.focus({ preventScroll: true });
    }

    // --- Suggestions -----------------------------------------------------------------

    function hideSuggest(): void {
        suggestEl.classList.remove("show");
        suggestEl.replaceChildren();
        pick = -1;
    }
    input.addEventListener("input", () => {
        hideSuggest();
        const list = suggestLands(input.value, 6);
        if (!list.length || (list.length === 1 && findLand(input.value) === list[0])) return;
        for (const l of list) {
            const b = document.createElement("button");
            b.type = "button";
            b.textContent = l.name;
            b.addEventListener("pointerdown", (e) => { e.preventDefault(); submit(l.name); });
            suggestEl.append(b);
        }
        suggestEl.classList.add("show");
    });
    const enter = (): void => {
        const items = suggestEl.querySelectorAll("button");
        const chosen = items[pick] ?? (findLand(input.value) ? null : items[0]);
        submit(chosen?.textContent ?? input.value);
    };
    input.addEventListener("blur", () => window.setTimeout(hideSuggest, 120));
    input.addEventListener("keydown", (e) => {
        const items = suggestEl.querySelectorAll("button");
        if ((e.key === "ArrowDown" || e.key === "ArrowUp") && items.length) {
            e.preventDefault();
            pick = e.key === "ArrowDown" ? (pick + 1) % items.length : (pick <= 0 ? items.length : pick) - 1;
            items.forEach((b, i) => b.classList.toggle("on", i === pick));
        } else if (e.key === "Enter") {
            e.preventDefault();
            enter();
        } else if (e.key === "Escape") hideSuggest();
    });
    guessBtn.addEventListener("click", enter);

    hintBtn.addEventListener("click", () => {
        if (!s || !travelling() || !s.hints || s.hintName) return;
        s.hints--;
        s.helped = true;
        s.hintName = shortestWay(here(), s.goal)[1];
        playPop();
        render();
        persist();
        input.focus({ preventScroll: true });
    });
    giveUpBtn.addEventListener("click", () => { if (travelling()) endRun(true); });
    el("startBtn").addEventListener("click", () => {
        begin({ difficulty, score: 0, hearts: LEVELS[difficulty].hearts, hints: MAX_HINTS, trip: 0, record: false }, []);
        showMenuLevel();
    });

    // --- Start, or carry on after a reload -----------------------------------------------

    el("popupMessage").textContent = "Travel over land from country to country. How far can you get before your hearts run out?";
    const saved = loadGame<State>(SAVE_ID);
    if (saved && LEVELS[saved.difficulty] && saved.hearts > 0 && saved.route?.length && [...saved.route, saved.goal].every((n) => BORDERS.has(n) && byName.has(n))) {
        s = saved;
        difficulty = saved.difficulty;
        popup.classList.add("hidden");
        lookAround();
    }
    showMenuLevel();
    render();

    return () => {
        window.clearTimeout(flashTimer);
        window.clearTimeout(focusTimer);
        globe.destroy();
    };
}
