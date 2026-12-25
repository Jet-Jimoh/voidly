import { $ } from "../../src/dom";
import { perfFrom, reportSolve } from "../../shared/ranks";
import { playFail, playPop, playSuccess } from "../../shared/sound";
import { loadKeep, storeKeep } from "../../shared/keep-save";
import { loadGame, saveGame, clearGame } from "../../shared/saved-game";
import { LEVELS, makePuzzle, type Level, type Placed, type Puzzle } from "./words";

// Word Search: a themed grid of letters with words hidden in straight lines.
// Drag from the first letter to the last to circle a word. Easy keeps to
// across and down, Medium adds diagonals, Hard hides words backwards too.

const STATS = "word-search";
const BOARD = "word-search";
const PAR: Record<Level, number> = { easy: 75, medium: 150, hard: 260 }; // seconds for a good solve
const BASE: Record<Level, number> = { easy: 600, medium: 850, hard: 1100 };
const HUES = [348, 24, 45, 90, 150, 185, 205, 235, 265, 295, 320, 120];

interface Stats { solved: Record<Level, number>; best: Partial<Record<Level, number>>; last: Level }
interface Board { p: Puzzle; found: string[]; ms: number; hints: number; shown: string[] }

const TEMPLATE = `
<div class="page-shell">
    <h1>Word Search</h1>
    <div class="wrap">
        <div class="top"><b id="theme"></b><span id="clock"></span></div>
        <div class="grid-frame"><div class="grid" id="grid"><svg class="marks" id="marks" aria-hidden="true"></svg></div></div>
        <p id="message" role="status"></p>
        <ul class="words" id="words"></ul>
        <div class="tools">
            <button id="hint">💡 Hint</button>
            <button id="new" class="btn-secondary">New puzzle</button>
        </div>
        <div class="game-popup hidden" id="popup"><div class="game-popup-card" id="card"></div></div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const gridEl = $<HTMLDivElement>(shadow, "#grid");
    const marks = shadow.querySelector<SVGSVGElement>("#marks")!;
    const wordsEl = $<HTMLUListElement>(shadow, "#words");
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const card = $<HTMLDivElement>(shadow, "#card");
    const message = $<HTMLParagraphElement>(shadow, "#message");
    const themeEl = $<HTMLElement>(shadow, "#theme");
    const clockEl = $<HTMLElement>(shadow, "#clock");
    const stats: Stats = loadKeep<Stats>(STATS) ?? { solved: { easy: 0, medium: 0, hard: 0 }, best: {}, last: "easy" };

    let b: Board | null = null;
    let done = false;
    let started = performance.now();
    const say = (t: string): void => { message.textContent = t; };
    const elapsed = (): number => (b ? b.ms + (done ? 0 : performance.now() - started) : 0);
    const clock = (ms: number): string => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
    const persist = (): void => { if (b && !done) saveGame<Board>(BOARD, { ...b, ms: elapsed() }); };

    function start(level: Level): void {
        stats.last = level;
        storeKeep(STATS, stats);
        b = { p: makePuzzle(level), found: [], ms: 0, hints: 0, shown: [] };
        begin();
        persist();
    }

    function begin(): void {
        if (!b) return;
        done = false;
        started = performance.now();
        popup.classList.add("hidden");
        say(b.p.level === "easy" ? "Drag across a word, from its first letter to its last." : b.p.level === "hard" ? "Words can run in any direction, even backwards." : "Words run across, down and diagonally.");
        layout();
        draw();
    }

    // --- Drawing ------------------------------------------------------------------

    function layout(): void {
        if (!b) return;
        const { size, grid } = b.p;
        gridEl.querySelectorAll(".cell").forEach((el) => el.remove());
        gridEl.style.setProperty("--n", String(size));
        grid.forEach((ch, i) => {
            const el = document.createElement("span");
            el.className = "cell";
            el.dataset.i = String(i);
            el.textContent = ch;
            gridEl.appendChild(el);
        });
        marks.setAttribute("viewBox", `0 0 ${size} ${size}`);
        themeEl.textContent = `${b.p.theme} · ${LEVELS[b.p.level].label}`;
    }

    function capsule(r0: number, c0: number, r1: number, c1: number, cls: string, hue?: number): SVGLineElement {
        const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
        line.setAttribute("x1", String(c0 + 0.5));
        line.setAttribute("y1", String(r0 + 0.5));
        line.setAttribute("x2", String(c1 + 0.5));
        line.setAttribute("y2", String(r1 + 0.5));
        line.setAttribute("class", cls);
        if (hue !== undefined) line.style.stroke = `hsla(${hue} 85% 55% / 0.45)`;
        return line;
    }

    function draw(): void {
        if (!b) return;
        marks.innerHTML = "";
        b.p.words.forEach((w, k) => {
            if (!b!.found.includes(w.word)) return;
            const n = w.word.length - 1;
            marks.appendChild(capsule(w.r, w.c, w.r + w.dr * n, w.c + w.dc * n, "found", HUES[k % HUES.length]));
        });
        for (const word of b.shown) {
            const w = b.p.words.find((x) => x.word === word);
            if (w && !b.found.includes(word)) {
                const dot = capsule(w.r, w.c, w.r, w.c, "hinted");
                marks.appendChild(dot);
            }
        }
        wordsEl.innerHTML = b.p.words.map((w, k) => `<li class="${b!.found.includes(w.word) ? "got" : ""}" style="--hue:${HUES[k % HUES.length]}">${w.word}</li>`).join("");
        clockEl.textContent = `${b.found.length}/${b.p.words.length} · ${clock(elapsed())}`;
    }

    const tick = window.setInterval(() => {
        if (b && !done) clockEl.textContent = `${b.found.length}/${b.p.words.length} · ${clock(elapsed())}`;
    }, 500);

    // --- Selecting --------------------------------------------------------------------

    let sel: { r: number; c: number; r1: number; c1: number; line: SVGLineElement } | null = null;

    function cellAt(x: number, y: number): [number, number] | null {
        if (!b) return null;
        const box = gridEl.getBoundingClientRect();
        const n = b.p.size;
        const c = Math.floor(((x - box.left) / box.width) * n), r = Math.floor(((y - box.top) / box.height) * n);
        return r >= 0 && r < n && c >= 0 && c < n ? [r, c] : null;
    }

    // Snap the end to the nearest of the eight straight directions.
    function snap(r0: number, c0: number, x: number, y: number): [number, number] {
        const box = gridEl.getBoundingClientRect();
        const n = b!.p.size, cw = box.width / n;
        const dx = (x - box.left) / cw - (c0 + 0.5), dy = (y - box.top) / cw - (r0 + 0.5);
        const dist = Math.hypot(dx, dy);
        if (dist < 0.5) return [r0, c0];
        const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        const dc = Math.round(Math.cos(ang)), dr = Math.round(Math.sin(ang));
        let len = Math.round(dist / (dr && dc ? Math.SQRT2 : 1));
        while (len > 0 && (r0 + dr * len < 0 || r0 + dr * len >= n || c0 + dc * len < 0 || c0 + dc * len >= n)) len--;
        return [r0 + dr * len, c0 + dc * len];
    }

    gridEl.addEventListener("pointerdown", (e) => {
        if (!b || done) return;
        const at = cellAt(e.clientX, e.clientY);
        if (!at) return;
        gridEl.setPointerCapture(e.pointerId);
        const line = capsule(at[0], at[1], at[0], at[1], "picking");
        marks.appendChild(line);
        sel = { r: at[0], c: at[1], r1: at[0], c1: at[1], line };
    });
    gridEl.addEventListener("pointermove", (e) => {
        if (!sel) return;
        const [r1, c1] = snap(sel.r, sel.c, e.clientX, e.clientY);
        sel.r1 = r1;
        sel.c1 = c1;
        sel.line.setAttribute("x2", String(c1 + 0.5));
        sel.line.setAttribute("y2", String(r1 + 0.5));
    });
    const release = (): void => {
        if (!sel || !b) return;
        const { r, c, r1, c1, line } = sel;
        sel = null;
        line.remove();
        if (r === r1 && c === c1) return;
        tryWord(r, c, r1, c1);
    };
    gridEl.addEventListener("pointerup", release);
    gridEl.addEventListener("pointercancel", release);

    function tryWord(r: number, c: number, r1: number, c1: number): boolean {
        if (!b) return false;
        const matches = (w: Placed): boolean => {
            const n = w.word.length - 1, er = w.r + w.dr * n, ec = w.c + w.dc * n;
            return (w.r === r && w.c === c && er === r1 && ec === c1) || (w.r === r1 && w.c === c1 && er === r && ec === c);
        };
        // Also accept the same letters if they spell a listed word some other way.
        const steps = Math.max(Math.abs(r1 - r), Math.abs(c1 - c));
        const dr = Math.sign(r1 - r), dc = Math.sign(c1 - c);
        let text = "";
        for (let k = 0; k <= steps; k++) text += b.p.grid[(r + dr * k) * b.p.size + c + dc * k];
        const back = [...text].reverse().join("");
        const hit = b.p.words.find((w) => !b!.found.includes(w.word) && (matches(w) || w.word === text || w.word === back));
        if (!hit) { playFail(); return false; }
        // Line it up with the real spot so the capsule sits on the word.
        if (!matches(hit)) Object.assign(hit, { r, c, dr: hit.word === text ? dr : -dr, dc: hit.word === text ? dc : -dc }, hit.word === text ? {} : { r: r1, c: c1 });
        b.found.push(hit.word);
        playPop();
        if (b.found.length === b.p.words.length) finish();
        else { say(`Found ${hit.word}!`); draw(); persist(); }
        return true;
    }

    function finish(): void {
        if (!b) return;
        const ms = elapsed();
        b.ms = ms;
        done = true;
        draw();
        clearGame(BOARD);
        const level = b.p.level;
        const secs = Math.round(ms / 1000) + b.hints * 20;
        const best = stats.best[level];
        const record = best === undefined || ms < best;
        stats.solved[level]++;
        if (record) stats.best[level] = ms;
        storeKeep(STATS, stats);
        reportSolve("puzzlemania", "word-search", perfFrom(BASE[level], PAR[level], secs), true);
        playSuccess();
        say("All found!");
        window.setTimeout(() => menu("All found! 🎉", `${clock(ms)}${b && b.hints ? ` · ${b.hints} hint${b.hints > 1 ? "s" : ""}` : ""}${record ? " · new best!" : ""}`), 700);
    }

    // --- Buttons and the menu ---------------------------------------------------------------

    $<HTMLButtonElement>(shadow, "#hint").addEventListener("click", () => {
        if (!b || done) return;
        const left = b.p.words.filter((w) => !b!.found.includes(w.word) && !b!.shown.includes(w.word));
        if (!left.length) { playFail(); return; }
        const w = left[Math.floor(Math.random() * left.length)];
        b.shown.push(w.word);
        b.hints++;
        say(`${w.word} starts at the ringed letter.`);
        draw();
        persist();
    });
    $<HTMLButtonElement>(shadow, "#new").addEventListener("click", () => menu("Word Search", b && !done ? "Pick a level for a new puzzle" : ""));

    function menu(title: string, sub: string): void {
        if (b && !done) { b.ms = elapsed(); done = true; }
        const row = (l: Level): string => {
            const best = stats.best[l];
            return `<button class="lv${l === stats.last ? " active" : ""}" data-l="${l}"><b>${LEVELS[l].label}</b>
                <small>${LEVELS[l].size}×${LEVELS[l].size} · ${LEVELS[l].words} words</small>
                <small>${stats.solved[l]} solved${best !== undefined ? ` · best ${clock(best)}` : ""}</small></button>`;
        };
        const carry = b && b.found.length < b.p.words.length;
        card.innerHTML = `<p class="big">${title}</p>${sub ? `<p class="small">${sub}</p>` : ""}
            <div class="lv-list">${(["easy", "medium", "hard"] as Level[]).map(row).join("")}</div>
            ${carry ? `<button class="btn-secondary" id="back">Back to this puzzle</button>` : ""}`;
        card.querySelectorAll<HTMLElement>("[data-l]").forEach((el) => el.addEventListener("click", () => start(el.dataset.l as Level)));
        card.querySelector("#back")?.addEventListener("click", () => begin());
        popup.classList.remove("hidden");
    }

    // Start: carry on a puzzle from before a reload, or show the menu.
    const saved = loadGame<Board>(BOARD);
    if (saved?.p?.grid?.length && saved.found.length < saved.p.words.length) {
        b = saved;
        b.shown ??= [];
        begin();
    } else menu("Word Search", "Find every hidden word. Pick a level:");

    window.addEventListener("pagehide", persist);
    Object.defineProperty(gridEl, "probe", { value: () => ({ p: b?.p, found: b?.found, done }) });
    Object.defineProperty(gridEl, "pick", { value: (r: number, c: number, r1: number, c1: number) => tryWord(r, c, r1, c1) });

    return () => {
        window.clearInterval(tick);
        window.removeEventListener("pagehide", persist);
    };
}
