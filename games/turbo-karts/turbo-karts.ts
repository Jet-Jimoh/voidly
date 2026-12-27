import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { wireDifficultyButtons, type Difficulty } from "../../shared/difficulty";
import { createTouchPad } from "../../shared/touch-pad";
import { createPause } from "../../shared/pause";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { generateTrack, medalFor, MEDAL_ICON, SCENERY, seeded, TRACKS, trialKey, type Sample, type Scenery, type TrackDef } from "./track";
import { shadeColor, texture } from "../../shared/realism";
import { markComplete } from "../../src/completion";

// Top-down kart racing: a cup of 4 races, 3 laps each, 6 karts. Karts
// accelerate on their own; steer, brake, and hold drift through corners to
// charge a boost (blue, then orange). Item boxes give Nitro, Oil Slicks,
// Bumper Balls, Homing Bolts and Shields (karts further back get better
// ones). Points per finish build the cup standings, saved between races.
// The Turbo and Storm Cups run on eight named tracks; the Mystery Cup makes
// up four new ones. Time Trial is you alone on a named track, no items,
// against the clock: medals, and a best time that goes on the leaderboards.

const CANVAS_W = 800;
const CANVAS_H = 500;
const STEP_MS = 1000 / 60;
const SCALE = 1.5; // generated tracks, enlarged
const HW = 52; // road half-width: walls stand right at the edge
const WALL = HW - 10; // how far a kart's centre can get from the centreline (its body touches the wall)
const LAPS = 3;
const RACES = 4;
const POINTS = [15, 12, 10, 8, 6, 4];
const MAX_SPEED = 6.2;
const ACCEL = 0.13;
const BRAKE = 0.32;
const TURN = 0.052;
const PLAYER_TURN = 0.72; // your kart steers a bit lighter than the bots' full lock
const SPIN_FRAMES = 55;
const SAVE_ID = "turbo-karts";
const TALLY_KEY = "ai-games:turbo-karts:cups";
/** Cups won, by cup (achievements read this). */
const CUPS_KEY = "voidly-progress:turbo-karts:cups";

const BOT_SKILL: Record<Difficulty, number> = { easy: 0.86, medium: 0.94, hard: 1.0 };

type ItemKind = "nitro" | "oil" | "bumper" | "bolt" | "shield";
const ITEM_LABEL: Record<ItemKind, string> = { nitro: "Nitro", oil: "Oil Slick", bumper: "Bumper Ball", bolt: "Homing Bolt", shield: "Shield" };
const ITEM_ICON: Record<ItemKind, string> = { nitro: "🔥", oil: "🛢️", bumper: "⚫", bolt: "⚡", shield: "🛡️" };

const DRIVERS = [
    { name: "You", color: "#3b82f6", light: "#93c5fd" },
    { name: "Blaze", color: "#ef4444", light: "#fca5a5" },
    { name: "Mint", color: "#10b981", light: "#6ee7b7" },
    { name: "Volt", color: "#eab308", light: "#fde047" },
    { name: "Plum", color: "#a855f7", light: "#d8b4fe" },
    { name: "Coral", color: "#f97316", light: "#fdba74" },
];

interface Kart {
    id: number;
    x: number;
    y: number;
    heading: number;
    moveAngle: number; // direction of travel (lags heading while drifting)
    speed: number;
    idx: number; // nearest track sample
    lap: number;
    halfway: boolean;
    finished: boolean;
    finishOrder: number;
    item: ItemKind | null;
    boost: number; // frames of boost left
    spin: number; // frames of spin-out left
    shield: number;
    drift: 0 | 1 | -1;
    driftCharge: number;
    lane: number; // bots' preferred offset from the centerline
    itemTimer: number; // bots: delay before using an item
}

interface Box { x: number; y: number; respawn: number }
interface Hazard { kind: "oil"; x: number; y: number; life: number; owner: number }
interface Shot { kind: "bumper" | "bolt"; x: number; y: number; vx: number; vy: number; life: number; owner: number; target: number }
interface Spark { x: number; y: number; vx: number; vy: number; life: number; color: string }

type CupId = "turbo" | "storm" | "mystery";
type EventId = CupId | "trial";
const EVENTS: { id: EventId; label: string; about: string }[] = [
    { id: "turbo", label: "🏆 Turbo Cup", about: "4 races on the easier named tracks, 3 laps each." },
    { id: "storm", label: "⛈️ Storm Cup", about: "4 races on the twistiest named tracks, 3 laps each." },
    { id: "mystery", label: "❓ Mystery Cup", about: "4 races on brand-new tracks nobody has seen, 3 laps each." },
    { id: "trial", label: "⏱️ Time Trial", about: "You against the clock: 3 laps, no items. Drift for boosts!" },
];
const cupName = (id: CupId): string => EVENTS.find((e) => e.id === id)!.label.replace(/^\S+ /, "");

/** Saves from before the named cups have no `cup`: those were random tracks. */
interface Saved { race: number; points: number[]; difficulty: Difficulty; cup?: CupId }

/** 1:02.35 */
const clockText = (secs: number): string => `${Math.floor(secs / 60)}:${(Math.floor((secs % 60) * 100) / 100).toFixed(2).padStart(5, "0")}`;

export function nearestSample(track: Sample[], x: number, y: number, hint: number, window = 40): number {
    const N = track.length;
    let best = hint, bd = Infinity;
    for (let k = -window; k <= window; k++) {
        const i = (hint + k + N) % N;
        const d = (track[i].x - x) ** 2 + (track[i].y - y) ** 2;
        if (d < bd) { bd = d; best = i; }
    }
    return best;
}

function fullNearest(track: Sample[], x: number, y: number): number {
    let best = 0, bd = Infinity;
    for (let i = 0; i < track.length; i++) {
        const d = (track[i].x - x) ** 2 + (track[i].y - y) ** 2;
        if (d < bd) { bd = d; best = i; }
    }
    return best;
}

function angleDiff(a: number, b: number): number {
    let d = (b - a) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Turbo Karts</h1>
    <p id="hint">←/→ steer · ↓ brake · hold Space/Shift to drift &amp; boost · E / Enter to use an item</p>
    <p id="status">Cup race 1 of ${RACES}</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage"></p>
                <div id="standings" class="standings"></div>
                <p id="tally" class="high-score"></p>
                <div class="popup-buttons">
                    <button id="actionBtn" class="btn-danger">Start Cup</button>
                    <button id="newCupBtn" class="hidden">New Cup</button>
                </div>
            </div>
        </div>
    </div>
    <div class="controls-row" id="eventRow">
        ${EVENTS.map((e) => `<button type="button" class="mode-btn" data-event="${e.id}">${e.label}</button>`).join("")}
    </div>
    <div class="controls-row track-row hidden" id="trackRow">
        <button type="button" class="mode-btn" id="prevTrack" aria-label="Previous track">‹</button>
        <div class="track-card" aria-live="polite"><b id="trackName"></b><small id="trackBest"></small></div>
        <button type="button" class="mode-btn" id="nextTrack" aria-label="Next track">›</button>
    </div>
    <div class="controls-row" id="difficultyRow">
        <button id="diffEasyBtn" class="mode-btn">Easy</button>
        <button id="diffMediumBtn" class="mode-btn">Medium</button>
        <button id="diffHardBtn" class="mode-btn">Hard</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render());
    const wrap = $<HTMLDivElement>(shadow, ".canvas-wrap");
    const pause = createPause(shadow, wrap, { isActive: () => racing });
    const statusEl = $<HTMLParagraphElement>(shadow, "#status");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const standingsEl = $<HTMLDivElement>(shadow, "#standings");
    const tallyEl = $<HTMLParagraphElement>(shadow, "#tally");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const newCupBtn = $<HTMLButtonElement>(shadow, "#newCupBtn");

    const eventRow = $<HTMLDivElement>(shadow, "#eventRow");
    const trackRow = $<HTMLDivElement>(shadow, "#trackRow");
    const difficultyRow = $<HTMLDivElement>(shadow, "#difficultyRow");
    const trackNameEl = $<HTMLElement>(shadow, "#trackName");
    const trackBestEl = $<HTMLElement>(shadow, "#trackBest");

    let difficulty: Difficulty = "medium";
    let event: EventId = "turbo";
    let trialIndex = 0;
    /** The named track on screen (null on a made-up one). */
    let def: TrackDef | null = null;
    let scenery: Scenery = SCENERY.meadow;
    let raceFrames = 0; // since GO
    let lapStart = 0;
    let bestLap = 0;
    let track: Sample[] = [];
    let trees: { x: number; y: number; r: number }[] = [];
    let boxes: Box[] = [];
    let karts: Kart[] = [];
    let hazards: Hazard[] = [];
    let shots: Shot[] = [];
    let sparks: Spark[] = [];
    let race = 0;
    let points = [0, 0, 0, 0, 0, 0];
    let racing = false;
    let countdown = 0;
    let finishCount = 0;
    let afterPlayerFinish = 0;
    let afterBotsFinish = 0;
    // "?demo" in the address: your kart drives itself (handy for watching races).
    const demo = typeof location !== "undefined" && location.search.includes("demo");
    if (demo) (window as unknown as { __karts: () => unknown }).__karts = () => ({ karts, N: track.length, countdown, racing, secs: raceFrames / 60, event, track: def?.id });
    // Camera: follows your kart and turns with it, so your kart always faces up the screen.
    let cam = { x: 0, y: 0, a: -Math.PI / 2 };
    let frameNo = 0;
    let message: { text: string; t: number } | null = null;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    const input = { left: false, right: false, brake: false, drift: false, item: false };
    let stick = { x: 0, y: 0 };

    const highlightDifficulty = wireDifficultyButtons(
        {
            easy: $<HTMLButtonElement>(shadow, "#diffEasyBtn"),
            medium: $<HTMLButtonElement>(shadow, "#diffMediumBtn"),
            hard: $<HTMLButtonElement>(shadow, "#diffHardBtn"),
        },
        (next) => {
            if (racing) return; // not mid-race
            difficulty = next;
            highlightDifficulty(difficulty);
            showTally();
        }
    );

    function loadTally(): Record<string, number> {
        try { return JSON.parse(localStorage.getItem(TALLY_KEY) || "{}"); } catch { return {}; }
    }
    function showTally(): void {
        const t = loadTally();
        tallyEl.textContent = event === "trial" ? "" : `Cups won (${difficulty}): ${t[difficulty] ?? 0}`;
    }

    /** Which named track the next race is on (null: make one up). */
    function nextDef(): TrackDef | null {
        if (event === "trial") return TRACKS[trialIndex];
        if (event === "mystery") return null;
        return TRACKS[(event === "storm" ? RACES : 0) + race];
    }

    function showTrackCard(): void {
        const d = TRACKS[trialIndex], best = getHighScore(trialKey(d)), medal = medalFor(d, best);
        trackNameEl.textContent = `${d.icon} ${d.name}`;
        const goal = medal === "gold" ? null : medal === "silver" ? "gold" : medal === "bronze" ? "silver" : "bronze";
        trackBestEl.textContent = `${best === null ? "No time yet" : `Best ${clockText(best)}${medal ? " " + MEDAL_ICON[medal] : ""}`}${goal ? ` · ${MEDAL_ICON[goal]} at ${clockText(d.medals[goal])}` : ""}`;
    }

    /** The menu before a cup or a time trial, with the track behind it. */
    function showMenu(): void {
        const about = EVENTS.find((e) => e.id === event)!;
        eventRow.querySelectorAll<HTMLElement>("[data-event]").forEach((b) => b.classList.toggle("active", b.dataset.event === event));
        trackRow.classList.toggle("hidden", event !== "trial");
        difficultyRow.classList.toggle("hidden", event === "trial");
        popupMessageEl.textContent = `${about.label}: ${about.about}`;
        standingsEl.innerHTML = event === "turbo" || event === "storm" ? `<div class="track-list">${TRACKS.slice(event === "storm" ? RACES : 0, event === "storm" ? RACES * 2 : RACES).map((d) => `<span>${d.icon} ${d.name}</span>`).join("")}</div>` : "";
        actionBtn.textContent = event === "trial" ? "Start Trial" : "Start Cup";
        newCupBtn.classList.add("hidden");
        statusEl.textContent = event === "trial" ? "Time Trial" : `${cupName(event)}: race 1 of ${RACES}`;
        showTrackCard();
        showTally();
        preview();
    }

    function preview(): void {
        buildTrack();
        karts = [];
        hazards = [];
        shots = [];
        sparks = [];
        cam = { x: track[0].x, y: track[0].y, a: Math.atan2(track[0].ty, track[0].tx) };
        render();
    }

    /** Hides the pickers while driving, so a stray tap can't change anything. */
    function lockRows(locked: boolean): void {
        for (const row of [eventRow, trackRow, difficultyRow]) row.classList.toggle("locked", locked);
    }

    // --- Track ------------------------------------------------------------

    function buildTrack(): void {
        def = nextDef();
        const looks = Object.values(SCENERY);
        scenery = def?.scenery ?? looks[Math.floor(Math.random() * looks.length)];
        const rand = def ? seeded(def.seed + 1000) : Math.random; // trees stay put on named tracks
        track = generateTrack(def ? seeded(def.seed) : Math.random).map((s) => ({ x: s.x * SCALE, y: s.y * SCALE, tx: s.tx, ty: s.ty }));
        const N = track.length;
        boxes = [];
        if (event !== "trial") for (const f of [0.22, 0.5, 0.78]) {
            const s = track[Math.floor(N * f)];
            const nx = -s.ty, ny = s.tx;
            for (const off of [-30, -10, 10, 30]) boxes.push({ x: s.x + nx * off, y: s.y + ny * off, respawn: 0 });
        }
        // Scenery trees, kept well clear of the course.
        trees = [];
        const W = 2200 * SCALE, H = 1400 * SCALE;
        for (let i = 0; i < 900 && trees.length < 160; i++) {
            const x = rand() * W, y = rand() * H;
            const near = fullNearest(track, x, y);
            if (Math.hypot(track[near].x - x, track[near].y - y) < HW + 40) continue;
            trees.push({ x, y, r: 10 + rand() * 12 });
        }
    }

    function distFromCenter(k: { x: number; y: number }, idx: number): { d: number; nx: number; ny: number } {
        const s = track[idx];
        const dx = k.x - s.x, dy = k.y - s.y;
        const side = dx * -s.ty + dy * s.tx; // signed lateral offset
        return { d: side, nx: -s.ty, ny: s.tx };
    }

    function progressOf(k: Kart): number {
        return k.lap * track.length + k.idx;
    }

    /** Race order: finishers by finish order, then by distance covered. */
    function order(): Kart[] {
        return [...karts].sort((a, b) => {
            if (a.finished || b.finished) return (a.finished ? a.finishOrder : 99) - (b.finished ? b.finishOrder : 99);
            return progressOf(b) - progressOf(a);
        });
    }

    // --- Race lifecycle -------------------------------------------------------

    function startRace(): void {
        buildTrack();
        const N = track.length;
        // Grid: two columns behind the line, you start at the back (alone in a time trial).
        const field = event === "trial" ? DRIVERS.slice(0, 1) : DRIVERS;
        karts = field.map((_, i) => {
            const slot = field.length - 1 - i; // player (i=0) gets the last slot
            const s = track[(N - 8 - Math.floor(slot / 2) * 9) % N];
            const off = slot % 2 === 0 ? -18 : 18;
            const heading = Math.atan2(s.ty, s.tx);
            return {
                id: i, x: s.x - s.ty * off, y: s.y + s.tx * off, heading, moveAngle: heading, speed: 0,
                idx: (N - 8 - Math.floor(slot / 2) * 9) % N, lap: -1, halfway: false, finished: false, finishOrder: 0,
                item: null, boost: 0, spin: 0, shield: 0, drift: 0, driftCharge: 0,
                lane: (Math.random() - 0.5) * 50, itemTimer: 0,
            };
        });
        hazards = [];
        shots = [];
        sparks = [];
        finishCount = 0;
        afterPlayerFinish = 0;
        afterBotsFinish = 0;
        countdown = 200;
        raceFrames = lapStart = bestLap = 0;
        message = null;
        input.item = false;
        racing = true;
        lockRows(true);
        popupEl.classList.add("hidden");
        cam = { x: karts[0].x, y: karts[0].y, a: karts[0].heading };
        const where = def ? `${def.icon} ${def.name}` : "Mystery track";
        statusEl.textContent = event === "trial" ? `Time Trial · ${where}` : `${cupName(event)}: race ${race + 1} of ${RACES} · ${where}`;
        lastTime = 0;
        accumulator = 0;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(frame);
    }

    function finishTrial(): void {
        racing = false;
        lockRows(false);
        const d = TRACKS[trialIndex], secs = Math.round((karts[0].finishOrder / 60) * 100) / 100;
        const before = getHighScore(trialKey(d));
        const { isNewRecord } = updateHighScore(trialKey(d), secs, "min");
        const medal = medalFor(d, secs);
        popupMessageEl.textContent = `${medal ? MEDAL_ICON[medal] + " " : ""}${d.name}: ${clockText(secs)}${isNewRecord ? (before === null ? "" : ` · new best, ${(before - secs).toFixed(2)}s faster!`) : ` · best ${clockText(before!)}`}`;
        standingsEl.innerHTML = `<div class="track-list"><span>Fastest lap ${clockText(bestLap / 60)}</span>${(["gold", "silver", "bronze"] as const).map((m) => `<span>${MEDAL_ICON[m]} ${clockText(d.medals[m])}</span>`).join("")}</div>`;
        actionBtn.textContent = "Race Again";
        statusEl.textContent = "Time Trial";
        showTrackCard();
        popupEl.classList.remove("hidden");
    }

    function finishRace(): void {
        if (event === "trial") return finishTrial();
        racing = false;
        lockRows(false);
        const final = order();
        final.forEach((k, place) => { points[k.id] += POINTS[place]; });
        race++;
        const youPlace = final.findIndex((k) => k.id === 0) + 1;
        const cupOver = race >= RACES;
        renderStandings(final);
        if (cupOver) {
            clearGame(SAVE_ID);
            const cup = points.map((p, id) => ({ p, id })).sort((a, b) => b.p - a.p);
            const youRank = cup.findIndex((c) => c.id === 0) + 1;
            if (youRank === 1) {
                const t = loadTally();
                t[difficulty] = (t[difficulty] ?? 0) + 1;
                try { localStorage.setItem(TALLY_KEY, JSON.stringify(t)); } catch { /* ignore */ }
                try {
                    const won = JSON.parse(localStorage.getItem(CUPS_KEY) || "{}") as Record<string, number>;
                    won[event] = (won[event] ?? 0) + 1;
                    localStorage.setItem(CUPS_KEY, JSON.stringify(won));
                } catch { /* storage unavailable */ }
                playSuccess();
                markComplete();
            } else playFail();
            popupMessageEl.textContent = youRank === 1 ? `🏆 You won the ${cupName(event)}!` : `Cup over: you finished ${ordinal(youRank)} overall.`;
            actionBtn.textContent = "New Cup";
            newCupBtn.classList.add("hidden");
            race = 0;
            points = [0, 0, 0, 0, 0, 0];
        } else {
            saveGame<Saved>(SAVE_ID, { race, points, difficulty, cup: event });
            const next = nextDef();
            popupMessageEl.textContent = `You finished ${ordinal(youPlace)}!${next ? ` Next: ${next.icon} ${next.name}` : ""}`;
            actionBtn.textContent = `Race ${race + 1}`;
            newCupBtn.classList.remove("hidden");
            if (youPlace <= 3) playSuccess();
        }
        showTally();
        popupEl.classList.remove("hidden");
    }

    function ordinal(n: number): string {
        return `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;
    }

    function renderStandings(final: Kart[] | null): void {
        const rows = points
            .map((p, id) => ({ id, p }))
            .sort((a, b) => b.p - a.p)
            .map((r, i) => {
                const d = DRIVERS[r.id];
                const racePlace = final ? final.findIndex((k) => k.id === r.id) : -1;
                return `<div class="st-row${r.id === 0 ? " you" : ""}"><span>${i + 1}.</span><span class="st-dot" style="background:${d.color}"></span><span class="st-name">${d.name}</span><span>${racePlace >= 0 ? `+${POINTS[racePlace]}` : ""}</span><span class="st-pts">${r.p} pts</span></div>`;
            })
            .join("");
        standingsEl.innerHTML = rows;
    }

    // --- Physics ---------------------------------------------------------------

    function hit(k: Kart): void {
        if (k.shield > 0) {
            k.shield = 0;
            return;
        }
        k.spin = SPIN_FRAMES;
        k.speed *= 0.35;
        k.drift = 0;
        k.driftCharge = 0;
        if (k.id === 0) playFail();
    }

    function useItem(k: Kart): void {
        const item = k.item;
        if (!item) return;
        k.item = null;
        const fx = Math.cos(k.heading), fy = Math.sin(k.heading);
        if (item === "nitro") k.boost = 75;
        else if (item === "shield") k.shield = 420;
        else if (item === "oil") hazards.push({ kind: "oil", x: k.x - fx * 26, y: k.y - fy * 26, life: 60 * 30, owner: k.id });
        else if (item === "bumper") shots.push({ kind: "bumper", x: k.x + fx * 22, y: k.y + fy * 22, vx: fx * 9.5, vy: fy * 9.5, life: 300, owner: k.id, target: -1 });
        else if (item === "bolt") {
            const ord = order();
            const place = ord.findIndex((o) => o.id === k.id);
            const target = place > 0 ? ord[place - 1].id : -1;
            shots.push({ kind: "bolt", x: k.x + fx * 22, y: k.y + fy * 22, vx: fx * 8, vy: fy * 8, life: 360, owner: k.id, target });
        }
        if (k.id === 0) playPop();
    }

    function rollItem(k: Kart): ItemKind {
        const ord = order();
        const place = ord.findIndex((o) => o.id === k.id) / (karts.length - 1); // 0 = leader, 1 = last
        const w: [ItemKind, number][] = [
            ["nitro", 2 + place * 3],
            ["oil", 4 - place * 3],
            ["bumper", 3 - place * 0.5],
            ["shield", 2 - place],
            ["bolt", 0.3 + place * 3.5],
        ];
        const total = w.reduce((a, [, x]) => a + x, 0);
        let r = Math.random() * total;
        for (const [kind, x] of w) {
            r -= x;
            if (r <= 0) return kind;
        }
        return "nitro";
    }

    function stepKart(k: Kart, steer: number, brake: boolean, drift: boolean, skill: number): void {
        const N = track.length;
        if (k.spin > 0) {
            k.spin--;
            k.speed *= 0.96;
            // Spin out, then come round to face straight down the track.
            const ahead = track[(k.idx + 6) % N];
            const straight = Math.atan2(ahead.y - k.y, ahead.x - k.x);
            if (k.spin > 15) k.heading += 0.25;
            else k.heading += angleDiff(k.heading, straight) * 0.3;
            if (k.spin === 0) {
                k.heading = straight;
                k.moveAngle = straight;
            }
        } else {
            // Drift: start by holding drift while steering at speed; locked to that side.
            if (drift && k.drift === 0 && Math.abs(steer) > 0.3 && k.speed > 3.2) k.drift = steer > 0 ? 1 : -1;
            if (k.drift !== 0 && (!drift || k.speed < 2.2)) {
                // Release: cash in the charge.
                if (k.driftCharge > 110) k.boost = Math.max(k.boost, 80);
                else if (k.driftCharge > 55) k.boost = Math.max(k.boost, 42);
                k.drift = 0;
                k.driftCharge = 0;
            }
            const speedFactor = Math.min(1, k.speed / 3) * (k.id === 0 ? PLAYER_TURN : 1);
            if (k.drift !== 0) {
                // Steering tightens or widens the drift but can't flip it.
                const tight = 0.6 + 0.4 * (steer * k.drift);
                k.heading += k.drift * TURN * 1.15 * (0.55 + tight * 0.6) * speedFactor;
                k.driftCharge += 1 + (steer * k.drift > 0.3 ? 0.6 : 0);
            } else {
                k.heading += steer * TURN * speedFactor * (k.speed < 0 ? -1 : 1);
            }
            // Speed: auto-accelerate, brake, boost.
            const cap = MAX_SPEED * skill * (k.boost > 0 ? 1.38 : 1);
            if (brake) k.speed -= BRAKE;
            else if (k.speed < cap) k.speed = Math.min(cap, k.speed + (k.boost > 0 ? 0.45 : ACCEL));
            else k.speed = Math.max(cap, k.speed - 0.18);
            k.speed = Math.max(-1.5, k.speed);
        }
        if (k.boost > 0) k.boost--;
        if (k.shield > 0) k.shield--;
        // Travel direction follows the heading quickly, or loosely while drifting.
        const grip = k.drift !== 0 ? 0.075 : k.spin > 0 ? 0.02 : 0.32;
        k.moveAngle += angleDiff(k.moveAngle, k.heading) * grip;
        k.x += Math.cos(k.moveAngle) * k.speed;
        k.y += Math.sin(k.moveAngle) * k.speed;
        // Track position, laps.
        const prevIdx = k.idx;
        k.idx = nearestSample(track, k.x, k.y, k.idx);
        if (k.idx > N * 0.45 && k.idx < N * 0.55) k.halfway = true;
        if (prevIdx > N * 0.85 && k.idx < N * 0.15) {
            if (k.halfway || k.lap < 0) {
                k.lap++;
                k.halfway = false;
                if (k.id === 0) {
                    if (k.lap > 0 && !k.finished) {
                        const lap = raceFrames - lapStart;
                        bestLap = bestLap ? Math.min(bestLap, lap) : lap;
                    }
                    lapStart = k.lap <= 0 ? 0 : raceFrames; // the first lap counts from GO
                }
                if (k.lap >= LAPS && !k.finished) {
                    k.finished = true;
                    k.finishOrder = event === "trial" ? raceFrames : ++finishCount;
                    if (k.id === 0) {
                        afterPlayerFinish = 1;
                        message = { text: event === "trial" ? clockText(raceFrames / 60) : `Finished ${ordinal(k.finishOrder)}!`, t: 0 };
                    }
                } else if (k.id === 0 && k.lap === LAPS - 1) message = { text: "Final lap!", t: 0 };
            }
        } else if (prevIdx < N * 0.15 && k.idx > N * 0.85 && k.lap >= 0) {
            // Driving backwards over the line doesn't count.
            k.lap--;
        }
        // Walls at the road edge: push back in and scrape along them.
        const { d, nx, ny } = distFromCenter(k, k.idx);
        if (Math.abs(d) > WALL) {
            const push = Math.abs(d) - WALL;
            k.x -= nx * Math.sign(d) * push;
            k.y -= ny * Math.sign(d) * push;
            const s = track[k.idx];
            const along = Math.cos(k.moveAngle) * s.tx + Math.sin(k.moveAngle) * s.ty >= 0 ? 1 : -1;
            const wallDir = Math.atan2(s.ty * along, s.tx * along);
            // The harder you hit (more head-on), the more speed you lose.
            const hit = Math.abs(Math.sin(angleDiff(k.moveAngle, wallDir)));
            k.moveAngle += angleDiff(k.moveAngle, wallDir) * 0.6;
            k.speed *= 0.96 - hit * 0.3;
            if (k.id === 0 && hit > 0.25 && frameNo % 8 === 0) playPop();
        }
        // Sparks
        if (k.drift !== 0 && frameNo % 2 === 0) {
            const color = k.driftCharge > 110 ? "#fb923c" : k.driftCharge > 55 ? "#60a5fa" : "#e5e7eb";
            for (const side of [-1, 1]) {
                const bx = k.x - Math.cos(k.heading) * 10 + -Math.sin(k.heading) * 7 * side;
                const by = k.y - Math.sin(k.heading) * 10 + Math.cos(k.heading) * 7 * side;
                sparks.push({ x: bx, y: by, vx: (Math.random() - 0.5) * 2, vy: (Math.random() - 0.5) * 2, life: 14, color });
            }
        }
        if (k.boost > 0 && frameNo % 2 === 0) {
            sparks.push({ x: k.x - Math.cos(k.heading) * 14, y: k.y - Math.sin(k.heading) * 14, vx: -Math.cos(k.heading) * 2, vy: -Math.sin(k.heading) * 2, life: 12, color: "#f97316" });
        }
    }

    /** Bot driving: aim down the road ahead (with a personal lane), slow for corners, use items. */
    function botControl(k: Kart): { steer: number; brake: boolean } {
        const N = track.length;
        const look = Math.round(10 + Math.max(0, k.speed) * 2.2);
        const s = track[(k.idx + look) % N];
        // Dodge oil slicks just ahead.
        let lane = k.lane;
        for (const h of hazards) {
            const ahead = (h.x - k.x) * Math.cos(k.heading) + (h.y - k.y) * Math.sin(k.heading);
            if (ahead > 0 && ahead < 120 && Math.hypot(h.x - k.x, h.y - k.y) < 120) {
                const side = (h.x - s.x) * -s.ty + (h.y - s.y) * s.tx;
                lane = side > 0 ? side - 40 : side + 40;
            }
        }
        lane = Math.max(-HW + 14, Math.min(HW - 14, lane));
        const tx = s.x - s.ty * lane, ty = s.y + s.tx * lane;
        const want = Math.atan2(ty - k.y, tx - k.x);
        const steer = Math.max(-1, Math.min(1, angleDiff(k.heading, want) * 3));
        // Corner speed: how much the road turns over the next stretch.
        const a = track[(k.idx + 6) % N], b = track[(k.idx + 32) % N];
        const turn = 1 - (a.tx * b.tx + a.ty * b.ty); // 0 straight .. 2 hairpin
        const cornerSpeed = MAX_SPEED * Math.max(0.42, 1 - turn * 0.55);
        const brake = k.speed > cornerSpeed + 0.3;
        // Items
        if (k.item) {
            k.itemTimer--;
            if (k.itemTimer <= 0) {
                const ord = order();
                const place = ord.findIndex((o) => o.id === k.id);
                let use = false;
                if (k.item === "nitro" || k.item === "shield" || k.item === "bolt") use = true;
                else if (k.item === "oil") use = place < karts.length - 1 && karts.some((o) => o.id !== k.id && Math.hypot(o.x - k.x, o.y - k.y) < 160);
                else if (k.item === "bumper") use = karts.some((o) => {
                    if (o.id === k.id) return false;
                    const dx = o.x - k.x, dy = o.y - k.y, dist = Math.hypot(dx, dy);
                    return dist < 320 && Math.abs(angleDiff(k.heading, Math.atan2(dy, dx))) < 0.2;
                });
                if (use) useItem(k);
                else k.itemTimer = 20;
            }
        }
        return { steer, brake };
    }

    function step(): void {
        frameNo++;
        if (message && ++message.t > 120) message = null;
        if (countdown > 0) {
            countdown--;
            if (countdown === 0) message = { text: "GO!", t: 60 };
            return;
        }
        raceFrames++;
        const player = karts[0];
        const leaderProg = Math.max(...karts.map(progressOf));
        for (const k of karts) {
            if (k.finished && k.id !== 0) {
                // Finished bots cruise along.
                stepKart(k, botControl(k).steer, false, false, 0.7);
                continue;
            }
            if (k.id === 0) {
                if (k.finished) {
                    stepKart(k, botControl(k).steer, false, false, 0.7);
                    continue;
                }
                if (demo) {
                    const c = botControl(k);
                    stepKart(k, c.steer, c.brake, false, 1);
                    continue;
                }
                const steer = stick.x !== 0 ? stick.x : (input.right ? 1 : 0) - (input.left ? 1 : 0);
                stepKart(k, steer, input.brake || stick.y > 0.6, input.drift, 1);
                if (input.item) {
                    input.item = false;
                    useItem(k);
                }
            } else {
                const c = botControl(k);
                // Light rubber-banding keeps the pack in play.
                const gap = (progressOf(k) - progressOf(player)) / track.length;
                const band = gap < -0.15 ? 1.05 : gap > 0.2 ? 0.95 : 1;
                stepKart(k, c.steer, c.brake, false, BOT_SKILL[difficulty] * band);
            }
        }
        void leaderProg;
        // Kart-to-kart bumps
        for (let i = 0; i < karts.length; i++) {
            for (let j = i + 1; j < karts.length; j++) {
                const a = karts[i], b = karts[j];
                const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
                if (d > 0 && d < 20) {
                    const push = (20 - d) / 2;
                    a.x -= (dx / d) * push;
                    a.y -= (dy / d) * push;
                    b.x += (dx / d) * push;
                    b.y += (dy / d) * push;
                }
            }
        }
        // Item boxes
        for (const box of boxes) {
            if (box.respawn > 0) { box.respawn--; continue; }
            for (const k of karts) {
                if (Math.hypot(k.x - box.x, k.y - box.y) < 18) {
                    box.respawn = 180;
                    if (!k.item) {
                        k.item = rollItem(k);
                        k.itemTimer = 30 + Math.random() * 90;
                        if (k.id === 0) playPop();
                    }
                    break;
                }
            }
        }
        // Hazards
        for (const h of hazards) {
            h.life--;
            for (const k of karts) {
                if (h.life > 0 && k.spin <= 0 && Math.hypot(k.x - h.x, k.y - h.y) < 16 && !(k.id === h.owner && h.life > 60 * 30 - 40)) {
                    hit(k);
                    h.life = 0;
                }
            }
        }
        hazards = hazards.filter((h) => h.life > 0);
        // Projectiles
        for (const sh of shots) {
            sh.life--;
            if (sh.kind === "bolt" && sh.target >= 0) {
                const tgt = karts[sh.target];
                const want = Math.atan2(tgt.y - sh.y, tgt.x - sh.x);
                const cur = Math.atan2(sh.vy, sh.vx);
                const na = cur + Math.max(-0.12, Math.min(0.12, angleDiff(cur, want)));
                sh.vx = Math.cos(na) * 8.5;
                sh.vy = Math.sin(na) * 8.5;
            }
            sh.x += sh.vx;
            sh.y += sh.vy;
            // Bounce off the tire wall
            const idx = fullNearest(track, sh.x, sh.y);
            const { d, nx, ny } = distFromCenter(sh, idx);
            if (Math.abs(d) > WALL - 6) {
                const sn = Math.sign(d);
                const dot = sh.vx * nx * sn + sh.vy * ny * sn;
                sh.vx -= 2 * dot * nx * sn;
                sh.vy -= 2 * dot * ny * sn;
                sh.x -= nx * sn * (Math.abs(d) - WALL + 6);
                sh.y -= ny * sn * (Math.abs(d) - WALL + 6);
            }
            for (const k of karts) {
                if (sh.life <= 0) break;
                if (k.id === sh.owner && sh.life > 285) continue;
                if (Math.hypot(k.x - sh.x, k.y - sh.y) < 16) {
                    hit(k);
                    sh.life = 0;
                }
            }
        }
        shots = shots.filter((s) => s.life > 0);
        for (const sp of sparks) { sp.x += sp.vx; sp.y += sp.vy; sp.life--; }
        sparks = sparks.filter((s) => s.life > 0);
        // Race end: everyone done, or a few seconds after you cross the line.
        if (afterPlayerFinish > 0) afterPlayerFinish++;
        if (event === "trial") {
            // A time trial ends shortly after you cross the line, and only then.
            if (afterPlayerFinish > 75) finishRace();
        } else {
            // If you're still out there long after every bot has finished, call it.
            if (karts.slice(1).every((k) => k.finished)) afterBotsFinish++;
            if (karts.every((k) => k.finished) || afterPlayerFinish > 60 * 6 || afterBotsFinish > 60 * 20) {
                // Unfinished karts are placed by distance covered.
                for (const k of order()) if (!k.finished) { k.finished = true; k.finishOrder = ++finishCount; }
                finishRace();
            }
        }
        // Camera: sits on your kart and turns with it (with the travel direction
        // while spun out, so the screen doesn't whirl around).
        const p = karts[0];
        cam.x = p.x;
        cam.y = p.y;
        cam.a += angleDiff(cam.a, p.spin > 0 ? p.moveAngle : p.heading) * 0.3;
    }

    function frame(time: number): void {
        if (pause.paused) {
            lastTime = 0;
            rafId = requestAnimationFrame(frame);
            return;
        }
        if (lastTime === 0) lastTime = time;
        accumulator += Math.min(time - lastTime, 100);
        lastTime = time;
        let n = 0;
        while (accumulator >= STEP_MS && n < 5 && racing) {
            step();
            accumulator -= STEP_MS;
            n++;
        }
        render();
        if (racing) rafId = requestAnimationFrame(frame);
    }

    // --- Rendering ----------------------------------------------------------

    // World drawing happens inside a transform that puts your kart low-centre
    // on screen and rotates the world so your kart's heading points up.
    const VIEW_X = CANVAS_W / 2, VIEW_Y = CANVAS_H * 0.68;
    const VIEW_R = Math.hypot(Math.max(VIEW_X, CANVAS_W - VIEW_X), Math.max(VIEW_Y, CANVAS_H - VIEW_Y)) + 30;
    const sx = (x: number): number => x - cam.x;
    const sy = (y: number): number => y - cam.y;
    /** Roughly on screen (any rotation)? */
    const visible = (x: number, y: number, pad = 30): boolean => Math.abs(x - cam.x) < VIEW_R + pad && Math.abs(y - cam.y) < VIEW_R + pad;
    const viewRotation = (): number => -Math.PI / 2 - cam.a;

    function strokeTrack(width: number, color: string | CanvasPattern, dash?: number[]): void {
        ctx.beginPath();
        track.forEach((s, i) => (i === 0 ? ctx.moveTo(sx(s.x), sy(s.y)) : ctx.lineTo(sx(s.x), sy(s.y))));
        ctx.closePath();
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.setLineDash(dash ?? []);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    function render(): void {
        // Countryside
        ctx.fillStyle = scenery.tree[2];
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        if (!track.length) return;
        ctx.save();
        ctx.translate(VIEW_X, VIEW_Y);
        ctx.rotate(viewRotation());
        // Grass, pinned to the world so it turns and scrolls with the view.
        ctx.fillStyle = texture(ctx, scenery.ground, { scale: 0.6, tint: scenery.tint, dx: sx(0), dy: sy(0) });
        ctx.fillRect(-VIEW_R, -VIEW_R, VIEW_R * 2, VIEW_R * 2);
        // Mowed stripes in world space (they turn with the view).
        ctx.fillStyle = scenery.ground === "grass" ? "rgba(255, 255, 255, 0.05)" : "rgba(255, 255, 255, 0)";
        const stripe = 60;
        const x0 = Math.floor((cam.x - VIEW_R) / (stripe * 2)) * stripe * 2;
        for (let x = x0; x < cam.x + VIEW_R; x += stripe * 2) ctx.fillRect(sx(x), -VIEW_R, stripe, VIEW_R * 2);
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        // Gravel run-off, then the barrier wall (red/white blocks) at the road edge, curbs, asphalt, centre line.
        strokeTrack(HW * 2 + 64, texture(ctx, "sand", { scale: 0.5, tint: scenery.runoff, dx: sx(0), dy: sy(0) }));
        strokeTrack(HW * 2 + 64, "rgba(120, 100, 60, 0.15)");
        strokeTrack(HW * 2 + 30, "rgba(0, 0, 0, 0.28)");
        strokeTrack(HW * 2 + 22, "rgba(0, 0, 0, 0.35)");
        strokeTrack(HW * 2 + 18, "#e5e7eb");
        strokeTrack(HW * 2 + 18, scenery.kerb, [18, 18]);
        strokeTrack(HW * 2 + 6, "#1f2937");
        strokeTrack(HW * 2, "#f8fafc");
        strokeTrack(HW * 2, scenery.kerb, [14, 14]);
        strokeTrack(HW * 2 - 10, texture(ctx, "asphalt", { scale: 0.5, tint: scenery.road, dx: sx(0), dy: sy(0) }));
        // Darker rubbered-in racing line down the middle, and a worn sheen either side
        strokeTrack(HW * 0.9, "rgba(10, 12, 18, 0.16)");
        strokeTrack(HW * 0.5, "rgba(10, 12, 18, 0.12)");
        strokeTrack(3, "rgba(255, 255, 255, 0.55)", [20, 24]);
        // Start/finish checkers
        const s0 = track[0];
        const nx = -s0.ty, ny = s0.tx;
        for (let i = -HW; i < HW; i += 8) {
            for (let r = 0; r < 2; r++) {
                ctx.fillStyle = ((i + HW) / 8 + r) % 2 === 0 ? "#ffffff" : "#111827";
                const px = s0.x + nx * i + s0.tx * r * 8, py = s0.y + ny * i + s0.ty * r * 8;
                ctx.save();
                ctx.translate(sx(px), sy(py));
                ctx.rotate(Math.atan2(s0.ty, s0.tx));
                ctx.fillRect(0, 0, 8, 8);
                ctx.restore();
            }
        }
        // Item boxes (spinning)
        for (const b of boxes) {
            if (b.respawn > 0) continue;
            if (!visible(b.x, b.y)) continue;
            const x = sx(b.x), y = sy(b.y);
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(frameNo * 0.04);
            const g = ctx.createLinearGradient(-9, -9, 9, 9);
            g.addColorStop(0, "#f472b6");
            g.addColorStop(0.5, "#facc15");
            g.addColorStop(1, "#22d3ee");
            ctx.fillStyle = g;
            ctx.globalAlpha = 0.85;
            ctx.fillRect(-9, -9, 18, 18);
            ctx.globalAlpha = 1;
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 2;
            ctx.strokeRect(-9, -9, 18, 18);
            ctx.rotate(-frameNo * 0.04);
            ctx.fillStyle = "#ffffff";
            ctx.font = canvasFont(13, 700);
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("?", 0, 1);
            ctx.restore();
        }
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        // Oil slicks
        for (const h of hazards) {
            ctx.fillStyle = "rgba(17, 24, 39, 0.85)";
            ctx.beginPath();
            ctx.ellipse(sx(h.x), sy(h.y), 15, 11, 0.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "rgba(167, 139, 250, 0.35)";
            ctx.beginPath();
            ctx.ellipse(sx(h.x) - 3, sy(h.y) - 2, 6, 3, 0.5, 0, Math.PI * 2);
            ctx.fill();
        }
        // Sparks
        for (const sp of sparks) {
            ctx.globalAlpha = sp.life / 14;
            ctx.fillStyle = sp.color;
            ctx.fillRect(sx(sp.x) - 1.5, sy(sp.y) - 1.5, 3, 3);
        }
        ctx.globalAlpha = 1;
        for (const k of karts) drawKart(k);
        for (const sh of shots) {
            const x = sx(sh.x), y = sy(sh.y);
            if (sh.kind === "bumper") {
                const g = ctx.createRadialGradient(x - 2, y - 2, 1, x, y, 7);
                g.addColorStop(0, "#9ca3af");
                g.addColorStop(1, "#111827");
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(x, y, 7, 0, Math.PI * 2);
                ctx.fill();
            } else {
                ctx.fillStyle = "#fde047";
                ctx.shadowColor = "#fde047";
                ctx.shadowBlur = 12;
                ctx.beginPath();
                ctx.arc(x, y, 5, 0, Math.PI * 2);
                ctx.fill();
                ctx.shadowBlur = 0;
            }
        }
        // Trees above everything at ground level
        for (const t of trees) {
            if (!visible(t.x, t.y, 40)) continue;
            const x = sx(t.x), y = sy(t.y);
            ctx.fillStyle = "rgba(0, 20, 0, 0.3)";
            ctx.beginPath();
            ctx.ellipse(x + t.r * 0.5, y + t.r * 0.5, t.r * 1.1, t.r * 0.9, 0, 0, Math.PI * 2);
            ctx.fill();
            // A canopy of a few leafy clumps, each lit from the top left, then leaf texture over it.
            const seed = Math.abs(Math.floor(t.x * 7 + t.y * 13));
            const clumps = [[0, 0, 1], [-0.45, -0.25, 0.62], [0.4, -0.35, 0.58], [0.2, 0.42, 0.6], [-0.35, 0.35, 0.55]];
            for (let c = 0; c < clumps.length; c++) {
                const [ox, oy, rr] = clumps[(c + seed) % clumps.length];
                const cx = x + ox * t.r, cy = y + oy * t.r, r = rr * t.r;
                const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, 1, cx, cy, r);
                g.addColorStop(0, scenery.tree[0]);
                g.addColorStop(0.6, scenery.tree[1]);
                g.addColorStop(1, scenery.tree[2]);
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.save();
            ctx.globalAlpha = 0.35;
            ctx.globalCompositeOperation = "multiply";
            ctx.fillStyle = texture(ctx, "grass", { scale: 0.35, tint: "#d8f0c8", dx: sx(0), dy: sy(0) });
            ctx.beginPath();
            ctx.arc(x, y, t.r * 1.05, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }
        ctx.restore();
        if (scenery.night) {
            // Night: dark away from your headlights.
            const g = ctx.createRadialGradient(VIEW_X, VIEW_Y - 90, 60, VIEW_X, VIEW_Y - 90, 400);
            g.addColorStop(0, "rgba(10, 6, 35, 0)");
            g.addColorStop(1, `rgba(10, 6, 35, ${scenery.night})`);
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
        }
        drawHud();
    }

    function drawKart(k: Kart): void {
        if (!visible(k.x, k.y)) return;
        const x = sx(k.x), y = sy(k.y);
        const d = DRIVERS[k.id];
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(k.heading);
        ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
        ctx.beginPath();
        ctx.ellipse(2, 3, 15, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        // Wheels: fat slicks, rear ones wider, with a highlight along the tread
        for (const [wx, wy, ww] of [[-9, -9, 9], [-9, 9, 9], [8, -9, 7], [8, 9, 7]]) {
            ctx.fillStyle = "#0b0f17";
            ctx.beginPath();
            ctx.roundRect(wx - ww / 2, wy - 3, ww, 6, 2);
            ctx.fill();
            ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
            ctx.fillRect(wx - ww / 2 + 1, wy - 2.5, ww - 2, 1.2);
        }
        // Rear spoiler
        ctx.fillStyle = shadeColor(d.color, -35);
        ctx.fillRect(-16, -8, 3, 16);
        // Body
        const g = ctx.createLinearGradient(0, -8, 0, 8);
        g.addColorStop(0, d.light);
        g.addColorStop(0.5, d.color);
        g.addColorStop(1, d.color);
        ctx.fillStyle = g;
        ctx.strokeStyle = "rgba(8, 6, 20, 0.7)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(-13, -7, 26, 14, 5);
        ctx.fill();
        ctx.stroke();
        // Nose + bumper
        ctx.fillStyle = "#1f2937";
        ctx.fillRect(12, -6, 3, 12);
        // Side pods catch the light
        ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
        ctx.beginPath();
        ctx.roundRect(-10, -6, 20, 3, 1.5);
        ctx.fill();
        // Driver: a glossy helmet with a dark visor
        const hg = ctx.createRadialGradient(-3.5, -2, 0.5, -2, 0, 5.5);
        hg.addColorStop(0, "#ffffff");
        hg.addColorStop(0.5, "#e5e7eb");
        hg.addColorStop(1, "#9ca3af");
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.arc(-2, 0, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = d.color;
        ctx.fillRect(-5, -1, 6, 2);
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(-2, 0, 5, -0.7, 0.7);
        ctx.lineTo(-2, 0);
        ctx.fill();
        ctx.restore();
        if (k.shield > 0) {
            ctx.strokeStyle = `rgba(103, 232, 249, ${0.5 + Math.sin(frameNo * 0.3) * 0.2})`;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(x, y, 19, 0, Math.PI * 2);
            ctx.stroke();
        }
        if (k.id !== 0) {
            // Name tag stays upright on screen whichever way the view has turned.
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(-viewRotation());
            ctx.fillStyle = "rgba(10, 8, 23, 0.6)";
            ctx.font = canvasFont(10, 700);
            const w = ctx.measureText(d.name).width + 8;
            ctx.fillRect(-w / 2, -30, w, 13);
            ctx.fillStyle = "#ffffff";
            ctx.textAlign = "center";
            ctx.fillText(d.name, 0, -20);
            ctx.textAlign = "left";
            ctx.restore();
        }
    }

    function drawHud(): void {
        const p = karts[0];
        if (!p) return;
        if (event === "trial") {
            drawTrialHud(p);
            return;
        }
        const ord = order();
        const place = ord.findIndex((k) => k.id === 0) + 1;
        // Position + lap
        ctx.fillStyle = "rgba(10, 8, 23, 0.65)";
        ctx.beginPath();
        ctx.roundRect(10, 10, 150, 64, 10);
        ctx.fill();
        ctx.fillStyle = CANVAS_COLORS.warning;
        ctx.font = canvasFont(30, 700);
        ctx.fillText(ordinal(place), 20, 46);
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(13, 700);
        ctx.fillText(`/ ${karts.length}`, 78, 46);
        ctx.fillText(`Lap ${Math.min(LAPS, Math.max(1, p.lap + 1))} / ${LAPS}`, 20, 66);
        // Item slot
        ctx.fillStyle = "rgba(10, 8, 23, 0.65)";
        ctx.beginPath();
        ctx.roundRect(170, 10, 64, 64, 10);
        ctx.fill();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
        ctx.lineWidth = 2;
        ctx.strokeRect(178, 18, 48, 48);
        if (p.item) {
            ctx.font = canvasFont(26, 700);
            ctx.textAlign = "center";
            ctx.fillText(ITEM_ICON[p.item], 202, 52);
            ctx.font = canvasFont(9, 700);
            ctx.fillStyle = CANVAS_COLORS.textPrimary;
            ctx.fillText(ITEM_LABEL[p.item], 202, 86);
            ctx.textAlign = "left";
        }
        drawDriftBar(p);
        drawMinimap();
        drawMessages();
    }

    /** Time trial: the clock, this lap, and the time to beat. */
    function drawTrialHud(p: Kart): void {
        const best = def ? getHighScore(trialKey(def)) : null;
        ctx.fillStyle = "rgba(10, 8, 23, 0.65)";
        ctx.beginPath();
        ctx.roundRect(10, 10, 190, 82, 10);
        ctx.fill();
        ctx.fillStyle = CANVAS_COLORS.warning;
        ctx.font = canvasFont(28, 700);
        ctx.fillText(clockText((p.finished ? p.finishOrder : raceFrames) / 60), 20, 42);
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(13, 700);
        ctx.fillText(`Lap ${Math.min(LAPS, Math.max(1, p.lap + 1))} / ${LAPS}${bestLap ? ` · fastest ${clockText(bestLap / 60)}` : ""}`, 20, 63);
        ctx.fillText(best === null ? "No best time yet" : `Best ${clockText(best)}`, 20, 82);
        drawDriftBar(p);
        drawMinimap();
        drawMessages();
    }

    function drawDriftBar(p: Kart): void {
        if (p.drift !== 0) {
            const c = p.driftCharge;
            ctx.fillStyle = "rgba(10, 8, 23, 0.65)";
            ctx.fillRect(CANVAS_W / 2 - 60, CANVAS_H - 30, 120, 14);
            ctx.fillStyle = c > 110 ? "#fb923c" : c > 55 ? "#60a5fa" : "#9ca3af";
            ctx.fillRect(CANVAS_W / 2 - 58, CANVAS_H - 28, Math.min(116, (c / 110) * 116), 10);
        }
    }

    function drawMessages(): void {
        if (countdown > 0) {
            const n = Math.ceil(countdown / 60) - 0;
            const text = countdown > 180 ? "Ready…" : String(Math.max(1, n));
            ctx.font = canvasFont(64, 700);
            ctx.textAlign = "center";
            ctx.lineWidth = 6;
            ctx.strokeStyle = "rgba(10, 8, 23, 0.8)";
            ctx.strokeText(text, CANVAS_W / 2, CANVAS_H / 2);
            ctx.fillStyle = CANVAS_COLORS.warning;
            ctx.fillText(text, CANVAS_W / 2, CANVAS_H / 2);
            ctx.textAlign = "left";
        } else if (message) {
            ctx.globalAlpha = Math.min(1, (120 - message.t) / 30);
            ctx.font = canvasFont(40, 700);
            ctx.textAlign = "center";
            ctx.lineWidth = 6;
            ctx.strokeStyle = "rgba(10, 8, 23, 0.8)";
            ctx.strokeText(message.text, CANVAS_W / 2, 130);
            ctx.fillStyle = CANVAS_COLORS.warning;
            ctx.fillText(message.text, CANVAS_W / 2, 130);
            ctx.textAlign = "left";
            ctx.globalAlpha = 1;
        }
    }

    function drawMinimap(): void {
        const W = 2200 * SCALE, H = 1400 * SCALE;
        const w = 150, h = (w * H) / W;
        const x0 = CANVAS_W - w - 56, y0 = 10; // left of the pause button
        const k = w / W;
        ctx.fillStyle = "rgba(10, 8, 23, 0.6)";
        ctx.fillRect(x0 - 4, y0 - 4, w + 8, h + 8);
        ctx.strokeStyle = "#9ca3af";
        ctx.lineWidth = 3;
        ctx.beginPath();
        track.forEach((s, i) => (i === 0 ? ctx.moveTo(x0 + s.x * k, y0 + s.y * k) : ctx.lineTo(x0 + s.x * k, y0 + s.y * k)));
        ctx.closePath();
        ctx.stroke();
        for (const kt of [...karts].reverse()) {
            ctx.fillStyle = DRIVERS[kt.id].color;
            ctx.beginPath();
            ctx.arc(x0 + kt.x * k, y0 + kt.y * k, kt.id === 0 ? 4 : 3, 0, Math.PI * 2);
            ctx.fill();
            if (kt.id === 0) {
                ctx.strokeStyle = "#ffffff";
                ctx.lineWidth = 1.5;
                ctx.stroke();
            }
        }
    }

    // --- Input ----------------------------------------------------------------

    function onKey(e: KeyboardEvent, down: boolean): void {
        const c = e.code;
        if (c === "ArrowLeft" || c === "KeyA") input.left = down;
        else if (c === "ArrowRight" || c === "KeyD") input.right = down;
        else if (c === "ArrowDown" || c === "KeyS") input.brake = down;
        else if (c === "Space" || c === "ShiftLeft" || c === "ShiftRight") input.drift = down;
        else if (c === "KeyE" || c === "Enter" || c === "KeyX") { if (down && !e.repeat) input.item = true; }
        else return;
        if (racing) e.preventDefault();
    }
    const onKeyDown = (e: KeyboardEvent): void => onKey(e, true);
    const onKeyUp = (e: KeyboardEvent): void => onKey(e, false);
    const onBlur = (): void => { input.left = input.right = input.brake = input.drift = false; stick = { x: 0, y: 0 }; };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    const pad = createTouchPad(shadow, wrap, {
        left: { stick: { onMove: (x, y) => { stick = { x, y }; } } },
        right: {
            buttons: [
                { label: "DRIFT", aria: "Drift", onDown: () => { input.drift = true; }, onUp: () => { input.drift = false; } },
                { label: "ITEM", aria: "Use item", size: "small", onDown: () => { input.item = true; } },
            ],
        },
    });

    eventRow.querySelectorAll<HTMLButtonElement>("[data-event]").forEach((b) => b.addEventListener("click", () => {
        const next = b.dataset.event as EventId;
        if (racing || next === event) return;
        if (race > 0 && !window.confirm("Leave the cup you're in the middle of?")) return;
        clearGame(SAVE_ID);
        race = 0;
        points = [0, 0, 0, 0, 0, 0];
        event = next;
        showMenu();
    }));
    const stepTrack = (by: number): void => {
        if (racing) return;
        trialIndex = (trialIndex + by + TRACKS.length) % TRACKS.length;
        showMenu();
    };
    $<HTMLButtonElement>(shadow, "#prevTrack").addEventListener("click", () => stepTrack(-1));
    $<HTMLButtonElement>(shadow, "#nextTrack").addEventListener("click", () => stepTrack(1));

    actionBtn.addEventListener("click", () => {
        if (race === 0) points = [0, 0, 0, 0, 0, 0];
        startRace();
    });
    newCupBtn.addEventListener("click", () => {
        clearGame(SAVE_ID);
        race = 0;
        points = [0, 0, 0, 0, 0, 0];
        newCupBtn.classList.add("hidden");
        startRace();
    });

    highlightDifficulty(difficulty);
    const saved = loadGame<Saved>(SAVE_ID);
    if (saved && saved.race > 0 && saved.race < RACES) {
        event = saved.cup ?? "mystery";
        race = saved.race;
        points = saved.points;
        difficulty = saved.difficulty;
        highlightDifficulty(difficulty);
        showMenu();
        popupMessageEl.textContent = `${cupName(event as CupId)} in progress: race ${race + 1} of ${RACES} is next.`;
        statusEl.textContent = `${cupName(event as CupId)}: race ${race + 1} of ${RACES}`;
        actionBtn.textContent = `Race ${race + 1}`;
        newCupBtn.classList.remove("hidden");
        renderStandings(null);
    } else showMenu();

    return () => {
        racing = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        pause.destroy();
        pad.destroy();
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
