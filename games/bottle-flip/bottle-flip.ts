import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playSuccess, playFail, playPop, playThud } from "../../shared/sound";

// Bottle Flip. The bottle slides along through the house on its own. Tap to
// hop and do a flip: you get two flips, then it has to come down on a piece
// of furniture. Hit the floor or bump into the side of something and the
// run is over. Sliding off the end of furniture
// gives you two fresh flips. Any landing on furniture stands it up.

const W = 800;
const H = 450;
const FLOOR = 410;
const G = 0.42;
const HOP = -8.6;
const SPIN_FRAMES = 24;
const LEN = 58;
const WID = 22;
const BOTTLE_X = 200; // where the bottle sits on screen
const HIGH_SCORE_KEY = "bottle-flip:best-score";

type Kind = "table" | "stool" | "shelf" | "fridge" | "boxes" | "desk" | "skate";
interface Plat { x: number; w: number; top: number; kind: Kind; bob?: number }

const TEMPLATE = `
<div class="page-shell">
    <h1>Bottle Flip</h1>
    <p id="hint">Click, tap or press Space to flip · two flips, then land on furniture</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Flip it. Land it.</p>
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

    let plats: Plat[] = [];
    let on = 0;
    let score = 0;
    let running = false;
    let state: "run" | "air" | "topple" = "run";
    let bx = 0, by = 0, vy = 0, vx = 0, ang = 0, spinLeft = 0, toppleSpin = 0;
    let flipsLeft = 2, flipsUsed = 0;
    let slosh = 0, sloshV = 0;
    let camX = 0;
    let frame = 0;
    let pops: { x: number; y: number; text: string; t: number; color: string }[] = [];
    let raf = 0, last = 0, acc = 0;

    const speed = (): number => Math.min(6.2, 3.2 + score * 0.05);
    const showBest = (): void => {
        const best = getHighScore(HIGH_SCORE_KEY);
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
        highScoreEl.classList.remove("is-new-record");
    };

    function addPlat(): void {
        const prev = plats[plats.length - 1];
        const hard = Math.min(1, plats.length / 40);
        const kinds: Kind[] = ["table", "table", "desk", "stool", "shelf", "fridge", "boxes"];
        if (plats.length > 10) kinds.push("skate");
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        const w = kind === "stool" ? 70 : kind === "skate" ? 90 : kind === "fridge" ? 100 : 110 + Math.random() * (110 - hard * 50);
        const gap = 50 + Math.random() * (140 + hard * 90);
        const base = kind === "fridge" ? 200 : kind === "skate" ? 378 : kind === "stool" ? 320 : kind === "shelf" ? 170 + Math.random() * 140 : kind === "boxes" ? 250 + Math.random() * 90 : 290 + Math.random() * 40;
        // Never more than two hops up from the last one.
        const top = Math.max(prev.top - 120, base);
        plats.push({ x: prev.x + prev.w + gap, w, top, kind, bob: Math.random() * 6 });
    }

    function reset(): void {
        plats = [{ x: 40, w: 340, top: 310, kind: "table" }];
        for (let i = 0; i < 6; i++) addPlat();
        on = 0;
        score = 0;
        pops = [];
        bx = 120;
        by = 310 - LEN / 2;
        vy = vx = 0;
        ang = 0;
        spinLeft = 0;
        flipsLeft = 2;
        flipsUsed = 0;
        state = "run";
        camX = bx - BOTTLE_X;
    }

    function start(): void {
        reset();
        running = true;
        popup.classList.add("hidden");
    }

    function gameOver(why: string): void {
        if (!running) return;
        running = false;
        playFail();
        const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, score, "max");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);
        popupMessage.textContent = `${why} Score: ${score}`;
        actionBtn.textContent = "Flip Again";
        setTimeout(() => popup.classList.remove("hidden"), 800);
    }

    function topple(why: string, push = 1): void {
        state = "topple";
        vx = speed() * 0.5 * push;
        vy = Math.min(vy, -2);
        toppleSpin = 0.14 * push;
        playThud();
        gameOver(why);
    }

    function flip(): void {
        if (!running || state === "topple" || flipsLeft <= 0) return;
        vy = HOP;
        state = "air";
        spinLeft += Math.PI * 2;
        flipsLeft--;
        flipsUsed++;
        sloshV += 0.35;
        playPop();
    }

    const platY = (p: Plat): number => (p.kind === "skate" ? p.top - Math.abs(Math.sin(frame / 25 + (p.bob ?? 0))) * 5 : p.top);
    const halfDrop = (): number => (LEN / 2) * Math.abs(Math.cos(ang)) + (WID / 2) * Math.abs(Math.sin(ang));

    function step(): void {
        frame++;
        sloshV += -slosh * 0.08 - sloshV * 0.06;
        slosh += sloshV;
        pops = pops.filter((p) => --p.t > 0);
        if (state === "topple") {
            vy += G;
            by += vy;
            bx += vx;
            ang += toppleSpin;
            if (by > FLOOR - WID / 2) { by = FLOOR - WID / 2; vy *= -0.3; vx *= 0.85; toppleSpin *= 0.7; }
            return;
        }
        if (!running) return;
        const px = bx, pBottom = by + halfDrop();
        bx += speed();
        camX = bx - BOTTLE_X;
        // Bumping into the side of something taller.
        for (const p of plats) {
            const top = platY(p);
            if (px + WID / 2 <= p.x && bx + WID / 2 > p.x && by + halfDrop() > top + 6) { topple("Smack!", -1); return; }
        }
        if (state === "run") {
            const p = plats[on];
            if (bx - 4 > p.x + p.w) {
                state = "air";
                vy = 0;
                flipsLeft = 2;
                flipsUsed = 0;
            } else {
                by = platY(p) - LEN / 2;
                return;
            }
        }
        vy += G;
        by += vy;
        if (spinLeft > 0) {
            const d = Math.min(spinLeft, (Math.PI * 2) / SPIN_FRAMES);
            ang += d;
            spinLeft -= d;
        }
        const bottom = by + halfDrop();
        if (vy > 0) {
            for (let i = 0; i < plats.length; i++) {
                const p = plats[i], top = platY(p);
                if (bx < p.x - 2 || bx > p.x + p.w + 2) continue;
                if (pBottom <= top + 2 && bottom >= top) { land(i); return; }
            }
        }
        if (bottom >= FLOOR) {
            by = FLOOR - halfDrop();
            topple("Splash! Missed the furniture.");
        }
    }

    function land(i: number): void {
        // It always lands standing up, however it was turning.
        ang = 0;
        spinLeft = 0;
        vy = 0;
        state = "run";
        by = platY(plats[i]) - LEN / 2;
        sloshV += 0.4;
        flipsLeft = 2;
        if (i !== on) {
            const gain = flipsUsed >= 2 ? 2 : 1;
            score += gain;
            pops.push({ x: bx, y: by - 50, text: gain > 1 ? `Double flip! +${gain}` : `+${gain}`, t: 60, color: gain > 1 ? "#fde047" : "#ffffff" });
            playSuccess();
            on = i;
        } else playPop();
        flipsUsed = 0;
        while (plats.length < on + 6) addPlat();
        if (on > 3) { plats = plats.slice(on - 2); on = 2; }
    }

    // --- drawing ---------------------------------------------------------------

    function drawRoom(): void {
        const g = ctx.createLinearGradient(0, 0, 0, FLOOR);
        g.addColorStop(0, "#fde8c8");
        g.addColorStop(1, "#f6d3a6");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, FLOOR);
        // Wallpaper stripes and a window, drifting slower than the furniture.
        const off = -(camX * 0.4) % 60;
        ctx.fillStyle = "rgba(214, 140, 90, 0.12)";
        for (let x = off - 60; x < W + 60; x += 60) ctx.fillRect(x, 0, 22, FLOOR);
        const wx = 520 - ((camX * 0.4) % 900);
        for (const x of [wx, wx + 900]) {
            ctx.fillStyle = "#9ad0ec";
            ctx.fillRect(x, 60, 130, 110);
            ctx.fillStyle = "#c9e8f7";
            ctx.beginPath(); ctx.arc(x + 95, 95, 16, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = "#8a5a3a";
            ctx.lineWidth = 8;
            ctx.strokeRect(x, 60, 130, 110);
            ctx.beginPath(); ctx.moveTo(x + 65, 60); ctx.lineTo(x + 65, 170); ctx.moveTo(x, 115); ctx.lineTo(x + 130, 115); ctx.lineWidth = 5; ctx.stroke();
        }
        ctx.fillStyle = "#b9774a";
        ctx.fillRect(0, FLOOR, W, H - FLOOR);
        ctx.fillStyle = "#a5673e";
        const fo = -camX % 90;
        for (let x = fo - 90; x < W + 90; x += 90) ctx.fillRect(x, FLOOR, 4, H - FLOOR);
        ctx.fillStyle = "#7c4a2c";
        ctx.fillRect(0, FLOOR - 6, W, 8);
    }

    function box(x: number, y: number, w: number, h: number, fill: string, r = 6): void {
        ctx.fillStyle = fill;
        ctx.strokeStyle = "#3b2414";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
        ctx.fill();
        ctx.stroke();
    }

    function drawPlat(p: Plat, next: boolean): void {
        const x = p.x - camX, top = platY(p);
        if (x > W + 20 || x + p.w < -20) return;
        if (p.kind === "table" || p.kind === "desk") {
            const leg = p.kind === "desk" ? "#4b5563" : "#8a5a3a";
            box(x + 8, top + 10, 10, FLOOR - top - 10, leg, 3);
            box(x + p.w - 18, top + 10, 10, FLOOR - top - 10, leg, 3);
            if (p.kind === "desk") box(x + p.w - 60, top + 14, 48, 40, "#cbd5e1", 4);
            box(x, top, p.w, 14, p.kind === "desk" ? "#e5e7eb" : "#c8834f", 4);
        } else if (p.kind === "stool") {
            box(x + p.w / 2 - 5, top + 8, 10, FLOOR - top - 8, "#6b7280", 3);
            box(x + p.w / 2 - 22, FLOOR - 10, 44, 8, "#6b7280", 3);
            box(x, top, p.w, 12, "#ef4444", 6);
        } else if (p.kind === "shelf") {
            box(x + 12, top + 10, 8, 24, "#6b7280", 2);
            box(x + p.w - 20, top + 10, 8, 24, "#6b7280", 2);
            box(x, top, p.w, 12, "#f5f5f4", 3);
            ctx.fillStyle = "#3b82f6"; ctx.fillRect(x + 10, top - 22, 12, 22);
            ctx.fillStyle = "#22c55e"; ctx.fillRect(x + 24, top - 18, 10, 18);
        } else if (p.kind === "fridge") {
            box(x, top, p.w, FLOOR - top, "#e2e8f0", 10);
            ctx.strokeStyle = "#94a3b8";
            ctx.beginPath(); ctx.moveTo(x + 4, top + (FLOOR - top) * 0.38); ctx.lineTo(x + p.w - 4, top + (FLOOR - top) * 0.38); ctx.stroke();
            box(x + p.w - 16, top + 30, 6, 30, "#94a3b8", 3);
        } else if (p.kind === "boxes") {
            const h = FLOOR - top;
            box(x, top + h / 2, p.w, h / 2, "#d4a373", 3);
            box(x + 6, top, p.w - 12, h / 2, "#e9c46a", 3);
            ctx.strokeStyle = "rgba(59,36,20,.4)";
            ctx.beginPath(); ctx.moveTo(x + p.w / 2, top); ctx.lineTo(x + p.w / 2, top + h / 2); ctx.stroke();
        } else {
            box(x, top, p.w, 9, "#22c55e", 5);
            for (const wx of [x + 14, x + p.w - 14]) { ctx.fillStyle = "#1f2937"; ctx.beginPath(); ctx.arc(wx, top + 14, 6, 0, Math.PI * 2); ctx.fill(); }
        }
        if (next) {
            ctx.fillStyle = `rgba(253, 224, 71, ${0.5 + 0.3 * Math.sin(frame / 10)})`;
            ctx.beginPath();
            ctx.moveTo(x + p.w / 2, top - 28);
            ctx.lineTo(x + p.w / 2 - 9, top - 42);
            ctx.lineTo(x + p.w / 2 + 9, top - 42);
            ctx.fill();
        }
    }

    function drawBottle(): void {
        ctx.save();
        ctx.translate(bx - camX, by);
        ctx.rotate(ang);
        // Body
        ctx.fillStyle = "rgba(186, 230, 253, 0.55)";
        ctx.strokeStyle = "#1e3a5f";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-WID / 2, LEN / 2 - 4);
        ctx.lineTo(-WID / 2, -LEN / 2 + 22);
        ctx.quadraticCurveTo(-WID / 2, -LEN / 2 + 12, -5, -LEN / 2 + 8);
        ctx.lineTo(-5, -LEN / 2 + 3);
        ctx.lineTo(5, -LEN / 2 + 3);
        ctx.lineTo(5, -LEN / 2 + 8);
        ctx.quadraticCurveTo(WID / 2, -LEN / 2 + 12, WID / 2, -LEN / 2 + 22);
        ctx.lineTo(WID / 2, LEN / 2 - 4);
        ctx.quadraticCurveTo(WID / 2, LEN / 2, WID / 2 - 4, LEN / 2);
        ctx.lineTo(-WID / 2 + 4, LEN / 2);
        ctx.quadraticCurveTo(-WID / 2, LEN / 2, -WID / 2, LEN / 2 - 4);
        ctx.closePath();
        ctx.fill();
        // Water: stays level-ish as the bottle turns.
        ctx.save();
        ctx.clip();
        ctx.rotate(-ang * 0.85 + slosh * 0.2);
        ctx.fillStyle = "rgba(56, 152, 236, 0.75)";
        ctx.fillRect(-40, 6 + slosh * 4, 80, 60);
        ctx.restore();
        ctx.stroke();
        // Label and cap
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(-WID / 2 + 1, -2, WID - 2, 14);
        ctx.fillStyle = "#fff";
        ctx.font = canvasFont(8, 800);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("H₂O", 0, 5);
        ctx.fillStyle = "#2563eb";
        ctx.strokeStyle = "#1e3a5f";
        ctx.beginPath();
        ctx.roundRect(-6, -LEN / 2 - 4, 12, 8, 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }


    function render(): void {
        drawRoom();
        plats.forEach((p, i) => drawPlat(p, false && i === on));
        drawBottle();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (const p of pops) {
            ctx.globalAlpha = Math.min(1, p.t / 25);
            ctx.font = canvasFont(22, 800);
            ctx.lineWidth = 5;
            ctx.strokeStyle = "#3b2414";
            const x = p.x - camX, y = p.y - (60 - p.t) * 0.6;
            ctx.strokeText(p.text, x, y);
            ctx.fillStyle = p.color;
            ctx.fillText(p.text, x, y);
        }
        ctx.globalAlpha = 1;
        ctx.textAlign = "left";
        ctx.font = canvasFont(28, 800);
        ctx.fillStyle = "#3b2414";
        ctx.fillText(String(score), 22, 32);
        // Flips left, as two little bottles.
        if (running) {
            for (let k = 0; k < 2; k++) {
                ctx.globalAlpha = k < flipsLeft ? 1 : 0.25;
                ctx.fillStyle = "#2563eb";
                ctx.beginPath();
                ctx.roundRect(W - 70 + k * 26, 16, 14, 30, 5);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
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
        if (e.code !== "Space" && e.code !== "ArrowUp" && e.code !== "KeyW") return;
        e.preventDefault();
        if (!e.repeat) flip();
    };
    document.addEventListener("keydown", onKey);
    canvas.addEventListener("pointerdown", () => flip());
    actionBtn.addEventListener("click", start);
    reset();
    showBest();
    raf = requestAnimationFrame(loop);
    // Lets automated checks see the bottle.
    Object.defineProperty(canvas, "probe", { value: () => ({ state, bx, by, vy, flipsLeft, score, running, plats, on }) });

    // Survive a reload: same furniture and score, standing where you last landed, paused.
    interface Saved { plats: Plat[]; on: number; score: number; bx: number }
    const saved = loadGame<Saved>("bottle-flip");
    if (saved && Array.isArray(saved.plats) && saved.plats[saved.on]) {
        start();
        ({ plats, on, score, bx } = saved);
        by = platY(plats[on]) - LEN / 2;
        camX = bx - BOTTLE_X;
        pause.pause();
    }
    const keeper = autoSave<Saved>("bottle-flip", () => (!running ? null : state === "run" ? { plats, on, score, bx } : undefined), 1000);

    return () => {
        keeper.stop();
        pause.destroy();
        running = false;
        cancelAnimationFrame(raf);
        document.removeEventListener("keydown", onKey);
        destroyCanvas();
    };
}
