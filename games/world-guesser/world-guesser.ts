import { $ } from "../../src/dom";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { wireDifficultyButtons, type Difficulty } from "../../shared/difficulty";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { COUNTRIES, FLAG_COLORS, findCountry, suggest, distanceKm, bearing, type Country } from "./countries";

// World Guesser: name the mystery country. Clues unlock one at a time
// (each wrong guess opens the next one, or ask for it); every wrong guess
// also tells you how far away it is and which way to head. Fewer clues
// used = more points. Five countries a game.

const ROUNDS = 5;
const CLUES = 6;
const MAX_GUESSES = 6;
const BEST_KEY = "ai-games:world-guesser:best";
const SAVE_ID = "world-guesser";

const TIERS: Record<Difficulty, number> = { easy: 1, medium: 2, hard: 3 };

const TEMPLATE = `
<div class="page-shell">
    <h1>World Guesser</h1>
    <p id="hint">Name the mystery country. Wrong guesses unlock clues and show how far off you are.</p>
    <div class="wg-board" id="board">
        <div class="wg-top">
            <span id="roundText">Round 1/${ROUNDS}</span>
            <span id="scoreText">Score 0</span>
            <span id="bestText" class="high-score">Best --</span>
        </div>
        <ol class="wg-clues" id="clues"></ol>
        <div class="wg-guess-row">
            <div class="wg-input-wrap">
                <input id="guessInput" type="text" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="Type a country…" aria-label="Your guess">
                <div class="wg-suggest" id="suggest"></div>
            </div>
            <button id="guessBtn">Guess</button>
        </div>
        <div class="wg-actions">
            <button id="clueBtn" class="wg-small">Next clue (−1)</button>
            <button id="giveUpBtn" class="wg-small btn-danger">Give up</button>
        </div>
        <ul class="wg-guesses" id="guesses"></ul>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupTitle" class="wg-popup-title">Where in the world?</p>
                <p id="popupMessage">Five mystery countries. Up to 6 points each.</p>
                <p id="popupBest" class="high-score"></p>
                <div class="controls-row">
                    <button id="diffEasyBtn" class="mode-btn">Easy</button>
                    <button id="diffMediumBtn" class="mode-btn">Medium</button>
                    <button id="diffHardBtn" class="mode-btn">Hard</button>
                </div>
                <button id="startBtn" class="btn-danger">Start</button>
            </div>
        </div>
    </div>
</div>
`;

interface Saved {
    difficulty: Difficulty;
    targets: string[];
    round: number;
    clues: number;
    guesses: string[];
    score: number;
    results: number[];
    over: boolean;
}

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const cluesEl = $<HTMLOListElement>(shadow, "#clues");
    const guessesEl = $<HTMLUListElement>(shadow, "#guesses");
    const input = $<HTMLInputElement>(shadow, "#guessInput");
    const suggestEl = $<HTMLDivElement>(shadow, "#suggest");
    const guessBtn = $<HTMLButtonElement>(shadow, "#guessBtn");
    const clueBtn = $<HTMLButtonElement>(shadow, "#clueBtn");
    const giveUpBtn = $<HTMLButtonElement>(shadow, "#giveUpBtn");
    const roundText = $<HTMLSpanElement>(shadow, "#roundText");
    const scoreText = $<HTMLSpanElement>(shadow, "#scoreText");
    const bestText = $<HTMLSpanElement>(shadow, "#bestText");
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const popupTitle = $<HTMLParagraphElement>(shadow, "#popupTitle");
    const popupMessage = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const popupBest = $<HTMLParagraphElement>(shadow, "#popupBest");
    const startBtn = $<HTMLButtonElement>(shadow, "#startBtn");

    let difficulty: Difficulty = "medium";
    let targets: Country[] = [];
    let round = 0;
    let clues = 1; // clues showing
    let guesses: Country[] = [];
    let score = 0;
    let results: number[] = []; // points per finished round
    let over = true; // between games (popup showing)
    let roundDone = false; // solved / out of guesses, waiting for "Next"
    let pick = -1; // highlighted suggestion
    let shownClues = 0, shownGuesses = 0; // only new rows animate in

    const highlight = wireDifficultyButtons(
        {
            easy: $<HTMLButtonElement>(shadow, "#diffEasyBtn"),
            medium: $<HTMLButtonElement>(shadow, "#diffMediumBtn"),
            hard: $<HTMLButtonElement>(shadow, "#diffHardBtn"),
        },
        (d) => {
            difficulty = d;
            highlight(d);
            showBest();
        },
    );

    const bestKey = (): string => `${BEST_KEY}:${difficulty}`;
    function loadBest(): number | null {
        const v = Number(localStorage.getItem(bestKey()));
        return Number.isFinite(v) && v > 0 ? v : null;
    }
    function showBest(): void {
        const b = loadBest();
        bestText.textContent = `Best ${b ?? "--"}`;
        popupBest.textContent = `Best (${difficulty}): ${b ?? "--"} / ${ROUNDS * CLUES}`;
    }

    const target = (): Country => targets[round];

    function persist(): void {
        if (over) { clearGame(SAVE_ID); return; }
        saveGame<Saved>(SAVE_ID, {
            difficulty, targets: targets.map((c) => c.name), round, clues,
            guesses: guesses.map((c) => c.name), score, results, over,
        });
    }

    function shuffle<T>(list: T[]): T[] {
        const a = [...list];
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
    }

    function newGame(): void {
        const pool = COUNTRIES.filter((c) => c.tier <= TIERS[difficulty]);
        // Hard leans on the tricky ones; easy only uses the famous ones.
        const weighted = difficulty === "hard" ? [...pool, ...pool.filter((c) => c.tier >= 2)] : pool;
        const chosen: Country[] = [];
        for (const c of shuffle(weighted)) {
            if (!chosen.includes(c)) chosen.push(c);
            if (chosen.length === ROUNDS) break;
        }
        targets = chosen;
        round = 0;
        score = 0;
        results = [];
        over = false;
        popup.classList.add("hidden");
        startRound();
    }

    function startRound(): void {
        shownClues = shownGuesses = 0;
        clues = 1;
        guesses = [];
        roundDone = false;
        input.value = "";
        renderAll();
        persist();
        input.focus({ preventScroll: true });
    }

    // --- Clues -------------------------------------------------------------

    function popText(pop: number): string {
        if (pop >= 100) return `about ${Math.round(pop / 10) * 10} million people`;
        if (pop >= 10) return `about ${Math.round(pop)} million people`;
        if (pop >= 1) return `about ${pop.toFixed(1).replace(/\.0$/, "")} million people`;
        return `under a million people (about ${Math.round(pop * 1000)} thousand)`;
    }

    function hemi(c: Country): string {
        return `${c.lat >= 0 ? "Northern" : "Southern"} and ${c.lon >= 0 ? "Eastern" : "Western"} hemispheres`;
    }

    /** Clue i (0-based) for a country: [label, html]. Hardest first. */
    function clue(c: Country, i: number): [string, string] {
        switch (i) {
            case 0: return ["Where", `${c.continent} · ${hemi(c)} · ${popText(c.pop)}`];
            case 1: return ["Flag colours", c.flag.map((f) => `<span class="wg-swatch" style="background:${FLAG_COLORS[f] ?? f}" title="${f}"></span>`).join("")];
            case 2: return ["Language", esc(c.language)];
            case 3: return ["Known for", esc(c.fact)];
            case 4: return ["Name", `${c.name.replace(/[A-Za-z]/g, "_").split("").map((ch) => (ch === " " ? "&nbsp;&nbsp;" : ch)).join(" ")} · starts with <b>${c.name[0]}</b>`];
            default: return ["Capital", esc(c.capital)];
        }
    }

    function esc(s: string): string {
        return s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
    }

    // --- Rendering -----------------------------------------------------------

    function renderAll(): void {
        roundText.textContent = `Round ${Math.min(round + 1, ROUNDS)}/${ROUNDS}`;
        scoreText.textContent = `Score ${score}`;
        showBest();
        const t = target();
        cluesEl.innerHTML = "";
        for (let i = 0; i < CLUES; i++) {
            const li = document.createElement("li");
            if (i < clues || roundDone) {
                const [label, html] = clue(t, i);
                li.innerHTML = `<span class="wg-clue-label">${label}</span><span class="wg-clue-text">${html}</span>`;
                if (i >= clues) li.classList.add("wg-late"); // shown after the round ends
                if (i >= shownClues) li.classList.add("wg-new");
            } else {
                li.className = "wg-locked";
                li.innerHTML = `<span class="wg-clue-label">Clue ${i + 1}</span><span class="wg-clue-text">🔒 ${CLUES + 1 - i} pts if solved before this</span>`;
            }
            cluesEl.appendChild(li);
        }
        shownClues = roundDone ? CLUES : clues;
        guessesEl.innerHTML = "";
        guesses.forEach((g, i) => {
            const row = guessRow(g);
            if (i >= shownGuesses) row.classList.add("wg-new");
            guessesEl.prepend(row);
        });
        shownGuesses = guesses.length;
        if (roundDone) {
            const solved = guesses.length > 0 && guesses[guesses.length - 1] === t;
            const li = document.createElement("li");
            li.className = `wg-result ${solved ? "good" : "bad"}`;
            li.innerHTML = solved
                ? `<b>${esc(t.name)}!</b> +${pointsNow()} points`
                : `It was <b>${esc(t.name)}</b> (capital ${esc(t.capital)})`;
            const next = document.createElement("button");
            next.textContent = round + 1 >= ROUNDS ? "See results" : "Next country";
            next.addEventListener("click", nextRound);
            li.appendChild(next);
            guessesEl.prepend(li);
            next.focus({ preventScroll: true });
        }
        const playing = !roundDone && !over;
        input.disabled = guessBtn.disabled = !playing;
        clueBtn.disabled = !playing || clues >= CLUES;
        giveUpBtn.disabled = !playing;
        input.placeholder = playing ? `Guess ${guesses.length + 1} of ${MAX_GUESSES}: type a country…` : "";
        hideSuggest();
    }

    function guessRow(g: Country): HTMLLIElement {
        const t = target();
        const li = document.createElement("li");
        if (g === t) {
            li.className = "wg-hit";
            li.innerHTML = `<span class="wg-g-name">${esc(g.name)}</span><span class="wg-g-dist">🎯</span>`;
            return li;
        }
        const km = distanceKm(g, t);
        const warm = Math.max(0, Math.round(100 - (km / 20000) * 100));
        const hue = Math.round((warm / 100) * 10 + (1 - warm / 100) * 210); // blue (cold) → red (hot)
        li.innerHTML = `<span class="wg-g-name">${esc(g.name)}</span>`
            + `<span class="wg-g-dist">${km < 100 ? "<100" : Math.round(km / 10) * 10 >= 1000 ? (Math.round(km / 100) / 10).toFixed(1) + "k" : Math.round(km / 10) * 10} km</span>`
            + `<span class="wg-g-dir" style="transform:rotate(${Math.round(bearing(g, t))}deg)" title="${compass(bearing(g, t))}">↑</span>`
            + `<span class="wg-g-warm" style="--w:${warm}%;--h:${hue}"><i></i><b>${warm}%</b></span>`;
        return li;
    }

    function compass(deg: number): string {
        return ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"][Math.round(deg / 45) % 8];
    }

    // --- Playing -----------------------------------------------------------

    const pointsNow = (): number => CLUES + 1 - clues;

    function submit(text: string): void {
        if (over || roundDone) return;
        const c = findCountry(text);
        if (!c) {
            flash(text.trim() ? "Not a country on the list. Pick one from the suggestions." : "Type a country first.");
            return;
        }
        if (guesses.includes(c)) {
            flash(`You already guessed ${c.name}.`);
            return;
        }
        guesses.push(c);
        input.value = "";
        if (c === target()) {
            score += pointsNow();
            results.push(pointsNow());
            roundDone = true;
            playSuccess();
        } else if (guesses.length >= MAX_GUESSES) {
            results.push(0);
            roundDone = true;
            playFail();
        } else {
            playPop();
            if (clues < CLUES) clues++;
        }
        renderAll();
        persist();
    }

    function nextRound(): void {
        round++;
        if (round >= ROUNDS) return finish();
        startRound();
    }

    function finish(): void {
        over = true;
        clearGame(SAVE_ID);
        const best = loadBest();
        const isBest = best === null || score > best;
        if (isBest) {
            try { localStorage.setItem(bestKey(), String(score)); } catch { /* storage full */ }
        }
        const max = ROUNDS * CLUES;
        popupTitle.textContent = score >= max * 0.8 ? "Globetrotter!" : score >= max * 0.5 ? "Well travelled" : score > 0 ? "Keep exploring" : "Lost at sea";
        popupMessage.textContent = `${score} / ${max} points${isBest && score > 0 ? " · new best!" : ""} · ${results.map((r, i) => `${targets[i].name} ${r}`).join(" · ")}`;
        startBtn.textContent = "Play again";
        round = ROUNDS - 1;
        showBest();
        popup.classList.remove("hidden");
    }

    let flashTimer = 0;
    function flash(text: string): void {
        input.classList.add("wg-shake");
        input.placeholder = text;
        const keep = input.value;
        input.value = "";
        window.clearTimeout(flashTimer);
        flashTimer = window.setTimeout(() => {
            input.classList.remove("wg-shake");
            if (!input.value) input.value = keep;
            renderPlaceholder();
        }, 1400);
    }
    function renderPlaceholder(): void {
        if (!roundDone && !over) input.placeholder = `Guess ${guesses.length + 1} of ${MAX_GUESSES}: type a country…`;
    }

    // --- Suggestions ---------------------------------------------------------

    function hideSuggest(): void {
        suggestEl.innerHTML = "";
        suggestEl.classList.remove("show");
        pick = -1;
    }

    function showSuggest(): void {
        const list = suggest(input.value).filter((c) => !guesses.includes(c));
        suggestEl.innerHTML = "";
        pick = -1;
        if (!list.length) return hideSuggest();
        for (const c of list) {
            const b = document.createElement("button");
            b.type = "button";
            b.textContent = c.name;
            b.addEventListener("pointerdown", (e) => {
                e.preventDefault(); // keep the keyboard open
                submit(c.name);
            });
            suggestEl.appendChild(b);
        }
        suggestEl.classList.add("show");
    }

    function movePick(d: number): void {
        const items = [...suggestEl.querySelectorAll<HTMLButtonElement>("button")];
        if (!items.length) return;
        pick = (pick + d + items.length) % items.length;
        items.forEach((b, i) => b.classList.toggle("on", i === pick));
    }

    input.addEventListener("input", showSuggest);
    input.addEventListener("blur", () => window.setTimeout(hideSuggest, 120));
    input.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") { movePick(1); e.preventDefault(); }
        else if (e.key === "ArrowUp") { movePick(-1); e.preventDefault(); }
        else if (e.key === "Escape") hideSuggest();
        else if (e.key === "Enter") {
            e.preventDefault();
            const items = suggestEl.querySelectorAll<HTMLButtonElement>("button");
            const exact = findCountry(input.value);
            if (pick >= 0 && items[pick]) submit(items[pick].textContent ?? "");
            else if (exact) submit(exact.name);
            else if (items.length === 1) submit(items[0].textContent ?? "");
            else submit(input.value);
        }
    });
    guessBtn.addEventListener("click", () => {
        const items = suggestEl.querySelectorAll<HTMLButtonElement>("button");
        submit(!findCountry(input.value) && items.length === 1 ? items[0].textContent ?? "" : input.value);
    });
    clueBtn.addEventListener("click", () => {
        if (over || roundDone || clues >= CLUES) return;
        clues++;
        playPop();
        renderAll();
        persist();
    });
    giveUpBtn.addEventListener("click", () => {
        if (over || roundDone) return;
        results.push(0);
        roundDone = true;
        playFail();
        renderAll();
        persist();
    });
    startBtn.addEventListener("click", newGame);

    // A Next button press with Enter after a round ends.
    const onKey = (e: KeyboardEvent): void => {
        if (e.key === "Enter" && roundDone && !over && e.target !== input) {
            const next = guessesEl.querySelector<HTMLButtonElement>(".wg-result button");
            if (next && shadow.activeElement !== next) { e.preventDefault(); next.click(); }
        }
    };
    document.addEventListener("keydown", onKey);

    // --- Start (or carry on after a reload) ------------------------------------

    highlight(difficulty);
    const saved = loadGame<Saved>(SAVE_ID);
    const restored = saved && !saved.over ? saved.targets.map((n) => COUNTRIES.find((c) => c.name === n)) : null;
    if (saved && restored && restored.every(Boolean)) {
        difficulty = saved.difficulty;
        highlight(difficulty);
        targets = restored as Country[];
        round = saved.round;
        clues = saved.clues;
        guesses = saved.guesses.map((n) => COUNTRIES.find((c) => c.name === n)).filter((c): c is Country => !!c);
        score = saved.score;
        results = saved.results;
        over = false;
        const t = targets[round];
        roundDone = guesses.includes(t) || guesses.length >= MAX_GUESSES || results.length > round;
        popup.classList.add("hidden");
        renderAll();
    } else {
        targets = [COUNTRIES[0]];
        renderAll();
        cluesEl.innerHTML = "";
        showBest();
    }

    return () => {
        document.removeEventListener("keydown", onKey);
        window.clearTimeout(flashTimer);
    };
}
