import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";
import { lessMotion } from "../../shared/motion";

// Crowd runner, seen from behind in 3D: start as a handful of runners and
// steer through gates that add, subtract, multiply or divide your crowd.
// Pick up stray recruits, squeeze past walls, dodge saws, beat red crowds
// one for one, storm the castle, then climb the bonus stairs with whoever
// is left. Coins from each run buy upgrades. The crowd has no size limit.

const W = 400;
const H = 640;
const ROAD = 80; // half width of the road, world units
const FOCAL = 320;
const CAM_BACK = 150;
const CAM_H = 150;
const HORIZON = 150;
const STEP_MS = 1000 / 60;
const RUN_SPEED = 2.6; // world units per frame
const ROW_SPACING = 260;
const SAW_DAMAGE = 0.1; // a saw takes this share of your crowd (once per saw)
const WALL_W = ROAD * 1.15; // a wall blocks a bit more than half the road
const STAIRS = 20;
const PROGRESS_KEY = "ai-games:crowd-rush:progress";
const SHOWN = 260; // runners drawn at most; the count itself is unlimited

export type Op = { kind: "+" | "-" | "x" | "/"; value: number };

export type Row =
    | { type: "gates"; z: number; left: Op; right: Op; used: boolean }
    | { type: "enemy"; z: number; x: number; count: number }
    | { type: "saw"; z: number; phase: number; speed: number; hit: boolean }
    | { type: "wall"; z: number; side: -1 | 1; hit: boolean }
    | { type: "recruit"; z: number; x: number; count: number; taken: boolean }
    | { type: "tower"; z: number; hp: number };

export interface LevelPlan {
    rows: Row[];
    bestPossible: number; // crowd left after the castle with ideal choices (no upgrades)
}

export function applyOp(n: number, op: Op): number {
    let r: number;
    switch (op.kind) {
        case "+": r = n + op.value; break;
        case "-": r = n - op.value; break;
        case "x": r = n * op.value; break;
        case "/": r = Math.floor(n / op.value); break;
    }
    return Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, r));
}

export function opLabel(op: Op): string {
    return op.kind === "x" ? `×${op.value}` : op.kind === "/" ? `÷${op.value}` : `${op.kind === "-" ? "−" : "+"}${fmt(op.value)}`;
}

function isGood(op: Op): boolean {
    return op.kind === "+" || op.kind === "x";
}

/** 1234 → "1234", 45600 → "45.6k", 7.2 million → "7.2M" … */
export function fmt(n: number): string {
    if (n < 10000) return String(Math.round(n));
    const units = ["k", "M", "B", "T", "Qa", "Qi"];
    let u = -1;
    while (n >= 1000 && u < units.length - 1) { n /= 1000; u++; }
    return `${n >= 100 ? Math.round(n) : n.toFixed(1)}${units[u]}`;
}

function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Builds level `index`. Tracks the best crowd you could have at each point
 * (planning pessimistically for saws and walls) and sizes enemies and the
 * castle against that, so every level is winnable with good choices.
 */
export function buildLevel(index: number, rand: () => number = seeded(424242 + index * 977)): LevelPlan {
    const rows: Row[] = [];
    const rowCount = 8 + Math.min(9, index);
    let best = 1;
    let z = ROW_SPACING * 1.4;
    const goodOp = (n: number): Op => {
        if (n < 12 || rand() < 0.45) return { kind: "+", value: Math.round(5 + rand() * (8 + index * 3)) };
        return { kind: "x", value: rand() < 0.75 ? 2 : 3 };
    };
    const badOp = (n: number): Op => {
        if (n > 20 && rand() < 0.4) return { kind: "/", value: 2 };
        return { kind: "-", value: Math.max(1, Math.round(n * (0.3 + rand() * 0.4))) };
    };
    for (let i = 0; i < rowCount; i++) {
        const roll = rand();
        if (i < 2 || roll < 0.45) {
            const a = goodOp(best);
            const b = rand() < 0.3 ? goodOp(best) : badOp(best);
            const left = rand() < 0.5 ? a : b;
            const right = left === a ? b : a;
            rows.push({ type: "gates", z, left, right, used: false });
            best = Math.max(applyOp(best, left), applyOp(best, right));
        } else if (roll < 0.62 && best > 6) {
            const count = Math.max(2, Math.round(best * (0.2 + rand() * (0.15 + index * 0.02))));
            rows.push({ type: "enemy", z, x: (rand() - 0.5) * ROAD, count });
            best -= count;
        } else if (roll < 0.74) {
            rows.push({ type: "saw", z, phase: rand() * Math.PI * 2, speed: 0.025 + rand() * 0.02 + Math.min(0.03, index * 0.002), hit: false });
            best -= Math.ceil(best * SAW_DAMAGE);
        } else if (roll < 0.87 && i > 1) {
            rows.push({ type: "wall", z, side: rand() < 0.5 ? -1 : 1, hit: false });
            best -= Math.ceil(best * 0.2);
        } else {
            const count = Math.round(4 + best * 0.25 + rand() * 6);
            rows.push({ type: "recruit", z, x: (rand() - 0.5) * ROAD * 1.2, count, taken: false });
            best += count;
        }
        z += ROW_SPACING;
    }
    const hp = Math.max(5, Math.round(best * (0.45 + Math.min(0.3, index * 0.03))));
    rows.push({ type: "tower", z: z + 60, hp });
    return { rows, bestPossible: Math.max(1, best - hp) };
}

/** Re-rolls the (seeded) layout until a good run can build a crowd fitting the level number. */
export function levelPlan(index: number): LevelPlan {
    const minBest = 10 + index * 5;
    let plan = buildLevel(index);
    for (let attempt = 1; attempt < 25 && plan.bestPossible < minBest; attempt++) {
        plan = buildLevel(index, seeded(424242 + index * 977 + attempt * 31337));
    }
    return plan;
}

type UpId = "start" | "gate" | "tough" | "armor" | "coin";
const UPGRADES: { id: UpId; name: string; info: (l: number) => string }[] = [
    { id: "start", name: "Head Start", info: (l) => `start with ${1 + l * 3}` },
    { id: "gate", name: "Gate Boost", info: (l) => `+${l * 10}% from good gates` },
    { id: "tough", name: "Toughness", info: (l) => `lose ${l * 6}% fewer in fights` },
    { id: "armor", name: "Armour", info: (l) => `${l * 7}% less from saws & walls` },
    { id: "coin", name: "Coin Bonus", info: (l) => `+${l * 15}% coins` },
];
const UP_MAX = 10;
const upCost = (l: number): number => Math.round(25 * Math.pow(1.55, l));

interface Progress { level: number; stars: number[]; coins: number; up: Record<UpId, number> }

const TEMPLATE = `
<div class="page-shell">
    <h1>Crowd Rush</h1>
    <p id="hint">Drag or use ←/→ to steer. Grow your crowd, beat the reds, storm the castle, climb the stairs!</p>
    <p id="levelLine">Level 1</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready?</p>
                <p id="popupSub" class="high-score"></p>
                <button id="actionBtn" class="btn-danger">Start</button>
                <p class="cr-label" id="coinLine"></p>
                <div class="cr-ups" id="ups"></div>
                <p class="cr-label">Levels</p>
                <div class="cr-levels" id="levels"></div>
            </div>
        </div>
    </div>
    <div class="controls-row">
        <button id="restartBtn">Restart Level</button>
    </div>
</div>
`;

interface Person { ox: number; oz: number; ph: number }

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render());
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), {
        isActive: () => running,
        menu: {
            label: "Shop & levels",
            open: () => { stop(); resetLevel(); render(); showPopup(`Level ${levelIndex + 1}`, `Coins: ${fmt(progress.coins)} · spend them, then play`, "Start"); },
        },
        levels: {
            count: () => progress.level + 1,
            current: () => levelIndex,
            open: () => true,
            mark: (i) => "★".repeat(progress.stars[i] ?? 0),
            grid: () => levelsEl,
            pick: (i) => { stop(); levelIndex = i; levelLineEl.textContent = `Level ${i + 1}`; start(); },
        },
    });
    const levelLineEl = $<HTMLParagraphElement>(shadow, "#levelLine");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const popupSubEl = $<HTMLParagraphElement>(shadow, "#popupSub");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const restartBtn = $<HTMLButtonElement>(shadow, "#restartBtn");
    const coinLineEl = $<HTMLParagraphElement>(shadow, "#coinLine");
    const upsEl = $<HTMLDivElement>(shadow, "#ups");
    const levelsEl = $<HTMLDivElement>(shadow, "#levels");

    let progress = loadProgress();
    let levelIndex = progress.level;
    let plan = levelPlan(levelIndex);
    let rows: Row[] = [];
    let crowd = 1;
    let lossCarry = 0; // fractional runners saved by Toughness / Armour
    let crowdX = 0;
    let targetX = 0;
    let crowdZ = 0;
    let crowdH = 0; // height while climbing the stairs
    let camX = 0;
    let running = false;
    let phase: "run" | "battle" | "stairs" = "run";
    let battle: Row | null = null;
    let stair = 0;
    let stairBase = 1;
    let stairWait = 0;
    let starsWon = 0;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    let frames = 0;
    let shake = 0;
    let floaters: { text: string; x: number; y: number; t: number; color: string }[] = [];
    const keys = { left: false, right: false };

    // A fixed sunflower layout, sorted far-to-near so nearer runners draw on top.
    const layout: Person[] = Array.from({ length: SHOWN }, (_, i) => {
        const rr = Math.sqrt((i + 0.5) / SHOWN), a = i * 2.39996;
        return { ox: Math.cos(a) * rr, oz: Math.sin(a) * rr, ph: (i * 1.7) % (Math.PI * 2) };
    });
    const order = (n: number): Person[] => {
        const shown = Math.min(n, SHOWN);
        // Re-spread the first `shown` points over the whole disc.
        return layout.slice(0, shown).map((p, i) => {
            const rr = Math.sqrt((i + 0.5) / shown), a = i * 2.39996;
            return { ox: Math.cos(a) * rr, oz: Math.sin(a) * rr, ph: p.ph };
        }).sort((a, b) => b.oz - a.oz);
    };
    const orderCache = new Map<number, Person[]>();
    const formation = (n: number): Person[] => {
        const k = Math.min(n, SHOWN);
        let f = orderCache.get(k);
        if (!f) { f = order(k); orderCache.set(k, f); }
        return f;
    };

    function loadProgress(): Progress {
        const up = { start: 0, gate: 0, tough: 0, armor: 0, coin: 0 };
        try {
            const raw = localStorage.getItem(PROGRESS_KEY);
            if (raw) {
                const p = JSON.parse(raw) as Partial<Progress>;
                return { level: p.level ?? 0, stars: Array.isArray(p.stars) ? p.stars : [], coins: p.coins ?? 0, up: { ...up, ...(p.up ?? {}) } };
            }
        } catch {
            // fall through
        }
        return { level: 0, stars: [], coins: 0, up };
    }

    function saveProgress(): void {
        try {
            localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
        } catch {
            // ignore
        }
    }

    /** Formation radius in world units: grows with the crowd, never wider than the road. */
    const radius = (n: number): number => Math.min(ROAD - 8, 5 + Math.sqrt(Math.min(n, 1200)) * 2.6);

    function resetLevel(): void {
        plan = levelPlan(levelIndex);
        rows = plan.rows.map((r) => ({ ...r }));
        crowd = 1 + progress.up.start * 3;
        lossCarry = 0;
        crowdX = targetX = camX = 0;
        crowdZ = 0;
        crowdH = 0;
        phase = "run";
        battle = null;
        stair = 0;
        frames = 0;
        floaters = [];
        levelLineEl.textContent = `Level ${levelIndex + 1}`;
        render();
    }

    function lose(n: number, scale: number): number {
        // Toughness / Armour shave a share off every loss; the saved fraction carries over.
        const real = n * (1 - scale) + lossCarry;
        const whole = Math.floor(real);
        lossCarry = real - whole;
        crowd = Math.max(0, crowd - whole);
        return whole;
    }

    // --- Popup: result, upgrades, levels -------------------------------------

    function showPopup(message: string, sub: string, label: string): void {
        popupMessageEl.textContent = message;
        popupSubEl.textContent = sub;
        actionBtn.textContent = label;
        fillShop();
        popupEl.classList.remove("hidden");
    }

    function fillShop(): void {
        coinLineEl.textContent = `Coins: ${fmt(progress.coins)} · Upgrades`;
        upsEl.innerHTML = UPGRADES.map((u) => {
            const l = progress.up[u.id], maxed = l >= UP_MAX, cost = upCost(l);
            return `<button data-up="${u.id}"${maxed || progress.coins < cost ? " disabled" : ""}><b>${u.name} ${l}</b><small>${u.info(l)}</small><em>${maxed ? "max" : `${fmt(cost)} coins`}</em></button>`;
        }).join("");
        upsEl.querySelectorAll<HTMLButtonElement>("[data-up]").forEach((b) => b.addEventListener("click", () => {
            const id = b.dataset.up as UpId, cost = upCost(progress.up[id]);
            if (progress.coins < cost || progress.up[id] >= UP_MAX) return;
            progress.coins -= cost;
            progress.up[id]++;
            saveProgress();
            playPop();
            fillShop();
        }));
        levelsEl.innerHTML = "";
        for (let i = 0; i <= progress.level; i++) {
            const b = document.createElement("button");
            const s = progress.stars[i] ?? 0;
            b.className = `cr-level${i === levelIndex ? " active" : ""}`;
            b.textContent = `${i + 1}${s ? ` ${"★".repeat(s)}` : ""}`;
            b.addEventListener("click", () => {
                levelIndex = i;
                resetLevel();
                popupMessageEl.textContent = `Level ${i + 1}`;
                popupSubEl.textContent = s ? `Best: ${"★".repeat(s)}${"☆".repeat(3 - s)}` : "Not beaten yet";
                actionBtn.textContent = "Start";
                fillShop();
            });
            levelsEl.appendChild(b);
        }
        levelsEl.querySelector(".active")?.scrollIntoView({ block: "nearest" });
    }

    function start(): void {
        resetLevel();
        popupEl.classList.add("hidden");
        running = true;
        lastTime = 0;
        accumulator = 0;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(frame);
    }

    function stop(): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
    }

    function coinBonus(): number { return 1 + progress.up.coin * 0.15; }

    function fail(reason: string): void {
        stop();
        playFail();
        const coins = Math.round((4 + levelIndex) * coinBonus());
        progress.coins += coins;
        saveProgress();
        render();
        // Show what happened for a moment, then go again.
        ctx.save();
        ctx.fillStyle = "rgba(15,23,42,0.55)";
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = canvasFont(26, 900);
        ctx.fillText(reason, W / 2, H / 2 - 14);
        ctx.font = canvasFont(15, 700);
        ctx.fillText(`+${coins} coins · going again…`, W / 2, H / 2 + 18);
        ctx.restore();
        window.setTimeout(() => { if (!running && popupEl.classList.contains("hidden")) start(); }, 1000);
    }

    function finish(): void {
        stop();
        playSuccess();
        const mult = 1 + stair * 0.2;
        const coins = Math.round((20 + levelIndex * 4 + starsWon * 10) * mult * coinBonus());
        progress.coins += coins;
        progress.stars[levelIndex] = Math.max(progress.stars[levelIndex] ?? 0, starsWon);
        if (levelIndex === progress.level) progress.level++;
        saveProgress();
        render();
        levelIndex = Math.min(levelIndex + 1, progress.level);
        showPopup(`Castle down! ${"★".repeat(starsWon)}${"☆".repeat(3 - starsWon)}`, `Stairs ×${mult.toFixed(1)} · +${fmt(coins)} coins`, "Next Level");
        levelLineEl.textContent = `Level ${levelIndex + 1}`;
        resetLevel();
    }

    function floater(text: string, color: string): void {
        const p = project(crowdX, crowdZ, crowdH + 34);
        floaters.push({ text, x: p ? p.x : W / 2, y: p ? p.y : H / 2, t: 0, color });
    }

    // --- Simulation ------------------------------------------------------------

    function sawX(row: Extract<Row, { type: "saw" }>): number {
        return Math.sin(row.phase + frames * row.speed) * (ROAD - 18);
    }

    function step(): void {
        frames++;
        if (shake > 0) shake--;
        const r = radius(crowd);
        if (phase !== "stairs") {
            if (keys.left) targetX -= 2.6;
            if (keys.right) targetX += 2.6;
            targetX = Math.max(-ROAD + r, Math.min(ROAD - r, targetX));
            crowdX += (targetX - crowdX) * 0.22;
        }
        camX += (crowdX * 0.55 - camX) * 0.1;
        floaters.forEach((f) => { f.t++; f.y -= 0.8; });
        floaters = floaters.filter((f) => f.t < 50);

        if (phase === "battle" && battle) {
            if (frames % 3 !== 0) return;
            const row = battle;
            const enemy = row.type === "enemy" ? row.count : row.type === "tower" ? row.hp : 0;
            const k = Math.max(1, Math.ceil(Math.min(crowd, enemy) / 20));
            lose(k, row.type === "enemy" ? progress.up.tough * 0.06 : progress.up.tough * 0.03);
            if (row.type === "enemy") row.count = Math.max(0, row.count - k);
            if (row.type === "tower") row.hp = Math.max(0, row.hp - k);
            if (frames % 9 === 0) playPop();
            const left = row.type === "enemy" ? row.count : row.type === "tower" ? row.hp : 0;
            if (left <= 0 && crowd > 0) {
                battle = null;
                phase = "run";
                if (row.type === "tower") startStairs(row.z);
                return;
            }
            if (crowd <= 0) fail(row.type === "tower" ? "The castle held…" : "Your crowd was wiped out!");
            return;
        }

        if (phase === "stairs") {
            if (--stairWait > 0) return;
            const cost = Math.max(1, Math.ceil(stairBase * Math.pow(1.13, stair)));
            if (stair >= STAIRS || crowd < cost) { finish(); return; }
            crowd -= cost;
            stair++;
            stairWait = 9;
            playPop();
            return;
        }

        crowdZ += RUN_SPEED;
        const armor = progress.up.armor * 0.07;
        for (const row of rows) {
            const dz = row.z - crowdZ;
            if (row.type === "gates" && !row.used && dz <= 0) {
                row.used = true;
                const op = crowdX < 0 ? row.left : row.right;
                const before = crowd;
                let after = applyOp(crowd, op);
                if (after > before) after = Math.min(Number.MAX_SAFE_INTEGER, before + Math.round((after - before) * (1 + progress.up.gate * 0.1)));
                crowd = after;
                floater(`${opLabel(op)} → ${fmt(crowd)}`, isGood(op) ? "#16a34a" : "#e11d48");
                if (crowd > before) playPop();
                else playFail();
                if (crowd <= 0) return fail("Nobody left!");
            } else if (row.type === "enemy" && row.count > 0) {
                if (dz < r + radius(row.count) - 4) { phase = "battle"; battle = row; return; }
            } else if (row.type === "recruit" && !row.taken && Math.abs(dz) < 6) {
                row.taken = true;
                const reach = r + radius(row.count);
                if (Math.abs(row.x - crowdX) < reach) {
                    crowd += row.count;
                    floater(`+${fmt(row.count)} joined`, "#2563eb");
                    playPop();
                }
            } else if (row.type === "saw" && !row.hit && Math.abs(dz) < r + 8) {
                if (Math.abs(sawX(row) - crowdX) < r + 14) {
                    row.hit = true;
                    const lost = lose(Math.max(1, Math.ceil(crowd * SAW_DAMAGE)), armor);
                    floater(`−${fmt(lost)}`, "#e11d48");
                    shake = 8;
                    playFail();
                    if (crowd <= 0) return fail("Sliced by a saw!");
                }
            } else if (row.type === "wall" && !row.hit && dz <= 0) {
                row.hit = true;
                // The open lane is on the other side; the share of the crowd overlapping the wall is lost.
                const edge = row.side < 0 ? -ROAD + WALL_W : ROAD - WALL_W;
                const into = row.side < 0 ? edge - (crowdX - r) : crowdX + r - edge;
                const share = Math.max(0, Math.min(1, into / (2 * r)));
                if (share > 0) {
                    const lost = lose(Math.max(1, Math.ceil(crowd * share * 0.8)), armor);
                    floater(`−${fmt(lost)}`, "#e11d48");
                    shake = 8;
                    playFail();
                    if (crowd <= 0) return fail("Flattened by a wall!");
                }
            } else if (row.type === "tower" && dz < r + 20) {
                phase = "battle";
                battle = row;
                return;
            }
        }
    }

    function startStairs(towerZ: number): void {
        const ratio = crowd / plan.bestPossible;
        starsWon = ratio >= 0.7 ? 3 : ratio >= 0.35 ? 2 : 1;
        stairBase = Math.max(1, Math.round(plan.bestPossible * 0.06));
        stair = 0;
        stairWait = 20;
        phase = "stairs";
        crowdZ = towerZ + 10;
        crowdX = targetX = 0;
        playSuccess();
    }

    function frame(time: number): void {
        if (!running) return;
        if (pause.paused) {
            lastTime = 0;
            rafId = requestAnimationFrame(frame);
            return;
        }
        if (lastTime === 0) lastTime = time;
        accumulator += Math.min(time - lastTime, 100);
        lastTime = time;
        let n = 0;
        while (accumulator >= STEP_MS && n < 5 && running) {
            step();
            accumulator -= STEP_MS;
            n++;
        }
        if (running) {
            render();
            rafId = requestAnimationFrame(frame);
        }
    }

    // --- 3D rendering ------------------------------------------------------------

    const STEP_D = 30, STEP_RISE = 18;
    const stairZ = (i: number, towerZ: number): number => towerZ + 60 + i * STEP_D;
    const stairH = (i: number): number => i * STEP_RISE;

    /** Camera sits behind and above the crowd; during the stairs it rises with it. */
    function camera(): { z: number; h: number } {
        if (phase === "stairs") {
            const tower = rows[rows.length - 1];
            const z = stairZ(Math.max(0, stair - 1), tower.z);
            return { z: (stair ? z : crowdZ) - CAM_BACK - 30, h: CAM_H + (stair ? stairH(stair - 1) + STEP_RISE : 0) };
        }
        return { z: crowdZ - CAM_BACK, h: CAM_H };
    }
    let cam = { z: -CAM_BACK, h: CAM_H };

    function project(x: number, z: number, h: number): { x: number; y: number; s: number } | null {
        const dz = z - cam.z;
        if (dz < 25) return null;
        const s = FOCAL / dz;
        return { x: W / 2 + (x - camX) * s, y: HORIZON + (cam.h - h) * s, s };
    }

    function quad(pts: ({ x: number; y: number } | null)[], fill: string | CanvasGradient, stroke?: string): void {
        if (pts.some((p) => !p)) return;
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(p!.x, p!.y) : ctx.moveTo(p!.x, p!.y)));
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
    }

    function drawWorld(): void {
        const sky = ctx.createLinearGradient(0, 0, 0, HORIZON);
        sky.addColorStop(0, "#7cc8ff");
        sky.addColorStop(1, "#d8f0ff");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, HORIZON + 1);
        // Distant hills
        ctx.fillStyle = "#9bd88a";
        ctx.beginPath();
        ctx.moveTo(0, HORIZON);
        for (let x = 0; x <= W; x += 20) ctx.lineTo(x, HORIZON - 18 - Math.sin(x * 0.03 + 1) * 10 - Math.sin(x * 0.011) * 8);
        ctx.lineTo(W, HORIZON);
        ctx.fill();
        ctx.fillStyle = "#7ccf6a";
        ctx.fillRect(0, HORIZON, W, H - HORIZON);
        // Grass and road in bands so the stripes scroll in perspective.
        const band = 40;
        const z0 = Math.floor((cam.z + 25) / band) * band;
        for (let z = z0 + 2400; z >= z0; z -= band) {
            const a = project(-ROAD, z + band, 0), b = project(ROAD, z + band, 0), c = project(ROAD, z, 0), d = project(-ROAD, z, 0);
            const alt = Math.floor(z / band) % 2 === 0;
            quad([project(-ROAD * 6, z + band, 0), project(ROAD * 6, z + band, 0), project(ROAD * 6, z, 0), project(-ROAD * 6, z, 0)], alt ? "#86d672" : "#7ccf6a");
            quad([a, b, c, d], alt ? "#f4e9d8" : "#ece0cc");
            // Kerbs
            quad([project(-ROAD - 6, z + band, 0), a, d, project(-ROAD - 6, z, 0)], alt ? "#ff4d5e" : "#ffffff");
            quad([b, project(ROAD + 6, z + band, 0), project(ROAD + 6, z, 0), c], alt ? "#ff4d5e" : "#ffffff");
        }
    }

    function person(x: number, y: number, k: number, body: string, dark: string, ph: number, run: boolean): void {
        const h = 12 * k;
        const sw = run ? Math.sin(frames * 0.35 + ph) * h * 0.2 : 0;
        ctx.strokeStyle = dark;
        ctx.lineWidth = Math.max(1, h * 0.14);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(x - h * 0.08, y - h * 0.42);
        ctx.lineTo(x - h * 0.1 + sw * 0.3, y - (sw > 0 ? h * 0.1 : 0));
        ctx.moveTo(x + h * 0.08, y - h * 0.42);
        ctx.lineTo(x + h * 0.1 - sw * 0.3, y - (sw < 0 ? h * 0.1 : 0));
        ctx.stroke();
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.ellipse(x, y - h * 0.6, h * 0.2, h * 0.24, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y - h * 0.95, h * 0.16, 0, Math.PI * 2);
        ctx.fill();
        if (h > 9) {
            ctx.fillStyle = "rgba(255,255,255,0.35)";
            ctx.beginPath();
            ctx.arc(x - h * 0.05, y - h * 1.0, h * 0.06, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    function drawGroup(cx: number, cz: number, ch: number, n: number, body: string, dark: string, run: boolean): void {
        const r = radius(n);
        const g = project(cx, cz, ch);
        if (!g) return;
        ctx.fillStyle = "rgba(0,0,0,0.14)";
        ctx.beginPath();
        ctx.ellipse(g.x, g.y, (r + 4) * g.s, (r + 4) * g.s * 0.35, 0, 0, Math.PI * 2);
        ctx.fill();
        for (const p of formation(n)) {
            const q = project(cx + p.ox * r, cz + p.oz * r, ch);
            if (q) person(q.x, q.y, q.s, body, dark, p.ph, run);
        }
    }

    function badge(x: number, y: number, text: string, color: string, size = 18): void {
        ctx.font = canvasFont(size, 800);
        const w = Math.max(34, ctx.measureText(text).width + 16);
        ctx.fillStyle = color;
        ctx.strokeStyle = "#1e293b";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(x - w / 2, y - size * 0.75, w, size * 1.4, 9);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 3;
        ctx.strokeText(text, x, y - 1);
        ctx.fillText(text, x, y - 1);
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
    }

    function box(x0: number, x1: number, z0: number, z1: number, h: number, front: string, top: string, side: string, base = 0): void {
        const f = [project(x0, z0, h), project(x1, z0, h), project(x1, z0, base), project(x0, z0, base)];
        const t = [project(x0, z1, h), project(x1, z1, h), project(x1, z0, h), project(x0, z0, h)];
        const camSide = camX < x0 ? "l" : camX > x1 ? "r" : "";
        if (camSide === "l") quad([project(x0, z1, h), project(x0, z0, h), project(x0, z0, base), project(x0, z1, base)], side);
        if (camSide === "r") quad([project(x1, z0, h), project(x1, z1, h), project(x1, z1, base), project(x1, z0, base)], side);
        quad(t, top, "#1e293b");
        quad(f, front, "#1e293b");
    }

    function drawRow(row: Row): void {
        if (row.type === "gates" && !row.used) {
            for (const [op, x0, x1] of [[row.left, -ROAD, -3], [row.right, 3, ROAD]] as const) {
                const good = isGood(op);
                const pts = [project(x0, row.z, 46), project(x1, row.z, 46), project(x1, row.z, 0), project(x0, row.z, 0)];
                ctx.globalAlpha = 0.55;
                quad(pts, good ? "#38bdf8" : "#fb7185");
                ctx.globalAlpha = 1;
                quad(pts, "rgba(0,0,0,0)", good ? "#0369a1" : "#be123c");
                // Posts
                for (const x of [x0, x1]) box(x - 2.5, x + 2.5, row.z - 2, row.z + 2, 50, good ? "#0ea5e9" : "#f43f5e", "#e2e8f0", "#94a3b8");
                const c = project((x0 + x1) / 2, row.z, 26);
                if (c) {
                    ctx.font = canvasFont(Math.min(44, Math.max(10, 13 * c.s)), 900);
                    ctx.textAlign = "center";
                    ctx.textBaseline = "middle";
                    ctx.strokeStyle = good ? "#075985" : "#9f1239";
                    ctx.lineWidth = Math.max(2, 1.6 * c.s);
                    ctx.strokeText(opLabel(op), c.x, c.y);
                    ctx.fillStyle = "#ffffff";
                    ctx.fillText(opLabel(op), c.x, c.y);
                    ctx.textAlign = "left";
                    ctx.textBaseline = "alphabetic";
                }
            }
        } else if (row.type === "enemy" && row.count > 0) {
            drawGroup(row.x, row.z, 0, row.count, "#ef4444", "#7f1d1d", phase === "battle" && battle === row);
            const p = project(row.x, row.z, radius(row.count) * 0 + 26);
            if (p) badge(p.x, p.y - 10, fmt(row.count), "#ef4444", Math.min(20, Math.max(11, 6 * p.s)));
        } else if (row.type === "recruit" && !row.taken) {
            drawGroup(row.x, row.z, 0, row.count, "#cbd5e1", "#475569", false);
            const p = project(row.x, row.z, 26);
            if (p) badge(p.x, p.y - 10, `+${fmt(row.count)}`, "#94a3b8", Math.min(20, Math.max(11, 6 * p.s)));
        } else if (row.type === "saw") {
            const x = sawX(row);
            const a = project(-ROAD, row.z, 0), b = project(ROAD, row.z, 0);
            if (a && b) { ctx.strokeStyle = "#64748b"; ctx.lineWidth = Math.max(1, 2 * a.s); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
            const c = project(x, row.z, 14);
            if (!c) return;
            const R = 16 * c.s;
            ctx.save();
            ctx.translate(c.x, c.y);
            ctx.rotate(frames * 0.35 * (row.speed > 0 ? 1 : -1));
            ctx.fillStyle = "#cbd5e1";
            ctx.beginPath();
            for (let k = 0; k < 20; k++) {
                const ang = (k / 20) * Math.PI * 2, rr = k % 2 === 0 ? R : R * 0.78;
                if (k === 0) ctx.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
                else ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
            }
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = "#334155";
            ctx.lineWidth = Math.max(1, 0.15 * c.s * 10);
            ctx.stroke();
            ctx.fillStyle = "#e11d48";
            ctx.beginPath();
            ctx.arc(0, 0, R * 0.25, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        } else if (row.type === "wall") {
            const x0 = row.side < 0 ? -ROAD - 6 : ROAD - WALL_W, x1 = row.side < 0 ? -ROAD + WALL_W : ROAD + 6;
            box(x0, x1, row.z, row.z + 14, 34, "#a16207", "#ca8a04", "#854d0e");
            const p = project((x0 + x1) / 2, row.z, 18);
            if (p) {
                ctx.strokeStyle = "rgba(0,0,0,0.25)";
                ctx.lineWidth = Math.max(1, p.s);
                for (let k = 1; k < 3; k++) {
                    const l = project(x0, row.z, k * 11), r = project(x1, row.z, k * 11);
                    if (l && r) { ctx.beginPath(); ctx.moveTo(l.x, l.y); ctx.lineTo(r.x, r.y); ctx.stroke(); }
                }
            }
        } else if (row.type === "tower") {
            const z = row.z + 20;
            if (row.hp > 0 || phase !== "stairs") {
                box(-ROAD, ROAD, z, z + 40, 90, "#8b5cf6", "#a78bfa", "#6d28d9");
                for (let k = 0; k < 6; k++) {
                    const x = -ROAD + 4 + k * ((2 * ROAD - 20) / 5);
                    box(x, x + 16, z, z + 12, 104, "#7c3aed", "#c4b5fd", "#5b21b6", 90);
                }
                quad([project(-18, z, 46), project(18, z, 46), project(18, z, 0), project(-18, z, 0)], "#3b0764");
                const f = project(0, z + 20, 104), f2 = project(0, z + 20, 140);
                if (f && f2) {
                    ctx.strokeStyle = "#1e293b";
                    ctx.lineWidth = Math.max(1, f.s * 1.5);
                    ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f2.x, f2.y); ctx.stroke();
                    ctx.fillStyle = "#ef4444";
                    ctx.beginPath(); ctx.moveTo(f2.x, f2.y); ctx.lineTo(f2.x + 18 * f.s, f2.y + 6 * f.s); ctx.lineTo(f2.x, f2.y + 12 * f.s); ctx.fill();
                }
                const p = project(0, z, 66);
                if (p && row.hp > 0) badge(p.x, p.y, fmt(row.hp), "#f59e0b", Math.min(24, Math.max(12, 7 * p.s)));
            }
        }
    }

    const STEP_COLORS: [string, string, string][] = [
        ["#f43f5e", "#fda4af", "#be123c"], ["#f97316", "#fdba74", "#c2410c"], ["#eab308", "#fde047", "#a16207"],
        ["#22c55e", "#86efac", "#15803d"], ["#06b6d4", "#67e8f9", "#0e7490"], ["#3b82f6", "#93c5fd", "#1d4ed8"],
        ["#8b5cf6", "#c4b5fd", "#6d28d9"], ["#ec4899", "#f9a8d4", "#be185d"],
    ];
    /** One bonus step: a solid coloured block from the ground up, its multiplier on the front. */
    function drawStep(i: number): void {
        const tower = rows[rows.length - 1];
        if (!tower) return;
        const z = stairZ(i, tower.z), h = stairH(i) + STEP_RISE;
        const [front, top, side] = STEP_COLORS[i % STEP_COLORS.length];
        const reached = phase === "stairs" && i < stair;
        box(-ROAD * 0.8, ROAD * 0.8, z, z + STEP_D, h, front, reached ? "#fef9c3" : top, side);
        const p = project(0, z, h - STEP_RISE / 2);
        if (p && p.s > 0.25) {
            ctx.font = canvasFont(Math.min(26, 9 * p.s), 900);
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.lineWidth = Math.max(2, p.s * 1.2);
            ctx.strokeStyle = "rgba(0,0,0,0.35)";
            const label = `×${(1.2 + i * 0.2).toFixed(1)}`;
            ctx.strokeText(label, p.x, p.y);
            ctx.fillStyle = "#ffffff";
            ctx.fillText(label, p.x, p.y);
            ctx.textAlign = "left";
            ctx.textBaseline = "alphabetic";
        }
    }
    /** The gold platform waiting at the very top. */
    function drawSummit(): void {
        const tower = rows[rows.length - 1];
        if (!tower) return;
        const z = stairZ(STAIRS, tower.z), h = stairH(STAIRS) + STEP_RISE;
        box(-ROAD * 0.8, ROAD * 0.8, z, z + 70, h, "#f59e0b", "#fde68a", "#b45309");
        // A trophy in the middle
        const b = project(0, z + 30, h), t = project(0, z + 30, h + 46);
        if (b && t) {
            const s = b.s;
            ctx.fillStyle = "#facc15";
            ctx.strokeStyle = "#92400e";
            ctx.lineWidth = Math.max(1, s * 1.2);
            ctx.beginPath(); ctx.roundRect(b.x - 10 * s, b.y - 6 * s, 20 * s, 6 * s, 2 * s); ctx.fill(); ctx.stroke();
            ctx.fillRect(b.x - 2.5 * s, t.y + 26 * s, 5 * s, b.y - t.y - 30 * s);
            ctx.beginPath();
            ctx.moveTo(b.x - 14 * s, t.y); ctx.lineTo(b.x + 14 * s, t.y);
            ctx.quadraticCurveTo(b.x + 13 * s, t.y + 26 * s, b.x, t.y + 27 * s);
            ctx.quadraticCurveTo(b.x - 13 * s, t.y + 26 * s, b.x - 14 * s, t.y);
            ctx.fill(); ctx.stroke();
        }
    }

    function render(): void {
        cam = camera();
        ctx.save();
        if (shake && !lessMotion()) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
        drawWorld();
        const tower = rows[rows.length - 1];
        const items: { z: number; draw: () => void }[] = [];
        for (const row of rows) {
            if (row.z < cam.z + 25 || row.z > cam.z + 2500) continue;
            items.push({ z: row.type === "tower" ? row.z + 20 : row.z, draw: () => drawRow(row) });
        }
        if (tower && tower.z - cam.z < 2600) {
            for (let i = 0; i < STAIRS; i++) {
                const z = stairZ(i, tower.z);
                if (z + STEP_D > cam.z + 25) items.push({ z, draw: () => drawStep(i) });
            }
            items.push({ z: stairZ(STAIRS, tower.z), draw: drawSummit });
        }
        let cz = crowdZ, ch = crowdH, sortZ = crowdZ - 0.5;
        if (phase === "stairs" && stair > 0 && tower) {
            cz = stairZ(stair - 1, tower.z) + STEP_D / 2;
            ch = stairH(stair - 1) + STEP_RISE;
            sortZ = stairZ(stair - 1, tower.z) - 0.5; // on top of its step, so drawn after it
        }
        if (crowd > 0) items.push({ z: sortZ, draw: () => {
            drawGroup(crowdX, cz, ch, crowd, "#3b82f6", "#1e3a8a", phase !== "stairs" || stairWait > 3);
            const p = project(crowdX, cz, ch + 30);
            if (p) badge(p.x, p.y - 10, fmt(crowd), "#2563eb", 20);
        } });
        items.sort((a, b) => b.z - a.z).forEach((it) => it.draw());
        ctx.restore();

        for (const f of floaters) {
            ctx.globalAlpha = 1 - f.t / 50;
            ctx.font = canvasFont(20, 900);
            ctx.textAlign = "center";
            ctx.lineWidth = 4;
            ctx.strokeStyle = "#ffffff";
            ctx.strokeText(f.text, f.x, f.y);
            ctx.fillStyle = f.color;
            ctx.fillText(f.text, f.x, f.y);
            ctx.textAlign = "left";
            ctx.globalAlpha = 1;
        }
        // Progress bar along the top
        if (tower) {
            const t = Math.min(1, crowdZ / tower.z);
            ctx.fillStyle = "rgba(15,23,42,0.35)";
            ctx.beginPath(); ctx.roundRect(64, 14, W - 140, 10, 5); ctx.fill();
            ctx.fillStyle = "#2563eb";
            ctx.beginPath(); ctx.roundRect(64, 14, (W - 140) * t, 10, 5); ctx.fill();
            ctx.font = canvasFont(13, 800);
            ctx.fillStyle = "#0f172a";
            ctx.fillText(`Lv ${levelIndex + 1}`, 14, 24);
            ctx.fillText(`Coins ${fmt(progress.coins)}`, 14, 44);
        }
        if (phase === "stairs") {
            ctx.font = canvasFont(26, 900);
            ctx.textAlign = "center";
            ctx.lineWidth = 5;
            ctx.strokeStyle = "#1e293b";
            const txt = `Bonus ×${(1 + stair * 0.2).toFixed(1)}`;
            ctx.strokeText(txt, W / 2, 70);
            ctx.fillStyle = "#facc15";
            ctx.fillText(txt, W / 2, 70);
            ctx.textAlign = "left";
        }
    }

    // --- Input ------------------------------------------------------------

    let drag: { x: number; t: number } | null = null;
    function pointerX(event: PointerEvent): number {
        const rect = canvas.getBoundingClientRect();
        return ((event.clientX - rect.left) / rect.width) * W;
    }
    canvas.addEventListener("pointerdown", (e) => { drag = { x: pointerX(e), t: targetX }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener("pointermove", (e) => { if (drag) targetX = drag.t + (pointerX(e) - drag.x) * ((2 * ROAD) / W) * 1.3; });
    canvas.addEventListener("pointerup", () => { drag = null; });
    canvas.addEventListener("pointercancel", () => { drag = null; });

    function onKey(event: KeyboardEvent, down: boolean): void {
        if (event.code === "ArrowLeft" || event.code === "KeyA") keys.left = down;
        else if (event.code === "ArrowRight" || event.code === "KeyD") keys.right = down;
        else return;
        if (running) event.preventDefault();
    }
    const onKeyDown = (e: KeyboardEvent): void => onKey(e, true);
    const onKeyUp = (e: KeyboardEvent): void => onKey(e, false);
    const onBlur = (): void => { keys.left = keys.right = false; };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    actionBtn.addEventListener("click", start);
    restartBtn.addEventListener("click", start);

    Object.defineProperty(canvas, "probe", {
        value: () => ({ running, crowd, phase, x: crowdX, z: crowdZ, level: levelIndex, coins: progress.coins, stair,
            rows: rows.map((r) => ({ type: r.type, z: r.z, x: r.type === "enemy" || r.type === "recruit" ? r.x : r.type === "saw" ? sawX(r) : 0,
                side: r.type === "wall" ? r.side : 0, left: r.type === "gates" ? applyOp(crowd, r.left) : 0, right: r.type === "gates" ? applyOp(crowd, r.right) : 0 })) }),
    });
    Object.defineProperty(canvas, "steer", { value: (x: number) => { targetX = x; } });

    resetLevel();
    showPopup(`Level ${levelIndex + 1}`, progress.stars.length ? `Stars earned: ${progress.stars.reduce((a, b) => a + (b ?? 0), 0)}` : "Start small. Grow into an army.", "Start");

    // Survive a reload: back into the level you were running, paused.
    const saved = loadGame<{ level: number }>("crowd-rush");
    if (saved && Number.isInteger(saved.level) && saved.level >= 0 && saved.level <= progress.level) {
        levelIndex = saved.level;
        levelLineEl.textContent = `Level ${levelIndex + 1}`;
        start();
        pause.pause();
    }
    // Kept while playing, including the short "going again" moment after a fail.
    const keeper = autoSave("crowd-rush", () => (popupEl.classList.contains("hidden") ? { level: levelIndex } : null));

    return () => {
        keeper.stop();
        pause.destroy();
        stop();
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
