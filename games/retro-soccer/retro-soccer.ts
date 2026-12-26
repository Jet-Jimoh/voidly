import { $ } from "../../src/dom";
import { canvasFont, setupResponsiveCanvas } from "../../shared/canvas-theme";
import { playFail, playPop, playSuccess, playThud } from "../../shared/sound";
import { createPause } from "../../shared/pause";
import { texture } from "../../shared/realism";
import { createTouchPad } from "../../shared/touch-pad";
import { loadKeep, storeKeep } from "../../shared/keep-save";
import { Match, GOAL_D, GOAL_H, HALF_FRAMES, PH, PW, type Controls, type Man, type Side } from "./match";
import {
    DIVISIONS, KITS, ROLES, ROUNDS, STADIUM_COST, finishRound, makePro, mySide, newCareer, opponent, pointsOf, rating, refreshMarket,
    sideOf, squadRating, standings, trainCost, type Career, type Payday,
} from "./career";
import { markComplete } from "../../src/completion";
import { lessMotion } from "../../shared/motion";

// Retro football (the kicking kind): 7-a-side matches seen from above, a
// club career with training and transfers, quick matches and two players on
// one keyboard. The match rules are in match.ts, the club in career.ts.

const W = 800;
const H = 450;
// The match runs at 44 steps a second rather than 60: everything moves at
// about three quarters of its old pace.
const STEP_MS = 1000 / 44;
const SAVE_ID = "retro-soccer";

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const STAT_NAMES = [["pace", "Pace"], ["shot", "Shooting"], ["pass", "Passing"], ["tackle", "Defending"]] as const;

const TEMPLATE = `
<div class="page-shell">
    <h1>Retro Soccer</h1>
    <p id="hint">Arrows / WASD move · Space pass (hold to loft) or switch · X / K shoot (hold), slide, or head it · Shift sprint</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${W}" height="${H}"></canvas>
        <div class="game-popup" id="popup"><div class="game-popup-card" id="card"></div></div>
    </div>
</div>
`;

type Mode = "career" | "quick" | "two";

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const wrap = $<HTMLDivElement>(shadow, ".canvas-wrap");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas($<HTMLCanvasElement>(shadow, "#gameCanvas"), W, H, () => render());
    const pause = createPause(shadow, wrap, { isActive: () => running });
    const popup = $<HTMLDivElement>(shadow, "#popup");
    const card = $<HTMLDivElement>(shadow, "#card");

    let career = loadKeep<Career>(SAVE_ID);
    // How your team lines up: -1 sits deep, 0 balanced, 1 pushes everyone up.
    let tactic = loadKeep<number>("retro-soccer-tactic") ?? 0;
    const TACTICS = ["Defensive", "Balanced", "Attacking"];
    const tacticRow = (): string => `<p class="label">Tactics</p><div class="row">${TACTICS.map((n, i) => `<button data-do="tactic" data-v="${i - 1}" class="tab${i - 1 === tactic ? " active" : ""}">${n}</button>`).join("")}</div>`;
    const pickTactic = (el: HTMLElement): void => {
        tactic = Number(el.dataset.v);
        storeKeep("retro-soccer-tactic", tactic);
        card.querySelectorAll<HTMLElement>('[data-do="tactic"]').forEach((b) => b.classList.toggle("active", b === el));
    };
    let mode: Mode = "quick";
    let level = 1; // quick match difficulty
    let match: Match | null = null;
    let running = false;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    let banner = { text: "", sub: "", time: 0 };
    let shake = 0;
    const cam = { x: PW / 2, y: PH / 2 };
    const bits: { x: number; y: number; vx: number; vy: number; life: number; color: string }[] = [];
    const keys = new Set<string>();
    const pad: Controls = { x: 0, y: 0, sprint: false, pass: false, shoot: false };

    const save = (): void => { if (career) storeKeep(SAVE_ID, career); };

    // --- Menus --------------------------------------------------------------

    function screen(html: string, acts: Record<string, (el: HTMLElement) => void>): void {
        card.innerHTML = html;
        popup.classList.remove("hidden");
        popup.scrollTop = 0;
        card.querySelectorAll<HTMLElement>("[data-do]").forEach((el) => el.addEventListener("click", () => acts[el.dataset.do!]?.(el)));
    }

    function home(): void {
        screen(`
            <p class="big">Kick off!</p>
            <div class="row">
                <button class="btn-danger" data-do="career">${career ? `Continue ${esc(career.club)}` : "Start a Club"}</button>
            </div>
            <p class="label">Quick match</p>
            <div class="row"><button data-do="q" data-l="0">Easy</button><button data-do="q" data-l="1">Medium</button><button data-do="q" data-l="2">Hard</button></div>
            <div class="row"><button class="btn-secondary" data-do="two">2 Players</button></div>
            ${tacticRow()}
            <p class="small keys">2 players: P1 = WASD, F pass, G shoot, Left Shift sprint · P2 = arrows, . pass, / shoot, Right Shift sprint</p>`, {
            career: () => (career ? club("match") : create()),
            q: (el) => { level = Number(el.dataset.l); quick("quick"); },
            two: () => quick("two"),
            tactic: pickTactic,
        });
    }

    function create(): void {
        let kit = KITS[0];
        screen(`
            <p class="big">Your club</p>
            <div class="row"><input id="clubName" maxlength="18" placeholder="Club name" value="Voidly FC" aria-label="Club name"></div>
            <p class="label">Kit</p>
            <div class="row">${KITS.map((k, i) => `<button class="kit${i ? "" : " active"}" data-do="kit" data-i="${i}" style="--a:${k[0]};--b:${k[1]}" aria-label="Kit ${i + 1}"></button>`).join("")}</div>
            <p class="small">You start in the Third Division with a squad of nobodies. Finish in the top two to go up.</p>
            <div class="row"><button class="btn-danger" data-do="go">Let's go</button><button data-do="back">Back</button></div>`, {
            kit: (el) => {
                kit = KITS[Number(el.dataset.i)];
                card.querySelectorAll(".kit").forEach((k) => k.classList.toggle("active", k === el));
            },
            go: () => {
                const name = $<HTMLInputElement>(shadow, "#clubName").value.trim() || "Voidly FC";
                career = newCareer(name, kit);
                save();
                club("match");
            },
            back: home,
        });
    }

    const stars = (r: number): string => `<span class="rate">${r.toFixed(1)}</span>`;

    function club(tab: "match" | "squad" | "market" | "table"): void {
        const c = career!;
        const tabs = (["match", "squad", "market", "table"] as const).map((t) => `<button data-do="tab" data-t="${t}" class="tab${t === tab ? " active" : ""}">${{ match: "Match", squad: "Squad", market: "Transfers", table: "Table" }[t]}</button>`).join("");
        let body = "";
        if (tab === "match") {
            const foe = opponent(c), table = standings(c), place = table.indexOf(c.table[0]) + 1;
            body = `
                <div class="versus">
                    <div><span class="shirt" style="--a:${c.color};--b:${c.color2}"></span><b>${esc(c.club)}</b>${stars(squadRating(c))}</div>
                    <i>vs</i>
                    <div><span class="shirt" style="--a:${foe.color};--b:${foe.color2}"></span><b>${esc(foe.name)}</b>${stars(foe.power)}</div>
                </div>
                <p class="small">Round ${c.round + 1} of ${ROUNDS} · you're ${place}${["st", "nd", "rd"][place - 1] ?? "th"}${c.trophies ? ` · ${c.trophies} title${c.trophies > 1 ? "s" : ""}` : ""}</p>
                <div class="row"><button class="btn-danger" data-do="play">Play match</button>
                ${c.stadium < STADIUM_COST.length ? `<button data-do="stadium"${c.coins < STADIUM_COST[c.stadium] ? " disabled" : ""}>Bigger stadium · ${STADIUM_COST[c.stadium]}</button>` : ""}</div>
                <p class="small">A bigger stadium earns more every match (now level ${c.stadium}).</p>
                ${tacticRow()}`;
        } else if (tab === "squad") {
            body = `<div class="list">${c.squad.map((p, i) => `
                <div class="pro"><span class="pos ${ROLES[i]}">${ROLES[i]}</span><b>${esc(p.name)}</b>${stars(rating(p.stats))}
                <div class="stats">${STAT_NAMES.map(([k, n]) => {
                    const v = p.stats[k], cost = trainCost(v);
                    return `<button data-do="train" data-i="${i}" data-k="${k}"${v >= 10 || c.coins < cost ? " disabled" : ""} title="Train ${n}"><small>${n}</small>${v}${v >= 10 ? " max" : `<em>+1 · ${cost}</em>`}</button>`;
                }).join("")}</div></div>`).join("")}</div>`;
        } else if (tab === "market") {
            body = `<p class="small">A signing replaces your weakest player in that position. New names after every match.</p><div class="list">${c.market.map((p, i) => {
                const out = weakest(c, p.role);
                return `<div class="pro"><span class="pos ${ROLES[p.role]}">${ROLES[p.role]}</span><b>${esc(p.name)}</b>${stars(rating(p.stats))}
                <span class="small">${STAT_NAMES.map(([k, n]) => `${n} ${p.stats[k]}`).join(" · ")}</span>
                <button data-do="buy" data-i="${i}"${c.coins < p.price ? " disabled" : ""}>Sign · ${p.price}</button>
                <span class="small">replaces ${esc(c.squad[out].name)} (${rating(c.squad[out].stats).toFixed(1)})</span></div>`;
            }).join("") || "<p>Nobody left this week.</p>"}</div>`;
        } else {
            body = `<table><tr><th></th><th>Team</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr>${standings(c).map((r, i) => `
                <tr class="${r === c.table[0] ? "me" : ""}${i < 2 && c.division > 1 ? " up" : ""}${i > 5 && c.division < 3 ? " down" : ""}"><td>${i + 1}</td><td>${esc(r.name)}</td><td>${r.p}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${r.gf - r.ga}</td><td><b>${pointsOf(r)}</b></td></tr>`).join("")}</table>`;
        }
        const keep = popup.scrollTop;
        screen(`
            <div class="club-head"><b>${esc(c.club)}</b><span>${DIVISIONS[c.division]} · Season ${c.season}</span><span class="cash">${c.coins} coins</span></div>
            <div class="row tabs">${tabs}<button class="tab" data-do="home">Menu</button></div>${body}`, {
            tab: (el) => club(el.dataset.t as "match"),
            home,
            play: () => {
                const s = 0.22 + (3 - c.division) * 0.26 + (opponent(c).power % 1) * 0.1;
                begin("career", [mySide(c), clash(sideOf(opponent(c)), c.color)], [0.5, s]);
            },
            stadium: () => { c.coins -= STADIUM_COST[c.stadium]; c.stadium++; done("match"); },
            tactic: pickTactic,
            train: (el) => {
                const p = c.squad[Number(el.dataset.i)], k = el.dataset.k as "pace";
                c.coins -= trainCost(p.stats[k]);
                p.stats[k]++;
                done("squad");
            },
            buy: (el) => {
                const i = Number(el.dataset.i), p = c.market[i];
                c.coins -= p.price;
                c.squad[weakest(c, p.role)] = { name: p.name, stats: p.stats };
                c.market.splice(i, 1);
                done("market");
            },
        });
        if (tab === "squad") popup.scrollTop = keep;

        function done(t: "match" | "squad" | "market"): void {
            playSuccess();
            save();
            club(t);
        }
    }

    function weakest(c: Career, role: number): number {
        let at = role;
        ROLES.forEach((r, i) => { if (r === ROLES[role] && rating(c.squad[i].stats) < rating(c.squad[at].stats)) at = i; });
        return at;
    }

    /** Change the visitors' shirt if both teams would look the same. */
    function clash(side: Side, color: string): Side {
        if (side.color !== color) return side;
        const alt = KITS.find((k) => k[0] !== color)!;
        return { ...side, color: alt[0], color2: alt[1] };
    }

    function quick(m: Mode): void {
        const mk = (name: string, kit: number, lv: number): Side => ({ name, color: KITS[kit][0], color2: KITS[kit][1], players: ROLES.map((_, i) => makePro(i, lv)) });
        if (m === "two") begin(m, [mk("Reds", 0, 6), mk("Blues", 1, 6)], [0.5, 0.5]);
        else begin(m, [mk("You", 0, 5.5), mk("Computer", 1, [3.6, 5.2, 7][level])], [0.5, [0.15, 0.5, 0.9][level]]);
    }

    // --- Running a match ------------------------------------------------------

    function begin(m: Mode, sides: [Side, Side], smart: [number, number]): void {
        mode = m;
        match = new Match(sides, [true, m === "two"], smart, [tactic, 0]);
        bits.length = 0;
        keys.clear();
        cam.x = PW / 2;
        cam.y = PH / 2;
        banner = { text: "KICK OFF", sub: `${sides[0].name} v ${sides[1].name}`, time: 90 };
        popup.classList.add("hidden");
        running = true;
        lastTime = accumulator = 0;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(frame);
    }

    function stop(): void {
        running = false;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
    }

    function finish(): void {
        stop();
        const m = match!, [a, b] = m.score;
        const line = `<p class="final">${esc(m.sides[0].name)} <b>${a} – ${b}</b> ${esc(m.sides[1].name)}</p><p class="small">Shots ${m.shots[0]} – ${m.shots[1]} · Fouls ${m.fouls[0]} – ${m.fouls[1]}</p>`;
        if (a > b) playSuccess(); else if (a < b && mode !== "two") playFail();
        if (mode !== "career") {
            const title = a === b ? "It's a draw" : mode === "two" ? `${a > b ? "Reds" : "Blues"} win!` : a > b ? "You win!" : "You lose";
            screen(`<p class="big">${title}</p>${line}<div class="row"><button class="btn-danger" data-do="again">Play again</button><button data-do="home">Menu</button></div>`, {
                again: () => quick(mode), home,
            });
            return;
        }
        const pay: Payday = finishRound(career!, a, b);
        if (pay.season?.champion) markComplete();
        save();
        const s = pay.season;
        const news = s ? `<p class="big">${s.champion ? "CHAMPIONS!" : `Season over: ${s.place}${["st", "nd", "rd"][s.place - 1] ?? "th"}`}</p>
            <p>${s.move === "up" ? `Promoted to the ${DIVISIONS[career!.division]}!` : s.move === "down" ? `Relegated to the ${DIVISIONS[career!.division]}.` : "Same division next season."} Prize money ${s.prize}.</p>` : "";
        screen(`<p class="big">${a > b ? "Victory!" : a === b ? "A point each" : "Defeat"}</p>${line}<p class="cash">+${pay.coins} coins</p>${news}
            <div class="row"><button class="btn-danger" data-do="next">Continue</button></div>`, { next: () => club(s ? "match" : "table") });
    }

    function controls(): [Controls | null, Controls | null] {
        const k = (...c: string[]): boolean => c.some((x) => keys.has(x));
        const dir = (l: string[], r: string[], u: string[], d: string[]): { x: number; y: number } => ({ x: (k(...r) ? 1 : 0) - (k(...l) ? 1 : 0), y: (k(...d) ? 1 : 0) - (k(...u) ? 1 : 0) });
        if (mode === "two") {
            return [
                { ...dir(["KeyA"], ["KeyD"], ["KeyW"], ["KeyS"]), sprint: k("ShiftLeft"), pass: k("KeyF"), shoot: k("KeyG") },
                { ...dir(["ArrowLeft"], ["ArrowRight"], ["ArrowUp"], ["ArrowDown"]), sprint: k("ShiftRight"), pass: k("Period"), shoot: k("Slash") },
            ];
        }
        const d = dir(["ArrowLeft", "KeyA"], ["ArrowRight", "KeyD"], ["ArrowUp", "KeyW"], ["ArrowDown", "KeyS"]);
        const stick = Math.hypot(pad.x, pad.y) > 0.1;
        return [{
            x: stick ? pad.x : d.x, y: stick ? pad.y : d.y,
            sprint: k("ShiftLeft", "ShiftRight") || Math.hypot(pad.x, pad.y) > 0.93,
            pass: k("Space", "KeyJ", "KeyZ") || pad.pass, shoot: k("KeyX", "KeyK") || pad.shoot,
        }, null];
    }

    function step(): void {
        const m = match!;
        m.step(controls());
        for (const e of m.events) {
            if (e.t === "goal") {
                banner = { text: "GOAL!", sub: e.own ? `${e.by} (own goal)` : e.by, time: 125 };
                shake = 10;
                if (mode !== "two" && e.team === 1) playFail(); else playSuccess();
                const gx = e.team === 0 ? PW : 0;
                for (let i = 0; i < 70; i++) bits.push({ x: gx, y: PH / 2 + (Math.random() - 0.5) * 200, vx: (Math.random() - 0.5) * 7, vy: (Math.random() - 0.5) * 7, life: 60 + Math.random() * 60, color: i % 2 ? m.sides[e.team].color : m.sides[e.team].color2 });
            } else if (e.t === "save") { playThud(); banner = { text: "SAVED!", sub: "", time: 40 }; }
            else if (e.t === "post") { playThud(); shake = 6; banner = { text: "OFF THE POST!", sub: "", time: 50 }; }
            else if (e.t === "tackle") playThud();
            else if (e.t === "header") playPop();
            else if (e.t === "foul") {
                playThud();
                const who = m.sides[e.team].name;
                banner = e.penalty ? { text: "PENALTY!", sub: `Foul by ${e.by}${e.card ? ` · ${e.card} card` : ""}`, time: 110 }
                    : e.card ? { text: e.card === "red" ? "RED CARD!" : "YELLOW CARD", sub: `${e.by} (${who})${e.card === "red" ? " is sent off" : ""}`, time: 100 }
                    : { text: "FOUL!", sub: `Free kick against ${who}`, time: 70 };
            }
            else if (e.t === "kick") playPop();
        }
        m.events.length = 0;
        if (m.phase === "halftime" && m.wait === 129) banner = { text: "HALF TIME", sub: `${m.score[0]} – ${m.score[1]}`, time: 125 };
        banner.time--;
        shake *= 0.85;
        for (const b of bits) { b.x += b.vx; b.y += b.vy; b.vx *= 0.96; b.vy *= 0.96; b.life--; }
        while (bits.length && bits[0].life <= 0) bits.shift();
        const b = m.ball;
        cam.x += (Math.max(W / 2 - 70, Math.min(PW - W / 2 + 70, b.x + b.vx * 14)) - cam.x) * 0.08;
        cam.y += (Math.max(H / 2 - 76, Math.min(PH - H / 2 + 60, b.y)) - cam.y) * 0.08;
        if (m.phase === "over") finish();
    }

    function frame(time: number): void {
        if (!running) return;
        rafId = requestAnimationFrame(frame);
        if (pause.paused) { lastTime = 0; return; }
        if (!lastTime) lastTime = time;
        accumulator += Math.min(time - lastTime, 80);
        lastTime = time;
        while (accumulator >= STEP_MS && running) { step(); accumulator -= STEP_MS; }
        render();
    }

    // --- Drawing: chunky pixels -------------------------------------------------

    const px = (x: number, y: number, w: number, h: number, c: string): void => {
        ctx.fillStyle = c;
        ctx.fillRect(Math.round(x), Math.round(y), w, h);
    };

    function drawPitch(): void {
        // Grass round the pitch, then the turf: real grass texture, mown in stripes and a faint check.
        ctx.fillStyle = "#1f6a33";
        ctx.fillRect(-400, -400, PW + 800, PH + 800);
        ctx.fillStyle = texture(ctx, "grass", { scale: 0.7, tint: "#7fc77f" });
        ctx.fillRect(-60, -40, PW + 120, PH + 80);
        for (let i = 0; i < 14; i++) px(-60 + ((PW + 120) / 14) * i, -40, (PW + 120) / 14 + 1, PH + 80, i % 2 ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.05)");
        for (let j = 0; j < 8; j++) if (j % 2) px(-60, -40 + ((PH + 80) / 8) * j, PW + 120, (PH + 80) / 8, "rgba(0,0,0,0.035)");
        // Worn turf where play is hardest: the goalmouths and the centre spot.
        for (const [wx, wy, wr] of [[50, PH / 2, 70], [PW - 50, PH / 2, 70], [PW / 2, PH / 2, 40]] as const) {
            const g = ctx.createRadialGradient(wx, wy, 0, wx, wy, wr);
            g.addColorStop(0, "rgba(150, 120, 60, 0.35)");
            g.addColorStop(1, "rgba(150, 120, 60, 0)");
            ctx.fillStyle = g;
            ctx.fillRect(wx - wr, wy - wr, wr * 2, wr * 2);
        }
        // Stands: concrete steps with the crowd on them, advertising boards in front.
        for (const [y0, dir] of [[-26, -1], [PH + 18, 1]] as const) {
            const top = dir < 0 ? -200 : PH + 14;
            px(-200, top, PW + 400, 186, "#4a4658");
            for (let r = 0; r < 8; r++) {
                const sy = y0 + dir * r * 13 + (dir < 0 ? 4 : -6);
                px(-200, sy, PW + 400, 2, "#6b6680");
                px(-200, sy + 2, PW + 400, 2, "#332f42");
            }
            for (let r = 0; r < 7; r++) for (let i = 0; i < 105; i++) {
                const seed = (i * 73 + r * 151) % 17;
                if (seed < 3) continue;
                const jump = match && match.phase === "goal" && (i + r + Math.floor(match.wait / 6)) % 2 ? -3 : 0;
                const col = match ? [match.sides[0].color, match.sides[1].color, "#cbd5e1", "#64748b"][seed % 4] : "#64748b";
                const x = -70 + i * 12, y = y0 + dir * r * 13 + jump;
                px(x, y, 7, 7, col);
                px(x + 1, y - 4, 5, 5, ["#f1c7a0", "#a8693f", "#e0a878"][seed % 3]);
            }
            // Boards: alternating sponsor panels in bold pixel stripes
            const by = dir < 0 ? -15 : PH + 5;
            px(-200, by - 1, PW + 400, 12, "#0f172a");
            for (let k = 0; k < 24; k++) {
                const bx = -200 + k * 64;
                const pal = [["#e11d48", "#fde047"], ["#1d4ed8", "#f8fafc"], ["#15803d", "#fef08a"], ["#f97316", "#1e293b"]][k % 4];
                px(bx + 1, by, 62, 10, pal[0]);
                for (let q = 0; q < 6; q++) px(bx + 8 + q * 8, by + 3, 5, 4, pal[1]);
                px(bx + 1, by, 62, 2, "rgba(255,255,255,0.25)");
            }
        }
        // The main stand's shadow falls across the near touchline.
        const sh = ctx.createLinearGradient(0, -4, 0, 46);
        sh.addColorStop(0, "rgba(0, 20, 10, 0.28)");
        sh.addColorStop(1, "rgba(0, 20, 10, 0)");
        ctx.fillStyle = sh;
        ctx.fillRect(-60, -4, PW + 120, 50);
        // Markings: slightly chalky white.
        ctx.strokeStyle = "rgba(255,255,255,0.85)";
        ctx.lineWidth = 3;
        ctx.strokeRect(0, 0, PW, PH);
        ctx.beginPath();
        ctx.moveTo(PW / 2, 0);
        ctx.lineTo(PW / 2, PH);
        ctx.moveTo(PW / 2 + 70, PH / 2);
        ctx.arc(PW / 2, PH / 2, 70, 0, Math.PI * 2);
        for (const [cx, cy, a0] of [[0, 0, 0], [PW, 0, Math.PI / 2], [PW, PH, Math.PI], [0, PH, -Math.PI / 2]] as const) {
            ctx.moveTo(cx + 10 * Math.cos(a0), cy + 10 * Math.sin(a0));
            ctx.arc(cx, cy, 10, a0, a0 + Math.PI / 2);
        }
        ctx.stroke();
        px(PW / 2 - 3, PH / 2 - 3, 6, 6, "#ffffff");
        for (const s of [0, 1]) {
            const x = (w: number): number => (s ? PW - w : 0);
            ctx.strokeRect(x(160), PH / 2 - 165, 160, 330);
            ctx.strokeRect(x(60), PH / 2 - 90, 60, 180);
            // The "D" on the edge of the box
            const spot = s ? PW - 114 : 114;
            ctx.beginPath();
            const ang = Math.acos(46 / 70);
            if (s) ctx.arc(spot, PH / 2, 70, Math.PI - ang, Math.PI + ang);
            else ctx.arc(spot, PH / 2, 70, -ang, ang);
            ctx.stroke();
            px(spot - 2, PH / 2 - 2, 4, 4, "#ffffff");
            // Goal: net shadow on the grass, the net, then shaded posts and crossbar.
            const gx = s ? PW : -GOAL_D;
            px(gx + (s ? 4 : -4), PH / 2 - GOAL_H / 2 + 6, GOAL_D, GOAL_H, "rgba(0,0,0,0.22)");
            px(gx, PH / 2 - GOAL_H / 2, GOAL_D, GOAL_H, "rgba(226,232,240,0.18)");
            ctx.strokeStyle = "rgba(255,255,255,0.45)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let i = 0; i <= GOAL_D; i += 6) { ctx.moveTo(gx + i, PH / 2 - GOAL_H / 2); ctx.lineTo(gx + i, PH / 2 + GOAL_H / 2); }
            for (let i = 0; i <= GOAL_H; i += 7) { ctx.moveTo(gx, PH / 2 - GOAL_H / 2 + i); ctx.lineTo(gx + GOAL_D, PH / 2 - GOAL_H / 2 + i); }
            ctx.stroke();
            ctx.strokeStyle = "rgba(255,255,255,0.85)";
            ctx.lineWidth = 3;
            const fx = s ? PW - 2 : -3;
            px(fx, PH / 2 - GOAL_H / 2 - 4, 5, GOAL_H + 8, "#cbd5e1");
            px(fx, PH / 2 - GOAL_H / 2 - 4, 3, GOAL_H + 8, "#ffffff");
            for (const y of [PH / 2 - GOAL_H / 2 - 4, PH / 2 + GOAL_H / 2]) {
                px(gx - (s ? 2 : 0), y, GOAL_D + 2, 5, "#cbd5e1");
                px(gx - (s ? 2 : 0), y, GOAL_D + 2, 3, "#f8fafc");
            }
        }
    }

    const INK = "#0f172a";
    const SKINS = ["#f1c7a0", "#a8693f", "#e0a878", "#7a4a2b", "#c68a5a"];
    const HAIRS = ["#3b2314", "#111827", "#b45309", "#111827", "#d6a85a", "#7c2d12"];
    const NUMBERS = [1, 4, 5, 6, 8, 7, 9];
    // 3×5 pixel digits for shirt numbers.
    const DIGITS = ["111101101101111", "010110010010111", "111001111100111", "111001111001111", "101101111001001", "111100111001111", "111100111101111", "111001001001001", "111101111101111", "111101111001111"];

    function drawMan(m: Man, i: number): void {
        if (m.off) return;
        const mt = match!, side = mt.sides[m.team], keeper = m.role === 0;
        const shirt = keeper ? (m.team ? "#e879f9" : "#a3e635") : side.color;
        const trim = keeper ? "#1e293b" : side.color2;
        const shorts = keeper ? "#1e293b" : side.color2;
        const skin = SKINS[(i * 7) % SKINS.length], hair = HAIRS[(i * 5) % HAIRS.length], style = (i * 3) % 4;
        const x = Math.round(m.x), y = Math.round(m.y);
        // Parts get a dark outline first, then their fill, so the sprite reads as one chunky figure.
        const parts: [number, number, number, number, string][] = [];
        const P = (a: number, b: number, w: number, h: number, c: string): void => { parts.push([x + a, y + b, w, h, c]); };
        const flush = (): void => {
            for (const [a, b, w, h] of parts) px(a - 1, b - 1, w + 2, h + 2, INK);
            for (const [a, b, w, h, c] of parts) px(a, b, w, h, c);
        };
        ctx.fillStyle = "rgba(0, 30, 10, 0.32)";
        ctx.beginPath();
        ctx.ellipse(x + 2, y + 8, 10, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();
        if (m.stun > 0 || m.slide > 0) {
            // Down on the grass (or sliding in, boot first).
            const d = (m.slide > 0 ? m.fx : -m.fx) < 0 ? -1 : 1;
            P(d > 0 ? -18 : 10, -7, 8, 8, skin);
            P(d > 0 ? -18 : 10, -8, 8, 3, hair);
            P(d > 0 ? -10 : -1, -6, 11, 8, shirt);
            P(d > 0 ? 1 : -6, -6, 5, 8, shorts);
            P(d > 0 ? 6 : -14, -4, 8, 3, shirt);
            P(d > 0 ? 14 : -17, -5, 3, 4, INK);
            P(d > 0 ? 5 : -9, 0, 4, 4, shirt);
            flush();
            return;
        }
        const moving = Math.hypot(m.vx, m.vy) > 0.4, ph = m.run * 0.16;
        const swing = moving ? Math.sin(ph) : 0, lift = moving ? Math.round(Math.abs(Math.cos(ph)) * 2) : 0;
        const celebrate = mt.phase === "goal" && mt.scorer === m.team;
        const hop = celebrate ? -Math.round(Math.abs(Math.sin(mt.wait * 0.18 + i)) * 6) : 0;
        const view = Math.abs(m.fx) > Math.abs(m.fy) * 0.8 ? "side" : m.fy < 0 ? "back" : "front";
        const dir = m.fx < 0 ? -1 : 1;
        const Y = (v: number): number => v + hop;
        // Legs: socks in the shirt colour, black boots.
        if (view === "side") {
            const st = Math.round(swing * 4);
            for (const k of [-1, 1]) {
                const lx = -2 + k * st * dir;
                P(lx - 1, Y(-1), 4, 5, shirt);
                P(dir > 0 ? lx - 1 : lx - 2, Y(4), 5, 3, INK);
            }
        } else {
            P(-5, Y(-1 - (swing > 0 ? lift : 0)), 4, 5, shirt);
            P(1, Y(-1 - (swing < 0 ? lift : 0)), 4, 5, shirt);
            P(-5, Y(4 - (swing > 0 ? lift : 0)), 4, 3, INK);
            P(1, Y(4 - (swing < 0 ? lift : 0)), 4, 3, INK);
        }
        P(-6, Y(-6), 12, 5, shorts);
        // Arms (up in the air when celebrating), gloves for keepers.
        const hand = keeper ? "#f8fafc" : skin;
        if (celebrate) {
            P(-10, Y(-27), 3, 10, skin);
            P(7, Y(-27), 3, 10, skin);
        } else if (view === "side") {
            const a = Math.round(swing * 3) * dir;
            P(-2 - a, Y(-15), 3, 8, shirt);
            P(-2 - a, Y(-8), 3, 3, hand);
        } else {
            const a = Math.round(swing * 2);
            P(-9, Y(-16 + a), 3, 7, shirt);
            P(6, Y(-16 - a), 3, 7, shirt);
            P(-9, Y(-9 + a), 3, 3, hand);
            P(6, Y(-9 - a), 3, 3, hand);
        }
        P(-6, Y(-17), 12, 11, shirt);
        if (view === "side") P(dir > 0 ? -6 : 5, Y(-17), 1, 11, trim);
        // Head and hair.
        P(-5, Y(-27), 10, 10, skin);
        if (view === "back") P(-5, Y(-27), 10, 8, hair);
        else if (style === 3) P(-6, Y(-29), 12, 5, hair);
        else if (style === 2) { P(-5, Y(-27), 10, 3, hair); P(dir > 0 ? -5 : 3, Y(-24), 2, 4, hair); }
        else P(-5, Y(-27), 10, style ? 4 : 3, hair);
        flush();
        // Details drawn on top without outlines.
        if (view === "front") {
            px(x - 3, Y(y - 22), 2, 2, INK);
            px(x + 1, Y(y - 22), 2, 2, INK);
            px(x - 2, Y(y - 17), 4, 2, trim);
        } else if (view === "side") {
            px(x + (dir > 0 ? 1 : -3), Y(y - 22), 2, 2, INK);
            px(x + (dir > 0 ? 5 : -6), Y(y - 21), 1, 2, skin);
        } else {
            // Shirt number on the back.
            const d = DIGITS[NUMBERS[m.role]];
            for (let k = 0; k < 15; k++) if (d[k] === "1") px(x - 1 + (k % 3), Y(y - 15 + Math.floor(k / 3)), 1, 1, trim);
        }
        if (m.cards && !keeper) px(x + 5, Y(y - 30), 3, 4, "#facc15");
    }

    function render(): void {
        const m = match;
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.translate(Math.round(W / 2 - cam.x + (Math.random() - 0.5) * (lessMotion() ? 0 : shake)), Math.round(H / 2 - cam.y + (Math.random() - 0.5) * (lessMotion() ? 0 : shake)));
        drawPitch();
        if (!m) { ctx.restore(); return; }
        const b = m.ball;
        const order = m.men.map((man, i) => ({ man, i })).sort((p, q) => p.man.y - q.man.y);
        for (const t of [0, 1] as const) {
            const a = m.active[t];
            if (!a) continue;
            ctx.strokeStyle = t ? "#bfdbfe" : "#fde047";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.ellipse(a.x, a.y + 7, 14, 6, 0, 0, Math.PI * 2);
            ctx.stroke();
        }
        let drawn = false;
        const ball = (): void => {
            drawn = true;
            ctx.fillStyle = `rgba(0, 30, 10, ${Math.max(0.12, 0.34 - b.z * 0.006)})`;
            ctx.beginPath();
            ctx.ellipse(b.x + 1 + b.z * 0.25, b.y + 4, 5 + b.z * 0.04, 2.5, 0, 0, Math.PI * 2);
            ctx.fill();
            const by = b.y - b.z;
            px(b.x - 5, by - 4, 10, 8, "#0f172a");
            px(b.x - 4, by - 5, 8, 10, "#0f172a");
            px(b.x - 4, by - 4, 8, 8, "#ffffff");
            px(b.x + 1, by + 1, 3, 3, "#cbd5e1");
            px(b.x - 3, by - 3, 2, 2, "#ffffff");
            if (Math.floor((b.x + b.y) / 9) % 2) px(b.x - 1, by - 2, 3, 3, "#334155"); else px(b.x - 3, by, 3, 3, "#334155");
        };
        for (const { man, i } of order) {
            if (!drawn && b.y < man.y) ball();
            drawMan(man, i);
        }
        if (!drawn) ball();
        for (const t of [0, 1] as const) {
            const a = m.active[t];
            if (!a) continue;
            const bob = Math.sin(m.clock * 0.15) * 2;
            px(a.x - 5, a.y - 42 + bob, 10, 3, t ? "#60a5fa" : "#fde047");
            px(a.x - 3, a.y - 39 + bob, 6, 3, t ? "#60a5fa" : "#fde047");
            px(a.x - 1, a.y - 36 + bob, 2, 3, t ? "#60a5fa" : "#fde047");
            if (m.passHold[t] > 6) {
                px(a.x - 17, a.y + 14, 34, 7, "#0f172a");
                px(a.x - 15, a.y + 16, 30 * Math.min(1, m.passHold[t] / 40), 3, m.passHold[t] < 12 ? "#94a3b8" : "#38bdf8");
            } else if (m.charge[t] > 0) {
                px(a.x - 17, a.y + 14, 34, 7, "#0f172a");
                px(a.x - 15, a.y + 16, 30 * m.charge[t], 3, m.charge[t] > 0.8 ? "#ef4444" : "#4ade80");
            } else if (a.stamina < 0.95) {
                px(a.x - 12, a.y + 14, 24, 4, "#0f172a");
                px(a.x - 11, a.y + 15, 22 * a.stamina, 2, "#38bdf8");
            }
        }
        for (const p of bits) px(p.x, p.y, 5, 5, p.color);
        ctx.restore();
        if (running) drawHud(m);
    }

    function drawHud(m: Match): void {
        const label = (s: string, x: number, y: number, size: number, color = "#ffffff", align: CanvasTextAlign = "center"): void => {
            ctx.font = canvasFont(size);
            ctx.textAlign = align;
            ctx.lineWidth = Math.max(3, size / 7);
            ctx.lineJoin = "round";
            ctx.strokeStyle = "#0f172a";
            ctx.strokeText(s, x, y);
            ctx.fillStyle = color;
            ctx.fillText(s, x, y);
        };
        // Scoreboard, bigger on small screens
        ctx.save();
        const hud = Math.max(1, Math.min(1.5, 640 / (ctx.canvas.clientWidth || W)));
        ctx.scale(hud, hud);
        px(14, 12, 292, 32, "#0f172a");
        px(16, 14, 8, 28, m.sides[0].color);
        px(296, 14, 8, 28, m.sides[1].color);
        const short = (s: string): string => (s.length > 9 ? `${s.slice(0, 8)}.` : s);
        ctx.font = canvasFont(14);
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "left";
        ctx.fillText(short(m.sides[0].name), 30, 33, 78);
        ctx.textAlign = "right";
        ctx.fillText(short(m.sides[1].name), 290, 33, 78);
        ctx.textAlign = "center";
        ctx.font = canvasFont(19);
        ctx.fillText(`${m.score[0]} - ${m.score[1]}`, 160, 35);
        const minute = Math.min(45, Math.floor((m.clock / HALF_FRAMES) * 45)) + (m.half - 1) * 45;
        px(310, 12, 48, 32, "#0f172a");
        ctx.font = canvasFont(15);
        ctx.fillStyle = "#fde047";
        ctx.fillText(`${minute}'`, 334, 33);
        ctx.restore();
        // Radar
        const rw = 132, rh = 76, rx = W / 2 - rw / 2, ry = H - rh - 8;
        ctx.globalAlpha = 0.72;
        px(rx, ry, rw, rh, "#14532d");
        ctx.strokeStyle = "#e2e8f0";
        ctx.lineWidth = 1;
        ctx.strokeRect(rx, ry, rw, rh);
        px(W / 2, ry, 1, rh, "#e2e8f0");
        ctx.globalAlpha = 1;
        for (const p of m.men) if (!p.off) px(rx + (p.x / PW) * rw - 2, ry + (p.y / PH) * rh - 2, 4, 4, m.sides[p.team].color);
        px(rx + (m.ball.x / PW) * rw - 1, ry + (m.ball.y / PH) * rh - 1, 4, 4, "#ffffff");
        if (banner.time > 0) {
            ctx.globalAlpha = Math.min(1, banner.time / 15);
            label(banner.text, W / 2, 150, 46, "#fde047");
            if (banner.sub) label(banner.sub, W / 2, 184, 20);
            ctx.globalAlpha = 1;
        }
    }

    // --- Input --------------------------------------------------------------

    const onKeyDown = (e: KeyboardEvent): void => {
        if (!running || e.ctrlKey || e.metaKey) return;
        keys.add(e.code);
        if (/^(Arrow|Space|Slash|Period)/.test(e.code)) e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent): void => { keys.delete(e.code); };
    const onBlur = (): void => keys.clear();
    const touch = createTouchPad(shadow, wrap, {
        left: { stick: { onMove: (x, y) => { pad.x = x; pad.y = y; } } },
        right: {
            buttons: [
                { label: "SHOOT", aria: "Shoot or slide tackle", onDown: () => { pad.shoot = true; }, onUp: () => { pad.shoot = false; } },
                { label: "PASS", aria: "Pass or switch player", onDown: () => { pad.pass = true; }, onUp: () => { pad.pass = false; } },
            ],
        },
    });
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    if (career && !career.market) refreshMarket(career);
    render();
    home();

    if (new URLSearchParams(location.search).has("demo")) {
        Object.assign(window, { __rs: { get match() { return match; }, get career() { return career; }, step, render, keys, home, get running() { return running; } } });
    }

    return () => {
        stop();
        pause.destroy();
        touch.destroy();
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
