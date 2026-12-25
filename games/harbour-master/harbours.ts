// The five harbours of Harbour Master: land shapes, berth spots along the
// quays and the lanes ships come in on. The world is 560 × 560.

export const W = 560;
export const H = 560;

export type Cargo = "box" | "fuel" | "fish" | "folk" | "cars";
export const CARGO: Record<Cargo, { name: string; color: string; kind: Kind }> = {
    box: { name: "Containers", color: "#e2483d", kind: "big" },
    fuel: { name: "Fuel", color: "#f0a020", kind: "big" },
    fish: { name: "Fish", color: "#14a39a", kind: "small" },
    folk: { name: "Passengers", color: "#8b5cf6", kind: "mid" },
    cars: { name: "Cars", color: "#3f9b3a", kind: "mid" },
};
export const CARGOS = Object.keys(CARGO) as Cargo[];

export type Kind = "small" | "mid" | "big";
export const KIND: Record<Kind, { r: number; speed: number; unload: number; pay: number; name: string }> = {
    small: { r: 11, speed: 0.95, unload: 5, pay: 18, name: "trawler" },
    mid: { r: 13.5, speed: 0.75, unload: 7, pay: 28, name: "ferry" },
    big: { r: 16, speed: 0.55, unload: 9, pay: 40, name: "freighter" },
};

export type Pt = [number, number];
/** A berth: a point on the quay edge and the way out to sea from it. */
export interface Berth { x: number; y: number; nx: number; ny: number }
export interface Entry { x: number; y: number; a: number }
export interface Harbour {
    id: string;
    name: string;
    blurb: string;
    price: number;
    pay: number; // pay multiplier
    land: Pt[][];
    berths: Berth[];
    start: [number, Cargo][]; // berths already built when you buy it
    entries: Entry[];
}

const UP = -Math.PI / 2, DOWN = Math.PI / 2, RIGHT = 0, LEFT = Math.PI;
const rock = (x: number, y: number, r: number): Pt[] => Array.from({ length: 9 }, (_, k) => {
    const a = (k / 9) * Math.PI * 2, rr = r * (0.8 + ((k * 37) % 5) * 0.08);
    return [x + Math.cos(a) * rr, y + Math.sin(a) * rr] as Pt;
});

export const HARBOURS: Harbour[] = [
    {
        id: "cove", name: "Little Cove", blurb: "A quiet fishing quay to learn the ropes.", price: 0, pay: 1,
        land: [[[0, 0], [560, 0], [560, 150], [0, 150]], rock(440, 390, 26)],
        berths: [80, 190, 300, 410, 500].map((x) => ({ x, y: 150, nx: 0, ny: 1 })),
        start: [[0, "box"], [2, "fish"]],
        entries: [{ x: 120, y: 560, a: UP }, { x: 300, y: 560, a: UP }, { x: 0, y: 330, a: RIGHT }, { x: 560, y: 290, a: LEFT }],
    },
    {
        id: "river", name: "River Mouth", blurb: "Quays on both banks and boats coming down the river.", price: 700, pay: 1.35,
        land: [[[0, 0], [220, 0], [220, 280], [0, 280]], [[340, 0], [560, 0], [560, 280], [340, 280]]],
        berths: [
            { x: 60, y: 280, nx: 0, ny: 1 }, { x: 160, y: 280, nx: 0, ny: 1 }, { x: 400, y: 280, nx: 0, ny: 1 }, { x: 500, y: 280, nx: 0, ny: 1 },
            { x: 220, y: 90, nx: 1, ny: 0 }, { x: 220, y: 200, nx: 1, ny: 0 }, { x: 340, y: 145, nx: -1, ny: 0 },
        ],
        start: [[0, "box"], [3, "fuel"], [5, "fish"]],
        entries: [{ x: 140, y: 560, a: UP }, { x: 420, y: 560, a: UP }, { x: 280, y: 0, a: DOWN }, { x: 0, y: 430, a: RIGHT }, { x: 560, y: 440, a: LEFT }],
    },
    {
        id: "island", name: "Island Port", blurb: "An island in the bay with berths all round it. Mind the rocks.", price: 2000, pay: 1.7,
        land: [[[0, 0], [560, 0], [560, 110], [0, 110]], [[200, 290], [360, 290], [385, 330], [360, 370], [200, 370], [175, 330]], rock(90, 460, 22), rock(480, 470, 20)],
        berths: [
            ...[90, 210, 350, 470].map((x) => ({ x, y: 110, nx: 0, ny: 1 })),
            { x: 240, y: 290, nx: 0, ny: -1 }, { x: 320, y: 290, nx: 0, ny: -1 }, { x: 240, y: 370, nx: 0, ny: 1 }, { x: 320, y: 370, nx: 0, ny: 1 },
        ],
        start: [[0, "box"], [3, "folk"], [6, "fish"]],
        entries: [{ x: 190, y: 560, a: UP }, { x: 380, y: 560, a: UP }, { x: 0, y: 220, a: RIGHT }, { x: 560, y: 210, a: LEFT }, { x: 0, y: 380, a: RIGHT }],
    },
    {
        id: "fjord", name: "Deep Fjord", blurb: "One long winding channel into a busy basin. Big ships, big pay.", price: 4800, pay: 2.2,
        land: [
            [[0, 0], [200, 0], [200, 200], [150, 330], [110, 560], [0, 560]],
            [[360, 0], [560, 0], [560, 560], [300, 560], [330, 420], [400, 300], [360, 200]],
            [[200, 0], [360, 0], [360, 70], [200, 70]],
        ],
        berths: [
            { x: 235, y: 70, nx: 0, ny: 1 }, { x: 325, y: 70, nx: 0, ny: 1 }, { x: 200, y: 140, nx: 1, ny: 0 }, { x: 360, y: 150, nx: -1, ny: 0 },
            { x: 383, y: 258, nx: -0.93, ny: 0.37 }, { x: 175, y: 265, nx: 0.93, ny: 0.36 },
        ],
        start: [[0, "box"], [1, "fuel"], [2, "cars"]],
        entries: [{ x: 170, y: 560, a: UP }, { x: 250, y: 560, a: UP }],
    },
    {
        id: "terminal", name: "Grand Terminal", blurb: "The big one: a long quay, a pier down the middle and ships from every side.", price: 10000, pay: 2.8,
        land: [[[0, 0], [560, 0], [560, 120], [0, 120]], [[250, 120], [310, 120], [310, 330], [250, 330]]],
        berths: [
            ...[60, 160, 400, 500].map((x) => ({ x, y: 120, nx: 0, ny: 1 })),
            { x: 250, y: 185, nx: -1, ny: 0 }, { x: 250, y: 280, nx: -1, ny: 0 }, { x: 310, y: 185, nx: 1, ny: 0 }, { x: 310, y: 280, nx: 1, ny: 0 },
            { x: 280, y: 330, nx: 0, ny: 1 },
        ],
        start: [[0, "box"], [3, "fuel"], [4, "folk"], [7, "cars"]],
        entries: [{ x: 80, y: 560, a: UP }, { x: 280, y: 560, a: UP }, { x: 480, y: 560, a: UP }, { x: 0, y: 300, a: RIGHT }, { x: 0, y: 470, a: RIGHT }, { x: 560, y: 320, a: LEFT }, { x: 560, y: 470, a: LEFT }],
    },
];

export function inPoly(x: number, y: number, poly: Pt[]): boolean {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

export const onLand = (h: Harbour, x: number, y: number): boolean => h.land.some((p) => inPoly(x, y, p));
