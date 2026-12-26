// Per-game coins + upgrade levels, plus a reusable shop panel.
//
// Stored under its own "voidly-progress:" prefix (not "ai-games:") on
// purpose: every numeric "ai-games:" key is treated as a high score and
// synced to the player's account, which would mix coins into score data.

import { playSuccess, playFail } from "./sound";
import { markComplete } from "../src/completion";

const PREFIX = "voidly-progress:";

export interface Progress {
    coins: number;
    levels: Record<string, number>;
}

export interface UpgradeDef {
    id: string;
    name: string;
    /** What the upgrade does at a given level (0 = not bought), e.g. "Fire rate +20%". */
    describe: (level: number) => string;
    maxLevel: number;
    baseCost: number;
    /** Cost multiplier per level already owned. */
    growth?: number;
}

export function loadProgress(game: string): Progress {
    try {
        const raw = localStorage.getItem(PREFIX + game);
        if (raw) {
            const p = JSON.parse(raw) as Partial<Progress>;
            return { coins: Math.max(0, Math.floor(p.coins ?? 0)), levels: p.levels ?? {} };
        }
    } catch {
        // unavailable or corrupt: start fresh
    }
    return { coins: 0, levels: {} };
}

export function saveProgress(game: string, p: Progress): void {
    try {
        localStorage.setItem(PREFIX + game, JSON.stringify(p));
    } catch {
        // storage unavailable: progress just won't persist
    }
}

export function levelOf(p: Progress, id: string): number {
    return p.levels[id] ?? 0;
}

export function upgradeCost(def: UpgradeDef, level: number): number {
    return Math.round(def.baseCost * Math.pow(def.growth ?? 1.8, level));
}

/** Adds coins to a game's wallet and returns the new balance. */
export function addCoins(game: string, amount: number): number {
    const p = loadProgress(game);
    p.coins += Math.max(0, Math.floor(amount));
    saveProgress(game, p);
    return p.coins;
}

/** A number with a CSS-drawn coin in front (the 🪙 emoji is missing from Windows 10's emoji font). */
export function coinHtml(n: number): string {
    return `<span class="coin-ico" aria-hidden="true"></span>${n}`;
}

/** Sets a wallet line like "(coin) 120 coins". */
export function showWalletIn(el: HTMLElement, game: string): void {
    el.innerHTML = `${coinHtml(loadProgress(game).coins)} coins`;
}

export const SHOP_CSS = `
.upg-shop {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--bg-panel, #1a1633);
    border-radius: var(--radius, 14px);
    z-index: 20;
    padding: 10px;
}
.upg-shop.hidden { display: none; }
.upg-card {
    width: min(100%, 640px);
    max-height: 100%;
    overflow-y: auto;
    padding: 4px 8px;
    text-align: left;
}
.upg-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
}
.upg-head h2 { margin: 0; font-size: 1.2rem; }
.upg-coins { font-weight: bold; color: #fbbf24; white-space: nowrap; }
.coin-ico { display: inline-block; width: 0.85em; height: 0.85em; margin-right: 0.3em; vertical-align: -0.08em; border-radius: 50%; background: radial-gradient(circle at 35% 35%, #fef08a, #facc15 45%, #ca8a04); box-shadow: inset 0 0 0 1.5px #a16207; }
.upg-row {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 2px 10px;
    align-items: center;
    padding: 7px 0;
    border-top: 1px solid rgba(255, 255, 255, 0.08);
}
.upg-name { font-weight: bold; }
.upg-pips { display: inline-flex; gap: 3px; margin-left: 6px; vertical-align: middle; }
.upg-pip { width: 8px; height: 8px; border-radius: 50%; background: rgba(255, 255, 255, 0.18); }
.upg-pip.on { background: #34e5b0; }
.upg-desc { grid-column: 1; font-size: 0.82rem; color: var(--text-secondary, #b8b3d6); }
.upg-buy { grid-column: 2; grid-row: 1 / span 2; margin: 0; min-width: 92px; padding: 0.4em 0.7em; font-size: 0.85rem; }
.upg-buy:disabled { opacity: 0.45; cursor: default; }
.upg-done { display: block; margin: 10px auto 0; }
.wallet-line { color: var(--warning, #fbbf24); font-weight: bold; margin: 0 0 var(--space-xs, 6px); }
.wallet-line:empty { display: none; }
.popup-buttons { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--space-xs, 6px); }
.popup-buttons button { margin: 0; }
`;

export interface UpgradeShop {
    open: () => void;
    close: () => void;
    isOpen: () => boolean;
    /** Current saved progress (re-read from storage). */
    progress: () => Progress;
}

/**
 * Builds a shop overlay inside `host` (normally the game's .canvas-wrap,
 * which is position: relative). `onClose` runs when the player taps Done.
 */
export function createUpgradeShop(
    shadow: ShadowRoot,
    host: HTMLElement,
    opts: { game: string; title: string; upgrades: UpgradeDef[]; onClose?: () => void; onBuy?: () => void; /** Buying every upgrade to the top finishes the game (for the "Fastest finish" leaderboard). */ finishWhenMaxed?: boolean }
): UpgradeShop {
    if (!shadow.querySelector("style[data-upg-shop]")) {
        const style = document.createElement("style");
        style.dataset.upgShop = "";
        style.textContent = SHOP_CSS;
        shadow.appendChild(style);
    }
    const root = document.createElement("div");
    root.className = "upg-shop hidden";
    root.innerHTML = `
        <div class="upg-card" role="dialog" aria-label="${opts.title}">
            <div class="upg-head"><h2>${opts.title}</h2><span class="upg-coins"></span></div>
            <div class="upg-list"></div>
            <button class="upg-done">Done</button>
        </div>`;
    host.appendChild(root);
    const coinsEl = root.querySelector<HTMLSpanElement>(".upg-coins")!;
    const listEl = root.querySelector<HTMLDivElement>(".upg-list")!;

    function draw(): void {
        const p = loadProgress(opts.game);
        coinsEl.innerHTML = coinHtml(p.coins);
        listEl.innerHTML = "";
        for (const def of opts.upgrades) {
            const lvl = levelOf(p, def.id);
            const maxed = lvl >= def.maxLevel;
            const cost = upgradeCost(def, lvl);
            const row = document.createElement("div");
            row.className = "upg-row";
            const pips = Array.from({ length: def.maxLevel }, (_, i) => `<span class="upg-pip${i < lvl ? " on" : ""}"></span>`).join("");
            const now = def.describe(lvl);
            const next = maxed ? "" : ` → ${def.describe(lvl + 1)}`;
            row.innerHTML = `
                <div><span class="upg-name">${def.name}</span><span class="upg-pips">${pips}</span></div>
                <div class="upg-desc">${now}${next}</div>`;
            const btn = document.createElement("button");
            btn.className = "upg-buy";
            btn.innerHTML = maxed ? "Maxed" : coinHtml(cost);
            btn.disabled = maxed || p.coins < cost;
            btn.addEventListener("click", () => {
                const cur = loadProgress(opts.game);
                const l = levelOf(cur, def.id);
                const c = upgradeCost(def, l);
                if (l >= def.maxLevel || cur.coins < c) {
                    playFail();
                    return;
                }
                cur.coins -= c;
                cur.levels[def.id] = l + 1;
                saveProgress(opts.game, cur);
                playSuccess();
                opts.onBuy?.();
                if (opts.finishWhenMaxed && opts.upgrades.every((u) => levelOf(cur, u.id) >= u.maxLevel)) markComplete();
                draw();
            });
            row.appendChild(btn);
            listEl.appendChild(row);
        }
    }

    root.querySelector<HTMLButtonElement>(".upg-done")!.addEventListener("click", () => {
        root.classList.add("hidden");
        opts.onClose?.();
    });

    return {
        open: () => {
            draw();
            root.classList.remove("hidden");
        },
        close: () => root.classList.add("hidden"),
        isOpen: () => !root.classList.contains("hidden"),
        progress: () => loadProgress(opts.game),
    };
}
