import { $ } from "../../src/dom";
import {
    bubblyCircle,
    bubblyRect,
    diagonalGradient,
    canvasFont,
    setupResponsiveCanvas,
    CANVAS_COLORS,
} from "../../shared/canvas-theme";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import type { Difficulty } from "../../shared/difficulty";
import { createUpgradeShop, loadProgress, levelOf, addCoins, showWalletIn, type UpgradeDef } from "../../shared/upgrades";
import { createTouchPad } from "../../shared/touch-pad";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { takeOnlineRoom } from "../../shared/online";
import { OnlineMatch } from "../../shared/online-match";

// Turn-based artillery: two tanks on destructible hills. Set angle and
// power (wind matters), fire, and blow craters in the ground — or in the
// other tank. First to knock the other down to 0 HP wins.

export const CANVAS_W = 800;
export const CANVAS_H = 450;
const TANK_W = 34;
const TANK_H = 14;
const BARREL_LEN = 22;
export const SHOT_GRAVITY = 0.25;
export const WIND_FORCE = 0.0045; // per unit of wind, per frame
const POWER_TO_SPEED = 0.16;
export const BLAST_R = 34;
const BLAST_DAMAGE = 46;
const DIRECT_HIT_BONUS = 14;
const MOVE_FUEL = 60; // px a tank may drive per turn
const MAX_HP = 100;
const GAME_ID = "tank-duel";

// Garage upgrades for your tank (1-player only; 2-player stays even).
const UPGRADES: UpgradeDef[] = [
    { id: "armor", name: "Armor", maxLevel: 10, baseCost: 20, growth: 1.45, describe: (l) => `${MAX_HP + l * 20} health` },
    { id: "shells", name: "Heavy Shells", maxLevel: 7, baseCost: 30, growth: 1.5, describe: (l) => `Blast size & damage +${l * 12}%` },
    { id: "fuel", name: "Fuel Tank", maxLevel: 6, baseCost: 15, growth: 1.5, describe: (l) => `Drive ${100 + l * 40}% as far each turn` },
    { id: "repair", name: "Field Repair", maxLevel: 6, baseCost: 35, growth: 1.6, describe: (l) => (l ? `Heal ${l * 4} at the start of each of your turns` : "No repairs") },
];
const STEP_MS = 1000 / 60;
const BOT_THINK_MS = 700;
const TALLY_KEY_PREFIX = "ai-games:tank-duel:tally";

// Bot aim noise (degrees / power points) — lower is deadlier. It also
// refines toward the target with each miss, like a human adjusting.
const BOT_ANGLE_NOISE: Record<Difficulty, number> = { easy: 9, medium: 4, hard: 1.6 };
const BOT_POWER_NOISE: Record<Difficulty, number> = { easy: 10, medium: 5, hard: 2 };
// How much of that error it can shed by "zeroing in" over successive turns.
const BOT_MAX_FOCUS: Record<Difficulty, number> = { easy: 0.3, medium: 0.5, hard: 0.65 };

export interface Tank {
    x: number;
    y: number; // bottom of the hull (sits on the ground)
    angle: number; // degrees, 0 = right, 90 = straight up, 180 = left
    power: number; // 10-100
    hp: number;
    maxHp: number;
    blastMul: number; // shell blast size/damage multiplier
    fuelMax: number;
    repair: number; // hp healed at the start of each turn
    fuel: number;
    color: string;
    colorLight: string;
    /** Hull tilt from the slope it's parked on (radians, + = right side lower). */
    tilt?: number;
}

export type ShotEnd = { kind: "ground" | "tank" | "offscreen"; x: number; y: number; tankIndex?: number };

function clamp(v: number, min: number, max: number): number {
    return Math.min(Math.max(v, min), max);
}

export function generateTerrain(rand: () => number = Math.random): number[] {
    const ground: number[] = new Array(CANVAS_W);
    const a1 = 30 + rand() * 30, f1 = 0.006 + rand() * 0.006, p1 = rand() * 10;
    const a2 = 12 + rand() * 18, f2 = 0.02 + rand() * 0.02, p2 = rand() * 10;
    const hill = 40 + rand() * 70; // a central hill so shots must arc
    for (let x = 0; x < CANVAS_W; x++) {
        const center = Math.exp(-(((x - CANVAS_W / 2) / 140) ** 2)) * hill;
        ground[x] = clamp(340 + Math.sin(x * f1 + p1) * a1 + Math.sin(x * f2 + p2) * a2 - center, 170, 420);
    }
    // Flatten a pad under each starting position.
    for (const cx of [100, CANVAS_W - 100]) {
        const h = ground[cx];
        for (let x = cx - 26; x <= cx + 26; x++) ground[x] = h;
    }
    return ground;
}

/** Where the turret sits: the top middle of the (tilted) hull. */
export function turretPivot(t: Tank): { x: number; y: number } {
    const a = t.tilt ?? 0;
    return { x: t.x + Math.sin(a) * TANK_H, y: t.y - Math.cos(a) * TANK_H };
}

export function turretTip(t: Tank): { x: number; y: number } {
    const rad = (t.angle * Math.PI) / 180;
    const p = turretPivot(t);
    return { x: p.x + Math.cos(rad) * BARREL_LEN, y: p.y - Math.sin(rad) * BARREL_LEN };
}

function hitsTank(x: number, y: number, t: Tank): boolean {
    return x > t.x - TANK_W / 2 - 3 && x < t.x + TANK_W / 2 + 3 && y > t.y - TANK_H - 10 && y < t.y + 2;
}

/** Steps a shell to where it ends. Exported so the bot (and tests) can simulate shots. */
export function simulateShot(
    ground: number[], tanks: Tank[], shooter: number, angle: number, power: number, wind: number,
    onPoint?: (x: number, y: number) => void
): ShotEnd {
    const start = turretTip({ ...tanks[shooter], angle });
    let x = start.x, y = start.y;
    const rad = (angle * Math.PI) / 180;
    let vx = Math.cos(rad) * power * POWER_TO_SPEED;
    let vy = -Math.sin(rad) * power * POWER_TO_SPEED;
    for (let i = 0; i < 2000; i++) {
        vx += wind * WIND_FORCE;
        vy += SHOT_GRAVITY;
        // Sub-step so fast shells can't skip through a thin peak or a tank.
        for (let s = 0; s < 3; s++) {
            x += vx / 3;
            y += vy / 3;
            if (x < -40 || x > CANVAS_W + 40 || y > CANVAS_H + 40) return { kind: "offscreen", x, y };
            for (let ti = 0; ti < tanks.length; ti++) {
                if ((ti !== shooter || i > 8) && tanks[ti].hp > 0 && hitsTank(x, y, tanks[ti])) return { kind: "tank", x, y, tankIndex: ti };
            }
            const col = Math.round(x);
            if (col >= 0 && col < CANVAS_W && y >= ground[col]) return { kind: "ground", x, y };
        }
        onPoint?.(x, y);
    }
    return { kind: "offscreen", x, y };
}

type Mode = "1p" | "2p";

// Online with a friend (played as the 2-player game): a shot, and the battlefield
// after it. The ground is packed two characters a column, in half pixels.
interface OnlineShot { x: number; a: number; p: number }
interface OnlineField { g: string; t: [number, number, number, number][]; c: number; w: number }
const packGround = (g: number[]): string => g.map((v) => Math.round(clamp(v - 100, 0, 600) * 2).toString(36).padStart(2, "0")).join("");
const unpackGround = (s: string): number[] => Array.from({ length: CANVAS_W }, (_, x) => parseInt(s.slice(x * 2, x * 2 + 2), 36) / 2 + 100);

type Phase = "aim" | "flying" | "exploding" | "bot" | "over";
interface Tally { p1: number; p2: number }

const TEMPLATE = `
<div class="page-shell">
    <h1>Tank Duel</h1>
    <p id="modeHint"></p>
    <p id="turn">Player 1's turn</p>
    <div class="canvas-wrap">
        <canvas id="gameCanvas" width="${CANVAS_W}" height="${CANVAS_H}"></canvas>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready?</p>
                <p id="tally">Player 1: 0 | Player 2: 0</p>
                <p id="walletLine" class="wallet-line"></p>
                <div class="popup-buttons">
                    <button id="actionBtn" class="btn-danger">Start</button>
                    <button id="garageBtn">🔧 Garage</button>
                </div>
            </div>
        </div>
    </div>
    <div class="controls-row">
        <button id="mode1pBtn" class="mode-btn">1 Player</button>
        <button id="mode2pBtn" class="mode-btn">2 Player</button>
    </div>
    <div class="controls-row">
        <button id="quitBtn" class="btn-danger hidden">Quit</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_W, CANVAS_H, () => render());
    const modeHintEl = $<HTMLParagraphElement>(shadow, "#modeHint");
    const turnEl = $<HTMLParagraphElement>(shadow, "#turn");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const tallyEl = $<HTMLParagraphElement>(shadow, "#tally");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const quitBtn = $<HTMLButtonElement>(shadow, "#quitBtn");
    const mode1pBtn = $<HTMLButtonElement>(shadow, "#mode1pBtn");
    const mode2pBtn = $<HTMLButtonElement>(shadow, "#mode2pBtn");
    const walletLineEl = $<HTMLParagraphElement>(shadow, "#walletLine");
    const garageBtn = $<HTMLButtonElement>(shadow, "#garageBtn");
    const garage = createUpgradeShop(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), { game: GAME_ID, title: "Garage", upgrades: UPGRADES, finishWhenMaxed: true, onBuy: () => showWalletIn(walletLineEl, GAME_ID) });

    let match: OnlineMatch<OnlineShot, OnlineField> | null = null;
    let mode: Mode = "1p";
    // Upgrades are the progression, so the bot has one fixed skill level
    // (records keep their old ":medium" key).
    const difficulty: Difficulty = "medium";
    let tally = loadTally();
    let ground: number[] = generateTerrain();
    let tanks: Tank[] = makeTanks();
    let current = 0;
    let wind = 0;
    let phase: Phase = "over";
    let playing = false;
    let rafId: number | null = null;
    let lastTime = 0;
    let accumulator = 0;
    let botTimer: ReturnType<typeof setTimeout> | null = null;

    let shell: { x: number; y: number; vx: number; vy: number; trail: { x: number; y: number }[]; age: number } | null = null;
    let explosion: { x: number; y: number; t: number } | null = null;
    let lastShot: (Pick<Tank, "angle" | "power"> & { x: number } | null)[] = [null, null];
    let floatText: { text: string; x: number; y: number; t: number } | null = null;
    // How far the bot has "zeroed in" (0 → BOT_MAX_FOCUS); its aim error shrinks
    // with each shot it takes, like a player adjusting for the wind.
    let botFocus = 0;

    // Held controls (keyboard or touch), applied every frame.
    const held = { angle: 0, power: 0, move: 0 };


    function makeTanks(): Tank[] {
        // Your garage upgrades apply to the blue tank when playing the bot.
        const p = loadProgress(GAME_ID);
        const up = mode === "1p";
        const lv = (id: string): number => (up ? levelOf(p, id) : 0);
        const hp = MAX_HP + lv("armor") * 20;
        return [
            { x: 100, y: 0, angle: 45, power: 60, hp, maxHp: hp, blastMul: 1 + lv("shells") * 0.12, fuelMax: MOVE_FUEL * (1 + lv("fuel") * 0.4), repair: lv("repair") * 4, fuel: MOVE_FUEL, color: CANVAS_COLORS.blue, colorLight: CANVAS_COLORS.blueLight },
            { x: CANVAS_W - 100, y: 0, angle: 135, power: 60, hp: MAX_HP, maxHp: MAX_HP, blastMul: 1, fuelMax: MOVE_FUEL, repair: 0, fuel: MOVE_FUEL, color: CANVAS_COLORS.purple, colorLight: CANVAS_COLORS.purpleLight },
        ];
    }

    function settleTanks(): void {
        for (const t of tanks) {
            t.y = groundUnder(t.x);
            t.tilt = tiltAt(t.x);
        }
    }

    /** Hull angle that matches the ground: compare the ground under each end of the tank. */
    function tiltAt(x: number): number {
        const avg = (from: number, to: number): number => {
            let sum = 0, n = 0;
            for (let dx = from; dx <= to; dx++) {
                sum += ground[clamp(Math.round(x + dx), 0, CANVAS_W - 1)];
                n++;
            }
            return sum / n;
        };
        const left = avg(-TANK_W / 2, -TANK_W / 4), right = avg(TANK_W / 4, TANK_W / 2);
        return clamp(Math.atan2(right - left, TANK_W * 0.75), -0.45, 0.45);
    }

    function groundUnder(x: number): number {
        // Rest on the highest point under the hull's middle half.
        let top = CANVAS_H;
        for (let dx = -TANK_W / 4; dx <= TANK_W / 4; dx++) {
            const col = clamp(Math.round(x + dx), 0, CANVAS_W - 1);
            top = Math.min(top, ground[col]);
        }
        return top;
    }

    // --- Tally / UI -----------------------------------------------------------

    function tallyKey(): string {
        return mode === "1p" ? `${TALLY_KEY_PREFIX}:1p:${difficulty}` : `${TALLY_KEY_PREFIX}:2p`;
    }

    function loadTally(): Tally {
        try {
            const raw = localStorage.getItem(tallyKey());
            return raw ? (JSON.parse(raw) as Tally) : { p1: 0, p2: 0 };
        } catch {
            return { p1: 0, p2: 0 };
        }
    }

    function saveTally(): void {
        try {
            localStorage.setItem(tallyKey(), JSON.stringify(tally));
        } catch {
            // ignore
        }
    }

    function renderTally(): void {
        const a = mode === "1p" ? "You" : "Player 1";
        const b = mode === "1p" ? "Bot" : "Player 2";
        tallyEl.textContent = `${a}: ${tally.p1} | ${b}: ${tally.p2}`;
    }

    function name(i: number): string {
        if (match) return match.nameOf(i);
        return mode === "1p" ? (i === 0 ? "You" : "Bot") : `Player ${i + 1}`;
    }

    function updateTurnText(): void {
        if (phase === "over") return;
        const isBot = mode === "1p" && current === 1;
        match?.status(current);
        turnEl.textContent = match ? (match.you === current ? "Your turn" : `${match.other} is aiming…`) : isBot ? "Bot is aiming…" : mode === "1p" ? "Your turn" : `Player ${current + 1}'s turn`;
        turnEl.style.color = current === 0 ? "var(--accent-blue-light)" : "var(--accent-purple-light)";
    }

    function showPopup(message: string, label: string): void {
        popupMessageEl.textContent = message;
        actionBtn.textContent = label;
        popupEl.classList.remove("hidden");
        quitBtn.classList.add("hidden");
    }

    // --- Game flow ------------------------------------------------------------

    let luck: () => number = Math.random;
    function newWind(): void {
        wind = Math.round((luck() * 2 - 1) * 10);
    }

    function beginMatch(rand?: () => number): void {
        stopAll();
        ground = generateTerrain(rand);
        tanks = makeTanks();
        settleTanks();
        current = match ? 0 : Math.random() < 0.5 ? 0 : 1;
        if (rand) luck = rand;
        lastShot = [null, null];
        botFocus = 0;
        explosion = null;
        shell = null;
        floatText = null;
        playing = true;
        popupEl.classList.add("hidden");
        quitBtn.classList.remove("hidden");
        startTurn();
        lastTime = 0;
        accumulator = 0;
        rafId = requestAnimationFrame(frame);
    }

    function startTurn(): void {
        newWind();
        const me = tanks[current];
        me.fuel = me.fuelMax;
        if (me.repair > 0 && me.hp < me.maxHp) {
            me.hp = Math.min(me.maxHp, me.hp + me.repair);
            floatText = { text: `+${me.repair} repaired`, x: me.x, y: me.y - 50, t: 0 };
        }
        beginTurnPhase();
        persist();
    }

    function beginTurnPhase(): void {
        phase = mode === "1p" && current === 1 ? "bot" : "aim";
        updateTurnText();
        if (phase === "bot") botTimer = setTimeout(botFire, BOT_THINK_MS);
    }

    // A match in progress survives a reload (saved at the start of each turn,
    // including the cratered terrain).
    const SAVE_ID = "tank-duel";
    interface Saved { mode: Mode; difficulty: Difficulty; ground: number[]; tanks: Tank[]; current: number; wind: number; lastShot: typeof lastShot; botFocus: number }
    function persist(): void {
        if (match) {
            match.settled(fieldNow(), current);
            return;
        }
        saveGame<Saved>(SAVE_ID, { mode, difficulty, ground, tanks, current, wind, lastShot, botFocus });
    }

    /** You can drive, aim and fire now (online, only on your turn). */
    const canAct = (): boolean => phase === "aim" && (!match || match.yours(current));

    function fire(theirs = false): void {
        if (phase !== "aim" && phase !== "bot") return;
        if (match && !theirs && !canAct()) return;
        const t = tanks[current];
        if (!theirs) match?.shoot({ x: t.x, a: t.angle, p: t.power });
        const tip = turretTip(t);
        const rad = (t.angle * Math.PI) / 180;
        shell = {
            x: tip.x, y: tip.y,
            vx: Math.cos(rad) * t.power * POWER_TO_SPEED,
            vy: -Math.sin(rad) * t.power * POWER_TO_SPEED,
            trail: [], age: 0,
        };
        lastShot[current] = { angle: t.angle, power: t.power, x: t.x };
        phase = "flying";
        playPop();
    }

    function explode(x: number, y: number, directIndex: number | undefined): void {
        const mul = tanks[current].blastMul; // the shooter's shells
        const R = BLAST_R * mul;
        // Carve a crater (heightmap: lowers the ground top inside the circle).
        for (let col = Math.max(0, Math.floor(x - R)); col <= Math.min(CANVAS_W - 1, Math.ceil(x + R)); col++) {
            const dx = col - x;
            const half = Math.sqrt(Math.max(0, R * R - dx * dx));
            const craterBottom = y + half;
            if (ground[col] < craterBottom) ground[col] = Math.min(CANVAS_H - 4, Math.max(ground[col], craterBottom));
        }

        let text = "";
        tanks.forEach((t, i) => {
            const cx = t.x;
            const cy = t.y - TANK_H / 2;
            const d = Math.hypot(cx - x, cy - y);
            let dmg = d < R + 18 ? Math.round(BLAST_DAMAGE * mul * (1 - d / (R + 18))) : 0;
            if (i === directIndex) dmg += DIRECT_HIT_BONUS;
            if (dmg > 0) {
                t.hp = Math.max(0, t.hp - dmg);
                text = i === directIndex ? `Direct hit! -${dmg}` : `-${dmg}`;
                floatText = { text, x: t.x, y: t.y - 50, t: 0 };
            }
        });
        explosion = { x, y, t: 0 };
        phase = "exploding";
        settleTanks();
        if (directIndex !== undefined || text) playSuccess();
        else playPop();
    }

    function afterExplosion(): void {
        explosion = null;
        const dead = tanks.findIndex((t) => t.hp <= 0);
        if (dead !== -1) {
            endMatch(dead === 0 ? 1 : 0);
            return;
        }
        current = current === 0 ? 1 : 0;
        startTurn();
    }

    // --- Online with a friend ---

    const fieldNow = (): OnlineField => ({ g: packGround(ground), t: tanks.map((t): [number, number, number, number] => [Math.round(t.x * 10) / 10, t.angle, t.power, t.hp]), c: current, w: wind });

    function showOnlineEnd(): void {
        const winner = tanks[0].hp <= 0 ? 1 : 0;
        phase = "over";
        playing = false;
        stopAll();
        turnEl.textContent = "";
        showPopup(match!.wins(winner), "Rematch");
        if (winner === match!.you) playSuccess();
        else playFail();
        render();
    }

    function startOnline(id: string): void {
        mode = "2p";
        tallyEl.textContent = "";
        match = new OnlineMatch<OnlineShot, OnlineField>(shadow, id, "tank-duel", {
            start: (rand) => {
                beginMatch(rand);
                quitBtn.classList.add("hidden");
                modeHintEl.textContent = match!.you === 0 ? "You're the blue tank, on the left" : "You're the purple tank, on the right";
            },
            shot: ({ x, a, p }) => {
                const t = tanks[current];
                t.x = x;
                t.angle = a;
                t.power = p;
                settleTanks();
                phase = "aim";
                fire(true);
            },
            state: (field, over) => {
                ground = unpackGround(field.g);
                field.t.forEach(([x, angle, power, hp], i) => Object.assign(tanks[i], { x, angle, power, hp, fuel: tanks[i].fuelMax }));
                settleTanks();
                current = field.c;
                wind = field.w;
                shell = null;
                explosion = null;
                if (over) return showOnlineEnd();
                popupEl.classList.add("hidden");
                if (!playing) {
                    playing = true;
                    lastTime = 0;
                    rafId = requestAnimationFrame(frame);
                }
                beginTurnPhase();
            },
            changed: updateTurnText,
            stopped: (text) => {
                phase = "over";
                playing = false;
                stopAll();
                turnEl.textContent = "";
                showPopup(text, "Rematch");
                render();
            },
            left: () => {
                match = null;
                luck = Math.random;
                setMode("1p");
            },
        }, [mode1pBtn.parentElement!, garageBtn, walletLineEl]);
    }

    function endMatch(winner: number): void {
        if (match) {
            phase = "over";
            if (match.settled(fieldNow(), current, true)) showOnlineEnd();
            return;
        }
        clearGame(SAVE_ID);
        phase = "over";
        playing = false;
        if (winner === 0) tally.p1++;
        else tally.p2++;
        saveTally();
        renderTally();
        const label = name(winner);
        turnEl.textContent = `${label} ${label === "You" ? "win" : "wins"}!`;
        render();
        let coinText = "";
        if (mode === "1p") {
            const dealt = tanks[1].maxHp - tanks[1].hp;
            const coins = winner === 0 ? 25 + Math.round(tanks[0].hp / 4) : 5 + Math.round(dealt / 10);
            addCoins(GAME_ID, coins);
            coinText = ` +${coins} coins`;
        }
        showPopup(`${label} ${label === "You" ? "win" : "wins"}!${coinText}`, "Play Again");
        showWalletIn(walletLineEl, GAME_ID);
        if (mode === "1p" && winner === 1) playFail();
        else playSuccess();
        stopAll();
        render();
    }

    function stopAll(): void {
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = null;
        if (botTimer) clearTimeout(botTimer);
        botTimer = null;
        held.angle = held.power = held.move = 0;
    }

    function quit(): void {
        clearGame(SAVE_ID);
        stopAll();
        playing = false;
        phase = "over";
        ground = generateTerrain();
        tanks = makeTanks();
        settleTanks();
        shell = null;
        explosion = null;
        wind = 0;
        turnEl.textContent = "";
        render();
        showPopup("Ready?", "Start");
    }

    // --- Bot ------------------------------------------------------------------

    function botFire(): void {
        botTimer = null;
        if (phase !== "bot") return;
        const me = tanks[1];
        const target = tanks[0];
        // Search angle/power for the shot that lands closest to the target.
        let best = { angle: 135, power: 60, score: Infinity };
        for (let angle = 5; angle <= 175; angle += 2.5) {
            for (let power = 20; power <= 100; power += 2.5) {
                const end = simulateShot(ground, tanks, 1, angle, power, wind);
                let score: number;
                if (end.kind === "tank" && end.tankIndex === 0) score = 0;
                else if (end.kind === "tank" && end.tankIndex === 1) score = 1e6;
                else if (end.kind === "offscreen") score = 5000 + Math.abs(end.x - target.x);
                else score = Math.hypot(end.x - target.x, end.y - (target.y - TANK_H / 2));
                // Don't blow ourselves up.
                if (end.kind !== "offscreen" && Math.hypot(end.x - me.x, end.y - me.y) < BLAST_R + 24) score += 1e5;
                if (score < best.score) best = { angle, power, score };
            }
        }
        // Human-like error that shrinks as the bot "zeroes in" over turns.
        const shrink = 1 - botFocus;
        me.angle = clamp(best.angle + (Math.random() * 2 - 1) * BOT_ANGLE_NOISE[difficulty] * shrink, 0, 180);
        me.power = clamp(best.power + (Math.random() * 2 - 1) * BOT_POWER_NOISE[difficulty] * shrink, 10, 100);
        botFocus = Math.min(BOT_MAX_FOCUS[difficulty], botFocus + 0.15);
        render();
        botTimer = setTimeout(() => {
            botTimer = null;
            if (phase === "bot") fire();
        }, 450);
    }

    // --- Simulation -----------------------------------------------------------

    function step(): void {
        if (canAct()) {
            const t = tanks[current];
            if (held.angle) t.angle = clamp(t.angle + held.angle * 0.8, 0, 180);
            if (held.power) t.power = clamp(t.power + held.power * 0.6, 10, 100);
            if (held.move && t.fuel > 0) {
                const nx = clamp(t.x + held.move * 1.2, TANK_W / 2, CANVAS_W - TANK_W / 2);
                // Too steep to climb?
                if (groundUnder(nx) > groundUnder(t.x) - 6) {
                    t.fuel -= Math.abs(nx - t.x);
                    t.x = nx;
                    t.y = groundUnder(t.x);
                    t.tilt = tiltAt(t.x);
                }
            }
        } else if (phase === "flying" && shell) {
            shell.age++;
            shell.vx += wind * WIND_FORCE;
            shell.vy += SHOT_GRAVITY;
            for (let s = 0; s < 3; s++) {
                shell.x += shell.vx / 3;
                shell.y += shell.vy / 3;
                if (shell.x < -40 || shell.x > CANVAS_W + 40 || shell.y > CANVAS_H + 40) {
                    shell = null;
                    floatText = { text: "Missed!", x: clamp(lastShotX(), 60, CANVAS_W - 60), y: 60, t: 0 };
                    phase = "exploding";
                    explosion = { x: -100, y: -100, t: 20 }; // offscreen: just a short pause, nothing drawn
                    return;
                }
                for (let ti = 0; ti < tanks.length; ti++) {
                    if ((ti !== current || shell.age > 8) && hitsTank(shell.x, shell.y, tanks[ti])) {
                        const { x, y } = shell;
                        shell = null;
                        explode(x, y, ti);
                        return;
                    }
                }
                const col = Math.round(shell.x);
                if (col >= 0 && col < CANVAS_W && shell.y >= ground[col]) {
                    const { x, y } = shell;
                    shell = null;
                    explode(x, y, undefined);
                    return;
                }
            }
            shell.trail.push({ x: shell.x, y: shell.y });
            if (shell.trail.length > 40) shell.trail.shift();
        } else if (phase === "exploding" && explosion) {
            explosion.t++;
            if (explosion.t > 36) afterExplosion();
        }
        if (floatText) {
            floatText.t++;
            floatText.y -= 0.5;
            if (floatText.t > 80) floatText = null;
        }
    }

    function lastShotX(): number {
        return lastShot[current]?.x ?? CANVAS_W / 2;
    }

    function frame(time: number): void {
        if (!playing) return;
        if (lastTime === 0) lastTime = time;
        accumulator += Math.min(time - lastTime, 100);
        lastTime = time;
        let steps = 0;
        while (accumulator >= STEP_MS && steps < 5 && playing) {
            step();
            accumulator -= STEP_MS;
            steps++;
        }
        render();
        if (playing) rafId = requestAnimationFrame(frame);
    }

    // --- Rendering ------------------------------------------------------------

    /** Dotted line along the first part of the shot's arc (wind included), fading out. */
    function drawAimPreview(): void {
        const pts: { x: number; y: number }[] = [];
        simulateShot(ground, tanks, current, tanks[current].angle, tanks[current].power, wind, (x, y) => pts.push({ x, y }));
        // Only the first stretch: enough to judge the angle, not a free bullseye.
        const shown = pts.slice(0, Math.max(15, Math.floor(pts.length * 0.45)));
        ctx.fillStyle = "#f8fafc";
        for (let i = 2; i < shown.length; i += 3) {
            ctx.globalAlpha = 0.9 * (1 - (i / shown.length) * 0.85);
            ctx.beginPath();
            ctx.arc(shown[i].x, shown[i].y, 2.8, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = 1;
    }

    function render(): void {
        const sky = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
        sky.addColorStop(0, "#0b0820");
        sky.addColorStop(1, "#2a1f5c");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        // Terrain
        ctx.beginPath();
        ctx.moveTo(0, CANVAS_H);
        for (let x = 0; x < CANVAS_W; x++) ctx.lineTo(x, ground[x]);
        ctx.lineTo(CANVAS_W, CANVAS_H);
        ctx.closePath();
        const dirt = ctx.createLinearGradient(0, 170, 0, CANVAS_H);
        dirt.addColorStop(0, "#1c7a6a");
        dirt.addColorStop(0.15, "#155e57");
        dirt.addColorStop(1, "#0b2e2f");
        ctx.fillStyle = dirt;
        ctx.fill();
        ctx.strokeStyle = "rgba(52, 229, 176, 0.6)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let x = 0; x < CANVAS_W; x++) {
            if (x === 0) ctx.moveTo(x, ground[x]);
            else ctx.lineTo(x, ground[x]);
        }
        ctx.stroke();

        tanks.forEach((t, i) => drawTank(t, i));

        if (canAct()) drawAimPreview();

        if (shell) {
            ctx.fillStyle = "rgba(251, 191, 36, 0.5)";
            shell.trail.forEach((p, i) => {
                ctx.globalAlpha = i / shell!.trail.length;
                ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
            });
            ctx.globalAlpha = 1;
            bubblyCircle(ctx, shell.x, shell.y, 4, { fill: CANVAS_COLORS.warning, lineWidth: 1.5 });
        }

        if (explosion && explosion.x > 0) {
            const k = explosion.t / 36;
            const r = BLAST_R * (0.5 + k * 0.8);
            const glow = ctx.createRadialGradient(explosion.x, explosion.y, 0, explosion.x, explosion.y, r);
            glow.addColorStop(0, `rgba(253, 230, 138, ${1 - k})`);
            glow.addColorStop(0.5, `rgba(244, 67, 110, ${0.8 * (1 - k)})`);
            glow.addColorStop(1, "rgba(244, 67, 110, 0)");
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(explosion.x, explosion.y, r, 0, Math.PI * 2);
            ctx.fill();
        }

        drawHud();

        if (floatText) {
            ctx.globalAlpha = Math.max(0, 1 - floatText.t / 80);
            ctx.fillStyle = CANVAS_COLORS.warning;
            ctx.font = canvasFont(22, 700);
            ctx.textAlign = "center";
            ctx.fillText(floatText.text, floatText.x, floatText.y);
            ctx.textAlign = "left";
            ctx.globalAlpha = 1;
        }
    }

    function drawTank(t: Tank, i: number): void {
        if (t.hp <= 0) ctx.globalAlpha = 0.45;
        // Barrel
        const tip = turretTip(t);
        const pivot = turretPivot(t);
        ctx.strokeStyle = "#0a0817";
        ctx.lineWidth = 8;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(pivot.x, pivot.y);
        ctx.lineTo(tip.x, tip.y);
        ctx.stroke();
        ctx.strokeStyle = t.colorLight;
        ctx.lineWidth = 4;
        ctx.stroke();
        // Turret dome + hull + treads, tilted to sit flush on the slope.
        ctx.save();
        ctx.translate(t.x, t.y);
        ctx.rotate(t.tilt ?? 0);
        bubblyCircle(ctx, 0, -TANK_H, 10, { fill: diagonalGradient(ctx, -10, -TANK_H - 10, 20, 20, t.colorLight, t.color), lineWidth: 2.5 });
        bubblyRect(ctx, -TANK_W / 2, -TANK_H, TANK_W, TANK_H, {
            fill: diagonalGradient(ctx, -TANK_W / 2, -TANK_H, TANK_W, TANK_H, t.colorLight, t.color),
            radius: 5, lineWidth: 2.5,
        });
        ctx.fillStyle = "rgba(10, 8, 23, 0.6)";
        for (let k = 0; k < 4; k++) {
            ctx.beginPath();
            ctx.arc(-TANK_W / 2 + 6 + k * ((TANK_W - 12) / 3), -3, 2.5, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
        ctx.globalAlpha = 1;

        // HP bar
        const barW = 44;
        const bx = t.x - barW / 2;
        const by = t.y - TANK_H - 34;
        bubblyRect(ctx, bx, by, barW, 7, { fill: "rgba(10, 8, 23, 0.7)", radius: 3, lineWidth: 1.5 });
        const frac = t.hp / t.maxHp;
        if (frac > 0) {
            const col = frac > 0.5 ? CANVAS_COLORS.success : frac > 0.25 ? CANVAS_COLORS.warning : CANVAS_COLORS.danger;
            bubblyRect(ctx, bx, by, barW * frac, 7, { fill: col, radius: 3, lineWidth: 1.5 });
        }

        // Active marker
        if (i === current && (phase === "aim" || phase === "bot")) {
            ctx.fillStyle = CANVAS_COLORS.warning;
            ctx.beginPath();
            ctx.moveTo(t.x, by - 6);
            ctx.lineTo(t.x - 6, by - 14);
            ctx.lineTo(t.x + 6, by - 14);
            ctx.closePath();
            ctx.fill();
        }
    }

    function drawHud(): void {
        // Wind indicator
        ctx.fillStyle = "rgba(10, 8, 23, 0.55)";
        ctx.fillRect(CANVAS_W / 2 - 70, 10, 140, 34);
        ctx.fillStyle = CANVAS_COLORS.textPrimary;
        ctx.font = canvasFont(13, 700);
        ctx.textAlign = "center";
        ctx.fillText(wind === 0 ? "Wind: calm" : `Wind: ${Math.abs(wind)} ${wind > 0 ? "→" : "←"}`, CANVAS_W / 2, 24);
        if (wind !== 0) {
            const len = Math.abs(wind) * 5;
            ctx.fillStyle = CANVAS_COLORS.cyan;
            ctx.fillRect(wind > 0 ? CANVAS_W / 2 : CANVAS_W / 2 - len, 32, len, 5);
        }

        // Active player's angle / power / fuel
        if (phase === "aim" || phase === "bot") {
            const t = tanks[current];
            const shownAngle = Math.round(t.angle <= 90 ? t.angle : 180 - t.angle);
            ctx.font = canvasFont(14, 700);
            ctx.textAlign = current === 0 ? "left" : "right";
            const x = current === 0 ? 12 : CANVAS_W - 12;
            ctx.fillStyle = current === 0 ? CANVAS_COLORS.blueLight : CANVAS_COLORS.purpleLight;
            ctx.fillText(`Angle ${shownAngle}°   Power ${Math.round(t.power)}`, x, 24);
            ctx.fillStyle = "rgba(242, 240, 251, 0.6)";
            ctx.fillText(`Fuel ${Math.max(0, Math.round((t.fuel / t.fuelMax) * 100))}%`, x, 42);
            // Faint ghost of your previous shot's barrel to help adjust.
            const prev = lastShot[current];
            if (prev && Math.abs(prev.x - t.x) < 1 && phase === "aim") {
                const ghost = turretTip({ ...t, angle: prev.angle });
                ctx.strokeStyle = "rgba(242, 240, 251, 0.25)";
                ctx.lineWidth = 3;
                ctx.beginPath();
                const gp = turretPivot(t);
                ctx.moveTo(gp.x, gp.y);
                ctx.lineTo(ghost.x, ghost.y);
                ctx.stroke();
            }
        }
        ctx.textAlign = "left";
    }

    // --- Input ----------------------------------------------------------------

    function humanTurn(): boolean {
        return phase === "aim";
    }

    function onKey(event: KeyboardEvent, down: boolean): void {
        if (!playing) return;
        switch (event.code) {
            case "ArrowLeft": held.angle = down ? 1 : (held.angle === 1 ? 0 : held.angle); break;
            case "ArrowRight": held.angle = down ? -1 : (held.angle === -1 ? 0 : held.angle); break;
            case "ArrowUp": held.power = down ? 1 : (held.power === 1 ? 0 : held.power); break;
            case "ArrowDown": held.power = down ? -1 : (held.power === -1 ? 0 : held.power); break;
            case "KeyA": held.move = down ? -1 : (held.move === -1 ? 0 : held.move); break;
            case "KeyD": held.move = down ? 1 : (held.move === 1 ? 0 : held.move); break;
            case "Space":
            case "Enter":
                if (down && !event.repeat && humanTurn()) fire();
                break;
            default:
                return;
        }
        event.preventDefault();
    }

    const onKeyDown = (e: KeyboardEvent): void => onKey(e, true);
    const onKeyUp = (e: KeyboardEvent): void => onKey(e, false);
    const onBlur = (): void => { held.angle = held.power = held.move = 0; };

    // Touch: stick left/right drives, up/down sets power; buttons fire and aim.
    const pad = createTouchPad(shadow, $<HTMLDivElement>(shadow, ".canvas-wrap"), {
        left: {
            stick: {
                onMove: (x, y) => {
                    held.move = x > 0.35 ? 1 : x < -0.35 ? -1 : 0;
                    held.power = y < -0.35 ? 1 : y > 0.35 ? -1 : 0;
                },
            },
        },
        right: {
            buttons: [
                { label: "FIRE", aria: "Fire", onDown: () => { if (humanTurn()) fire(); } },
                { label: "↷", aria: "Aim more to the right", size: "small", onDown: () => { held.angle = -1; }, onUp: () => { held.angle = 0; } },
                { label: "↶", aria: "Aim more to the left", size: "small", onDown: () => { held.angle = 1; }, onUp: () => { held.angle = 0; } },
            ],
        },
    });

    // Drag on the field to aim: direction from your tank sets the angle,
    // distance sets the power.
    let dragging = false;
    function aimAt(event: PointerEvent): void {
        const rect = canvas.getBoundingClientRect();
        const x = ((event.clientX - rect.left) / rect.width) * CANVAS_W;
        const y = ((event.clientY - rect.top) / rect.height) * CANVAS_H;
        const t = tanks[current];
        const pv = turretPivot(t);
        const dx = x - pv.x;
        const dy = pv.y - y;
        if (Math.hypot(dx, dy) < 12) return;
        t.angle = clamp((Math.atan2(Math.max(dy, 0), dx) * 180) / Math.PI, 0, 180);
        t.power = clamp(Math.hypot(dx, dy) / 3, 10, 100);
    }
    canvas.addEventListener("pointerdown", (event) => {
        if (!humanTurn()) return;
        dragging = true;
        canvas.setPointerCapture(event.pointerId);
        aimAt(event);
    });
    canvas.addEventListener("pointermove", (event) => { if (dragging && humanTurn()) aimAt(event); });
    canvas.addEventListener("pointerup", () => { dragging = false; });
    canvas.addEventListener("pointercancel", () => { dragging = false; });

    function setMode(next: Mode): void {
        mode = next;
        mode1pBtn.classList.toggle("active", mode === "1p");
        mode2pBtn.classList.toggle("active", mode === "2p");
        garageBtn.classList.toggle("hidden", mode !== "1p");
        walletLineEl.classList.toggle("hidden", mode !== "1p");
        modeHintEl.textContent = mode === "1p"
            ? "You're blue. ←/→ angle, ↑/↓ power, A/D drive, Space to fire — or drag on the field to aim"
            : "Take turns: ←/→ angle, ↑/↓ power, A/D drive, Space to fire — or drag on the field to aim";
        tally = loadTally();
        renderTally();
        quit();
    }

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    actionBtn.addEventListener("click", () => (match ? void match.rematch() : beginMatch()));
    quitBtn.addEventListener("click", quit);
    mode1pBtn.addEventListener("click", () => setMode("1p"));
    mode2pBtn.addEventListener("click", () => setMode("2p"));
    garageBtn.addEventListener("click", () => garage.open());
    showWalletIn(walletLineEl, GAME_ID);

    const room = takeOnlineRoom("tank-duel");
    const saved = room ? null : loadGame<Saved>(SAVE_ID);
    // Saves from before upgrades existed lack the new tank fields: fill them in.
    if (saved && saved.tanks?.length === 2) for (const t of saved.tanks) {
        t.maxHp ??= MAX_HP;
        t.blastMul ??= 1;
        t.fuelMax ??= MOVE_FUEL;
        t.repair ??= 0;
    }
    if (room) startOnline(room);
    else if (saved && saved.tanks?.length === 2 && saved.ground?.length) {
        setMode(saved.mode);
        tally = loadTally();
        renderTally();
        ground = saved.ground;
        tanks = saved.tanks;
        current = saved.current;
        wind = saved.wind;
        lastShot = saved.lastShot;
        botFocus = saved.botFocus;
        explosion = null;
        shell = null;
        floatText = null;
        playing = true;
        popupEl.classList.add("hidden");
        quitBtn.classList.remove("hidden");
        beginTurnPhase();
        persist();
        lastTime = 0;
        accumulator = 0;
        rafId = requestAnimationFrame(frame);
    } else setMode("1p");

    return () => {
        match?.quit();
        pad.destroy();
        stopAll();
        playing = false;
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
        destroyCanvas();
    };
}
