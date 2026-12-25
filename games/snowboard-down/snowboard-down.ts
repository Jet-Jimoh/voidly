import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { playSuccess, playFail, playPop, playThud } from "../../shared/sound";
import { autoSave } from "../../shared/auto-save";
import { loadGame } from "../../shared/saved-game";
import { createPause } from "../../shared/pause";
import { texture } from "../../shared/realism";

// Snowboard Down. An endless slope seen from above: steer left and right
// (pointing straight downhill is fastest, carving across is slower but
// safer). Trees and rocks knock you over and cost speed. Ramps throw you
// into the air: tap to spin and land clean for trick points. Ride between
// pairs of slalom flags to build a combo. An avalanche is always rolling
// down behind you, getting a little faster all the time; if it catches
// you, the run is over.

const W = 420;
let H = 680; // flexible: see more or less of the slope ahead
const RIDER_Y = 250; // where the rider sits on screen
const HIGH_SCORE_KEY = "snowboard-down:best-score";
const MAX_HEADING = 1.25;
const SPIN_FRAMES = 34;

type Kind = "tree" | "rock" | "ramp" | "flag" | "mound";
interface Thing { x: number; y: number; kind: Kind; r: number; done?: boolean; hit?: boolean; gap?: number }
interface Puff { x: number; y: number; vx: number; vy: number; life: number; r: number }

const TEMPLATE = `
<div class="page-shell">
    <h1>Snowboard Down</h1>
    <p id="hint">←/→ or drag to steer · Space or tap in the air to spin · go through the flags · outrun the avalanche</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Strap in.</p>
                <p id="highScore" class="high-score">Best: --</p>
                <button id="actionBtn" class="btn-success">Drop In</button>
            </div>
        </div>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, W, H, () => render(), { min: 0.45, max: 0.9, keep: "w", onShape: (_w, h) => { H = h; } });
    const pause = createPause(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { isActive: () => running });
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const popupMessage = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");

    let things: Thing[] = [];
    let puffs: Puff[] = [];
    let tracks: { x: number; y: number }[] = [];
    let floaters: { text: string; x: number; y: number; t: number; color: string }[] = [];
    let x = W / 2, y = 0, heading = 0, speed = 0;
    let z = 0, vz = 0; // height above the snow while in the air
    let spin = 0, spinning = 0, spinsThisJump = 0;
    let stun = 0;
    let gap = 420; // how far ahead of the avalanche you are
    let avSpeed = 4;
    let combo = 1, tricks = 0, flags = 0;
    let running = false, over = false;
    let nextSpawn = 300;
    let frame = 0;
    let steer = 0; // keyboard −1..1
    let target: number | null = null; // pointer x
    let raf = 0, last = 0, acc = 0;
    const keys = { left: false, right: false };

    const metres = (): number => Math.floor(y / 12);
    const score = (): number => metres() + tricks + flags;
    const showBest = (): void => {
        const best = getHighScore(HIGH_SCORE_KEY);
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
        highScoreEl.classList.remove("is-new-record");
    };

    function spawnRow(): void {
        const far = Math.min(1, y / 60000);
        const r = Math.random();
        if (r < 0.12 + far * 0.05) {
            // Slalom flags: a gate somewhere across the slope.
            const g = 86 - far * 26;
            things.push({ x: 60 + Math.random() * (W - 120), y: nextSpawn, kind: "flag", r: 6, gap: g });
        } else if (r < 0.22) {
            things.push({ x: 70 + Math.random() * (W - 140), y: nextSpawn, kind: "ramp", r: 26 });
        } else {
            const n = 1 + Math.floor(Math.random() * (1.2 + far * 2.8));
            for (let k = 0; k < n; k++) {
                const q = Math.random();
                const kind: Kind = q < 0.55 ? "tree" : q < 0.85 ? "rock" : "mound";
                things.push({ x: 16 + Math.random() * (W - 32), y: nextSpawn + Math.random() * 40, kind, r: kind === "tree" ? 15 : kind === "rock" ? 13 : 20 });
            }
        }
        // Rows bunch up as the slope gets steeper.
        nextSpawn += 120 - far * 45 + Math.random() * 70;
    }

    function reset(): void {
        things = [];
        puffs = [];
        tracks = [];
        floaters = [];
        x = W / 2; y = 0; heading = 0; speed = 2;
        z = 0; vz = 0; spin = 0; spinning = 0; spinsThisJump = 0; stun = 0;
        gap = 420; avSpeed = 4;
        combo = 1; tricks = 0; flags = 0;
        nextSpawn = 380;
        frame = 0;
        while (nextSpawn < y + H * 2) spawnRow();
    }

    function start(): void {
        reset();
        running = true;
        over = false;
        popup.classList.add("hidden");
    }

    function end(): void {
        running = false;
        over = true;
        playFail();
        const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, score(), "max");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);
        popupMessage.textContent = `Buried! ${metres()} m · tricks ${tricks} · flags ${flags} · score ${score()}`;
        actionBtn.textContent = "Ride Again";
        setTimeout(() => popup.classList.remove("hidden"), 900);
    }

    function floater(text: string, color: string): void {
        floaters.push({ text, x, y: RIDER_Y - 30, t: 0, color });
    }

    function wipeout(why: string): void {
        stun = 34;
        speed *= 0.45;
        spinning = 0;
        spin = 0;
        combo = 1;
        playThud();
        floater(why, "#e11d48");
        for (let k = 0; k < 14; k++) puffs.push({ x, y, vx: (Math.random() - 0.5) * 4, vy: (Math.random() - 0.5) * 4, life: 30, r: 3 + Math.random() * 4 });
    }

    function trick(): void {
        if (!running || z <= 0 || spinning || stun) return;
        spinning = SPIN_FRAMES;
    }

    function step(): void {
        frame++;
        floaters.forEach((f) => { f.t++; f.y -= 0.8; });
        floaters = floaters.filter((f) => f.t < 50);
        for (const p of puffs) { p.x += p.vx; p.y += p.vy; p.vx *= 0.94; p.vy *= 0.94; p.life--; }
        puffs = puffs.filter((p) => p.life > 0);
        if (!running) return;

        // Steering: keys turn the board, a finger points it at where it is.
        if (stun > 0) stun--;
        else if (z <= 0) {
            if (target !== null) heading += Math.max(-0.07, Math.min(0.07, (Math.max(-1, Math.min(1, (target - x) / 140)) * 0.95 - heading) * 0.25));
            else {
                steer = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
                if (steer) heading += steer * 0.06;
                else heading *= 0.94;
            }
            heading = Math.max(-MAX_HEADING, Math.min(MAX_HEADING, heading));
        }
        // Gravity pulls hardest straight down the fall line; snow drag tops you out.
        const downhill = Math.cos(heading);
        if (z <= 0 && !stun) speed += 0.07 * downhill - 0.03 * (1 - downhill) - speed * 0.006;
        speed = Math.max(0, Math.min(11, speed));
        x += Math.sin(heading) * speed;
        y += downhill * speed;
        if (x < 14 || x > W - 14) { x = Math.max(14, Math.min(W - 14, x)); speed *= 0.95; heading *= 0.8; }

        // In the air
        if (z > 0 || vz > 0) {
            vz -= 0.22;
            z += vz;
            if (spinning) {
                spinning--;
                spin += (Math.PI * 2) / SPIN_FRAMES;
                if (!spinning) { spinsThisJump++; spin = 0; playPop(); }
            }
            if (z <= 0) {
                z = 0;
                vz = 0;
                if (spinning) wipeout("Landed mid-spin!");
                else if (spinsThisJump) {
                    const pts = spinsThisJump * 100 * combo + (spinsThisJump > 1 ? 150 * (spinsThisJump - 1) : 0);
                    tricks += pts;
                    floater(`${spinsThisJump * 360}° +${pts}`, "#2563eb");
                    playSuccess();
                }
                spinsThisJump = 0;
            }
        } else if (!stun && frame % 2 === 0) tracks.push({ x, y });
        if (tracks.length > 160) tracks.shift();

        // The avalanche: always gaining a little, you pull away by going fast.
        avSpeed = 4 + Math.min(4.5, y / 14000);
        gap += downhill * speed - avSpeed;
        gap = Math.min(gap, 520);
        if (gap <= 0) { end(); return; }

        // Collisions and gates
        for (const t of things) {
            if (t.done) continue;
            const dy = t.y - y;
            if (dy < -40) { t.done = true; continue; }
            if (dy > 40) break;
            if (t.kind === "flag") {
                if (dy <= 0) {
                    t.done = true;
                    if (Math.abs(x - t.x) < t.gap! / 2) {
                        const pts = 50 * combo;
                        flags += pts;
                        floater(`Gate! +${pts}`, "#16a34a");
                        combo = Math.min(8, combo + 1);
                        playPop();
                    } else if (combo > 1) { combo = 1; floater("Missed gate", "#64748b"); }
                }
                continue;
            }
            const d = Math.hypot(x - t.x, dy);
            if (t.kind === "ramp") {
                if (z <= 0 && !stun && Math.abs(x - t.x) < t.r && dy < 6 && dy > -18 && !t.hit) {
                    t.hit = true;
                    vz = 2.6 + speed * 0.42;
                    z = 0.1;
                    spinsThisJump = 0;
                    floater("Air!", "#0ea5e9");
                }
                continue;
            }
            if (t.hit || stun) continue;
            // In the air you clear rocks and mounds, and trees if you're high enough.
            if (z > (t.kind === "tree" ? 26 : 4)) continue;
            if (t.kind === "mound" && d < t.r) {
                t.hit = true;
                speed *= 0.6;
                for (let k = 0; k < 6; k++) puffs.push({ x, y, vx: (Math.random() - 0.5) * 3, vy: Math.random() * 2, life: 22, r: 3 });
                continue;
            }
            if (d < t.r * (t.kind === "tree" ? 0.7 : 0.9) + 8) {
                t.hit = true;
                if (z > 0) { z = 0; vz = 0; }
                wipeout(t.kind === "tree" ? "Tree!" : "Rock!");
            }
        }
        while (nextSpawn < y + H * 1.5) spawnRow();
        things = things.filter((t) => t.y > y - RIDER_Y - 60);
    }

    // --- drawing -----------------------------------------------------------------

    const sy = (wy: number): number => wy - y + RIDER_Y;

    function drawSnow(): void {
        ctx.fillStyle = "#eef5fb";
        ctx.fillRect(0, 0, W, H);
        // Snow grain, pinned to the slope so it scrolls past
        ctx.fillStyle = texture(ctx, "snow", { scale: 0.7, tint: "#f4f9ff", dy: sy(0) });
        ctx.fillRect(0, 0, W, H);
        // Wind-blown drifts: lit on the uphill side, a blue shadow below
        for (let k = 0; k < 9; k++) {
            const wy = Math.floor(y / 160) * 160 + k * 160 - 160;
            const off = ((wy * 7919) % 300) / 300, dx = off * W, dyy = sy(wy);
            const g = ctx.createLinearGradient(dx - 40, dyy - 18, dx + 40, dyy + 18);
            g.addColorStop(0, "rgba(255, 255, 255, 0.7)");
            g.addColorStop(0.5, "rgba(230, 240, 250, 0.2)");
            g.addColorStop(1, "rgba(140, 175, 215, 0.45)");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.ellipse(dx, dyy, 90, 18, 0.2, 0, Math.PI * 2);
            ctx.fill();
        }
        // Sparkles that twinkle as you pass
        for (let k = 0; k < 40; k++) {
            const wy = Math.floor(y / 400) * 400 + ((k * 97) % 1200) - 400;
            const yy = sy(wy + (k % 5) * 37);
            if (yy < 0 || yy > H) continue;
            const tw = Math.sin(frame * 0.2 + k * 1.7);
            if (tw < 0.4) continue;
            ctx.fillStyle = k % 3 ? "rgba(255, 255, 255, 0.95)" : "rgba(180, 225, 255, 0.95)";
            const xx = (k * 151) % W;
            ctx.fillRect(xx - 0.5, yy - 2, 1, 4);
            ctx.fillRect(xx - 2, yy - 0.5, 4, 1);
        }
        // Deep snow at the edges
        const edge = ctx.createLinearGradient(0, 0, 30, 0);
        edge.addColorStop(0, "rgba(148, 184, 214, 0.6)");
        edge.addColorStop(1, "rgba(148, 184, 214, 0)");
        ctx.fillStyle = edge;
        ctx.fillRect(0, 0, 30, H);
        ctx.save();
        ctx.translate(W, 0);
        ctx.scale(-1, 1);
        ctx.fillRect(0, 0, 30, H);
        ctx.restore();
        // Board tracks: a carved groove, shaded on one side and catching light on the other
        ctx.beginPath();
        let pen = false;
        for (let k = 0; k < tracks.length; k++) {
            const p = tracks[k], q = tracks[k - 1];
            if (q && Math.abs(p.y - q.y) > 30) pen = false;
            if (!pen) { ctx.moveTo(p.x, sy(p.y)); pen = true; } else ctx.lineTo(p.x, sy(p.y));
        }
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.save();
        ctx.translate(1.2, 0.8);
        ctx.strokeStyle = "rgba(120, 155, 195, 0.55)";
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.restore();
    }

    function drawThing(t: Thing): void {
        const ty = sy(t.y);
        if (ty < -60 || ty > H + 60) return;
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#1e293b";
        if (t.kind === "tree") {
            // A long soft blue shadow down the slope
            const sh = ctx.createRadialGradient(t.x + 12, ty + 12, 2, t.x + 12, ty + 12, t.r * 1.8);
            sh.addColorStop(0, "rgba(60, 95, 150, 0.32)");
            sh.addColorStop(1, "rgba(60, 95, 150, 0)");
            ctx.fillStyle = sh;
            ctx.beginPath();
            ctx.ellipse(t.x + 12, ty + 12, t.r * 1.8, t.r * 1.2, 0.6, 0, Math.PI * 2);
            ctx.fill();
            for (const [r, c] of [[t.r + 4, "#123f27"], [t.r - 1, "#1b5e36"], [t.r - 7, "#2f8048"]] as const) {
                const lg = ctx.createRadialGradient(t.x - r * 0.4, ty - r * 0.4, 1, t.x, ty, r);
                lg.addColorStop(0, c === "#123f27" ? "#2c6b40" : c === "#1b5e36" ? "#3f8a52" : "#5fae64");
                lg.addColorStop(1, c);
                ctx.fillStyle = lg;
                ctx.beginPath();
                for (let k = 0; k < 14; k++) {
                    const a = (k / 14) * Math.PI * 2, rr = k % 2 ? r * 0.72 : r;
                    ctx.lineTo(t.x + Math.cos(a) * rr, ty + Math.sin(a) * rr);
                }
                ctx.closePath();
                ctx.fill();
                if (r === t.r + 4) ctx.stroke();
                // Snow lying on the branch tips
                ctx.fillStyle = "rgba(248, 252, 255, 0.9)";
                for (let k = 0; k < 14; k += 2) {
                    const a = (k / 14) * Math.PI * 2;
                    if (Math.cos(a - 3.9) < 0.2) continue; // only the side facing the light
                    ctx.beginPath();
                    ctx.arc(t.x + Math.cos(a) * r * 0.82, ty + Math.sin(a) * r * 0.82, Math.max(1.5, r * 0.13), 0, Math.PI * 2);
                    ctx.fill();
                }
            }
            ctx.fillStyle = "#f8fafc";
            ctx.beginPath();
            ctx.arc(t.x - 2, ty - 2, 3, 0, Math.PI * 2);
            ctx.fill();
        } else if (t.kind === "rock") {
            ctx.fillStyle = "rgba(60, 95, 150, 0.25)";
            ctx.beginPath();
            ctx.ellipse(t.x + 6, ty + 6, t.r * 1.1, t.r * 0.6, 0.4, 0, Math.PI * 2);
            ctx.fill();
            const rg = ctx.createLinearGradient(t.x - t.r, ty - t.r, t.x + t.r, ty + t.r);
            rg.addColorStop(0, "#9aa6b5");
            rg.addColorStop(0.5, "#5d6878");
            rg.addColorStop(1, "#333c4a");
            ctx.fillStyle = rg;
            ctx.beginPath();
            ctx.moveTo(t.x - t.r, ty + 4);
            ctx.lineTo(t.x - t.r * 0.5, ty - t.r * 0.8);
            ctx.lineTo(t.x + t.r * 0.6, ty - t.r * 0.7);
            ctx.lineTo(t.x + t.r, ty + 3);
            ctx.lineTo(t.x + t.r * 0.3, ty + t.r * 0.7);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#f8fafc";
            ctx.beginPath();
            ctx.ellipse(t.x - 2, ty - t.r * 0.55, t.r * 0.5, 3, 0, 0, Math.PI * 2);
            ctx.fill();
        } else if (t.kind === "mound") {
            const mg = ctx.createRadialGradient(t.x - t.r * 0.35, ty - t.r * 0.25, 2, t.x, ty, t.r);
            mg.addColorStop(0, "#ffffff");
            mg.addColorStop(0.6, "#e3eef9");
            mg.addColorStop(1, "#b5cde6");
            ctx.fillStyle = mg;
            ctx.beginPath();
            ctx.ellipse(t.x, ty, t.r, t.r * 0.55, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = "#a8c4de";
            ctx.stroke();
        } else if (t.kind === "ramp") {
            ctx.fillStyle = "rgba(60, 95, 150, 0.3)";
            ctx.fillRect(t.x - t.r + 6, ty + 14, t.r * 2, 8);
            const ig = ctx.createLinearGradient(0, ty - 18, 0, ty + 14);
            ig.addColorStop(0, "#e0f4ff");
            ig.addColorStop(0.5, "#93d5f7");
            ig.addColorStop(1, "#5bb4e3");
            ctx.fillStyle = ig;
            ctx.beginPath();
            ctx.moveTo(t.x - t.r, ty + 14);
            ctx.lineTo(t.x + t.r, ty + 14);
            ctx.lineTo(t.x + t.r * 0.8, ty - 18);
            ctx.lineTo(t.x - t.r * 0.8, ty - 18);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.strokeStyle = "#0284c7";
            ctx.lineWidth = 2;
            for (let k = -1; k <= 1; k++) {
                ctx.beginPath();
                ctx.moveTo(t.x + k * 12, ty + 6);
                ctx.lineTo(t.x + k * 12, ty - 10);
                ctx.lineTo(t.x + k * 12 - 4, ty - 5);
                ctx.moveTo(t.x + k * 12, ty - 10);
                ctx.lineTo(t.x + k * 12 + 4, ty - 5);
                ctx.stroke();
            }
        } else if (t.kind === "flag") {
            const g = t.gap! / 2;
            if (!t.done) {
                ctx.strokeStyle = "rgba(37, 99, 235, 0.25)";
                ctx.setLineDash([5, 6]);
                ctx.beginPath();
                ctx.moveTo(t.x - g, ty);
                ctx.lineTo(t.x + g, ty);
                ctx.stroke();
                ctx.setLineDash([]);
            }
            for (const [fx, c] of [[t.x - g, "#ef4444"], [t.x + g, "#2563eb"]] as const) {
                ctx.strokeStyle = "#1e293b";
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.moveTo(fx, ty + 4);
                ctx.lineTo(fx, ty - 22);
                ctx.stroke();
                ctx.fillStyle = c;
                ctx.beginPath();
                const wave = Math.sin(frame * 0.15 + fx) * 2;
                ctx.moveTo(fx, ty - 22);
                ctx.lineTo(fx + (fx < t.x ? -14 : 14), ty - 17 + wave);
                ctx.lineTo(fx, ty - 12);
                ctx.fill();
                ctx.lineWidth = 1.5;
                ctx.stroke();
            }
        }
    }

    function drawRider(): void {
        const lift = z * 0.35;
        // Shadow stays on the snow, the rider rises (and grows a little) in the air.
        ctx.fillStyle = "rgba(30, 58, 90, 0.22)";
        ctx.beginPath();
        ctx.ellipse(x + lift * 0.4, RIDER_Y + 4, 20 - Math.min(8, z * 0.1), 7, heading, 0, Math.PI * 2);
        ctx.fill();
        const s = 1 + Math.min(0.35, z * 0.006);
        ctx.save();
        ctx.translate(x, RIDER_Y - lift);
        ctx.scale(s, s);
        const tumble = stun > 0 ? stun * 0.35 : 0;
        // Board lies across the direction of travel.
        ctx.rotate(-heading + spin + tumble);
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2;
        const bg = ctx.createLinearGradient(0, -6, 0, 6);
        bg.addColorStop(0, "#fdba74");
        bg.addColorStop(0.5, "#f97316");
        bg.addColorStop(1, "#c2410c");
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.roundRect(-22, -6, 44, 12, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fde047";
        ctx.fillRect(-14, -1.5, 28, 3);
        // Boots, body (jacket), arms out for balance, head with a bobble hat
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(-11, -5, 6, 10);
        ctx.fillRect(5, -5, 6, 10);
        const jg = ctx.createRadialGradient(-4, -3, 1, 0, 0, 12);
        jg.addColorStop(0, "#60a5fa");
        jg.addColorStop(1, "#1d4ed8");
        ctx.fillStyle = jg;
        ctx.beginPath();
        ctx.ellipse(0, 0, 11, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = "#2563eb";
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        const flap = z > 0 ? 4 : Math.sin(frame * 0.1) * 1.5;
        ctx.beginPath();
        ctx.moveTo(-8, -3); ctx.lineTo(-17, -9 - flap);
        ctx.moveTo(8, -3); ctx.lineTo(17, -9 - flap);
        ctx.stroke();
        ctx.fillStyle = "#f2c9a0";
        ctx.beginPath();
        ctx.arc(0, -1, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#e11d48";
        ctx.beginPath();
        ctx.arc(0, -1, 5.5, Math.PI, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#f8fafc";
        ctx.beginPath();
        ctx.arc(0, -7, 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    function drawAvalanche(): void {
        // The front of the avalanche, `gap` units uphill of the rider.
        const front = RIDER_Y - gap;
        if (front < -60) return;
        const grad = ctx.createLinearGradient(0, 0, 0, front + 30);
        grad.addColorStop(0, "#cbd5e1");
        grad.addColorStop(1, "#ffffff");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(W, 0);
        for (let px = W; px >= 0; px -= 14) {
            const bump = Math.sin(px * 0.09 + frame * 0.25) * 7 + Math.sin(px * 0.031 - frame * 0.1) * 9;
            ctx.lineTo(px, front + bump);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#94a3b8";
        ctx.lineWidth = 2;
        ctx.stroke();
        // Billowing powder: each puff shaded blue underneath
        for (let k = 0; k < 22; k++) {
            const px = (k * 41 + frame * 3) % (W + 40) - 20;
            const r = 8 + ((k * 13) % 12);
            const py = front + 4 + Math.sin(frame * 0.2 + k) * 7;
            const g = ctx.createRadialGradient(px - r * 0.3, py - r * 0.4, 1, px, py, r);
            g.addColorStop(0, "rgba(255, 255, 255, 1)");
            g.addColorStop(0.7, "rgba(232, 240, 250, 0.95)");
            g.addColorStop(1, "rgba(160, 185, 215, 0.6)");
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.fillStyle = "rgba(100, 116, 139, 0.6)";
        for (let k = 0; k < 6; k++) {
            const px = (k * 83 + frame * 1.7) % W;
            ctx.fillRect(px, front - 20 - ((k * 17) % 30), 6, 5);
        }
    }

    function render(): void {
        drawSnow();
        for (const t of things) if (t.kind === "ramp" || t.kind === "mound" || t.kind === "flag") drawThing(t);
        for (const t of things) if (t.kind === "tree" || t.kind === "rock") { if (t.y <= y) drawThing(t); }
        drawRider();
        for (const t of things) if ((t.kind === "tree" || t.kind === "rock") && t.y > y) drawThing(t);
        for (const p of puffs) {
            ctx.fillStyle = `rgba(255,255,255,${p.life / 30})`;
            ctx.beginPath();
            ctx.arc(p.x, sy(p.y), p.r, 0, Math.PI * 2);
            ctx.fill();
        }
        drawAvalanche();
        for (const f of floaters) {
            ctx.globalAlpha = 1 - f.t / 50;
            ctx.font = canvasFont(18, 900);
            ctx.textAlign = "center";
            ctx.lineWidth = 4;
            ctx.strokeStyle = "#ffffff";
            ctx.strokeText(f.text, f.x, f.y);
            ctx.fillStyle = f.color;
            ctx.fillText(f.text, f.x, f.y);
            ctx.globalAlpha = 1;
        }
        // HUD
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
        ctx.beginPath();
        ctx.roundRect(10, H - 74, W - 20, 62, 12);
        ctx.fill();
        ctx.fillStyle = "#f8fafc";
        ctx.font = canvasFont(18, 800);
        ctx.fillText(`${metres()} m`, 22, H - 56);
        ctx.fillText(`Score ${score()}`, 22, H - 30);
        ctx.textAlign = "right";
        ctx.font = canvasFont(14, 700);
        ctx.fillText(`Speed ${Math.round(speed * 9)} km/h`, W - 22, H - 56);
        ctx.fillStyle = combo > 1 ? "#facc15" : "#cbd5e1";
        ctx.fillText(`Gate combo ×${combo}`, W - 22, H - 30);
        // Avalanche distance meter
        const danger = Math.max(0, Math.min(1, 1 - gap / 520));
        ctx.textAlign = "left";
        ctx.fillStyle = "rgba(15,23,42,0.25)";
        ctx.beginPath(); ctx.roundRect(W / 2 - 60, H - 64, 120, 10, 5); ctx.fill();
        ctx.fillStyle = danger > 0.7 ? "#ef4444" : danger > 0.45 ? "#f59e0b" : "#22c55e";
        ctx.beginPath(); ctx.roundRect(W / 2 - 60, H - 64, 120 * (1 - danger), 10, 5); ctx.fill();
        ctx.font = canvasFont(11, 700);
        ctx.fillStyle = "#e2e8f0";
        ctx.textAlign = "center";
        ctx.fillText("lead on the avalanche", W / 2, H - 42);
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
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

    // --- input ---------------------------------------------------------------------

    const toX = (e: PointerEvent): number => {
        const r = canvas.getBoundingClientRect();
        return ((e.clientX - r.left) / r.width) * W;
    };
    let downAt = 0, downX = 0;
    canvas.addEventListener("pointerdown", (e) => {
        canvas.setPointerCapture(e.pointerId);
        downAt = performance.now();
        downX = e.clientX;
        if (z > 0) { trick(); return; }
        target = toX(e);
    });
    canvas.addEventListener("pointermove", (e) => { if (target !== null) target = toX(e); });
    const release = (e: PointerEvent): void => {
        if (z > 0 && performance.now() - downAt < 250 && Math.abs(e.clientX - downX) < 10) trick();
        target = null;
    };
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", () => { target = null; });

    const onKey = (e: KeyboardEvent, down: boolean): void => {
        if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = down;
        else if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = down;
        else if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") { if (down) trick(); }
        else return;
        if (running) e.preventDefault();
    };
    const keyDown = (e: KeyboardEvent): void => onKey(e, true);
    const keyUp = (e: KeyboardEvent): void => onKey(e, false);
    document.addEventListener("keydown", keyDown);
    document.addEventListener("keyup", keyUp);
    actionBtn.addEventListener("click", start);

    reset();
    showBest();
    raf = requestAnimationFrame(loop);
    Object.defineProperty(canvas, "probe", {
        value: () => ({ running, over, x, y, heading, speed, z, gap, score: score(), tricks, flags, stun,
            ahead: things.filter((t) => !t.done && t.y > y - 10 && t.y < y + 320).map((t) => ({ kind: t.kind, x: t.x, y: t.y, r: t.r, gap: t.gap ?? 0 })) }),
    });
    Object.defineProperty(canvas, "aim", { value: (v: number | null) => { target = v; } });
    Object.defineProperty(canvas, "spin", { value: trick });

    // Survive a reload: same distance and points, a safe head start on the avalanche, paused.
    interface Saved { y: number; speed: number; avSpeed: number; tricks: number; flags: number; combo: number }
    const saved = loadGame<Saved>("snowboard-down");
    if (saved && saved.y >= 0) {
        start();
        ({ y, avSpeed, tricks, flags, combo } = saved);
        speed = Math.max(2, saved.speed);
        things = [];
        nextSpawn = y + 380;
        while (nextSpawn < y + H * 2) spawnRow();
        pause.pause();
    }
    const keeper = autoSave<Saved>("snowboard-down", () => (running && !over ? { y, speed, avSpeed, tricks, flags, combo } : null));

    return () => {
        keeper.stop();
        running = false;
        cancelAnimationFrame(raf);
        pause.destroy();
        document.removeEventListener("keydown", keyDown);
        document.removeEventListener("keyup", keyUp);
        destroyCanvas();
    };
}
