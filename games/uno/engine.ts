// Uno rules and the bots' card sense, with no drawing in it.

export type Color = "r" | "y" | "g" | "b";
export type Face = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "skip" | "rev" | "+2" | "wild" | "+4";
export interface Card { id: number; c: Color | null; f: Face }

export const COLORS: Color[] = ["r", "y", "g", "b"];
export const COLOR_NAME: Record<Color, string> = { r: "red", y: "yellow", g: "green", b: "blue" };
export const HAND = 7;

export interface Game {
    hands: Card[][];
    draw: Card[];
    pile: Card[];
    /** The colour in force (matters after a wild). */
    color: Color;
    turn: number;
    dir: 1 | -1;
    /** Cards the next player owes, from +2s and +4s. */
    owed: number;
    /** House rule: answer a +2 with a +2, or a +4 with a +4. */
    stacking: boolean;
    /** The card just drawn, if the player may still play it. */
    drew: number | null;
    /** Who is down to one card and hasn't said so. */
    silent: number | null;
    winner: number | null;
    /** Colours each player has shown they didn't have, forgotten once they draw a lot. */
    lacks: Record<Color, boolean>[];
}

export function deck(): Card[] {
    const out: Card[] = [];
    const add = (c: Color | null, f: Face): void => { out.push({ id: out.length, c, f }); };
    for (const c of COLORS) {
        add(c, "0");
        for (const f of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "skip", "rev", "+2"] as Face[]) { add(c, f); add(c, f); }
    }
    for (let i = 0; i < 4; i++) { add(null, "wild"); add(null, "+4"); }
    return out;
}

export function shuffle<T>(a: T[], rand: () => number = Math.random): T[] {
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

const noLacks = (): Record<Color, boolean> => ({ r: false, y: false, g: false, b: false });

export function deal(players: number, stacking: boolean, first: number, rand: () => number = Math.random): Game {
    const draw = shuffle(deck(), rand);
    const hands = Array.from({ length: players }, () => draw.splice(0, HAND));
    // Always start on a plain number, so nobody is punished before playing.
    const i = draw.findIndex((c) => c.f.length === 1);
    const top = draw.splice(i, 1)[0];
    return { hands, draw, pile: [top], color: top.c!, turn: first, dir: 1, owed: 0, stacking, drew: null, silent: null, winner: null, lacks: hands.map(noLacks) };
}

export const top = (g: Game): Card => g.pile[g.pile.length - 1];
export const nextOf = (g: Game, from = g.turn, steps = 1): number => {
    const n = g.hands.length;
    return (((from + g.dir * steps) % n) + n) % n;
};

export function canPlay(g: Game, c: Card): boolean {
    if (g.drew !== null && c.id !== g.drew) return false;
    if (g.owed) return g.stacking && c.f === top(g).f;
    return c.c === null || c.c === g.color || c.f === top(g).f;
}
export const playable = (g: Game): Card[] => g.hands[g.turn].filter((c) => canPlay(g, c));

/** Hands out cards, reshuffling the played pile when the draw pile runs dry. */
export function give(g: Game, who: number, n: number, rand: () => number = Math.random): Card[] {
    const got: Card[] = [];
    while (got.length < n) {
        if (!g.draw.length) {
            if (g.pile.length < 2) break;
            const last = g.pile.pop()!;
            g.draw = shuffle(g.pile, rand);
            g.pile = [last];
        }
        got.push(g.draw.pop()!);
    }
    g.hands[who].push(...got);
    if (g.silent === who && g.hands[who].length > 1) g.silent = null;
    if (got.length) g.lacks[who] = noLacks();
    return got;
}

/** Plays a card for whoever's turn it is, then moves the turn on. */
export function play(g: Game, id: number, pick?: Color): Card {
    const hand = g.hands[g.turn], card = hand.splice(hand.findIndex((c) => c.id === id), 1)[0];
    g.pile.push(card);
    g.color = card.c ?? pick ?? "r";
    g.drew = null;
    if (!hand.length) { g.winner = g.turn; return card; }
    let steps = 1;
    if (card.f === "skip") steps = 2;
    else if (card.f === "rev") {
        g.dir = -g.dir as 1 | -1;
        if (g.hands.length === 2) steps = 2; // with two, it works like a skip
    } else if (card.f === "+2" || card.f === "+4") g.owed += card.f === "+2" ? 2 : 4;
    g.turn = nextOf(g, g.turn, steps);
    return card;
}

/** Draws for the turn: everything owed (which ends the turn), or one card (which may be played). */
export function drawTurn(g: Game, rand: () => number = Math.random): Card[] {
    const who = g.turn;
    if (g.owed) {
        const got = give(g, who, g.owed, rand);
        g.owed = 0;
        g.turn = nextOf(g);
        return got;
    }
    const color = g.color, got = give(g, who, 1, rand);
    // Everyone just saw this player had nothing in this colour.
    g.lacks[who][color] = true;
    if (got.length && canPlay({ ...g, drew: got[0].id }, got[0])) g.drew = got[0].id;
    else g.turn = nextOf(g);
    return got;
}
export function pass(g: Game): void {
    g.drew = null;
    g.turn = nextOf(g);
}

// ---------------------------------------------------------------------------
// Bots
// ---------------------------------------------------------------------------

export interface Choice { card: Card | null; color?: Color }

interface Skill { /** Chance of playing any legal card. */ slip: number; wilds: boolean; watch: boolean; sims: number; /** Chance of forgetting to call Uno, and of spotting that you did. */ forget: number; spot: number }
export const SKILL: Skill[] = [
    { slip: 1, wilds: false, watch: false, sims: 0, forget: 0.6, spot: 0.1 },
    { slip: 0.6, wilds: false, watch: false, sims: 0, forget: 0.45, spot: 0.25 },
    { slip: 0.3, wilds: false, watch: false, sims: 0, forget: 0.3, spot: 0.4 },
    { slip: 0.15, wilds: true, watch: false, sims: 0, forget: 0.2, spot: 0.55 },
    { slip: 0.05, wilds: true, watch: false, sims: 0, forget: 0.12, spot: 0.7 },
    { slip: 0, wilds: true, watch: true, sims: 0, forget: 0.07, spot: 0.8 },
    { slip: 0, wilds: true, watch: true, sims: 12, forget: 0.03, spot: 0.9 },
    { slip: 0, wilds: true, watch: true, sims: 40, forget: 0.01, spot: 0.95 },
    { slip: 0, wilds: true, watch: true, sims: 110, forget: 0, spot: 1 },
    { slip: 0, wilds: true, watch: true, sims: 300, forget: 0, spot: 1 },
];

function bestColor(hand: Card[], g: Game, watch: boolean): Color {
    const next = g.lacks[nextOf(g)];
    let best: Color = "r", top2 = -1;
    for (const c of COLORS) {
        const s = hand.filter((x) => x.c === c).length * 2 + (watch && next[c] ? 1.5 : 0);
        if (s > top2) { top2 = s; best = c; }
    }
    return best;
}

/** One sensible card without looking ahead. */
function ruleOfThumb(g: Game, wilds: boolean, watch: boolean): Choice {
    const hand = g.hands[g.turn], options = playable(g);
    if (!options.length) return { card: null };
    const next = g.hands[nextOf(g)].length, count = (c: Color): number => hand.filter((x) => x.c === c).length;
    let best = options[0], top2 = -Infinity;
    for (const c of options) {
        let s = 0;
        if (c.c === null) s = wilds ? -6 : 4;
        else {
            s = count(c.c) * 1.2; // stay in the colour you hold most of
            if (c.f === "skip" || c.f === "rev" || c.f === "+2") s += 1;
        }
        // Someone about to go out: hit them with everything.
        if (watch && next <= 2) s += c.f === "+4" ? 16 : c.f === "+2" ? 12 : c.f === "skip" || (c.f === "rev" && g.hands.length === 2) ? 10 : 0;
        if (watch && c.c && g.lacks[nextOf(g)][c.c]) s += 2.5;
        if (s > top2) { top2 = s; best = c; }
    }
    return { card: best, color: best.c ? undefined : bestColor(hand, g, watch) };
}

const copy = (g: Game): Game => ({ ...g, hands: g.hands.map((h) => h.slice()), draw: g.draw.slice(), pile: g.pile.slice(), lacks: g.lacks.map((l) => ({ ...l })) });

/** Deals the cards this player can't see at random, respecting what others have shown they lack. */
function imagine(g: Game, me: number, rand: () => number): Game {
    const s = copy(g);
    const pool = shuffle([...s.draw, ...s.hands.flatMap((h, i) => (i === me ? [] : h))], rand);
    s.hands = s.hands.map((h, i) => {
        if (i === me) return h;
        const out: Card[] = [];
        for (let n = 0; n < h.length; n++) {
            let k = pool.length - 1;
            for (let t = 0; t < 6 && pool[k].c && s.lacks[i][pool[k].c!]; t++) k = Math.floor(rand() * pool.length);
            out.push(pool.splice(k, 1)[0]);
        }
        return out;
    });
    s.draw = pool;
    return s;
}

function playOut(g: Game, me: number, rand: () => number): number {
    for (let n = 0; n < 90 && g.winner === null; n++) {
        const c = ruleOfThumb(g, true, true);
        if (c.card) play(g, c.card.id, c.color);
        else if (g.drew !== null) pass(g);
        else drawTurn(g, rand);
    }
    if (g.winner !== null) return g.winner === me ? 1 : 0;
    const mine = g.hands[me].length;
    return g.hands.every((h, i) => i === me || h.length > mine) ? 0.6 : 0.2;
}

/** What this bot does on its turn. `card: null` means draw (or keep what it just drew). */
export function botChoice(g: Game, level: number, rand: () => number = Math.random): Choice {
    const skill = SKILL[level - 1], options = playable(g), hand = g.hands[g.turn], me = g.turn;
    if (!options.length) return { card: null };
    if (rand() < skill.slip) {
        const card = options[Math.floor(rand() * options.length)];
        return { card, color: COLORS[Math.floor(rand() * 4)] };
    }
    const quick = ruleOfThumb(g, skill.wilds, skill.watch);
    if (!skill.sims) return quick;

    // Try each different idea in many imagined deals and keep the one that wins most.
    const ideas: Choice[] = [];
    const known = new Set<string>();
    for (const card of options) {
        if (card.c) {
            if (known.has(card.c + card.f)) continue;
            known.add(card.c + card.f);
            ideas.push({ card });
        } else {
            if (known.has(card.f)) continue;
            known.add(card.f);
            const held = COLORS.filter((c) => hand.some((x) => x.c === c));
            for (const color of held.length ? held : [COLORS[0]]) ideas.push({ card, color });
        }
    }
    if (ideas.length === 1 && !g.owed && ideas[0].card!.c) return ideas[0];
    ideas.push({ card: null });
    const wins: number[] = ideas.map((i) => (i.card === quick.card && i.color === quick.color ? 0.4 : 0));
    const stop = Date.now() + 700;
    for (let n = 0; n < skill.sims && Date.now() < stop; n++) {
        // The same imagined deal for every idea, so luck cancels out.
        const world = imagine(g, me, rand);
        ideas.forEach((idea, i) => {
            const s = copy(world);
            if (idea.card) play(s, idea.card.id, idea.color);
            else if (s.drew !== null) pass(s);
            else drawTurn(s, rand);
            wins[i] += playOut(s, me, rand);
        });
    }
    return ideas[wins.indexOf(Math.max(...wins))];
}
