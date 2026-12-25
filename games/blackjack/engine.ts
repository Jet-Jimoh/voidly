// Blackjack rules, and how each bot bets and plays in a chip race.

export interface Card { r: number; s: number } // r 1–13, s 0–3
export interface Hand { cards: Card[]; bet: number; doubled?: boolean; done?: boolean; split?: boolean }
export type Move = "hit" | "stand" | "double" | "split";

export const START_CHIPS = 1000;
export const MIN_BET = 25;
export const HANDS = 10;
const DECKS = 4;

export const worth = (c: Card): number => (c.r === 1 ? 11 : Math.min(10, c.r));

export function total(cards: Card[]): { n: number; soft: boolean } {
    let n = 0, aces = 0;
    for (const c of cards) { n += worth(c); if (c.r === 1) aces++; }
    while (n > 21 && aces) { n -= 10; aces--; }
    return { n, soft: aces > 0 };
}
export const isBlackjack = (h: Hand): boolean => h.cards.length === 2 && !h.split && total(h.cards).n === 21;

export function newShoe(rand: () => number = Math.random): Card[] {
    const out: Card[] = [];
    for (let d = 0; d < DECKS; d++) for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) out.push({ r, s });
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}
/** Reshuffle between hands once the shoe runs low. */
export const RESHUFFLE_AT = 60;

export function options(h: Hand, chips: number, hands: number): Move[] {
    const out: Move[] = ["hit", "stand"];
    if (h.cards.length === 2 && chips >= h.bet) {
        out.push("double");
        if (hands === 1 && worth(h.cards[0]) === worth(h.cards[1])) out.push("split");
    }
    return out;
}

/** Chips handed back for a finished hand (the bet was already taken). */
export function payout(h: Hand, dealer: Card[]): number {
    const me = total(h.cards).n, d = total(dealer).n, dealerBj = dealer.length === 2 && d === 21;
    if (me > 21) return 0;
    if (isBlackjack(h)) return dealerBj ? h.bet : Math.floor(h.bet * 2.5);
    if (dealerBj) return 0;
    if (d > 21 || me > d) return h.bet * 2;
    return me === d ? h.bet : 0;
}

/** The standard best play against the dealer's card (dealer stands on all 17s). */
export function bestPlay(h: Hand, up: Card, can: Move[]): Move {
    const d = worth(up), { n, soft } = total(h.cards);
    const dbl = (els: Move): Move => (can.includes("double") ? "double" : els);
    if (can.includes("split")) {
        const v = worth(h.cards[0]);
        if (v === 11 || v === 8) return "split";
        if (v === 9 && d !== 7 && d < 10) return "split";
        if (v === 7 && d <= 7) return "split";
        if (v === 6 && d <= 6) return "split";
        if ((v === 2 || v === 3) && d <= 7) return "split";
        if (v === 4 && (d === 5 || d === 6)) return "split";
    }
    if (soft) {
        if (n >= 19) return "stand";
        if (n === 18) return d >= 3 && d <= 6 ? dbl("stand") : d <= 8 ? "stand" : "hit";
        if (n === 17) return d >= 3 && d <= 6 ? dbl("hit") : "hit";
        if (n >= 15) return d >= 4 && d <= 6 ? dbl("hit") : "hit";
        return d >= 5 && d <= 6 ? dbl("hit") : "hit";
    }
    if (n >= 17) return "stand";
    if (n >= 13) return d <= 6 ? "stand" : "hit";
    if (n === 12) return d >= 4 && d <= 6 ? "stand" : "hit";
    if (n === 11) return d === 11 ? "hit" : dbl("hit");
    if (n === 10) return d <= 9 ? dbl("hit") : "hit";
    if (n === 9) return d >= 3 && d <= 6 ? dbl("hit") : "hit";
    return "hit";
}

export function botMove(h: Hand, up: Card, can: Move[], level: number, rand: () => number = Math.random): Move {
    const { n } = total(h.cards);
    const book = bestPlay(h, up, can);
    // How often this bot remembers the right play, from level 1 up.
    const knows = [0, 0.15, 0.35, 0.55, 0.72, 0.85, 0.94, 1, 1, 1][level - 1];
    if (rand() < knows) return book;
    if (level === 1) return n < 12 || (n < 18 && rand() < 0.5) ? "hit" : n >= 19 || rand() < 0.8 ? "stand" : "hit";
    if (level <= 3) return n < 16 ? "hit" : "stand"; // plays by feel, ignoring the dealer
    return n < 17 ? "hit" : "stand"; // copies the dealer
}

export interface BetSpot { mine: number; theirs: number; /** The other player's bet, if they've already made it. */ theirBet: number | null; handsLeft: number; count: number }

const clampBet = (b: number, chips: number): number => Math.max(Math.min(MIN_BET, chips), Math.min(chips, Math.round(b / MIN_BET) * MIN_BET));

/** One hand's result in bets, roughly as often as each really happens with good play. */
function luck(rand: () => number, edge: number): number {
    const x = rand() - edge;
    return x < 0.045 ? 1.5 : x < 0.1 ? 2 : x < 0.425 ? 1 : x < 0.51 ? 0 : x < 0.96 ? -1 : -2;
}

/** A sound way to bet the rest of the race, used when imagining how it could go. */
function steady(mine: number, theirs: number, left: number, theirBet: number | null): number {
    const gap = theirs - mine;
    if (left <= 1) return gap >= 0 ? gap + (theirBet ?? 100) + MIN_BET : theirBet !== null && -gap > theirBet * 2 ? MIN_BET : Math.max(MIN_BET, (theirBet ?? 100) + gap + MIN_BET);
    if (gap > 0) return Math.max(mine * 0.08, (gap * 1.3) / Math.min(left, 3));
    return MIN_BET * 2;
}

/** Plays out the rest of the race many times for each bet size and keeps the one that wins most. */
function raceBet(q: BetSpot, tries: number, edge: number, rand: () => number): number {
    const gap = q.theirs - q.mine, tb = q.theirBet ?? clampBet(q.theirs * 0.1, q.theirs);
    const ideas = [...new Set([25, 50, 100, 200, 350, q.mine * 0.5, q.mine, gap + MIN_BET, (gap + tb) / 2 + MIN_BET, gap + tb + MIN_BET, tb].map((b) => clampBet(b, q.mine)))].filter((b) => b > 0);
    const wins = ideas.map(() => 0);
    for (let n = 0; n < tries; n++) {
        // Both sit at the same table, so everyone's idea meets the same cards.
        const rolls = Array.from({ length: q.handsLeft * 2 }, (_, k) => luck(rand, k ? 0 : edge));
        ideas.forEach((first, i) => {
            let a = q.mine, b = q.theirs;
            for (let k = 0; k < q.handsLeft && a > 0 && b > 0; k++) {
                const left = q.handsLeft - k;
                const y = k ? clampBet(steady(b, a, left, null), b) : clampBet(tb, b);
                const x = k ? clampBet(steady(a, b, left, k % 2 ? y : null), a) : first;
                a = Math.max(0, a + Math.max(-a, x * rolls[k * 2]));
                b = Math.max(0, b + Math.max(-b, y * rolls[k * 2 + 1]));
            }
            wins[i] += a > b ? 1 : a === b ? 0.5 : 0;
        });
    }
    return ideas[wins.indexOf(Math.max(...wins))];
}

/** `count`: high cards left minus low cards left, per deck; only the top bots use it. */
export function botBet(q: BetSpot, level: number, rand: () => number = Math.random): number {
    const { mine, theirs, handsLeft } = q;
    if (level <= 2) return clampBet(MIN_BET * (1 + Math.floor(rand() * 8)), mine);
    if (level <= 4) return clampBet(mine * 0.1, mine);
    if (level <= 6) {
        const gap = theirs - mine;
        return clampBet(gap > 0 && handsLeft <= 3 ? Math.max(mine * 0.1, gap * 0.8) : mine * 0.1, mine);
    }
    const edge = level >= 9 ? Math.max(-0.03, Math.min(0.03, q.count * 0.006)) : 0;
    return raceBet(q, [30, 120, 400, 1500][level - 7], edge, rand);
}

/** Card-counting tag: low cards leaving the shoe is good news. */
export const tag = (c: Card): number => (worth(c) <= 6 ? 1 : worth(c) >= 10 ? -1 : 0);
