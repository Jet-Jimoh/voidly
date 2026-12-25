import { reportSolve } from "../../shared/ranks";
import { $ } from "../../src/dom";
import { playFail, playPop, playSuccess, playThud } from "../../shared/sound";
import { loadKeep, storeKeep } from "../../shared/keep-save";
import { loadGame, saveGame, clearGame } from "../../shared/saved-game";
import { DEPTH, LEVELS, makeLevel, pour, pourAmount, shortSolve, solved, tubeDone, type Tubes } from "./puzzle";

// Color Sort: pour the top color from tube to tube until every tube holds a
// single color. 100 levels; on mystery levels the lower layers are hidden
// until they reach the top.

const COLORS = ["#ef4444", "#3b82f6", "#facc15", "#22c55e", "#a855f7", "#f97316", "#22d3ee", "#f9a8d4", "#92522b", "#94a3b8", "#1e40af", "#bef264"];
const SYMBOLS = ["●", "▲", "★", "■", "◆", "✚", "♥", "♣", "♠", "☾", "✖", "♪"];
const PROGRESS = "color-sort";
const BOARD = "color-sort";
const POUR_MS = 260;

interface Progress { stars: Record<number, number>; symbols: boolean }
interface Board { level: number; tubes: Tubes; hidden: number[]; moves: number; helps: number; extra: boolean; undo: [Tubes, number[]][] }

const TEMPLATE = `
<div class="page-shell">
    <h1>Color Sort</h1>
    <div class="wrap">
        <div class="top"><b id="level"></b><span id="moves"></span></div>
        <div id="board" class="board"></div>
        <p id="message" role="status"></p>
        <div class="tools">
            <button id="undo">↶ Undo</button>
            <button id="restart">⟳ Restart</button>
            <button id="hint">💡 Hint</button>
            <button id="extra">＋ Tube</button>
            <button id="symbols">◆ Symbols</button>
            <button id="menu" class="btn-secondary">Levels</button>
        </div>
        <div class="game-popup" id="popup"><div class="game-popup-card" id="card"></div></div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const boardEl = $<HTMLDivElement>(shadow, "#board");
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const card = $<HTMLDivElement>(shadow, "#card");
    const message = $<HTMLParagraphElement>(shadow, "#message");
    const progress: Progress = loadKeep<Progress>(PROGRESS) ?? { stars: {}, symbols: false };

    let b: Board | null = null;
    let picked = -1;
    // The rest of the route the last hint came from, while you're following it.
    let route: [number, number][] = [];
    let anim: { timers: number[]; finish: () => void } | null = null;
    let winTimer = 0;

    const reached = (): number => { let n = 1; while (n < LEVELS && progress.stars[n]) n++; return n; };
    const starsNow = (): number => Math.max(1, 3 - b!.helps);
    const say = (text: string): void => { message.textContent = text; };
    const snapshot = (): [Tubes, number[]] => [b!.tubes.map((t) => t.slice()), b!.hidden.slice()];

    // --- Drawing ---------------------------------------------------------------

    function drawTube(i: number): void {
        const el = boardEl.children[i] as HTMLElement, t = b!.tubes[i], hidden = b!.hidden[i];
        el.classList.toggle("done", tubeDone(t));
        el.setAttribute("aria-label", `Tube ${i + 1}: ${t.length ? t.map((c, k) => (k < hidden ? "hidden" : SYMBOLS[c])).join(" ") : "empty"}`);
        el.querySelectorAll<HTMLElement>(".layer").forEach((layer, k) => {
            const on = k < t.length, secret = k < hidden;
            layer.style.height = on ? `${100 / DEPTH}%` : "0";
            if (on) layer.style.background = secret ? "#475569" : COLORS[t[k]];
            layer.textContent = !on ? "" : secret ? "?" : progress.symbols ? SYMBOLS[t[k]] : "";
        });
    }

    function draw(): void {
        const n = b!.tubes.length;
        if (boardEl.children.length !== n) {
            boardEl.innerHTML = b!.tubes.map(() => `<button class="tube"><span class="glass">${'<i class="layer"></i>'.repeat(DEPTH)}</span></button>`).join("");
            [...boardEl.children].forEach((el, i) => el.addEventListener("click", () => tap(i)));
        }
        boardEl.style.setProperty("--cols", String(n <= 5 ? n : Math.ceil(n / 2)));
        for (let i = 0; i < n; i++) {
            drawTube(i);
            boardEl.children[i].classList.toggle("picked", i === picked);
        }
        status();
    }

    function status(): void {
        $(shadow, "#level").textContent = `Level ${b!.level}${b!.hidden.some(Boolean) ? " · Mystery" : ""}`;
        $(shadow, "#moves").textContent = `${b!.moves} move${b!.moves === 1 ? "" : "s"} · ${"★".repeat(starsNow())}${"☆".repeat(3 - starsNow())}`;
        $<HTMLButtonElement>(shadow, "#undo").disabled = !b!.undo.length;
        $<HTMLButtonElement>(shadow, "#restart").disabled = !b!.undo.length;
        $<HTMLButtonElement>(shadow, "#extra").disabled = b!.extra;
        $(shadow, "#symbols").classList.toggle("on", progress.symbols);
    }

    // --- Playing ---------------------------------------------------------------

    function start(level: number): void {
        stopAnim();
        clearTimeout(winTimer);
        const l = makeLevel(level);
        b = { level, tubes: l.tubes, hidden: l.tubes.map((t) => (l.mystery ? Math.max(0, t.length - 1) : 0)), moves: 0, helps: 0, extra: false, undo: [] };
        open();
        say(level === 1 ? "Tap a tube, then tap where to pour it." : l.mystery ? "Mystery level: hidden layers show once they reach the top." : "");
    }

    function open(): void {
        picked = -1;
        route = [];
        popup.classList.add("hidden");
        boardEl.innerHTML = "";
        draw();
        saveGame(BOARD, b);
    }

    /** Uncover whatever is now on top of a tube, and any more of the same color under it. */
    function uncover(i: number): void {
        const t = b!.tubes[i];
        while (b!.hidden[i] > 0 && (b!.hidden[i] >= t.length || (t[b!.hidden[i] - 1] === t[t.length - 1]))) b!.hidden[i]--;
    }

    function tap(i: number): void {
        stopAnim();
        if (!b || solved(b.tubes)) return;
        shadow.querySelectorAll(".hinted").forEach((el) => el.classList.remove("hinted"));
        const t = b.tubes;
        if (picked < 0) {
            if (!t[i].length || tubeDone(t[i])) return;
            picked = i;
            playPop();
            draw();
            return;
        }
        const from = picked;
        picked = -1;
        if (from === i) { draw(); return; }
        if (!pourAmount(t, from, i)) {
            // Not allowed: pick up the new tube instead, if there's something in it.
            boardEl.children[from].classList.remove("shake");
            void (boardEl.children[from] as HTMLElement).offsetWidth;
            boardEl.children[from].classList.add("shake");
            if (t[i].length && !tubeDone(t[i])) picked = i;
            playThud();
            draw();
            return;
        }
        const old = snapshot(), color = t[from][t[from].length - 1];
        pour(t, from, i);
        uncover(from);
        route = route.length && route[0][0] === from && route[0][1] === i ? route.slice(1) : [];
        b.undo.push(old);
        if (b.undo.length > 200) b.undo.shift();
        b.moves++;
        say("");
        saveGame(BOARD, b);
        animate(from, i, color);
    }

    function animate(from: number, to: number, color: number): void {
        const a = boardEl.children[from] as HTMLElement, z = boardEl.children[to] as HTMLElement;
        a.classList.remove("picked");
        const ra = a.getBoundingClientRect(), rz = z.getBoundingClientRect();
        // The page may be scaled to fit the screen; work in unscaled pixels.
        const k = ra.width / a.offsetWidth || 1, side = ra.left <= rz.left ? 1 : -1;
        const dx = (rz.left - ra.left) / k - side * a.offsetWidth * 0.95, dy = (rz.top - ra.top) / k - a.offsetHeight * 0.42;
        a.classList.add("pouring");
        a.style.transform = `translate(${dx}px, ${dy}px) rotate(${side * 62}deg)`;
        const stream = document.createElement("span");
        stream.className = "stream";
        stream.style.background = COLORS[color];
        const finish = (): void => {
            stream.remove();
            a.style.transform = "";
            a.classList.remove("pouring");
            anim = null;
            draw();
            if (tubeDone(b!.tubes[to])) playSuccess();
            checkEnd();
        };
        anim = {
            finish,
            timers: [
                window.setTimeout(() => { z.appendChild(stream); drawTube(from); drawTube(to); playPop(); }, POUR_MS),
                window.setTimeout(finish, POUR_MS * 2.2),
            ],
        };
        status();
    }
    function stopAnim(): void {
        if (!anim) return;
        anim.timers.forEach(clearTimeout);
        anim.finish();
    }

    function checkEnd(): void {
        const t = b!.tubes;
        if (solved(t)) {
            const stars = starsNow(), level = b!.level;
            progress.stars[level] = Math.max(progress.stars[level] ?? 0, stars);
            storeKeep(PROGRESS, progress);
            clearGame(BOARD);
            winTimer = window.setTimeout(() => { b = null; home(level, stars); }, 700);
            return;
        }
        if (!t.some((_, a) => !tubeDone(t[a]) && t.some((_q, z) => pourAmount(t, a, z)))) {
            say("No pours left. Undo a few moves or add a tube.");
            playFail();
        }
    }

    function undo(): void {
        stopAnim();
        const last = b?.undo.pop();
        if (!last || solved(b!.tubes)) return;
        // An extra tube added since that move stays.
        while (last[0].length < b!.tubes.length) { last[0].push([]); last[1].push(0); }
        [b!.tubes, b!.hidden] = last;
        b!.moves--;
        picked = -1;
        route = [];
        say("");
        playPop();
        draw();
        saveGame(BOARD, b);
    }

    function hint(): void {
        stopAnim();
        if (!b || solved(b.tubes)) return;
        const path = route.length ? route : shortSolve(b.tubes);
        if (!path?.length) {
            say(path === null ? "It can't be finished from here. Undo a few moves or add a tube." : "This one's too tangled for a hint. Try undoing a move.");
            return;
        }
        picked = -1;
        b.helps++;
        draw();
        route = path;
        const [from, to] = path[0];
        boardEl.children[from].classList.add("hinted");
        boardEl.children[to].classList.add("hinted");
        say(`Pour tube ${from + 1} into tube ${to + 1}.`);
        saveGame(BOARD, b);
    }

    function extra(): void {
        stopAnim();
        if (!b || b.extra || solved(b.tubes)) return;
        b.extra = true;
        b.helps++;
        b.tubes.push([]);
        b.hidden.push(0);
        picked = -1;
        route = [];
        say("Here's one more empty tube.");
        draw();
        saveGame(BOARD, b);
    }

    // --- Levels screen -----------------------------------------------------------

    function home(won = 0, stars = 0): void {
        const top = reached(), total = Object.values(progress.stars).reduce((x, y) => x + y, 0);
        const next = won ? Math.min(LEVELS, won + 1) : top;
        if (won) {
            playSuccess();
            reportSolve("puzzlemania", "color-sort", 500 + won * 13 + (stars - 2) * 90, true);
        }
        card.innerHTML = `
            <p class="big">${won ? (won === LEVELS ? "Every level sorted!" : `Level ${won} sorted!`) : "Sort the colors"}</p>
            <p>${won ? `<span class="stars">${"★".repeat(stars)}${"☆".repeat(3 - stars)}</span>` : "Fill each tube with a single color. You can only pour onto the same color or into an empty tube."}</p>
            <div class="row">${b ? `<button class="btn-danger" id="resume">Back to level ${b.level}</button>` : `<button class="btn-danger" id="play">Play level ${next}</button>`}</div>
            <p class="small">${total} of ${LEVELS * 3} stars · finish without hints or an extra tube for all three</p>
            <div class="levels">${Array.from({ length: LEVELS }, (_, i) => i + 1).map((n) => `<button data-n="${n}"${n > top ? " disabled" : ""} class="${n === next ? "next" : ""}" aria-label="Level ${n}">${n}<small>${progress.stars[n] ? "★".repeat(progress.stars[n]) : n > top ? "🔒" : "–"}</small></button>`).join("")}</div>`;
        popup.classList.remove("hidden");
        card.querySelector("#resume")?.addEventListener("click", () => popup.classList.add("hidden"));
        card.querySelector("#play")?.addEventListener("click", () => start(next));
        card.querySelectorAll<HTMLElement>("[data-n]").forEach((el) => el.addEventListener("click", () => start(Number(el.dataset.n))));
        popup.scrollTop = 0;
        const now = card.querySelector<HTMLElement>(".levels .next")!, list = now.parentElement!;
        list.scrollTop = now.offsetTop - list.offsetTop - 70;
    }

    $(shadow, "#undo").addEventListener("click", undo);
    $(shadow, "#restart").addEventListener("click", () => b && start(b.level));
    $(shadow, "#hint").addEventListener("click", hint);
    $(shadow, "#extra").addEventListener("click", extra);
    $(shadow, "#menu").addEventListener("click", () => { stopAnim(); if (b && !solved(b.tubes)) home(); });
    $(shadow, "#symbols").addEventListener("click", () => { stopAnim(); progress.symbols = !progress.symbols; storeKeep(PROGRESS, progress); if (b) draw(); });

    const onKey = (e: KeyboardEvent): void => {
        if (!b || !popup.classList.contains("hidden") || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
        if (e.code === "KeyU") undo();
        else if (e.code === "KeyR") start(b.level);
        else if (e.code === "KeyH") hint();
    };
    document.addEventListener("keydown", onKey);

    b = loadGame<Board>(BOARD);
    if (b) open(); else home();

    return () => {
        if (anim) anim.timers.forEach(clearTimeout);
        clearTimeout(winTimer);
        document.removeEventListener("keydown", onKey);
    };
}
