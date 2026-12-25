import { getHighScore, updateHighScore } from "../../shared/highscore";
import { $ } from "../../src/dom";
import { bubblyPanel, canvasFont, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";

const HIGH_SCORE_KEY = "road-hopper:best-distance";

const COLS = 9;
let ROWS_AHEAD = 7; // flexible: more rows ahead on tall screens
const ROWS_BEHIND = 3;
const VISIBLE_ROWS = ROWS_AHEAD + ROWS_BEHIND + 1;
const CELL = 40;
const CANVAS_W = COLS * CELL;
let CANVAS_H = VISIBLE_ROWS * CELL;
const SWIPE_THRESHOLD = 20;

// Lanes: grass (safe), roads (cars), rivers (ride the logs or stand on lily
// pads, the water is deadly) and railways (long quiet spells, then a very
// fast train after a short flashing warning).
interface Lane {
    type: "safe" | "road" | "river" | "rail";
    direction?: 1 | -1;
    speed?: number;
    /** Road: car x positions. River: log x positions. */
    cars?: number[];
    /** Road: car width. River: log width. */
    carWidth?: number;
    /** River lanes with lily pads instead of logs: the pad columns. */
    pads?: number[];
    /** Rail: frames until the next train (counts down while waiting). */
    trainTimer?: number;
    /** Rail: the train's left edge while it's passing, else null. */
    trainX?: number | null;
}

type BlockKind = "road" | "river" | "rail";
const TRAIN_SPEED = 15; // px per frame: crosses the screen in well under a second
const TRAIN_LEN = CELL * 10;
const TRAIN_WARN = 60; // frames of flashing signal before it arrives
const nextTrainWait = (): number => 300 + Math.random() * 360; // 5-11 s

const TEMPLATE = `
<div class="page-shell">
    <h1>Road Hopper</h1>
    <p>Arrow Keys/WASD or swipe to hop — dodge traffic, ride logs across rivers, and watch the signals for trains</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready to cross?</p>
                <p id="highScore" class="high-score">Best: --</p>
                <button id="actionBtn" class="btn-danger">Start</button>
            </div>
        </div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render(), {
        min: 0.42, max: 1.0, keep: "w", step: CELL,
        onShape: (_w, h) => {
            CANVAS_H = h;
            ROWS_AHEAD = Math.max(3, Math.round(h / CELL) - ROWS_BEHIND - 1);
        },
    });
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => running });
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");

    let lanes = new Map<number, Lane>();
    let blockKinds = new Map<number, BlockKind>();
    // px: the frog's centre in canvas pixels (logs carry it between columns).
    let player = { px: Math.floor(COLS / 2) * CELL + CELL / 2, row: 0 };
    let lastFrame = 0;
    const DEATH_MS = 950;
    // Set while the death animation plays (before the popup shows).
    let dying: { cause: "car" | "water" | "train"; t0: number; dir: 1 | -1; msg: string } | null = null;
    // ?demo: test hook (jump ahead, no deaths) for automated screenshots.
    const demo = { god: false, lanes: (): Map<number, Lane> => lanes, jump: (row: number): void => { player.row = row; score = Math.max(score, row); } };
    if (new URLSearchParams(location.search).has("demo")) {
        demo.god = true;
        (window as unknown as { __rh: typeof demo }).__rh = demo;
    }
    let facing = { x: 0, y: 1 }; // last hop direction (y: +1 = up the screen)
    let hopStart = 0; // ms timestamp of the last hop, for the bounce
    let score = 0;
    let running = false;
    let popupVisible = true;
    let rafId: number | null = null;

    /** Rows come in blocks of 4: one grass row then three of a kind. */
    function kindOf(block: number): BlockKind {
        let kind = blockKinds.get(block);
        if (!kind) {
            const r = Math.random();
            kind = block <= 0 ? "road" : r < 0.45 ? "road" : r < 0.78 || block < 2 ? "river" : "rail";
            // Never the same water/rail block twice in a row.
            if (kind !== "road" && blockKinds.get(block - 1) === kind) kind = "road";
            blockKinds.set(block, kind);
        }
        return kind;
    }

    function makeRoad(row: number): Lane {
        const direction: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
        const speedBoost = Math.min(row * 0.015, 1.2);
        const speed = 1 + Math.random() * 1.4 + speedBoost;
        const carWidth = CELL * 0.8;
        const carCount = 2 + Math.floor(Math.random() * 2);
        const spacing = CANVAS_W / carCount;
        const cars: number[] = [];
        for (let i = 0; i < carCount; i++) {
            cars.push(i * spacing + Math.random() * (spacing * 0.4));
        }
        return { type: "road", direction, speed, cars, carWidth };
    }

    function makeRiver(row: number): Lane {
        const prev = lanes.get(row - 1);
        // Lily pads: still stepping stones (never two pad rows in a row).
        if (!prev?.pads && Math.random() < 0.35) {
            const cols = [...Array(COLS).keys()].sort(() => Math.random() - 0.5);
            const pads = cols.slice(0, 3 + Math.floor(Math.random() * 2)).sort((a, b) => a - b);
            return { type: "river", pads };
        }
        const direction: 1 | -1 = prev?.type === "river" && prev.direction ? (-prev.direction as 1 | -1) : Math.random() < 0.5 ? 1 : -1;
        const speed = 0.8 + Math.random() * 0.9 + Math.min(row * 0.004, 0.5);
        const logWidth = CELL * (2 + Math.floor(Math.random() * 2));
        const count = 3;
        const loopLen = CANVAS_W + logWidth;
        const cars: number[] = [];
        for (let i = 0; i < count; i++) cars.push(-logWidth + (i * loopLen) / count + Math.random() * CELL * 0.6);
        return { type: "river", direction, speed, cars, carWidth: logWidth };
    }

    function makeRail(): Lane {
        return { type: "rail", direction: Math.random() < 0.5 ? 1 : -1, trainTimer: 90 + Math.random() * 420, trainX: null };
    }

    function generateLane(row: number): Lane {
        if (row <= 1) return { type: "safe" };
        if (row % 4 === 0) return { type: "safe" };
        const kind = kindOf(Math.floor(row / 4));
        if (kind === "river") return makeRiver(row);
        if (kind === "rail") return row % 4 === 1 || Math.random() < 0.5 ? makeRail() : makeRoad(row);
        if (Math.random() < 0.12) return { type: "safe" };
        return makeRoad(row);
    }

    function getLane(row: number): Lane {
        let lane = lanes.get(row);
        if (!lane) {
            lane = generateLane(row);
            lanes.set(row, lane);
        }
        return lane;
    }

    function updateLane(lane: Lane, dt: number): void {
        if (lane.type === "rail") {
            if (lane.trainX === null || lane.trainX === undefined) {
                lane.trainTimer! -= dt;
                if (lane.trainTimer! <= 0) lane.trainX = lane.direction === 1 ? -TRAIN_LEN : CANVAS_W;
            } else {
                lane.trainX += lane.direction! * TRAIN_SPEED * dt;
                if (lane.trainX > CANVAS_W + 4 || lane.trainX < -TRAIN_LEN - 4) {
                    lane.trainX = null;
                    lane.trainTimer = nextTrainWait();
                }
            }
            return;
        }
        if (!lane.cars || !lane.carWidth) return;
        const w = lane.carWidth;
        for (let i = 0; i < lane.cars.length; i++) {
            lane.cars[i] += lane.direction! * lane.speed! * dt;
            if (lane.direction === 1 && lane.cars[i] > CANVAS_W) lane.cars[i] -= CANVAS_W + w;
            if (lane.direction === -1 && lane.cars[i] < -w) lane.cars[i] += CANVAS_W + w;
        }
    }

    /** Index of the log the frog is standing on, or -1. */
    function logUnder(lane: Lane): number {
        if (!lane.cars || !lane.carWidth) return -1;
        return lane.cars.findIndex((x) => player.px > x + 4 && player.px < x + lane.carWidth! - 4);
    }

    /** What killed the frog this frame, if anything. */
    function checkCollision(): "car" | "water" | "train" | null {
        const lane = getLane(player.row);
        const left = player.px - CELL / 2 + 4;
        const right = player.px + CELL / 2 - 4;
        if (lane.type === "road" && lane.cars && lane.carWidth) {
            if (lane.cars.some((x) => right > x && left < x + lane.carWidth!)) return "car";
        } else if (lane.type === "rail") {
            const t = lane.trainX;
            if (t !== null && t !== undefined && right > t && left < t + TRAIN_LEN) return "train";
        } else if (lane.type === "river") {
            if (player.px < 0 || player.px > CANVAS_W) return "water"; // swept off the screen
            if (lane.pads) {
                if (!lane.pads.some((c) => Math.abs(c * CELL + CELL / 2 - player.px) < CELL * 0.45)) return "water";
            } else if (logUnder(lane) < 0) return "water";
        }
        return null;
    }

    function resetState(): void {
        lanes = new Map();
        blockKinds = new Map();
        dying = null;
        player = { px: Math.floor(COLS / 2) * CELL + CELL / 2, row: 0 };
        score = 0;

        const best = getHighScore(HIGH_SCORE_KEY);
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
        highScoreEl.classList.remove("is-new-record");

        render();
    }

    function showPopup(message: string, buttonLabel: string): void {
        popupMessageEl.textContent = message;
        actionBtn.textContent = buttonLabel;
        popupEl.classList.remove("hidden");
        popupVisible = true;
    }

    function hidePopup(): void {
        popupEl.classList.add("hidden");
        popupVisible = false;
    }

    function beginRun(): void {
        resetState();
        running = true;
        lastFrame = performance.now();
        hidePopup();
        if (rafId !== null) cancelAnimationFrame(rafId);
        loop();
    }

    function endGame(cause: "car" | "water" | "train" = "car"): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);

        const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, score, "max");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);

        const what = cause === "water" ? "Splash!" : cause === "train" ? "Flattened by a train!" : "Splat!";
        // Play the death out (the world keeps moving), then show the popup.
        dying = { cause, t0: performance.now(), dir: getLane(player.row).direction ?? 1, msg: `${what} Distance: ${score}` };
        lastFrame = performance.now();
        const deathLoop = (): void => {
            if (!dying) return;
            const now = performance.now();
            const dt = Math.min(3, (now - lastFrame) / (1000 / 60));
            lastFrame = now;
            for (let r = player.row - ROWS_BEHIND; r <= player.row + ROWS_AHEAD; r++) updateLane(getLane(r), dt);
            render();
            if (now - dying.t0 >= DEATH_MS) {
                showPopup(dying.msg, "Restart");
                return;
            }
            rafId = requestAnimationFrame(deathLoop);
        };
        rafId = requestAnimationFrame(deathLoop);
    }

    function tryMove(dCol: number, dRow: number): void {
        if (!running) return;

        const newRow = player.row + dRow;
        if (newRow < 0) return;
        const target = getLane(newRow);
        let nx = player.px + dCol * CELL;
        // Onto a log: keep the exact spot. Anywhere else: land on a grid column.
        if (!(target.type === "river" && target.cars)) nx = Math.round((nx - CELL / 2) / CELL) * CELL + CELL / 2;
        if (nx < CELL / 2 - 1 || nx > CANVAS_W - CELL / 2 + 1) {
            if (dCol !== 0) return; // no hopping off the sides
            nx = Math.min(CANVAS_W - CELL / 2, Math.max(CELL / 2, nx));
        }

        player.px = nx;
        player.row = newRow;
        facing = { x: dCol, y: dRow };
        hopStart = performance.now();
        if (newRow > score) {
            score = newRow;
        }

        render();
    }

    function drawHud(): void {
        bubblyPanel(ctx, 4, 4, CANVAS_W - 8, 24, { fill: "rgba(10, 8, 23, 0.72)", outline: CANVAS_COLORS.purple, radius: 8, lineWidth: 2 });
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(13, 700);
        ctx.textBaseline = "middle";
        ctx.textAlign = "center";
        ctx.fillText(`Distance: ${score}`, CANVAS_W / 2, 16);
        ctx.textAlign = "left";
    }

    // --- Rendering ------------------------------------------------------------

    /** Stable pseudo-random number per (row, k) so decorations don't flicker. */
    function hash(row: number, k: number): number {
        let h = (row * 374761393 + k * 668265263) | 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }

    const CAR_COLORS = ["#ef4444", "#3b82f6", "#f59e0b", "#10b981", "#8b5cf6", "#f97316", "#e5e7eb", "#ec4899"];
    type Vehicle = "car" | "taxi" | "van" | "truck";

    function drawGrass(y: number, row: number): void {
        ctx.fillStyle = row % 2 === 0 ? "#4caf50" : "#47a84b";
        ctx.fillRect(0, y, CANVAS_W, CELL);
        // Tufts and the odd flower
        for (let k = 0; k < 7; k++) {
            const x = hash(row, k) * CANVAS_W;
            const ty = y + 6 + hash(row, k + 20) * (CELL - 12);
            ctx.strokeStyle = "rgba(30, 90, 35, 0.55)";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(x, ty + 4);
            ctx.lineTo(x - 2, ty - 2);
            ctx.moveTo(x + 2, ty + 4);
            ctx.lineTo(x + 3, ty - 1);
            ctx.stroke();
            if (hash(row, k + 40) < 0.25) {
                ctx.fillStyle = hash(row, k + 60) < 0.5 ? "#fde047" : "#f9a8d4";
                ctx.beginPath();
                ctx.arc(x + 8, ty, 2.2, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }

    function drawRoad(y: number, row: number): void {
        ctx.fillStyle = "#3f4651";
        ctx.fillRect(0, y, CANVAS_W, CELL);
        // Subtle asphalt speckle
        ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
        for (let k = 0; k < 10; k++) ctx.fillRect(hash(row, k) * CANVAS_W, y + hash(row, k + 9) * CELL, 2, 2);
        // Curbs where the road meets grass, dashed lines between road lanes.
        const above = getLane(row + 1), below = getLane(row - 1);
        ctx.fillStyle = "#9ca3af";
        if (above.type !== "road") ctx.fillRect(0, y, CANVAS_W, 3);
        if (below.type !== "road") ctx.fillRect(0, y + CELL - 3, CANVAS_W, 3);
        if (above.type === "road") {
            ctx.fillStyle = "rgba(248, 250, 252, 0.7)";
            for (let x = 4; x < CANVAS_W; x += 26) ctx.fillRect(x, y - 1, 14, 2);
        }
    }

    function drawVehicle(x: number, y: number, w: number, dir: 1 | -1, row: number, i: number): void {
        const kinds: Vehicle[] = ["car", "car", "taxi", "van", "truck"];
        const kind = kinds[Math.floor(hash(row, i + 100) * kinds.length)];
        const color = kind === "taxi" ? "#facc15" : kind === "truck" ? "#e5e7eb" : CAR_COLORS[Math.floor(hash(row, i + 200) * CAR_COLORS.length)];
        const h = CELL - 12;
        const top = y + 6;
        ctx.save();
        // Draw facing right, mirror for left-moving lanes.
        ctx.translate(x + w / 2, top + h / 2);
        ctx.scale(dir, 1);
        const L = w / 2, H = h / 2;
        // Shadow
        ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
        ctx.beginPath();
        ctx.roundRect(-L + 2, -H + 3, w, h, 6);
        ctx.fill();
        // Wheels peeking out
        ctx.fillStyle = "#111827";
        for (const wx of [-L * 0.6, L * 0.55]) {
            ctx.fillRect(wx - 4, -H - 1.5, 8, 3);
            ctx.fillRect(wx - 4, H - 1.5, 8, 3);
        }
        if (kind === "truck") {
            // Cab + cargo box
            ctx.fillStyle = "#2563eb";
            ctx.beginPath();
            ctx.roundRect(L * 0.35, -H, L * 0.65, h, 4);
            ctx.fill();
            ctx.fillStyle = "#93c5fd";
            ctx.fillRect(L * 0.72, -H + 3, L * 0.2, h - 6);
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.roundRect(-L, -H, L * 1.3, h, 3);
            ctx.fill();
            ctx.strokeStyle = "rgba(0, 0, 0, 0.15)";
            ctx.lineWidth = 1;
            for (let k = 1; k < 4; k++) {
                ctx.beginPath();
                ctx.moveTo(-L + (k * L * 1.3) / 4, -H + 2);
                ctx.lineTo(-L + (k * L * 1.3) / 4, H - 2);
                ctx.stroke();
            }
        } else {
            const body = ctx.createLinearGradient(0, -H, 0, H);
            body.addColorStop(0, color);
            body.addColorStop(0.5, color);
            body.addColorStop(1, "rgba(0, 0, 0, 0.35)");
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.roundRect(-L, -H, w, h, kind === "van" ? 4 : 8);
            ctx.fill();
            ctx.fillStyle = body;
            ctx.fill();
            // Windscreen, roof, rear window
            ctx.fillStyle = "#1e293b";
            const roofW = kind === "van" ? L * 1.2 : L * 0.8;
            ctx.beginPath();
            ctx.roundRect(L * 0.15, -H + 3, L * 0.38, h - 6, 3);
            ctx.fill();
            ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
            ctx.fillRect(-roofW / 2 - L * 0.1, -H + 4, roofW, h - 8);
            ctx.fillStyle = "#1e293b";
            ctx.beginPath();
            ctx.roundRect(-L * 0.72, -H + 4, L * 0.22, h - 8, 2);
            ctx.fill();
            if (kind === "taxi") {
                ctx.fillStyle = "#111827";
                ctx.fillRect(-L * 0.25, -3, L * 0.3, 6);
            }
        }
        // Headlights (front) and tail lights (back)
        ctx.fillStyle = "#fef9c3";
        ctx.fillRect(L - 3, -H + 2, 3, 4);
        ctx.fillRect(L - 3, H - 6, 3, 4);
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(-L, -H + 2, 2, 4);
        ctx.fillRect(-L, H - 6, 2, 4);
        ctx.restore();
    }

    function drawRiver(y: number, row: number): void {
        const g = ctx.createLinearGradient(0, y, 0, y + CELL);
        g.addColorStop(0, "#1d6fb8");
        g.addColorStop(1, "#155a99");
        ctx.fillStyle = g;
        ctx.fillRect(0, y, CANVAS_W, CELL);
        // Drifting ripples
        const t = performance.now() / 1000;
        ctx.strokeStyle = "rgba(186, 230, 253, 0.35)";
        ctx.lineWidth = 1.5;
        for (let k = 0; k < 5; k++) {
            const x = ((hash(row, k) * CANVAS_W + t * 12 * (k % 2 ? 1 : -1)) % CANVAS_W + CANVAS_W) % CANVAS_W;
            const ry = y + 8 + hash(row, k + 9) * (CELL - 16);
            ctx.beginPath();
            ctx.moveTo(x, ry);
            ctx.quadraticCurveTo(x + 6, ry - 3, x + 12, ry);
            ctx.quadraticCurveTo(x + 18, ry + 3, x + 24, ry);
            ctx.stroke();
        }
        // Muddy banks where the river meets land
        ctx.fillStyle = "rgba(120, 85, 40, 0.55)";
        if (getLane(row + 1).type !== "river") ctx.fillRect(0, y, CANVAS_W, 3);
        if (getLane(row - 1).type !== "river") ctx.fillRect(0, y + CELL - 3, CANVAS_W, 3);
    }

    function drawLog(x: number, y: number, w: number): void {
        const top = y + 7, h = CELL - 14;
        ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
        ctx.beginPath();
        ctx.roundRect(x + 2, top + 4, w, h, h / 2);
        ctx.fill();
        const g = ctx.createLinearGradient(0, top, 0, top + h);
        g.addColorStop(0, "#a16207");
        g.addColorStop(0.5, "#854d0e");
        g.addColorStop(1, "#5c3a0a");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect(x, top, w, h, h / 2);
        ctx.fill();
        // Bark lines
        ctx.strokeStyle = "rgba(40, 20, 5, 0.4)";
        ctx.lineWidth = 1.2;
        for (let bx = x + 14; bx < x + w - 14; bx += 17) {
            ctx.beginPath();
            ctx.moveTo(bx, top + 4);
            ctx.lineTo(bx + 8, top + 4);
            ctx.moveTo(bx + 5, top + h - 5);
            ctx.lineTo(bx + 13, top + h - 5);
            ctx.stroke();
        }
        // Cut end with rings
        const ex = x + w - h / 2;
        ctx.fillStyle = "#d6a35c";
        ctx.beginPath();
        ctx.ellipse(ex, top + h / 2, h * 0.32, h / 2 - 1, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(120, 70, 20, 0.7)";
        ctx.beginPath();
        ctx.ellipse(ex, top + h / 2, h * 0.17, h * 0.27, 0, 0, Math.PI * 2);
        ctx.stroke();
    }

    function drawPad(cx: number, cy: number, row: number, i: number): void {
        const r = CELL * 0.4;
        const notch = hash(row, i + 300) * Math.PI * 2;
        ctx.fillStyle = "rgba(0, 0, 0, 0.2)";
        ctx.beginPath();
        ctx.arc(cx + 2, cy + 3, r, 0, Math.PI * 2);
        ctx.fill();
        const g = ctx.createRadialGradient(cx - 4, cy - 4, 2, cx, cy, r);
        g.addColorStop(0, "#86efac");
        g.addColorStop(1, "#15803d");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r, notch + 0.35, notch + Math.PI * 2 - 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "rgba(20, 83, 45, 0.5)";
        ctx.lineWidth = 1;
        for (let k = 1; k < 6; k++) {
            const a = notch + (k * Math.PI * 2) / 6;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + Math.cos(a) * r * 0.85, cy + Math.sin(a) * r * 0.85);
            ctx.stroke();
        }
        if (hash(row, i + 400) < 0.3) {
            ctx.fillStyle = "#f9a8d4";
            for (let k = 0; k < 5; k++) {
                const a = (k * Math.PI * 2) / 5;
                ctx.beginPath();
                ctx.ellipse(cx + Math.cos(a) * 3.5 - 5, cy + Math.sin(a) * 3.5 - 5, 3, 1.8, a, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.fillStyle = "#fde047";
            ctx.beginPath();
            ctx.arc(cx - 5, cy - 5, 1.8, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    function trainWarning(lane: Lane): boolean {
        return lane.trainX !== null && lane.trainX !== undefined ? true : (lane.trainTimer ?? 999) < TRAIN_WARN;
    }

    function drawRail(y: number, row: number, lane: Lane): void {
        ctx.fillStyle = "#6b6259";
        ctx.fillRect(0, y, CANVAS_W, CELL);
        ctx.fillStyle = "rgba(0, 0, 0, 0.12)";
        for (let k = 0; k < 40; k++) ctx.fillRect(hash(row, k) * CANVAS_W, y + hash(row, k + 50) * CELL, 2, 2);
        // Sleepers then rails
        ctx.fillStyle = "#5b3a1e";
        for (let x = 3; x < CANVAS_W; x += 16) ctx.fillRect(x, y + 6, 8, CELL - 12);
        ctx.fillStyle = "#cbd5e1";
        ctx.fillRect(0, y + 11, CANVAS_W, 3);
        ctx.fillRect(0, y + CELL - 14, CANVAS_W, 3);
        ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
        ctx.fillRect(0, y + 14, CANVAS_W, 1);
        ctx.fillRect(0, y + CELL - 11, CANVAS_W, 1);
        // Signal post on the right: flashes red before and while a train passes.
        const sx = CANVAS_W - 12, sy = y + 4;
        ctx.fillStyle = "#1f2937";
        ctx.beginPath();
        ctx.roundRect(sx - 7, sy, 14, 14, 4);
        ctx.fill();
        const on = trainWarning(lane) && Math.floor(performance.now() / 160) % 2 === 0;
        // The whole track glows red while a train is due, so it's hard to miss.
        if (on) {
            ctx.fillStyle = "rgba(239, 68, 68, 0.18)";
            ctx.fillRect(0, y, CANVAS_W, CELL);
            ctx.fillStyle = "#1f2937";
        }
        ctx.fillStyle = on ? "#ef4444" : "#4b1d1d";
        if (on) {
            ctx.shadowColor = "#ef4444";
            ctx.shadowBlur = 12;
        }
        ctx.beginPath();
        ctx.arc(sx, sy + 7, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
    }

    function drawTrain(x: number, y: number, dir: 1 | -1): void {
        const top = y + 3, h = CELL - 6;
        const carW = CELL * 2.4, gap = 4;
        ctx.save();
        // Draw facing right; mirror for left-bound trains.
        if (dir === -1) {
            ctx.translate(2 * x + TRAIN_LEN, 0);
            ctx.scale(-1, 1);
        }
        let cx = x;
        const cars = Math.floor(TRAIN_LEN / (carW + gap));
        for (let i = 0; i < cars; i++) {
            const loco = i === cars - 1;
            const w = loco ? TRAIN_LEN - (cx - x) : carW;
            ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
            ctx.fillRect(cx + 2, top + 4, w, h);
            const g = ctx.createLinearGradient(0, top, 0, top + h);
            g.addColorStop(0, loco ? "#f87171" : "#60a5fa");
            g.addColorStop(1, loco ? "#991b1b" : "#1e40af");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.roundRect(cx, top, w, h, loco ? [3, 12, 12, 3] : 3);
            ctx.fill();
            if (loco) {
                ctx.fillStyle = "#1e293b";
                ctx.fillRect(cx + w - 20, top + 5, 10, h - 10);
                ctx.fillStyle = "#fef9c3";
                ctx.fillRect(cx + w - 4, top + 4, 3, 5);
                ctx.fillRect(cx + w - 4, top + h - 9, 3, 5);
                ctx.fillStyle = "#fde047";
                ctx.fillRect(cx + 4, top + h / 2 - 2, w - 30, 4);
            } else {
                ctx.fillStyle = "#dbeafe";
                for (let wx = cx + 7; wx < cx + w - 12; wx += 16) ctx.fillRect(wx, top + 6, 10, h - 12);
            }
            cx += w + gap;
        }
        ctx.restore();
    }

    /** The hopper: a little frog that faces where it last jumped and bounces on each hop. */
    function drawFrog(cx: number, cy: number): void {
        const t = Math.min(1, (performance.now() - hopStart) / 160);
        const hop = Math.sin(t * Math.PI); // 0..1..0 over the hop
        const scale = 1 + hop * 0.18;
        const ang = Math.atan2(-facing.y, facing.x) + Math.PI / 2; // 0 = facing up the screen
        ctx.save();
        ctx.translate(cx, cy - hop * 5);
        if (dying) {
            const p = Math.min(1, (performance.now() - dying.t0) / DEATH_MS);
            if (dying.cause === "car" || dying.cause === "train") {
                // Run over: squashed flat with a little splat (the vehicle is drawn on top)
                const q = Math.min(1, p * 5);
                ctx.fillStyle = `rgba(22, 101, 52, ${0.5 * q})`;
                ctx.beginPath();
                for (let k = 0; k < 7; k++) {
                    const a = (k / 7) * Math.PI * 2;
                    ctx.moveTo(0, 0);
                    ctx.arc(Math.cos(a) * 12 * q, Math.sin(a) * 8 * q, 4 * q, 0, Math.PI * 2);
                }
                ctx.fill();
                ctx.scale(1 + 0.6 * q, 1 - 0.7 * q);
            } else if (dying.cause === "water") {
                // Splash rings, frog sinking out of sight
                for (let k = 0; k < 3; k++) {
                    const rp = p * 1.2 - k * 0.18;
                    if (rp <= 0 || rp >= 1) continue;
                    ctx.strokeStyle = `rgba(224, 242, 254, ${0.9 * (1 - rp)})`;
                    ctx.lineWidth = 2.5;
                    ctx.beginPath();
                    ctx.ellipse(0, 4, 8 + rp * 26, 4 + rp * 12, 0, 0, Math.PI * 2);
                    ctx.stroke();
                }
                if (p < 0.25) {
                    ctx.fillStyle = "rgba(224, 242, 254, 0.9)";
                    for (let k = 0; k < 6; k++) {
                        const a = -Math.PI * (0.15 + 0.7 * (k / 5));
                        const d = p * 4 * 18;
                        ctx.beginPath();
                        ctx.arc(Math.cos(a) * d, Math.sin(a) * d - p * 20, 2.5, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
                const sink = Math.max(0, 1 - p * 1.6);
                ctx.globalAlpha = sink;
                ctx.scale(0.4 + 0.6 * sink, 0.4 + 0.6 * sink);
            }
        }
        ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
        ctx.beginPath();
        ctx.ellipse(0, 5 + hop * 5, 11, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.rotate(ang);
        ctx.scale(scale, scale);
        // Back legs
        ctx.fillStyle = "#15803d";
        ctx.beginPath();
        ctx.ellipse(-9, 7, 5, 7, -0.5, 0, Math.PI * 2);
        ctx.ellipse(9, 7, 5, 7, 0.5, 0, Math.PI * 2);
        ctx.fill();
        // Body
        const g = ctx.createRadialGradient(-3, -3, 2, 0, 0, 13);
        g.addColorStop(0, "#86efac");
        g.addColorStop(1, "#16a34a");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(0, 1, 10, 12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#14532d";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        // Spots
        ctx.fillStyle = "rgba(20, 83, 45, 0.5)";
        ctx.beginPath();
        ctx.arc(-3, 5, 2, 0, Math.PI * 2);
        ctx.arc(4, 3, 1.6, 0, Math.PI * 2);
        ctx.fill();
        // Eyes on top of the head
        for (const ex of [-5, 5]) {
            ctx.fillStyle = "#f0fdf4";
            ctx.beginPath();
            ctx.arc(ex, -9, 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#111827";
            ctx.beginPath();
            ctx.arc(ex, -10, 2, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    function render(): void {
        for (let r = player.row - ROWS_BEHIND - 1; r <= player.row + ROWS_AHEAD; r++) {
            const lane = getLane(r);
            const screenRowFromTop = player.row + ROWS_AHEAD - r;
            const y = screenRowFromTop * CELL;
            if (lane.type === "safe") drawGrass(y, r);
            else if (lane.type === "river") drawRiver(y, r);
            else if (lane.type === "rail") drawRail(y, r, lane);
            else drawRoad(y, r);
        }
        // Logs and lily pads sit under the frog...
        for (let r = player.row - ROWS_BEHIND - 1; r <= player.row + ROWS_AHEAD; r++) {
            const lane = getLane(r);
            if (lane.type !== "river") continue;
            const y = (player.row + ROWS_AHEAD - r) * CELL;
            if (lane.pads) lane.pads.forEach((c, i) => drawPad(c * CELL + CELL / 2, y + CELL / 2, r, i));
            else lane.cars?.forEach((x) => drawLog(x, y, lane.carWidth!));
        }

        const playerScreenY = ROWS_AHEAD * CELL;
        drawFrog(player.px, playerScreenY + CELL / 2);

        // ...while cars and trains drive over it.
        for (let r = player.row - ROWS_BEHIND - 1; r <= player.row + ROWS_AHEAD; r++) {
            const lane = getLane(r);
            if (lane.type !== "road" || !lane.cars || !lane.carWidth) continue;
            const y = (player.row + ROWS_AHEAD - r) * CELL;
            lane.cars.forEach((carX, i) => drawVehicle(carX, y, lane.carWidth!, lane.direction!, r, i));
        }

        for (let r = player.row - ROWS_BEHIND - 1; r <= player.row + ROWS_AHEAD; r++) {
            const lane = getLane(r);
            if (lane.type === "rail" && lane.trainX !== null && lane.trainX !== undefined) {
                drawTrain(lane.trainX, (player.row + ROWS_AHEAD - r) * CELL, lane.direction!);
            }
        }

        drawHud();
    }

    function loop(): void {
        if (!running) return;
        if (pause.paused) {
            lastFrame = performance.now();
            rafId = requestAnimationFrame(loop);
            return;
        }

        // Movement is scaled to a 60 fps frame so speed doesn't depend on the screen's refresh rate.
        const now = performance.now();
        const dt = Math.min(3, Math.max(0, (now - lastFrame) / (1000 / 60)));
        lastFrame = now;

        // Riding a log: move with it.
        const here = getLane(player.row);
        const riding = here.type === "river" && here.cars ? logUnder(here) : -1;
        for (let r = player.row - ROWS_BEHIND; r <= player.row + ROWS_AHEAD; r++) {
            updateLane(getLane(r), dt);
        }
        if (riding >= 0) player.px += here.direction! * here.speed! * dt;

        const hit = checkCollision();
        if (hit && !demo.god) {
            endGame(hit);
            return;
        }

        render();
        rafId = requestAnimationFrame(loop);
    }

    function handleKeydown(event: KeyboardEvent): void {
        const keyMap: Record<string, [number, number]> = {
            ArrowUp: [0, 1],
            w: [0, 1],
            ArrowDown: [0, -1],
            s: [0, -1],
            ArrowLeft: [-1, 0],
            a: [-1, 0],
            ArrowRight: [1, 0],
            d: [1, 0],
        };
        const move = keyMap[event.key];
        if (move) {
            event.preventDefault();
            tryMove(move[0], move[1]);
        }
    }

    let touchStartX = 0;
    let touchStartY = 0;

    function handlePointerDown(event: PointerEvent): void {
        touchStartX = event.clientX;
        touchStartY = event.clientY;
    }

    function handlePointerUp(event: PointerEvent): void {
        if (popupVisible) return;

        const dx = event.clientX - touchStartX;
        const dy = event.clientY - touchStartY;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);

        if (Math.max(absX, absY) < SWIPE_THRESHOLD) {
            // Too small to be a swipe — treat it as a tap, which just hops forward.
            tryMove(0, 1);
            return;
        }

        if (absX > absY) {
            tryMove(dx > 0 ? 1 : -1, 0);
        } else {
            tryMove(0, dy > 0 ? -1 : 1);
        }
    }

    document.addEventListener("keydown", handleKeydown);
    canvas.addEventListener("pointerdown", handlePointerDown);
    canvas.addEventListener("pointerup", handlePointerUp);
    actionBtn.addEventListener("click", beginRun);

    resetState();

    // Survive a reload: the same rows and score, standing where you last stood on safe ground, paused.
    interface Saved { lanes: [number, Lane][]; kinds: [number, BlockKind][]; player: { px: number; row: number }; score: number }
    const saved = loadGame<Saved>("road-hopper");
    if (saved && Array.isArray(saved.lanes) && saved.player) {
        beginRun();
        lanes = new Map(saved.lanes);
        blockKinds = new Map(saved.kinds ?? []);
        player = { ...saved.player };
        score = saved.score | 0;
        pause.pause();
    }
    const keeper = autoSave<Saved>("road-hopper", () => {
        if (!running) return null;
        if (dying) return undefined;
        if (lanes.get(player.row)?.type !== "safe") return undefined; // only resume from safe ground
        return { lanes: [...lanes], kinds: [...blockKinds], player, score };
    }, 1000);

    return () => {
        keeper.stop();
        pause.destroy();
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        document.removeEventListener("keydown", handleKeydown);
        destroyCanvas();
    };
}
