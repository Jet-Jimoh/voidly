// Player-made levels: the road pieces the level builder offers, and how a
// list of them becomes a real level.

import type { RideLevel, RidePart, RidePiece } from "../../model/level.model";
import { carById } from "./cars";
import { ball, logPit, mill, type Level } from "./levels";
import { Track } from "./track";

interface Piece { name: string; icon: string; group: "Road" | "Tricks" | "Obstacles" | "Rides"; build: (t: Track, s: 1 | 2 | 3) => Track }

/** Picks the small, medium or large value. */
const by = (s: 1 | 2 | 3, ...v: [number, number, number]): number => v[s - 1];

export const PIECES: Record<RidePiece, Piece> = {
    flat: { name: "Flat road", icon: "🛣️", group: "Road", build: (t, s) => t.flat(by(s, 8, 16, 28)) },
    hill: { name: "Hills", icon: "⛰️", group: "Road", build: (t, s) => t.hills(by(s, 1, 2, 3), 12, by(s, 1.4, 1.8, 2.2)) },
    bumps: { name: "Bumps", icon: "🐪", group: "Road", build: (t, s) => t.bumps(by(s, 3, 4, 5), 5, by(s, 0.35, 0.6, 0.9)).flat(3) },
    up: { name: "Uphill", icon: "↗️", group: "Road", build: (t, s) => t.curve(by(s, 10, 14, 19), by(s, 2.2, 4, 6)).flat(3) },
    down: { name: "Downhill", icon: "↘️", group: "Road", build: (t, s) => t.curve(by(s, 10, 14, 19), -by(s, 2.2, 4, 6)).flat(3) },
    steps: { name: "Steps", icon: "🪜", group: "Road", build: (t, s) => t.steps(by(s, 3, 4, 5), 3.5, by(s, 0.4, 0.55, 0.7)).flat(4) },

    boost: { name: "Boost pad", icon: "⏩", group: "Tricks", build: (t, s) => t.boost(by(s, 2, 3, 5)).flat(2) },
    jump: {
        name: "Jump", icon: "🛫", group: "Tricks", build: (t, s) =>
            s === 1 ? t.kick(6, 1.4).arc(5, 1.3).gap(5, -0.6).land(8, -1).flat(4)
                : s === 2 ? t.flat(5).kick(7, 2).arc(9, 1.6).gap(9, -1).land(9, -2).flat(5)
                    : t.flat(4).boost(3).kick(7, 2).arc(13, 1.8, 4).gap(13, -1).land(12, -3).flat(6),
    },
    loop: { name: "Loop", icon: "🎢", group: "Tricks", build: (t, s) => t.boost(4).loop(by(s, 3.2, 3.8, 4.6)).flat(4) },
    spring: { name: "Spring", icon: "🦘", group: "Tricks", build: (t, s) => t.flat(4).spring(by(s, 9, 11, 13)).arc(8, by(s, 2.2, 3, 4), 3, by(s, 0, 1, 2.5)).gap(by(s, 6, 8, 8), by(s, 0, 1, 2.5)).flat(12) },

    bridge: { name: "Rope bridge", icon: "🌉", group: "Obstacles", build: (t, s) => t.flat(3).bridge(by(s, 7, 10, 14)).flat(4) },
    crumble: { name: "Crumbling road", icon: "🧱", group: "Obstacles", build: (t, s) => t.flat(3).crumble(by(s, 4, 6, 9)).flat(5) },
    seesaw: { name: "Seesaw", icon: "⚖️", group: "Obstacles", build: (t, s) => t.flat(3).seesaw(by(s, 7, 9, 11)).flat(5) },
    drawbridge: { name: "Drawbridge", icon: "🏰", group: "Obstacles", build: (t, s) => t.flat(6).drawbridge(by(s, 7, 9, 12)).flat(5) },
    logs: { name: "Log pit", icon: "🪵", group: "Obstacles", build: (t, s) => logPit(t.flat(2), by(s, 5, 8, 12)).flat(4) },
    crates: { name: "Crates", icon: "📦", group: "Obstacles", build: (t, s) => t.flat(3).boxes(by(s, 1, 2, 3), by(s, 2, 3, 4)).flat(12) },
    tnt: { name: "TNT", icon: "🧨", group: "Obstacles", build: (t, s) => t.flat(4).boxes(s, 1, "tnt").flat(14) },
    junk: { name: "Junk cars", icon: "🚗", group: "Obstacles", build: (t, s) => t.flat(3).boxes(by(s, 1, 2, 4), 1, "junk", 2.8, 1).flat(by(s, 9, 12, 18)) },
    ball: {
        name: "Wrecking ball", icon: "🎳", group: "Obstacles", build: (t, s) => {
            t.flat(3);
            for (let i = 0; i < s; i++) ball(t, i % 2 ? -1 : 1).flat(5);
            return t;
        },
    },
    mill: { name: "Windmill", icon: "🎡", group: "Obstacles", build: (t, s) => mill(t.flat(3), s, by(s, 0.9, 0.8, 0.7)).flat(5) },

    lift: { name: "Lift up", icon: "🛗", group: "Rides", build: (t, s) => t.flat(4).lift(by(s, 8.4, 8.4, 8.8), by(s, 2.5, 4.5, 7), 7.8, by(s, 2.4, 2.8, 3.6)).flat(7) },
    ferry: { name: "Ferry", icon: "⛴️", group: "Rides", build: (t, s) => t.flat(4).lift(by(s, 13, 17, 22), 0, 7.4, by(s, 2.8, 3.2, 4)).flat(7) },
    cannon: {
        name: "Cannon", icon: "💥", group: "Rides", build: (t, s) =>
            t.flat(6).cannon(by(s, 15, 18, 20), by(s, 10, 11, 13)).gap(by(s, 19, 25, 32), by(s, 0, 1, 1)).land(6, -1).flat(12),
    },
    crane: { name: "Magnet crane", icon: "🧲", group: "Rides", build: (t, s) => t.flat(6).crane(by(s, 7, 9, 13)).flat(9) },
    fans: { name: "Giant fans", icon: "🌬️", group: "Rides", build: (t, s) => t.flat(6).fans(by(s, 9, 13, 17), 0.5, by(s, 2, 3, 4)).flat(9) },
};

/** Lays the pieces on a track; `each` hears where every one starts and ends. */
function lay(t: Track, parts: RidePart[], each?: (i: number, x0: number, x1: number) => void): Track {
    let ice = false;
    const surface = (want: boolean): void => {
        if (want === ice) return;
        ice = want;
        t.on(want ? "ice" : "dirt");
    };
    parts.forEach((part, i) => {
        surface(!!part.ice);
        const x0 = t.x;
        PIECES[part.p].build(t, part.s);
        each?.(i, x0, t.x);
    });
    surface(false);
    return t;
}

/** Where each piece sits along the road. */
export function partSpans(parts: RidePart[]): { x0: number; x1: number }[] {
    const out: { x0: number; x1: number }[] = [];
    lay(new Track(), parts, (_, x0, x1) => out.push({ x0, x1 }));
    return out;
}

/** A player-made level, ready to drive. */
export function customLevel(name: string, data: RideLevel): Level {
    return {
        name,
        world: data.world,
        car: data.car,
        tip: carById(data.car).boost ? "Hold SPACE for the jet." : "Hold → to drive, ← to reverse.",
        // The stopwatch star: a little slower than the maker's best run.
        par: data.time ? Math.ceil(data.time * 1.15) : 0,
        ...(data.moon ? { gravity: 4.5 } : {}),
        build: (t) => lay(t, data.parts),
    };
}
