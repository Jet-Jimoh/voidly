// The ten regulars at Game Night. Every game has all ten; how each one plays
// a particular game is up to that game's own bot code, by level.

import { getBotLevel, getRecord, setBotLevel } from "./ranks";

export interface Bot { level: number; name: string; icon: string; rating: number; about: string }

export const BOTS: Bot[] = [
    { level: 1, name: "Pip", icon: "🐣", rating: 300, about: "Brand new. Mostly guesses." },
    { level: 2, name: "Biscuit", icon: "🐶", rating: 500, about: "Keen, but easily distracted." },
    { level: 3, name: "Marlow", icon: "🐸", rating: 700, about: "Knows the rules, misses the traps." },
    { level: 4, name: "Juniper", icon: "🐰", rating: 900, about: "Careful, with the odd slip." },
    { level: 5, name: "Otto", icon: "🦊", rating: 1100, about: "Steady. Punishes big mistakes." },
    { level: 6, name: "Sable", icon: "🐺", rating: 1300, about: "Plans ahead and rarely slips." },
    { level: 7, name: "Vesper", icon: "🦉", rating: 1500, about: "Sees most of what you see." },
    { level: 8, name: "Magnus", icon: "🐻", rating: 1700, about: "Thinks hard about every turn." },
    { level: 9, name: "Isolde", icon: "🦅", rating: 1900, about: "Hardly ever wrong." },
    { level: 10, name: "The Void", icon: "🌌", rating: 2150, about: "Takes its time. Good luck." },
];

export const botAt = (level: number): Bot => BOTS[Math.max(1, Math.min(BOTS.length, Math.round(level) || 1)) - 1];

// Luck evens things out in these: the best bot still loses plenty, so it isn't
// worth as many points and the weakest isn't worth as few.
const LUCK: Record<string, number> = { uno: 0.4, blackjack: 0.35, battleship: 0.5 };

/** What beating this bot at this game is worth. */
export function botRating(game: string, level: number): number {
    const squeeze = LUCK[game];
    const r = botAt(level).rating;
    return squeeze ? Math.round(1000 + (r - 1000) * squeeze) : r;
}

/** Old Easy/Medium/Hard win counts carry on under the closest bot. */
export function tallyName(level: number): string {
    return level === 2 ? "easy" : level === 5 ? "medium" : level === 7 ? "hard" : `bot${level}`;
}

/** The bot nearest your rating that you haven't beaten yet (or just the nearest). */
export function suggestedLevel(game: string): number {
    const { r, beat } = getRecord(game === "chess" ? "chess" : "game-night", game);
    const near = BOTS.map((b) => ({ b, gap: Math.abs(botRating(game, b.level) - r) + (beat & (1 << (b.level - 1)) ? 130 : 0) }));
    return near.sort((a, b) => a.gap - b.gap)[0].b.level;
}

/**
 * Turns `row` into the opponent picker: ‹ 🦊 Otto · Level 5 ›. Returns a
 * function that shows a given level. Remembers your last pick per game.
 */
export function wireBotPicker(row: HTMLElement, game: string, onSelect: (level: number) => void): { level: number; set(level: number): void } {
    row.classList.add("bot-picker");
    row.innerHTML = `
        <button type="button" class="mode-btn bot-step" aria-label="Easier opponent">‹</button>
        <div class="bot-card"><span class="bot-icon"></span><span class="bot-text"><b></b><small></small></span></div>
        <button type="button" class="mode-btn bot-step" aria-label="Harder opponent">›</button>`;
    const [down, up] = row.querySelectorAll("button");
    const icon = row.querySelector<HTMLElement>(".bot-icon")!, name = row.querySelector("b")!, about = row.querySelector("small")!;
    const api = {
        level: getBotLevel(game) ?? suggestedLevel(game),
        set(level: number): void {
            const b = botAt(level);
            api.level = b.level;
            const beaten = getRecord("game-night", game).beat & (1 << (b.level - 1));
            icon.textContent = b.icon;
            name.textContent = `${b.name} · Level ${b.level}${beaten ? " ★" : ""}`;
            about.textContent = b.about;
            down.disabled = b.level === 1;
            up.disabled = b.level === BOTS.length;
        },
    };
    const move = (by: number): void => {
        api.set(api.level + by);
        setBotLevel(game, api.level);
        onSelect(api.level);
    };
    down.addEventListener("click", () => move(-1));
    up.addEventListener("click", () => move(1));
    api.set(api.level);
    return api;
}
