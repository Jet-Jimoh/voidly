import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";
import { texture } from "../../shared/realism";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playSuccess, playFail, playPop } from "../../shared/sound";

// Paper Plane. A glider over the rooftops: hold to lift the nose, let go to
// dive. Climbing trades speed for height and diving wins it back, so you
// swoop. The plane slowly sinks, so ride the warm air rising from rooftop
// vents to stay up. Don't touch the ground, a building, a balloon or a
// bird. Grab stars on the way for a bonus.

let W = 800; // flexible: a closer view on phones, a longer one on wide screens
const H = 450;
const GROUND = H - 28;
const PLANE_X = 220;
const HIGH_SCORE_KEY = "paper-plane:best-score";

interface Building { x: number; w: number; h: number; hue: number; vent: boolean }
interface Thing { x: number; y: number; kind: "balloon" | "bird" | "star"; phase: number; color: string; got?: boolean }

const TEMPLATE = `
<div class="page-shell">
    <h1>Paper Plane</h1>
    <p id="hint">Hold (or Space) to lift the nose, let go to dive · ride the warm air over the vents</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Fold, aim, glide.</p>
                <p id="highScore" class="high-score">Best: --</p>
                <button id="actionBtn" class="btn-success">Throw</button>
            </div>
        </div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render(), { min: 1.55, max: 2.6, keep: "h", onShape: (w) => { W = w; } });
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => running });
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const popupMessage = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");

    let buildings: Building[] = [];
    let things: Thing[] = [];
    let trail: { x: number; y: number }[] = [];
    let px = 0, py = 0, ang = 0, speed = 0;
    let holding = false;
    let running = false;
    let crashed = false;
    let stars = 0;
    let camX = 0;
    let frame = 0;
    let lifting = 0;
    let raf = 0, last = 0, acc = 0;

    const metres = (): number => Math.floor(px / 20);
    const score = (): number => metres() + stars * 25;
    const showBest = (): void => {
        const best = getHighScore(HIGH_SCORE_KEY);
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
        highScoreEl.classList.remove("is-new-record");
    };

    function addBuilding(): void {
        const prev = buildings[buildings.length - 1];
        const far = Math.min(1, (prev ? prev.x : 0) / 40000);
        const x = prev ? prev.x + prev.w + 40 + Math.random() * (120 + far * 160) : 600;
        const h = 60 + Math.random() * (110 + far * 150);
        // Vents get rarer the further you go.
        const vent = Math.random() < 0.5 - far * 0.2;
        buildings.push({ x, w: 80 + Math.random() * 90, h, hue: 190 + Math.random() * 60, vent });
        const b = buildings[buildings.length - 1];
        // Something in the air above or between.
        const r = Math.random();
        const tx = b.x + Math.random() * (b.w + 80);
        const top = GROUND - b.h;
        if (r < 0.25 + far * 0.25) {
            const y = 60 + Math.random() * Math.max(40, top - 160);
            things.push({ x: tx, y, kind: Math.random() < 0.5 ? "balloon" : "bird", phase: Math.random() * 6, color: ["#ef4444", "#f59e0b", "#a855f7", "#22c55e"][Math.floor(Math.random() * 4)] });
        }
        if (Math.random() < 0.6) {
            const y = 70 + Math.random() * Math.max(40, top - 120);
            for (let k = 0; k < 3; k++) things.push({ x: tx + 70 + k * 34, y: y + Math.sin(k) * 14, kind: "star", phase: 0, color: "#facc15" });
        }
    }

    function reset(): void {
        buildings = [];
        things = [];
        trail = [];
        for (let k = 0; k < 10; k++) addBuilding();
        px = 0;
        py = 170;
        ang = 0.05;
        speed = 6.5;
        stars = 0;
        camX = px - PLANE_X;
        crashed = false;
        holding = false;
    }

    function start(): void {
        reset();
        running = true;
        popup.classList.add("hidden");
    }

    function crash(why: string): void {
        if (crashed) return;
        crashed = true;
        running = false;
        playFail();
        const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, score(), "max");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);
        popupMessage.textContent = `${why} ${metres()} m and ${stars} ★ · score ${score()}`;
        actionBtn.textContent = "Fold Another";
        setTimeout(() => popup.classList.remove("hidden"), 800);
    }

    const birdY = (t: Thing): number => t.y + Math.sin(frame / 25 + t.phase) * 22;
    const balloonY = (t: Thing): number => t.y + Math.sin(frame / 50 + t.phase) * 8;

    function step(): void {
        frame++;
        if (crashed) {
            // Tumble to the ground.
            if (py < GROUND - 4) { py += 4; ang += 0.15; }
            return;
        }
        if (!running) { py = 170 + Math.sin(frame / 40) * 10; return; }
        ang += holding ? -0.045 : 0.022;
        if (speed < 2.8 && ang < 0.2) ang += 0.06; // stalling: the nose drops
        ang = Math.max(-0.8, Math.min(0.75, ang));
        speed += Math.sin(ang) * 0.09 - 0.004;
        speed = Math.max(2.2, Math.min(8.5, speed));
        let vy = Math.sin(ang) * speed + 0.35;
        // Warm air over vents.
        lifting = 0;
        for (const b of buildings) {
            if (b.vent && px > b.x + b.w / 2 - 34 && px < b.x + b.w / 2 + 34 && py < GROUND - b.h) { vy -= 2.4; speed += 0.03; lifting = 1; break; }
        }
        px += Math.cos(ang) * speed;
        py += vy;
        if (py < 18) { py = 18; ang = Math.max(ang, 0.1); }
        camX = px - PLANE_X;
        trail.push({ x: px, y: py });
        if (trail.length > 26) trail.shift();
        // Crashes: check the nose and tail.
        const nose = { x: px + Math.cos(ang) * 18, y: py + Math.sin(ang) * 18 };
        const tail = { x: px - Math.cos(ang) * 16, y: py - Math.sin(ang) * 16 };
        for (const p of [nose, tail]) {
            if (p.y > GROUND) { crash("Nose-dived into the street!"); return; }
            for (const b of buildings) if (p.x > b.x && p.x < b.x + b.w && p.y > GROUND - b.h) { crash("Folded against a building!"); return; }
        }
        for (const t of things) {
            if (t.got || Math.abs(t.x - px) > 40) continue;
            if (t.kind === "star" && Math.hypot(t.x - px, t.y - py) < 22) { t.got = true; stars++; playPop(); if (stars % 10 === 0) playSuccess(); }
            if (t.kind === "balloon" && Math.hypot(t.x - px, balloonY(t) - py) < 24) { crash("Popped into a balloon!"); return; }
            if (t.kind === "bird" && Math.hypot(t.x - px, birdY(t) - py) < 20) { crash("A bird took you down!"); return; }
        }
        for (const t of things) if (t.kind === "bird") t.x -= 1.2;
        while (buildings[buildings.length - 1].x < camX + W * 2) addBuilding();
        buildings = buildings.filter((b) => b.x + b.w > camX - 100);
        things = things.filter((t) => t.x > camX - 100);
    }

    // --- drawing ---------------------------------------------------------------

    function drawBackground(): void {
        const sky = ctx.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, "#4ea8e0");
        sky.addColorStop(0.6, "#a9d8f2");
        sky.addColorStop(1, "#eaf6fb");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);
        const sun = ctx.createRadialGradient(120, 70, 8, 120, 70, 200);
        sun.addColorStop(0, "rgba(255, 252, 230, 0.95)");
        sun.addColorStop(0.15, "rgba(255, 248, 215, 0.5)");
        sun.addColorStop(1, "rgba(255, 248, 215, 0)");
        ctx.fillStyle = sun;
        ctx.fillRect(0, 0, W, H);
        // Clouds far away: puffs lit from the sun's side, grey-blue underneath
        for (let k = 0; k < 6; k++) {
            const x = ((k * 260 - camX * 0.15) % (W + 300) + W + 300) % (W + 300) - 150;
            const y = 40 + ((k * 53) % 90);
            const puffs = [[0, 0, 24], [26, -8, 20], [-26, 4, 16], [48, 2, 15], [12, 6, 18]];
            ctx.fillStyle = "rgba(160, 185, 210, 0.45)";
            for (const [ox, oy, r] of puffs) { ctx.beginPath(); ctx.arc(x + ox, y + oy + 4, r, 0, Math.PI * 2); ctx.fill(); }
            for (const [ox, oy, r] of puffs) {
                const g = ctx.createRadialGradient(x + ox - r * 0.35, y + oy - r * 0.4, 1, x + ox, y + oy, r);
                g.addColorStop(0, "rgba(255, 255, 255, 1)");
                g.addColorStop(0.75, "rgba(240, 246, 252, 0.85)");
                g.addColorStop(1, "rgba(215, 228, 240, 0)");
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        // City skyline in the distance: two hazy layers, the far one paler
        for (const [par, col, wcol, spacing, base] of [[0.2, "#b9d3e8", "rgba(255,255,255,0.35)", 70, 40], [0.35, "#93b4d1", "rgba(240,248,255,0.45)", 90, 60]] as const) {
            const span = W + spacing * 2;
            for (let k = 0; k < 14; k++) {
                const x = ((k * spacing - camX * par) % span + span) % span - spacing;
                const h = base + ((k * 37 + spacing) % 80), bw = spacing * 0.78;
                ctx.fillStyle = col;
                ctx.fillRect(x, GROUND - h, bw, h);
                if ((k + spacing) % 3 === 0) ctx.fillRect(x + bw / 2 - 1, GROUND - h - 14, 2, 14); // antenna
                ctx.fillStyle = wcol;
                for (let wy = GROUND - h + 8; wy < GROUND - 6; wy += 12) for (let wx = x + 6; wx < x + bw - 6; wx += 10) if ((wx * 3 + wy) % 7 > 2) ctx.fillRect(wx, wy, 4, 5);
            }
        }
        const haze = ctx.createLinearGradient(0, GROUND - 160, 0, GROUND);
        haze.addColorStop(0, "rgba(234, 246, 251, 0)");
        haze.addColorStop(1, "rgba(234, 246, 251, 0.6)");
        ctx.fillStyle = haze;
        ctx.fillRect(0, GROUND - 160, W, 160);
    }

    function drawBuilding(b: Building): void {
        const x = b.x - camX, top = GROUND - b.h;
        if (x > W || x + b.w < 0) return;
        // Facade lit from the left, with a concrete grain over it
        const fg = ctx.createLinearGradient(x, 0, x + b.w, 0);
        fg.addColorStop(0, `hsl(${b.hue}, 22%, 62%)`);
        fg.addColorStop(0.7, `hsl(${b.hue}, 24%, 50%)`);
        fg.addColorStop(1, `hsl(${b.hue}, 26%, 38%)`);
        ctx.fillStyle = fg;
        ctx.fillRect(x, top, b.w, b.h);
        ctx.save();
        ctx.globalAlpha = 0.35;
        ctx.globalCompositeOperation = "multiply";
        ctx.fillStyle = texture(ctx, "concrete", { scale: 0.5, tint: "#f4efe6", dx: -camX });
        ctx.fillRect(x, top, b.w, b.h);
        ctx.restore();
        // Windows: glass reflecting the sky, a few with lights on, each with a sill
        const seed = Math.floor(b.x);
        for (let wy = top + 14; wy < GROUND - 20; wy += 26) for (let wx = x + 12; wx < x + b.w - 18; wx += 24) {
            const lit = ((Math.floor(wx - x) * 7 + wy * 3 + seed) % 11) === 0;
            const gg = ctx.createLinearGradient(wx, wy, wx + 12, wy + 14);
            if (lit) { gg.addColorStop(0, "#fff3c4"); gg.addColorStop(1, "#f5c86a"); }
            else { gg.addColorStop(0, "#d8ecfa"); gg.addColorStop(0.5, "#7fa9c9"); gg.addColorStop(1, "#4f7393"); }
            ctx.fillStyle = gg;
            ctx.fillRect(wx, wy, 12, 14);
            ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
            ctx.fillRect(wx + 1, wy + 1, 3, 12);
            ctx.fillStyle = "rgba(20, 30, 45, 0.35)";
            ctx.fillRect(wx - 1, wy + 14, 14, 2);
        }
        // Parapet along the roof, and the building's outline
        ctx.fillStyle = `hsl(${b.hue}, 20%, 70%)`;
        ctx.fillRect(x - 2, top - 4, b.w + 4, 5);
        ctx.fillStyle = "rgba(0, 0, 0, 0.2)";
        ctx.fillRect(x, top + 1, b.w, 3);
        ctx.strokeStyle = "#1e293b";
        ctx.lineWidth = 2;
        ctx.strokeRect(x, top, b.w, b.h);
        // Rooftop clutter on some: a water tank or an aerial
        if (!b.vent && seed % 3 === 0 && b.w > 50) {
            const tx = x + b.w * 0.7;
            ctx.fillStyle = "#6b4f3a";
            ctx.fillRect(tx - 9, top - 22, 18, 16);
            ctx.fillStyle = "#4a3426";
            ctx.beginPath();
            ctx.moveTo(tx - 11, top - 22); ctx.lineTo(tx, top - 30); ctx.lineTo(tx + 11, top - 22);
            ctx.fill();
            ctx.fillRect(tx - 8, top - 6, 2, 6);
            ctx.fillRect(tx + 6, top - 6, 2, 6);
        } else if (!b.vent && seed % 3 === 1) {
            ctx.fillStyle = "#334155";
            ctx.fillRect(x + b.w * 0.3, top - 26, 2, 26);
            ctx.fillRect(x + b.w * 0.3 - 6, top - 20, 14, 1.5);
        }
        if (b.vent) {
            const cx = x + b.w / 2;
            ctx.fillStyle = "#475569";
            ctx.fillRect(cx - 18, top - 12, 36, 12);
            ctx.strokeRect(cx - 18, top - 12, 36, 12);
            // Rising warm air.
            ctx.strokeStyle = "rgba(251, 146, 60, .45)";
            ctx.lineWidth = 3;
            for (let k = -1; k <= 1; k++) {
                ctx.beginPath();
                for (let y = top - 14; y > 10; y -= 8) {
                    const wob = Math.sin((y + frame * 3) / 18 + k) * 5;
                    if (y === top - 14) ctx.moveTo(cx + k * 18 + wob, y); else ctx.lineTo(cx + k * 18 + wob, y);
                }
                ctx.stroke();
            }
        }
    }

    function drawThing(t: Thing): void {
        const x = t.x - camX;
        if (x < -40 || x > W + 40 || t.got) return;
        ctx.strokeStyle = "#1e293b";
        ctx.lineWidth = 2.5;
        if (t.kind === "star") {
            ctx.fillStyle = t.color;
            ctx.beginPath();
            for (let k = 0; k < 10; k++) {
                const a = -Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? 5 : 11;
                ctx.lineTo(x + Math.cos(a) * r, t.y + Math.sin(a) * r);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        } else if (t.kind === "balloon") {
            const y = balloonY(t);
            ctx.beginPath();
            ctx.moveTo(x, y + 20);
            ctx.quadraticCurveTo(x + 6, y + 40, x, y + 60);
            ctx.stroke();
            const bg = ctx.createRadialGradient(x - 6, y - 8, 2, x, y, 22);
            bg.addColorStop(0, "#ffffff");
            bg.addColorStop(0.25, t.color);
            bg.addColorStop(1, "rgba(0, 0, 0, 0.45)");
            ctx.fillStyle = t.color;
            ctx.beginPath();
            ctx.ellipse(x, y, 16, 20, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 0.55;
            ctx.fillStyle = bg;
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.stroke();
            ctx.fillStyle = "rgba(255,255,255,.6)";
            ctx.beginPath();
            ctx.ellipse(x - 6, y - 7, 4, 6, -0.4, 0, Math.PI * 2);
            ctx.fill();
        } else {
            const y = birdY(t), flap = Math.sin(frame / 5 + t.phase) * 8;
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.moveTo(x - 16, y - flap);
            ctx.quadraticCurveTo(x - 6, y - 4, x, y + 2);
            ctx.quadraticCurveTo(x + 6, y - 4, x + 16, y - flap);
            ctx.stroke();
        }
    }

    function drawPlane(): void {
        ctx.strokeStyle = "rgba(30,41,59,.25)";
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        trail.forEach((p, k) => (k ? ctx.lineTo(p.x - camX, p.y) : ctx.moveTo(p.x - camX, p.y)));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.save();
        ctx.translate(px - camX, py);
        ctx.rotate(ang);
        ctx.strokeStyle = "#1e293b";
        ctx.lineWidth = 2;
        ctx.lineJoin = "round";
        // Top wing: paper lit from above, fading toward the trailing edge
        const pg = ctx.createLinearGradient(22, 0, -18, -12);
        pg.addColorStop(0, "#ffffff");
        pg.addColorStop(1, "#e6e9ef");
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.moveTo(22, 0);
        ctx.lineTo(-18, -12);
        ctx.lineTo(-12, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // A crease from an earlier fold
        ctx.strokeStyle = "rgba(100, 116, 139, 0.45)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(18, -1);
        ctx.lineTo(-15, -7);
        ctx.stroke();
        ctx.strokeStyle = "#1e293b";
        ctx.lineWidth = 2;
        ctx.fillStyle = "#b8c2d0";
        ctx.beginPath();
        ctx.moveTo(22, 0);
        ctx.lineTo(-12, 0);
        ctx.lineTo(-18, 8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }

    function render(): void {
        drawBackground();
        buildings.forEach(drawBuilding);
        things.forEach(drawThing);
        // Street: a kerb and pavement, then asphalt with the lane markings
        ctx.fillStyle = texture(ctx, "asphalt", { scale: 0.4, tint: "#a7adb7", dx: -camX });
        ctx.fillRect(0, GROUND, W, H - GROUND);
        ctx.fillStyle = "#c9c4b8";
        ctx.fillRect(0, GROUND, W, 5);
        ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
        ctx.fillRect(0, GROUND + 5, W, 2);
        ctx.fillStyle = "#f2d64b";
        for (let x = -((camX) % 60); x < W; x += 60) ctx.fillRect(x, GROUND + 14, 30, 3);
        drawPlane();
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.font = canvasFont(22, 800);
        ctx.fillStyle = "#0f172a";
        ctx.fillText(`${metres()} m   ★ ${stars}`, 18, 26);
        if (lifting && running) {
            ctx.font = canvasFont(14, 700);
            ctx.fillStyle = "#c2410c";
            ctx.fillText("warm air ↑", 18, 50);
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

    const keyDown = (e: KeyboardEvent): void => {
        if (e.code !== "Space" && e.code !== "ArrowUp" && e.code !== "KeyW") return;
        e.preventDefault();
        holding = true;
    };
    const keyUp = (e: KeyboardEvent): void => {
        if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") holding = false;
    };
    const up = (): void => { holding = false; };
    document.addEventListener("keydown", keyDown);
    document.addEventListener("keyup", keyUp);
    canvas.addEventListener("pointerdown", (e) => { holding = true; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    actionBtn.addEventListener("click", start);
    reset();
    showBest();
    raf = requestAnimationFrame(loop);
    Object.defineProperty(canvas, "probe", {
        value: () => ({ running, px, py, ang, speed, stars, score: score(), ahead: buildings.filter((b) => b.x + b.w > px && b.x < px + 300).map((b) => ({ x: b.x, w: b.w, top: GROUND - b.h, vent: b.vent })) }),
    });
    Object.defineProperty(canvas, "hold", { value: (v: boolean) => { holding = v; } });

    // Survive a reload: the same flight, frozen mid-air until you resume.
    interface Saved { buildings: Building[]; things: Thing[]; px: number; py: number; ang: number; speed: number; stars: number }
    const saved = loadGame<Saved>("paper-plane");
    if (saved && Array.isArray(saved.buildings) && saved.buildings.length > 0) {
        start();
        ({ buildings, things, px, py, ang, speed, stars } = saved);
        camX = px - PLANE_X;
        pause.pause();
    }
    const keeper = autoSave<Saved>("paper-plane", () => (running && !crashed ? { buildings, things, px, py, ang, speed, stars } : null), 1000);

    return () => {
        keeper.stop();
        pause.destroy();
        running = false;
        cancelAnimationFrame(raf);
        document.removeEventListener("keydown", keyDown);
        document.removeEventListener("keyup", keyUp);
        destroyCanvas();
    };
}
