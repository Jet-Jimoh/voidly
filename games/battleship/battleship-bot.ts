// Where the enemy fires. Low levels guess; the middle ones chase a hit and
// follow its line; the top ones weigh up every way the ships still afloat
// could be lying and fire where most of them overlap.

/** What the bot is allowed to know about each of your squares. */
export type Seen = "unknown" | "miss" | "hit" | "sunk";

const N = 10;
interface Skill { /** Chance each shot is thought through. */ hunt: number; line: number; parity: number; weigh: number }
const SKILL: Skill[] = [
    { hunt: 0, line: 0, parity: 0, weigh: 0 },
    { hunt: 0.45, line: 0, parity: 0, weigh: 0 },
    { hunt: 0.85, line: 0.2, parity: 0, weigh: 0 },
    { hunt: 1, line: 0.7, parity: 0, weigh: 0 },
    { hunt: 1, line: 1, parity: 0.5, weigh: 0 },
    { hunt: 1, line: 1, parity: 1, weigh: 0.15 },
    { hunt: 1, line: 1, parity: 1, weigh: 0.45 },
    { hunt: 1, line: 1, parity: 1, weigh: 0.75 },
    { hunt: 1, line: 1, parity: 1, weigh: 0.93 },
    { hunt: 1, line: 1, parity: 1, weigh: 1 },
];

const inside = (r: number, c: number): boolean => r >= 0 && r < N && c >= 0 && c < N;

export function pickShot(seen: Seen[][], afloat: number[], level: number, rand: () => number = Math.random): [number, number] {
    const skill = SKILL[level - 1];
    const open: [number, number][] = [], hits: [number, number][] = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        if (seen[r][c] === "unknown") open.push([r, c]);
        else if (seen[r][c] === "hit") hits.push([r, c]);
    }
    const any = (list: [number, number][]): [number, number] => list[Math.floor(rand() * list.length)];
    if (rand() < skill.weigh) {
        const w = weights(seen, afloat, hits.length > 0);
        let top = 0, best: [number, number][] = [];
        for (const [r, c] of open) {
            // Between equals, nudge towards the spots that split up open water.
            if (w[r][c] > top) { top = w[r][c]; best = [[r, c]]; } else if (w[r][c] === top && top > 0) best.push([r, c]);
        }
        if (best.length) return any(best);
    }
    if (hits.length && rand() < skill.hunt) {
        if (rand() < skill.line) {
            // Two hits in a row point at the ends of the ship.
            const ends: [number, number][] = [];
            for (const [r, c] of hits) for (const [dr, dc] of [[0, 1], [1, 0]]) {
                if (!inside(r + dr, c + dc) || seen[r + dr][c + dc] !== "hit") continue;
                for (const s of [-1, 1]) {
                    let y = r, x = c;
                    while (inside(y, x) && seen[y][x] === "hit") { y += dr * s; x += dc * s; }
                    if (inside(y, x) && seen[y][x] === "unknown") ends.push([y, x]);
                }
            }
            if (ends.length) return any(ends);
        }
        const beside = hits.flatMap(([r, c]) => ([[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]] as [number, number][]).filter(([y, x]) => inside(y, x) && seen[y][x] === "unknown"));
        if (beside.length) return any(beside);
    }
    const even = open.filter(([r, c]) => (r + c) % 2 === 0);
    return any(rand() < skill.parity && even.length ? even : open);
}

/** For each square, how many ways a ship still afloat could cover it. */
function weights(seen: Seen[][], afloat: number[], chasing: boolean): number[][] {
    const w = Array.from({ length: N }, () => Array<number>(N).fill(0));
    for (const size of afloat) for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) for (const [dr, dc] of [[0, 1], [1, 0]]) {
        if (!inside(r + dr * (size - 1), c + dc * (size - 1))) continue;
        let found = 0, ok = true;
        for (let k = 0; k < size && ok; k++) {
            const s = seen[r + dr * k][c + dc * k];
            if (s === "miss" || s === "sunk") ok = false;
            else if (s === "hit") found++;
        }
        // While a ship is wounded, only placements that explain a hit matter.
        if (!ok || (chasing && !found) || found === size) continue;
        const value = chasing ? 12 ** (found - 1) : 1;
        for (let k = 0; k < size; k++) if (seen[r + dr * k][c + dc * k] === "unknown") w[r + dr * k][c + dc * k] += value;
    }
    return w;
}
