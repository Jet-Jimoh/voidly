import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { createPause } from "../../shared/pause";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playSuccess, playFail, playPop } from "../../shared/sound";

// Stack Tower. A block slides back and forth over the tower; tap to drop it.
// Whatever hangs over the edge is sliced off and falls, so the tower gets
// thinner, unless you drop it right on top: a perfect drop keeps its size,
// and a run of them grows it back. Miss completely and it's over.

const W = 480;
let H = 720; // flexible: taller or shorter view of the tower
const LAYER = 22;
const START = 150;
const ISO_X = 0.866;
const ISO_Y = 0.5;
const HIGH_SCORE_KEY = "stack-tower:best-score";

interface Block { x: number; z: number; w: number; d: number; y: number; hue: number }
interface Chip extends Block { vy: number; fall: number }

const TEMPLATE = `
<div class="page-shell">
    <h1>Stack Tower</h1>
    <p id="hint">Tap, click or press Space to drop the block</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">How high can you build?</p>
                <p id="highScore" class="high-score">Best: --</p>
                <button id="actionBtn" class="btn-danger">Build</button>
            </div>
        </div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render(), { min: 0.45, max: 1.5, keep: "w", onShape: (_w, h) => { H = h; } });
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => running });
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const popupMessage = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");

    let tower: Block[] = [];
    let chips: Chip[] = [];
    let moving: Block | null = null;
    let axis: "x" | "z" = "x";
    let dir = 1;
    let speed = 2.4;
    let combo = 0;
    let running = false;
    let camY = 0;
    let flash = 0;
    let hue0 = Math.random() * 360;
    let rings: { y: number; t: number; b: Block }[] = [];
    let raf = 0, last = 0, acc = 0;

    const score = (): number => tower.length - 1;
    const showBest = (): void => {
        const best = getHighScore(HIGH_SCORE_KEY);
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
        highScoreEl.classList.remove("is-new-record");
    };

    function reset(): void {
        hue0 = Math.random() * 360;
        tower = [{ x: -START / 2, z: -START / 2, w: START, d: START, y: 0, hue: hue0 }];
        chips = [];
        rings = [];
        combo = 0;
        speed = 2.4;
        axis = "x";
        camY = 0;
        spawn();
    }

    function spawn(): void {
        const top = tower[tower.length - 1];
        axis = axis === "x" ? "z" : "x";
        dir = 1;
        const b: Block = { ...top, y: top.y + LAYER, hue: hue0 + tower.length * 9 };
        if (axis === "x") b.x = top.x - 190;
        else b.z = top.z - 190;
        moving = b;
        speed = Math.min(6, 2.4 + tower.length * 0.06);
    }

    function start(): void {
        reset();
        running = true;
        popup.classList.add("hidden");
    }

    function drop(): void {
        if (!running || !moving) return;
        const top = tower[tower.length - 1];
        const b = moving;
        const pos = axis === "x" ? "x" : "z", size = axis === "x" ? "w" : "d";
        const off = b[pos] - top[pos];
        if (Math.abs(off) < 4) {
            // Perfect: snap on, and a run of perfects grows the block back.
            b[pos] = top[pos];
            combo++;
            if (combo >= 3) {
                const grow = Math.min(10, START - b[size]);
                b[size] += grow;
                b[pos] -= grow / 2;
            }
            rings.push({ y: b.y, t: 30, b: { ...b } });
            flash = 10;
            playSuccess();
        } else {
            combo = 0;
            const keep = b[size] - Math.abs(off);
            if (keep <= 0) {
                chips.push({ ...b, vy: 0, fall: 0 });
                moving = null;
                over();
                return;
            }
            // The sliced-off bit falls away.
            const chip: Chip = { ...b, vy: 0, fall: 0 };
            if (off > 0) {
                chip[pos] = top[pos] + top[size];
                chip[size] = off;
                b[size] = keep;
            } else {
                chip[pos] = b[pos];
                chip[size] = -off;
                b[pos] = top[pos];
                b[size] = keep;
            }
            chips.push(chip);
            playPop();
        }
        tower.push(b);
        moving = null;
        spawn();
    }

    function over(): void {
        running = false;
        playFail();
        const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, score(), "max");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);
        popupMessage.textContent = `Your tower: ${score()} blocks`;
        actionBtn.textContent = "Build Again";
        setTimeout(() => popup.classList.remove("hidden"), 600);
    }

    function step(): void {
        if (moving) {
            const pos = axis === "x" ? "x" : "z";
            const top = tower[tower.length - 1];
            moving[pos] += speed * dir;
            if (moving[pos] > top[pos] + 190) dir = -1;
            if (moving[pos] < top[pos] - 190) dir = 1;
        }
        for (const c of chips) { c.vy += 0.6; c.fall += c.vy; }
        chips = chips.filter((c) => c.fall < 900);
        rings = rings.filter((r) => --r.t > 0);
        const want = Math.max(0, (tower.length - 6) * LAYER);
        camY += (want - camY) * 0.08;
        if (flash > 0) flash--;
    }

    // --- drawing ---------------------------------------------------------------

    const sx = (x: number, z: number): number => W / 2 + (x - z) * ISO_X;
    const sy = (x: number, z: number, y: number): number => H * 0.62 + (x + z) * ISO_Y - (y - camY);

    function drawBlock(b: Block, drop = 0, alpha = 1): void {
        const y = b.y - drop, x0 = b.x, x1 = b.x + b.w, z0 = b.z, z1 = b.z + b.d, top = y + LAYER;
        const h = ((b.hue % 360) + 360) % 360;
        ctx.globalAlpha = alpha;
        ctx.lineJoin = "round";
        ctx.strokeStyle = `hsla(${h}, 45%, 25%, 0.6)`;
        ctx.lineWidth = 1;
        // Right face (x = x1)
        ctx.fillStyle = `hsl(${h}, 55%, 46%)`;
        ctx.beginPath();
        ctx.moveTo(sx(x1, z0), sy(x1, z0, top)); ctx.lineTo(sx(x1, z1), sy(x1, z1, top));
        ctx.lineTo(sx(x1, z1), sy(x1, z1, y)); ctx.lineTo(sx(x1, z0), sy(x1, z0, y));
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Left face (z = z1)
        ctx.fillStyle = `hsl(${h}, 60%, 58%)`;
        ctx.beginPath();
        ctx.moveTo(sx(x0, z1), sy(x0, z1, top)); ctx.lineTo(sx(x1, z1), sy(x1, z1, top));
        ctx.lineTo(sx(x1, z1), sy(x1, z1, y)); ctx.lineTo(sx(x0, z1), sy(x0, z1, y));
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // Top
        ctx.fillStyle = `hsl(${h}, 70%, 70%)`;
        ctx.beginPath();
        ctx.moveTo(sx(x0, z0), sy(x0, z0, top)); ctx.lineTo(sx(x1, z0), sy(x1, z0, top));
        ctx.lineTo(sx(x1, z1), sy(x1, z1, top)); ctx.lineTo(sx(x0, z1), sy(x0, z1, top));
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.globalAlpha = 1;
    }

    function render(): void {
        const h = ((hue0 + tower.length * 9) % 360 + 360) % 360;
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, `hsl(${h}, 45%, 82%)`);
        g.addColorStop(1, `hsl(${(h + 40) % 360}, 50%, 62%)`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        // Only the top of the tower is on screen; draw from the bottom up.
        const from = Math.max(0, tower.length - 40);
        for (let i = from; i < tower.length; i++) drawBlock(tower[i]);
        for (const r of rings) {
            ctx.strokeStyle = `rgba(255,255,255,${r.t / 30})`;
            ctx.lineWidth = 3;
            const grow = (30 - r.t) * 1.2, b = r.b, top = b.y + LAYER;
            ctx.beginPath();
            ctx.moveTo(sx(b.x - grow, b.z - grow), sy(b.x - grow, b.z - grow, top));
            ctx.lineTo(sx(b.x + b.w + grow, b.z - grow), sy(b.x + b.w + grow, b.z - grow, top));
            ctx.lineTo(sx(b.x + b.w + grow, b.z + b.d + grow), sy(b.x + b.w + grow, b.z + b.d + grow, top));
            ctx.lineTo(sx(b.x - grow, b.z + b.d + grow), sy(b.x - grow, b.z + b.d + grow, top));
            ctx.closePath();
            ctx.stroke();
        }
        if (moving) drawBlock(moving);
        for (const c of chips) drawBlock(c, c.fall, Math.max(0, 1 - c.fall / 600));
        ctx.fillStyle = "rgba(255,255,255,0.95)";
        ctx.strokeStyle = "rgba(0,0,0,0.25)";
        ctx.lineWidth = 6;
        ctx.textAlign = "center";
        ctx.font = canvasFont(64, 800);
        ctx.strokeText(String(score()), W / 2, 96);
        ctx.fillText(String(score()), W / 2, 96);
        if (combo >= 2) {
            ctx.font = canvasFont(20, 800);
            ctx.fillText(`Perfect ×${combo}`, W / 2, 132);
        }
        if (flash) {
            ctx.fillStyle = `rgba(255,255,255,${flash / 40})`;
            ctx.fillRect(0, 0, W, H);
        }
    }

    function loop(t: number): void {
        raf = requestAnimationFrame(loop);
        if (pause.paused) { last = 0; return; }
        if (!last) last = t;
        acc = Math.min(acc + (t - last), 100);
        last = t;
        while (acc >= 1000 / 60) { step(); acc -= 1000 / 60; }
        render();
    }

    const onKey = (e: KeyboardEvent): void => {
        if (e.code !== "Space" && e.code !== "Enter" && e.code !== "ArrowDown") return;
        e.preventDefault();
        if (running) { if (!e.repeat) drop(); }
        else if (!popup.classList.contains("hidden") && e.code !== "ArrowDown") start();
    };
    document.addEventListener("keydown", onKey);
    canvas.addEventListener("pointerdown", () => drop());
    // Lets automated checks see the moving block.
    Object.defineProperty(canvas, "probe", { value: () => ({ running, score: score(), off: moving && tower.length ? (axis === "x" ? moving.x - tower[tower.length - 1].x : moving.z - tower[tower.length - 1].z) : null, dir, size: tower[tower.length - 1][axis === "x" ? "w" : "d"] }) });
    actionBtn.addEventListener("click", start);
    reset();
    moving = null;
    showBest();
    raf = requestAnimationFrame(loop);

    // Survive a reload: rebuild the same tower and carry on, paused.
    interface Saved { tower: Block[]; hue0: number; combo: number; axis: "x" | "z" }
    const saved = loadGame<Saved>("stack-tower");
    if (saved && Array.isArray(saved.tower) && saved.tower.length > 0) {
        start();
        ({ tower, hue0, combo } = saved);
        axis = saved.axis === "x" ? "z" : "x"; // spawn() flips it back
        spawn();
        pause.pause();
    }
    const keeper = autoSave<Saved>("stack-tower", () => (running ? { tower, hue0, combo, axis } : null), 1000);

    return () => {
        keeper.stop();
        pause.destroy();
        running = false;
        cancelAnimationFrame(raf);
        document.removeEventListener("keydown", onKey);
        destroyCanvas();
    };
}
