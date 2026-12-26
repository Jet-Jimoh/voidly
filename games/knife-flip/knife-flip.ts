import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playSuccess, playFail, playPop, playThud } from "../../shared/sound";
import { lessMotion } from "../../shared/motion";

// Knife Flip. Tap to make the knife jump forward, spinning end over end; tap
// as often as you like. Whatever it touches in the kitchen it sticks into
// and stays put until you jump out again. Slice through the food hanging in
// the air to score: bigger and rarer food is worth more, and several in one
// jump make a combo. Touch the floor or the spikes and it's over.

const W = 800;
const H = 450;
const FLOOR = 412;
const G = 0.45;
const JUMP = -9.2;
const FORWARD = 4.3;
const SPIN = 0.3;
const BLADE = 40; // centre to tip
const HANDLE = 26; // centre to the end of the handle
const KNIFE_X = 230; // where the knife sits on screen
const HIGH_SCORE_KEY = "knife-flip:best-score";

interface Block { x: number; w: number; top: number; bottom: number; kind: "counter" | "shelf" | "board" | "crate" | "cabinet"; spikes?: [number, number] }
type FoodKind = "apple" | "tomato" | "orange" | "carrot" | "banana" | "cheese" | "bread" | "melon" | "pineapple" | "cake";
// Food is a box: half width r, half height h, matching how it is drawn.
interface Food { x: number; y: number; vx: number; vy: number; kind: FoodKind; r: number; h: number; pts: number }
interface Half { x: number; y: number; vx: number; vy: number; a: number; va: number; kind: FoodKind; r: number; side: number }
interface Drop { x: number; y: number; vx: number; vy: number; life: number; color: string }

const FOODS: Record<FoodKind, { r: number; pts: number; color: string; inner: string; weight: number }> = {
    apple: { r: 15, pts: 1, color: "#e53935", inner: "#fff3c4", weight: 5 },
    tomato: { r: 13, pts: 1, color: "#f4511e", inner: "#ffab91", weight: 4 },
    orange: { r: 15, pts: 1, color: "#fb8c00", inner: "#ffcc80", weight: 4 },
    carrot: { r: 14, pts: 1, color: "#ff9800", inner: "#ffe0b2", weight: 3 },
    banana: { r: 16, pts: 2, color: "#fdd835", inner: "#fff9c4", weight: 3 },
    cheese: { r: 16, pts: 2, color: "#ffca28", inner: "#fff59d", weight: 2 },
    bread: { r: 18, pts: 2, color: "#d4a056", inner: "#f5deb3", weight: 2 },
    melon: { r: 24, pts: 3, color: "#43a047", inner: "#ef5350", weight: 1.4 },
    pineapple: { r: 20, pts: 4, color: "#f9a825", inner: "#fff176", weight: 0.9 },
    cake: { r: 20, pts: 5, color: "#f8bbd0", inner: "#8d6e63", weight: 0.5 },
};
const FOOD_LIST = Object.keys(FOODS) as FoodKind[];
/** Half height as a share of r, and where the drawing's centre sits (share of r). */
const SHAPE: Partial<Record<FoodKind, [number, number]>> = { carrot: [0.45, 0], banana: [0.4, 0], cheese: [0.65, 0.05], bread: [0.6, 0], cake: [0.55, -0.05] };
const halfH = (k: FoodKind): number => FOODS[k].r * (SHAPE[k]?.[0] ?? 1);

const TEMPLATE = `
<div class="page-shell">
    <h1>Knife Flip</h1>
    <p id="hint">Click, tap or press Space to jump · slice the food with the blade, stab into furniture, dodge spikes</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Sharp moves only.</p>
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
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render());
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => running });
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const popupMessage = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");

    let blocks: Block[] = [];
    let foods: Food[] = [];
    let halves: Half[] = [];
    let drops: Drop[] = [];
    let pops: { x: number; y: number; text: string; t: number; color: string }[] = [];
    let kx = 0, ky = 0, vx = 0, vy = 0, ang = 0, spin = 0;
    let state: "stuck" | "air" | "dead" = "stuck";
    let combo = 0;
    let score = 0;
    let running = false;
    let camX = 0;
    let frame = 0;
    let shake = 0;
    let raf = 0, last = 0, acc = 0;

    const showBest = (): void => {
        const best = getHighScore(HIGH_SCORE_KEY);
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
        highScoreEl.classList.remove("is-new-record");
    };
    const pickFood = (): FoodKind => {
        const total = FOOD_LIST.reduce((s, k) => s + FOODS[k].weight, 0);
        let r = Math.random() * total;
        for (const k of FOOD_LIST) if ((r -= FOODS[k].weight) <= 0) return k;
        return "apple";
    };

    function addBlock(): void {
        const prev = blocks[blocks.length - 1];
        const hard = Math.min(1, blocks.length / 40);
        const kinds: Block["kind"][] = ["counter", "shelf", "board", "crate", "cabinet"];
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        const gap = 80 + Math.random() * (150 + hard * 110);
        const x = prev.x + prev.w + gap;
        let b: Block;
        if (kind === "shelf") {
            const top = 120 + Math.random() * 150;
            b = { x, w: 100 + Math.random() * 60, top, bottom: top + 16, kind };
        } else if (kind === "board") {
            const top = 150 + Math.random() * 130;
            b = { x, w: 70 + Math.random() * 40, top, bottom: top + 120, kind };
        } else {
            const top = kind === "cabinet" ? 170 + Math.random() * 60 : kind === "crate" ? 300 + Math.random() * 50 : 260 + Math.random() * 50;
            b = { x, w: 110 + Math.random() * 120, top, bottom: FLOOR, kind };
        }
        // Spikes on part of the top, more often further in.
        if (blocks.length > 3 && Math.random() < 0.15 + hard * 0.3 && b.w > 90) {
            const len = Math.min(b.w - 30, 40 + Math.random() * 60);
            const at = Math.random() < 0.5 ? 0 : b.w - len;
            b.spikes = [b.x + at, b.x + at + len];
        }
        blocks.push(b);
        // Food sits on top of the furniture (away from spikes), sometimes in a
        // little pile. It's dropped in from just above and settles by itself.
        const n = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) {
            const kind2 = pickFood();
            const r = FOODS[kind2].r;
            let fx = 0;
            for (let tries = 0; tries < 8; tries++) {
                fx = b.x + r + Math.random() * Math.max(1, b.w - r * 2);
                if (!b.spikes || fx + r < b.spikes[0] - 4 || fx - r > b.spikes[1] + 4) break;
                fx = -1;
            }
            if (fx < 0) continue;
            const stack = 1 + (Math.random() < 0.3 ? 1 : 0) + (Math.random() < 0.12 ? 1 : 0);
            let y = b.top;
            for (let k = 0; k < stack; k++) {
                const kk = k === 0 ? kind2 : pickFood();
                const hh = halfH(kk);
                y -= hh;
                foods.push({ x: fx, y, vx: 0, vy: 0, kind: kk, r: FOODS[kk].r, h: hh, pts: FOODS[kk].pts });
                y -= hh;
            }
        }
    }

    /** Gravity for the food: it rests on furniture, the floor or other food. */
    function foodPhysics(): void {
        for (const f of foods) {
            if (f.x < camX - 200 || f.x > camX + W + 200) continue;
            const oldY = f.y;
            f.vy = Math.min(f.vy + G, 12);
            f.x += f.vx;
            f.y += f.vy;
            for (const b of blocks) {
                if (f.x < b.x - f.r || f.x > b.x + b.w + f.r) continue;
                if (f.x >= b.x && f.x <= b.x + b.w && oldY + f.h <= b.top + 1 && f.y + f.h > b.top) {
                    f.y = b.top - f.h;
                    f.vy = 0;
                    f.vx *= 0.85;
                } else if (f.y + f.h > b.top + 2 && f.y - f.h < b.bottom) {
                    // Bumped into the side, or pushed into it: move out the nearest way.
                    const up = f.y + f.h - b.top, left = f.x + f.r - b.x, right = b.x + b.w - (f.x - f.r);
                    const m = Math.min(up, left, right);
                    if (m === up) { f.y = b.top - f.h; if (f.vy > 0) f.vy = 0; }
                    else if (m === left) { f.x = b.x - f.r; f.vx = -Math.abs(f.vx) * 0.3; }
                    else { f.x = b.x + b.w + f.r; f.vx = Math.abs(f.vx) * 0.3; }
                }
            }
            if (f.y + f.h > FLOOR) { f.y = FLOOR - f.h; f.vy = 0; f.vx *= 0.85; }
            if (Math.abs(f.vx) < 0.02) f.vx = 0;
        }
        // Food against food, a couple of passes so piles settle.
        for (let pass = 0; pass < 2; pass++) {
            for (let i = 0; i < foods.length; i++) {
                const a = foods[i];
                for (let j = i + 1; j < foods.length; j++) {
                    const b = foods[j];
                    const ox = a.r + b.r - Math.abs(b.x - a.x), oy = a.h + b.h - Math.abs(b.y - a.y);
                    if (ox <= 0 || oy <= 0) continue;
                    if (oy < ox) {
                        // One sits on the other: the upper one is held up.
                        const top = a.y < b.y ? a : b, under = top === a ? b : a;
                        top.y = under.y - under.h - top.h;
                        if (top.vy > under.vy) top.vy = under.vy;
                        top.vx = top.vx * 0.8 + under.vx * 0.2;
                    } else {
                        const dir = b.x >= a.x ? 1 : -1;
                        a.x -= (dir * ox) / 2;
                        b.x += (dir * ox) / 2;
                        const rv = (b.vx - a.vx) * dir;
                        if (rv < 0) { a.vx += (rv * dir) / 2; b.vx -= (rv * dir) / 2; }
                    }
                }
            }
        }
    }

    function reset(): void {
        blocks = [{ x: 0, w: 320, top: 290, bottom: FLOOR, kind: "counter" }];
        foods = [];
        for (let i = 0; i < 8; i++) addBlock();
        halves = [];
        drops = [];
        pops = [];
        kx = 160;
        ky = 290 - BLADE + 6;
        ang = Math.PI / 2; // tip down, stuck in the counter
        vx = vy = spin = 0;
        state = "stuck";
        score = 0;
        combo = 0;
        camX = kx - KNIFE_X;
    }

    function start(): void {
        reset();
        running = true;
        popup.classList.add("hidden");
    }

    function die(why: string): void {
        if (state === "dead") return;
        state = "dead";
        running = false;
        shake = 12;
        vx = -1.5;
        vy = -4;
        spin = -0.2;
        playThud();
        playFail();
        const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, score, "max");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);
        popupMessage.textContent = `${why} Score: ${score}`;
        actionBtn.textContent = "Flip Again";
        setTimeout(() => popup.classList.remove("hidden"), 900);
    }

    function jump(): void {
        if (!running || state === "dead") return;
        if (state === "stuck") {
            // Pull out of whatever it's stuck in first.
            kx += Math.cos(ang) * -6;
            ky += Math.sin(ang) * -6 - 4;
            combo = 0;
        }
        state = "air";
        vx = FORWARD;
        vy = JUMP;
        spin = SPIN;
        playPop();
    }

    const tip = (): [number, number] => [kx + Math.cos(ang) * BLADE, ky + Math.sin(ang) * BLADE];
    const butt = (): [number, number] => [kx - Math.cos(ang) * HANDLE, ky - Math.sin(ang) * HANDLE];
    const inside = (b: Block, x: number, y: number): boolean => x > b.x && x < b.x + b.w && y > b.top && y < b.bottom;
    const onSpikes = (b: Block, x: number, y: number): boolean => !!b.spikes && x > b.spikes[0] && x < b.spikes[1] && y > b.top - 16 && y < b.top + 4;

    /** Knocks the knife back off a surface whose outward normal is (nx, ny). */
    function bounce(was: { kx: number; ky: number; ang: number }, nx: number, ny: number): void {
        kx = was.kx;
        ky = was.ky;
        ang = was.ang;
        const vn = vx * nx + vy * ny;
        if (vn < 0) { vx -= 1.55 * vn * nx; vy -= 1.55 * vn * ny; }
        vx *= 0.8;
        // Keep it turning so the blade comes round to stab in.
        spin = -spin * 0.6;
        if (Math.abs(spin) < 0.12) spin = spin < 0 ? -0.12 : 0.12;
        if (Math.hypot(vx, vy) > 2) playPop();
    }

    function slice(f: Food): void {
        combo++;
        const gain = f.pts * Math.min(combo, 5);
        score += gain;
        const c = FOODS[f.kind];
        for (const side of [-1, 1]) halves.push({ x: f.x, y: f.y, vx: side * (1.5 + Math.random()) + vx * 0.3, vy: -3 - Math.random() * 2, a: ang, va: side * 0.12, kind: f.kind, r: f.r, side });
        for (let i = 0; i < 12; i++) drops.push({ x: f.x, y: f.y, vx: (Math.random() - 0.5) * 6, vy: (Math.random() - 0.8) * 5, life: 30 + Math.random() * 20, color: c.inner });
        pops.push({ x: f.x, y: f.y - 20, text: combo >= 2 ? `+${gain} combo ×${combo}` : `+${gain}`, t: 50, color: combo >= 2 ? "#fde047" : "#fff" });
        playSuccess();
    }

    function step(): void {
        frame++;
        if (shake > 0) shake--;
        for (const h of halves) {
            const oldY = h.y;
            h.vy += G; h.x += h.vx; h.y += h.vy; h.a += h.va;
            // Halves land and lie on whatever they fall on.
            const rest = halfH(h.kind) * 0.5;
            let floor = FLOOR;
            for (const bl of blocks) if (h.x > bl.x && h.x < bl.x + bl.w && oldY + rest <= bl.top + 1) floor = Math.min(floor, bl.top);
            if (h.y + rest > floor) { h.y = floor - rest; h.vy = 0; h.vx *= 0.7; h.va = 0; h.a = Math.round(h.a / Math.PI) * Math.PI; }
        }
        halves = halves.filter((h) => h.x > camX - 300).slice(-40);
        for (const d of drops) { d.vy += 0.3; d.x += d.vx; d.y += d.vy; d.life--; }
        drops = drops.filter((d) => d.life > 0);
        pops = pops.filter((p) => --p.t > 0);
        foodPhysics();
        if (state === "stuck") return;
        const was = { kx, ky, ang };
        vy += G;
        kx += vx;
        ky += vy;
        ang += spin;
        if (state === "dead") {
            if (ky > FLOOR - 6) { ky = FLOOR - 6; vy *= -0.3; vx *= 0.7; spin *= 0.6; }
            return;
        }
        camX += (kx - KNIFE_X - camX) * 0.2;
        // The blade (tip to guard) slices food; the handle bounces off it.
        const [tx, ty] = tip(), [hx, hy] = butt();
        let hitFood = false;
        for (const f of foods) {
            if (Math.abs(f.x - kx) > 80) continue;
            const inBox = (x: number, y: number, pad: number): boolean => Math.abs(x - f.x) < f.r + pad && Math.abs(y - f.y) < f.h + pad;
            let cut = false;
            for (let k = 0; k <= 1 && !cut; k += 0.2) cut = inBox(tx + (kx - tx) * k, ty + (ky - ty) * k, 2);
            if (cut) { slice(f); f.r = -1; continue; }
            let hit: [number, number] | null = null;
            for (let k = 0; k <= 1 && !hit; k += 0.25) { const x = kx + (hx - kx) * k, y = ky + (hy - ky) * k; if (inBox(x, y, 4)) hit = [x, y]; }
            if (hit) {
                const ex = (hit[0] - f.x) / (f.r + 4), ey = (hit[1] - f.y) / (f.h + 4);
                const nx = Math.abs(ex) > Math.abs(ey) ? Math.sign(ex) : 0, ny = nx ? 0 : Math.sign(ey) || -1;
                bounce(was, nx, ny);
                f.vx -= nx * 2;
                f.vy -= ny * 1.5;
                hitFood = true;
                break;
            }
        }
        foods = foods.filter((f) => f.r > 0);
        if (hitFood) return;
        // Spikes, floor and furniture at points along the knife. The blade
        // stabs in; the guard and handle bounce off.
        for (const k of [0, 0.3, 0.6, 0.8, 1]) {
            const px = tx + (hx - tx) * k, py = ty + (hy - ty) * k;
            if (py >= FLOOR) { die("Hit the floor!"); return; }
            for (const b of blocks) {
                if (onSpikes(b, px, py)) { die("Ouch, spikes!"); return; }
                if (!inside(b, px, py)) continue;
                if (k < 0.6) {
                    state = "stuck";
                    vx = vy = spin = 0;
                    // Sink in a little so it looks stabbed.
                    if (k === 0) { kx += Math.cos(ang) * 4; ky += Math.sin(ang) * 4; }
                    playThud();
                    shake = 3;
                    return;
                }
                // Which face did the handle come through?
                const opx = was.kx + (px - kx), opy = was.ky + (py - ky);
                if (opy <= b.top) bounce(was, 0, -1);
                else if (opy >= b.bottom) bounce(was, 0, 1);
                else bounce(was, opx < b.x + b.w / 2 ? -1 : 1, 0);
                return;
            }
        }
        // Keep the kitchen going.
        while (blocks[blocks.length - 1].x < camX + W * 2) addBlock();
        blocks = blocks.filter((b) => b.x + b.w > camX - 300);
        foods = foods.filter((f) => f.x > camX - 300);
    }

    // --- drawing ---------------------------------------------------------------

    function drawKitchen(): void {
        ctx.fillStyle = "#e8f1f2";
        ctx.fillRect(0, 0, W, FLOOR);
        // Tiles
        const off = -(camX * 0.5) % 40;
        ctx.strokeStyle = "rgba(120, 160, 170, 0.25)";
        ctx.lineWidth = 2;
        for (let x = off; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, FLOOR); ctx.stroke(); }
        for (let y = 20; y < FLOOR; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
        // Floor
        ctx.fillStyle = "#5d4037";
        ctx.fillRect(0, FLOOR, W, H - FLOOR);
        ctx.fillStyle = "#4e342e";
        const fo = -camX % 60;
        for (let x = fo - 60; x < W; x += 60) { ctx.fillRect(x, FLOOR, 30, H - FLOOR); }
    }

    function drawBlock(b: Block): void {
        const x = b.x - camX;
        if (x > W + 20 || x + b.w < -20) return;
        const h = b.bottom - b.top;
        const fill = b.kind === "counter" ? "#8d6e63" : b.kind === "shelf" ? "#a1887f" : b.kind === "board" ? "#d7a86e" : b.kind === "crate" ? "#c49a6c" : "#90a4ae";
        ctx.fillStyle = fill;
        ctx.strokeStyle = "#3e2723";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(x, b.top, b.w, h, b.kind === "board" ? 14 : 4);
        ctx.fill();
        ctx.stroke();
        if (b.kind === "counter") {
            ctx.fillStyle = "#eceff1";
            ctx.fillRect(x - 4, b.top, b.w + 8, 12);
            ctx.strokeRect(x - 4, b.top, b.w + 8, 12);
            ctx.strokeStyle = "rgba(62,39,35,.5)";
            for (let dx = 40; dx < b.w - 20; dx += 70) { ctx.strokeRect(x + dx - 30, b.top + 30, 56, h - 50); }
        } else if (b.kind === "crate") {
            ctx.strokeStyle = "rgba(62,39,35,.55)";
            ctx.beginPath(); ctx.moveTo(x, b.top); ctx.lineTo(x + b.w, b.bottom); ctx.moveTo(x + b.w, b.top); ctx.lineTo(x, b.bottom); ctx.stroke();
        } else if (b.kind === "board") {
            ctx.fillStyle = "#3e2723";
            ctx.beginPath(); ctx.arc(x + b.w / 2, b.top + 16, 6, 0, Math.PI * 2); ctx.fill();
        } else if (b.kind === "cabinet") {
            ctx.strokeStyle = "rgba(38,50,56,.6)";
            ctx.strokeRect(x + 8, b.top + 10, b.w / 2 - 12, h - 20);
            ctx.strokeRect(x + b.w / 2 + 4, b.top + 10, b.w / 2 - 12, h - 20);
        }
        if (b.spikes) {
            const [s0, s1] = b.spikes;
            ctx.fillStyle = "#b0bec5";
            ctx.strokeStyle = "#263238";
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let sx = s0; sx < s1 - 4; sx += 12) {
                ctx.moveTo(sx - camX, b.top);
                ctx.lineTo(sx + 6 - camX, b.top - 16);
                ctx.lineTo(sx + 12 - camX, b.top);
            }
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#c62828";
            ctx.fillRect(s0 - camX, b.top - 3, s1 - s0, 3);
        }
    }

    function drawFood(kind: FoodKind, x: number, y: number, r: number, half = 0, a = 0): void {
        const c = FOODS[kind];
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        // Centre the drawing in the food's box.
        ctx.translate(0, (SHAPE[kind]?.[1] ?? 0) * r + (kind === "pineapple" ? -3 : 0));
        if (half) {
            ctx.beginPath();
            ctx.rect(half < 0 ? -r - 4 : 0, -r - 10, r + 4, r * 2 + 20);
            ctx.clip();
        }
        ctx.strokeStyle = "#3e2723";
        ctx.lineWidth = 2.5;
        ctx.fillStyle = c.color;
        ctx.beginPath();
        if (kind === "carrot") { ctx.moveTo(-r, -r * 0.45); ctx.lineTo(r, 0); ctx.lineTo(-r, r * 0.45); ctx.closePath(); }
        else if (kind === "banana") { ctx.arc(0, -r * 0.6, r, 0.25 * Math.PI, 0.85 * Math.PI); ctx.arc(0, -r * 1.1, r * 1.2, 0.8 * Math.PI, 0.3 * Math.PI, true); ctx.closePath(); }
        else if (kind === "cheese") { ctx.moveTo(-r, r * 0.6); ctx.lineTo(r, r * 0.6); ctx.lineTo(r, -r * 0.1); ctx.lineTo(-r, -r * 0.7); ctx.closePath(); }
        else if (kind === "bread") { ctx.roundRect(-r, -r * 0.6, r * 2, r * 1.2, r * 0.5); }
        else if (kind === "cake") { ctx.rect(-r, -r * 0.5, r * 2, r * 1.1); }
        else if (kind === "pineapple") { ctx.ellipse(0, 3, r * 0.75, r, 0, 0, Math.PI * 2); }
        else ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (kind === "melon") { ctx.strokeStyle = "#1b5e20"; ctx.lineWidth = 2; for (const k of [-0.5, 0, 0.5]) { ctx.beginPath(); ctx.ellipse(k * r, 0, r * 0.15, r * 0.95, 0, 0, Math.PI * 2); ctx.stroke(); } }
        if (kind === "pineapple") { ctx.fillStyle = "#2e7d32"; ctx.beginPath(); ctx.moveTo(-8, -r + 4); ctx.lineTo(0, -r - 14); ctx.lineTo(8, -r + 4); ctx.fill(); ctx.stroke(); }
        if (kind === "apple" || kind === "tomato" || kind === "orange") { ctx.fillStyle = "#2e7d32"; ctx.beginPath(); ctx.ellipse(3, -r - 1, 5, 3, -0.5, 0, Math.PI * 2); ctx.fill(); }
        if (kind === "cake") { ctx.fillStyle = "#fff"; ctx.fillRect(-r, -r * 0.5, r * 2, 6); ctx.fillStyle = "#e53935"; ctx.beginPath(); ctx.arc(0, -r * 0.5 - 5, 5, 0, Math.PI * 2); ctx.fill(); }
        if (kind === "cheese") { ctx.fillStyle = "#f9a825"; for (const [hx, hy] of [[-4, 2], [6, -2], [2, 8]]) { ctx.beginPath(); ctx.arc(hx, hy, 2.5, 0, Math.PI * 2); ctx.fill(); } }
        if (half) {
            // The cut face.
            ctx.fillStyle = c.inner;
            ctx.fillRect(-2, -r, 4, r * 2);
        }
        ctx.restore();
    }

    function drawKnife(): void {
        ctx.save();
        ctx.translate(kx - camX, ky);
        ctx.rotate(ang);
        // Blade along +x, handle along -x.
        ctx.fillStyle = "#cfd8dc";
        ctx.strokeStyle = "#263238";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-2, -7);
        ctx.lineTo(BLADE - 12, -7);
        ctx.lineTo(BLADE, 0);
        ctx.lineTo(BLADE - 6, 4);
        ctx.lineTo(-2, 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = "rgba(255,255,255,.85)";
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(2, -3); ctx.lineTo(BLADE - 12, -3); ctx.stroke();
        ctx.fillStyle = "#6d4c41";
        ctx.strokeStyle = "#263238";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(-HANDLE, -6, HANDLE, 12, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#eceff1";
        for (const rx of [-20, -11]) { ctx.beginPath(); ctx.arc(rx, 0, 2, 0, Math.PI * 2); ctx.fill(); }
        ctx.restore();
    }

    function render(): void {
        ctx.save();
        if (shake && !lessMotion()) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
        drawKitchen();
        blocks.forEach(drawBlock);
        for (const f of foods) {
            const x = f.x - camX;
            if (x < -40 || x > W + 40) continue;
            drawFood(f.kind, x, f.y, f.r);
        }
        for (const h of halves) drawFood(h.kind, h.x - camX, h.y, h.r, h.side, h.a);
        for (const d of drops) { ctx.fillStyle = d.color; ctx.fillRect(d.x - camX - 2, d.y - 2, 4, 4); }
        drawKnife();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (const p of pops) {
            ctx.globalAlpha = Math.min(1, p.t / 20);
            ctx.font = canvasFont(20, 800);
            ctx.lineWidth = 5;
            ctx.strokeStyle = "#3e2723";
            const y = p.y - (50 - p.t) * 0.7;
            ctx.strokeText(p.text, p.x - camX, y);
            ctx.fillStyle = p.color;
            ctx.fillText(p.text, p.x - camX, y);
        }
        ctx.globalAlpha = 1;
        ctx.restore();
        ctx.textAlign = "left";
        ctx.font = canvasFont(28, 800);
        ctx.fillStyle = "#3e2723";
        ctx.fillText(String(score), 22, 32);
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
        if (e.code !== "Space" && e.code !== "ArrowUp" && e.code !== "KeyW") return;
        e.preventDefault();
        if (!e.repeat) jump();
    };
    document.addEventListener("keydown", onKey);
    canvas.addEventListener("pointerdown", () => jump());
    actionBtn.addEventListener("click", start);
    reset();
    showBest();
    raf = requestAnimationFrame(loop);
    // Lets automated checks see the knife.
    Object.defineProperty(canvas, "probe", { value: () => ({ state, kx, ky, vy, score, running }) });

    // Survive a reload: same kitchen and score, stuck where the knife last landed, paused.
    interface Saved { blocks: Block[]; foods: Food[]; score: number; combo: number; kx: number; ky: number; ang: number }
    const saved = loadGame<Saved>("knife-flip");
    if (saved && Array.isArray(saved.blocks) && saved.blocks.length > 0) {
        start();
        ({ blocks, foods, score, combo, kx, ky, ang } = saved);
        camX = kx - KNIFE_X;
        pause.pause();
    }
    const keeper = autoSave<Saved>("knife-flip", () => (!running ? null : state === "stuck" ? { blocks, foods, score, combo, kx, ky, ang } : undefined), 1000);

    return () => {
        keeper.stop();
        pause.destroy();
        running = false;
        cancelAnimationFrame(raf);
        document.removeEventListener("keydown", onKey);
        destroyCanvas();
    };
}
