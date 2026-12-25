import { $ } from "../../src/dom";
import { perfFrom, reportSolve } from "../../shared/ranks";
import { playFail, playPop, playSuccess, playThud } from "../../shared/sound";
import { loadKeep, storeKeep } from "../../shared/keep-save";
import { loadGame, saveGame, clearGame } from "../../shared/saved-game";
import { EXIT_ROW, N, isSolved, makeLevel, range, solve, type Lot } from "./puzzle";
import LevelWorker from "./level.worker?worker";

// Traffic Jam: slide the cars and trucks along their lanes until the red car
// can drive out of the exit on the right. Every level is graded by a solver:
// it knows the fewest moves it can be done in, and stars go by how close you
// get. Levels are built in the background and kept, so each number is always
// the same puzzle.

const PROGRESS = "traffic-jam";
const LEVELS = "traffic-jam-levels";
const BOARD = "traffic-jam";
const COLORS = ["#2563eb", "#16a34a", "#f59e0b", "#7c3aed", "#0891b2", "#db2777", "#65a30d", "#ea580c", "#475569", "#0d9488", "#9333ea", "#ca8a04", "#4f46e5", "#be185d"];
const TRUCKS = ["#334155", "#0f766e", "#9a3412", "#1e3a8a", "#4d7c0f", "#6b21a8"];

interface Progress { reached: number; stars: Record<number, number> }
interface Level { lot: Lot; moves: number }
interface Board { n: number; lot: Lot; best: number; moves: number; helps: number; undo: Lot[] }

const TEMPLATE = `
<div class="page-shell">
    <h1>Traffic Jam</h1>
    <div class="wrap">
        <div class="top"><b id="level"></b><span id="moves"></span></div>
        <div class="lot-frame"><div class="lot" id="lot"><div class="exit" aria-hidden="true">EXIT ➜</div></div></div>
        <p id="message" role="status"></p>
        <div class="tools">
            <button id="undo">↶ Undo</button>
            <button id="restart">⟳ Restart</button>
            <button id="hint">💡 Hint</button>
            <button id="menu" class="btn-secondary">Levels</button>
        </div>
        <div class="game-popup" id="popup"><div class="game-popup-card" id="card"></div></div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const lotEl = $<HTMLDivElement>(shadow, "#lot");
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const card = $<HTMLDivElement>(shadow, "#card");
    const message = $<HTMLParagraphElement>(shadow, "#message");
    const levelEl = $<HTMLElement>(shadow, "#level");
    const movesEl = $<HTMLElement>(shadow, "#moves");
    const progress: Progress = loadKeep<Progress>(PROGRESS) ?? { reached: 1, stars: {} };
    const cache: Record<number, Level> = loadKeep<Record<number, Level>>(LEVELS) ?? {};

    let b: Board | null = null;
    let busy = false; // the red car is driving out
    let alive = true;
    const say = (t: string): void => { message.textContent = t; };
    const save = (): void => { storeKeep(PROGRESS, progress); };

    // --- Levels: from the cache, or built by the worker --------------------------

    let worker: Worker | null = null;
    const waiting = new Map<number, ((l: Level) => void)[]>();
    function build(n: number): Promise<Level> {
        if (cache[n]) return Promise.resolve(cache[n]);
        return new Promise((resolve) => {
            const list = waiting.get(n);
            if (list) { list.push(resolve); return; }
            waiting.set(n, [resolve]);
            try {
                worker ??= new LevelWorker();
                worker.onmessage = (e: MessageEvent<Level & { n: number }>) => {
                    const { n: done, lot, moves } = e.data;
                    cache[done] = { lot, moves };
                    storeKeep(LEVELS, cache);
                    waiting.get(done)?.forEach((f) => f(cache[done]));
                    waiting.delete(done);
                };
                worker.postMessage({ n });
            } catch {
                // No workers: build it here (a shorter search, so the page only pauses briefly).
                cache[n] = makeLevel(n, 1200);
                storeKeep(LEVELS, cache);
                waiting.get(n)?.forEach((f) => f(cache[n]));
                waiting.delete(n);
            }
        });
    }

    async function open(n: number): Promise<void> {
        popup.classList.add("hidden");
        if (!cache[n]) {
            lotEl.querySelectorAll(".car").forEach((el) => el.remove());
            levelEl.textContent = `Level ${n}`;
            movesEl.textContent = "";
            say("Building this level…");
        }
        const lvl = await build(n);
        if (!alive) return;
        b = { n, lot: lvl.lot.map((v) => ({ ...v })), best: lvl.moves, moves: 0, helps: 0, undo: [] };
        busy = false;
        say(n === 1 ? "Drag the cars along their lanes. Get the red car out!" : "");
        draw();
        persist();
        // Get the next one ready while this one is played.
        void build(n + 1);
    }

    function persist(): void {
        if (b) saveGame<Board>(BOARD, b);
    }

    // --- Drawing ---------------------------------------------------------------------

    function draw(): void {
        if (!b) return;
        levelEl.textContent = `Level ${b.n}`;
        movesEl.textContent = `Moves ${b.moves} · best ${b.best}`;
        lotEl.querySelectorAll(".car").forEach((el) => el.remove());
        let car = 0, truck = 0;
        b.lot.forEach((v, i) => {
            const el = document.createElement("div");
            el.className = `car ${v.horiz ? "h" : "v"}${i === 0 ? " red" : ""}${v.len === 3 ? " truck" : ""}`;
            el.dataset.i = String(i);
            el.style.left = `${(v.c * 100) / N}%`;
            el.style.top = `${(v.r * 100) / N}%`;
            el.style.width = `${((v.horiz ? v.len : 1) * 100) / N}%`;
            el.style.height = `${((v.horiz ? 1 : v.len) * 100) / N}%`;
            el.style.setProperty("--paint", i === 0 ? "#e11d48" : v.len === 3 ? TRUCKS[truck++ % TRUCKS.length] : COLORS[car++ % COLORS.length]);
            el.innerHTML = `<i class="body"></i><i class="glass"></i>`;
            lotEl.appendChild(el);
        });
    }

    // --- Moving ------------------------------------------------------------------------

    function apply(i: number, by: number): void {
        if (!b || !by) return;
        b.undo.push(b.lot.map((v) => ({ ...v })));
        if (b.undo.length > 200) b.undo.shift();
        const v = b.lot[i];
        if (v.horiz) v.c += by; else v.r += by;
        b.moves++;
        playPop();
        draw();
        persist();
        if (isSolved(b.lot)) win();
    }

    function win(): void {
        if (!b) return;
        busy = true;
        const done = b;
        const red = lotEl.querySelector<HTMLElement>(".car.red");
        if (red) { red.classList.add("leaving"); red.style.left = `${(N + 1) * 100 / N}%`; }
        const stars = Math.max(1, (done.moves <= done.best ? 3 : done.moves <= Math.ceil(done.best * 1.5) + 1 ? 2 : 1) - done.helps);
        progress.stars[done.n] = Math.max(progress.stars[done.n] ?? 0, stars);
        if (done.n >= progress.reached) progress.reached = done.n + 1;
        save();
        clearGame(BOARD);
        reportSolve("puzzlemania", "traffic-jam", perfFrom(650 + done.best * 18, done.best, done.moves + done.helps * 3), true);
        window.setTimeout(() => {
            if (!alive) return;
            playSuccess();
            showLevels(`Cleared! ${"★".repeat(stars)}${"☆".repeat(3 - stars)}`, `${done.moves} moves · the best possible is ${done.best}${done.helps ? ` · ${done.helps} hint${done.helps > 1 ? "s" : ""}` : ""}`, done.n + 1);
        }, 650);
    }

    let drag: { i: number; el: HTMLElement; x: number; y: number; cell: number; lo: number; hi: number; by: number } | null = null;
    lotEl.addEventListener("pointerdown", (e) => {
        const el = (e.target as HTMLElement).closest<HTMLElement>(".car");
        if (!el || !b || busy) return;
        const i = Number(el.dataset.i);
        const [lo, hi] = range(b.lot, i);
        drag = { i, el, x: e.clientX, y: e.clientY, cell: lotEl.clientWidth / N, lo, hi, by: 0 };
        el.setPointerCapture(e.pointerId);
        el.classList.add("held");
    });
    lotEl.addEventListener("pointermove", (e) => {
        if (!drag || !b) return;
        const v = b.lot[drag.i];
        const d = (v.horiz ? e.clientX - drag.x : e.clientY - drag.y) / drag.cell;
        drag.by = Math.max(drag.lo, Math.min(drag.hi, d));
        drag.el.style.transform = v.horiz ? `translateX(${drag.by * drag.cell}px)` : `translateY(${drag.by * drag.cell}px)`;
    });
    const drop = (): void => {
        if (!drag) return;
        const { i, el, by, lo, hi } = drag;
        drag = null;
        el.classList.remove("held");
        el.style.transform = "";
        let k = Math.round(by);
        // A quick tap on a car that can only go one way sends it all the way.
        if (Math.abs(by) < 0.05 && (lo === 0) !== (hi === 0)) k = lo || hi;
        if (k) apply(i, k);
        else if (lo === 0 && hi === 0) playThud();
    };
    lotEl.addEventListener("pointerup", drop);
    lotEl.addEventListener("pointercancel", drop);

    // --- Buttons -------------------------------------------------------------------------

    $<HTMLButtonElement>(shadow, "#undo").addEventListener("click", () => {
        if (!b || busy || !b.undo.length) return;
        b.lot = b.undo.pop()!;
        b.moves++;
        draw();
        persist();
    });
    $<HTMLButtonElement>(shadow, "#restart").addEventListener("click", () => { if (b && !busy) void open(b.n); });
    $<HTMLButtonElement>(shadow, "#hint").addEventListener("click", () => {
        if (!b || busy) return;
        const s = solve(b.lot);
        if (!s?.first) { playFail(); return; }
        b.helps++;
        const v = b.lot[s.first.i];
        const by = s.first.to - (v.horiz ? v.c : v.r);
        say(`Hint: ${s.moves} move${s.moves > 1 ? "s" : ""} from here (each hint costs a star)`);
        apply(s.first.i, by);
    });
    $<HTMLButtonElement>(shadow, "#menu").addEventListener("click", () => showLevels("Levels", b ? `You're on level ${b.n}` : "", b?.n ?? progress.reached));

    function showLevels(title: string, sub: string, next: number): void {
        const total = Object.values(progress.stars).reduce((a, s) => a + s, 0);
        const buttons = Array.from({ length: progress.reached }, (_, k) => {
            const n = k + 1, s = progress.stars[n] ?? 0;
            return `<button class="lv${n === next ? " active" : ""}" data-n="${n}">${n}<small>${s ? "★".repeat(s) : "·"}</small></button>`;
        }).join("");
        card.innerHTML = `<p class="big">${title}</p><p class="small">${sub}</p>
            <button class="btn-danger" data-n="${next}">${next > (b?.n ?? 0) && title !== "Levels" ? "Next level" : "Play"}</button>
            <p class="small">${total} ★ collected · levels get harder as you go</p>
            <div class="lv-grid">${buttons}</div>`;
        card.querySelectorAll<HTMLElement>("[data-n]").forEach((el) => el.addEventListener("click", () => void open(Number(el.dataset.n))));
        popup.classList.remove("hidden");
        card.querySelector(".lv.active")?.scrollIntoView({ block: "nearest" });
    }

    // Start: carry on a board from before a reload, or open the furthest level.
    const saved = loadGame<Board>(BOARD);
    if (saved && Array.isArray(saved.lot) && saved.lot.length && !isSolved(saved.lot)) {
        b = saved;
        draw();
        void build(b.n + 1);
    } else void open(Math.max(1, progress.reached));

    Object.defineProperty(lotEl, "probe", { value: () => ({ n: b?.n, moves: b?.moves, best: b?.best, lot: b?.lot, busy, exitRow: EXIT_ROW }) });
    Object.defineProperty(lotEl, "move", { value: (i: number, by: number) => apply(i, by) });

    return () => {
        alive = false;
        worker?.terminate();
    };
}
