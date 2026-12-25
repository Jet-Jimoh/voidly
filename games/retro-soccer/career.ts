// Club career: three divisions, a league table, a transfer market and
// training. Pure data, saved between visits.

import type { Side, Stats } from "./match";

export interface Pro { name: string; stats: Stats }
export interface Row { name: string; color: string; color2: string; power: number; p: number; w: number; d: number; l: number; gf: number; ga: number }
export interface Career {
    club: string;
    color: string;
    color2: string;
    squad: Pro[]; // 7, in formation order
    coins: number;
    division: number; // 3 is the bottom, 1 the top
    season: number;
    round: number;
    table: Row[]; // you are always row 0
    market: (Pro & { role: number; price: number })[];
    trophies: number;
    stadium: number;
}

export const ROLES = ["GK", "DF", "DF", "MF", "MF", "MF", "FW"];
export const KITS: [string, string][] = [["#ef4444", "#ffffff"], ["#3b82f6", "#ffffff"], ["#22c55e", "#fde047"], ["#facc15", "#1e293b"], ["#a855f7", "#ffffff"], ["#f97316", "#1e293b"], ["#f8fafc", "#1e293b"], ["#14b8a6", "#f8fafc"]];
export const DIVISIONS = ["", "Premier Division", "Second Division", "Third Division"];
export const TEAMS = 8;
export const ROUNDS = (TEAMS - 1) * 2;
export const STADIUM_COST = [0, 400, 900, 1800, 3500];

const FIRST = ["Ace", "Bruno", "Cal", "Dax", "Eli", "Finn", "Gus", "Hugo", "Ivo", "Jude", "Kai", "Leo", "Milo", "Nico", "Otto", "Pax", "Remy", "Sol", "Theo", "Vito", "Zeke", "Ravi", "Omar", "Kofi", "Yuki", "Andre"];
const LAST = ["Stone", "Marsh", "Vega", "Holt", "Frost", "Lane", "Cruz", "Bell", "Novak", "Reyes", "Okoro", "Silva", "Berg", "Moss", "Pike", "Quinn", "Rossi", "Tanaka", "Wolfe", "Adler", "Diallo", "Kane", "Mendes", "Sato"];
const TOWNS = ["Harbour", "Northgate", "Ironside", "Redhill", "Lakeview", "Oldtown", "Riverside", "Summit", "Eastbrook", "Foxley", "Granite", "Seaford", "Westmoor", "Kingsbridge", "Ashford", "Coldwater", "Stonebury", "Brightwell"];
const TAILS = ["United", "City", "Rovers", "Athletic", "Town", "Wanderers", "FC"];

const rnd = (n: number): number => Math.floor(Math.random() * n);
const pick = <T>(a: T[]): T => a[rnd(a.length)];
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

export const rating = (s: Stats): number => (s.pace + s.shot + s.pass + s.tackle) / 4;
export const squadRating = (c: Career): number => c.squad.reduce((a, p) => a + rating(p.stats), 0) / c.squad.length;

/** A player around `level` (1–10), better at the things his position needs. */
export function makePro(role: number, level: number): Pro {
    const roll = (bonus: number): number => clamp(Math.round(level + bonus + (Math.random() - 0.5) * 2.4), 1, 10);
    const line = ROLES[role];
    return {
        name: `${pick(FIRST)} ${pick(LAST)}`,
        stats: {
            pace: roll(line === "GK" ? -1.5 : 0),
            shot: roll(line === "FW" ? 1.2 : line === "MF" ? 0 : -1.5),
            pass: roll(line === "MF" ? 1 : 0),
            tackle: roll(line === "GK" ? 1.2 : line === "DF" ? 1.2 : line === "FW" ? -1.5 : 0),
        },
    };
}

const basePower = (division: number): number => [0, 7, 5, 3][division];

function makeTable(c: Career): Row[] {
    const names = new Set<string>();
    while (names.size < TEAMS - 1) names.add(`${pick(TOWNS)} ${pick(TAILS)}`);
    const row = (name: string, color: string, color2: string, power: number): Row => ({ name, color, color2, power, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 });
    const kits = KITS.filter((k) => k[0] !== c.color);
    return [
        row(c.club, c.color, c.color2, 0),
        ...[...names].map((n, i) => row(n, ...kits[i % kits.length], basePower(c.division) + (i - 3) * 0.32)),
    ];
}

export function refreshMarket(c: Career): void {
    c.market = Array.from({ length: 4 }, () => {
        const role = rnd(7), pro = makePro(role, clamp(basePower(c.division) + 0.4 + Math.random() * 2.2, 2, 10)), r = rating(pro.stats);
        return { ...pro, role, price: Math.round((40 + Math.pow(r, 2.35) * 4.2) / 10) * 10 };
    });
}

export function newCareer(club: string, kit: [string, string]): Career {
    const c: Career = {
        club, color: kit[0], color2: kit[1], squad: ROLES.map((_, i) => makePro(i, 3.2)), coins: 150,
        division: 3, season: 1, round: 0, table: [], market: [], trophies: 0, stadium: 1,
    };
    c.table = makeTable(c);
    refreshMarket(c);
    return c;
}

/** Circle method: every team meets every other twice. Returns pairs of row numbers. */
export function fixtures(round: number): [number, number][] {
    const n = TEAMS, r = round % (n - 1), flip = round >= n - 1;
    const ring = Array.from({ length: n - 1 }, (_, i) => ((i + r) % (n - 1)) + 1);
    const order = [0, ...ring], out: [number, number][] = [];
    for (let i = 0; i < n / 2; i++) {
        const a = order[i], b = order[n - 1 - i];
        out.push(flip ? [b, a] : [a, b]);
    }
    return out;
}

export function opponent(c: Career): Row {
    const [a, b] = fixtures(c.round).find((f) => f.includes(0))!;
    return c.table[a === 0 ? b : a];
}

export function sideOf(row: Row): Side {
    return { name: row.name, color: row.color, color2: row.color2, players: ROLES.map((_, i) => makePro(i, row.power)) };
}

export function mySide(c: Career): Side {
    return { name: c.club, color: c.color, color2: c.color2, players: c.squad };
}

function record(a: Row, b: Row, ga: number, gb: number): void {
    for (const [r, f, g] of [[a, ga, gb], [b, gb, ga]] as const) {
        r.p++;
        r.gf += f;
        r.ga += g;
        if (f > g) r.w++;
        else if (f < g) r.l++;
        else r.d++;
    }
}

const points = (r: Row): number => r.w * 3 + r.d;
export const standings = (c: Career): Row[] => [...c.table].sort((a, b) => points(b) - points(a) || b.gf - b.ga - (a.gf - a.ga) || b.gf - a.gf || a.name.localeCompare(b.name));
export const pointsOf = points;

export interface Payday { coins: number; season?: { place: number; move: "up" | "down" | "stay"; champion: boolean; prize: number } }

/** Books your result, plays the rest of the round and pays you. */
export function finishRound(c: Career, mine: number, theirs: number): Payday {
    for (const [a, b] of fixtures(c.round)) {
        const A = c.table[a], B = c.table[b];
        if (a === 0 || b === 0) {
            const foe = a === 0 ? B : A;
            record(c.table[0], foe, mine, theirs);
        } else {
            const goals = (edge: number): number => { let g = 0; for (let i = 0; i < 5; i++) if (Math.random() < 0.28 + edge * 0.07) g++; return g; };
            record(A, B, goals(A.power - B.power + 0.5), goals(B.power - A.power));
        }
    }
    const tier = 4 - c.division;
    let coins = (mine > theirs ? 90 : mine === theirs ? 45 : 20) * tier + mine * 8 + c.stadium * 15 * tier;
    c.round++;
    refreshMarket(c);
    const out: Payday = { coins };
    if (c.round >= ROUNDS) {
        const place = standings(c).findIndex((r) => r === c.table[0]) + 1;
        const champion = place === 1 && c.division === 1;
        const move = place <= 2 && c.division > 1 ? "up" : place >= 7 && c.division < 3 ? "down" : "stay";
        const prize = Math.max(0, 9 - place) * 60 * tier;
        coins += prize;
        if (champion) c.trophies++;
        if (move === "up") c.division--;
        if (move === "down") c.division++;
        c.season++;
        c.round = 0;
        c.table = makeTable(c);
        refreshMarket(c);
        out.season = { place, move, champion, prize };
    }
    c.coins += coins;
    out.coins = coins;
    return out;
}

export const trainCost = (level: number): number => 15 + level * level * 5;
