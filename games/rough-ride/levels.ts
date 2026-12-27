import type { CarId } from "./cars";
import { Track } from "./track";

export type WorldId = "meadow" | "canyon" | "frost" | "works" | "void" | "jungle";
export const WORLD_NAMES: Record<WorldId, string> = {
    meadow: "Green Hills", canyon: "Red Canyon", frost: "Frost Peak", works: "Iron Works", void: "The Void", jungle: "Jungle Run",
};

export interface Level {
    name: string;
    world: WorldId;
    tip: string;
    /** Finish within this many seconds for the stopwatch star. */
    par: number;
    /** A special car for this level; everything else is driven in the pickup. */
    car?: CarId;
    cargo?: boolean;
    /** Lower for the moon. */
    gravity?: number;
    build: (t: Track) => Track;
}

/** A dip filled with loose logs, up to road level. */
export function logPit(t: Track, len: number): Track {
    const depth = 1.1, r = 0.5, x0 = t.x + 1, y0 = t.y - depth;
    t.line(1, -depth).flat(len).line(1.4, depth);
    const n = Math.floor(len / (r * 2 + 0.02));
    for (let i = 0; i < n; i++) t.add({ t: "ball", x: x0 + r + 0.02 + i * (len / n), y: y0 + r, r, kind: "log" });
    return t;
}

export function ball(t: Track, dir: 1 | -1): Track {
    return t.add({ t: "pendulum", x: t.x + 2, y: t.y + 8, len: 6.4, r: 0.9, start: dir * 1.1 }).flat(4);
}

export function mill(t: Track, arms: number, speed: number): Track {
    return t.add({ t: "spinner", x: t.x + 3, y: t.y + 4.3, r: 3.9, arms, speed }).flat(6);
}

export const LEVELS: Level[] = [
    {
        name: "First Gear", world: "meadow", par: 16, tip: "Hold → to drive. Ease off when the front wheels lift.",
        build: (t) => t.hills(3, 12, 1.7).flat(4).curve(9, 3.4).flat(3).curve(11, -3.4).hills(3, 9, 1.4).curve(7, 2.6).flat(2).curve(9, -2.6),
    },
    {
        name: "Crate Smash", world: "meadow", par: 15, tip: "Hit the crates with some speed and they splinter.",
        build: (t) => t.bumps(4, 4, 0.45).flat(4).boxes(2, 3).flat(10).curve(8, 2.4).flat(2).boxes(1, 4).flat(9).kick(5, 1.1).boxes(4, 3, "crate", 0.8, 0.8, 5).gap(3, -1.6).flat(12).bumps(3, 4, 0.55).boxes(4, 4).flat(12),
    },
    {
        name: "Tin Can", world: "meadow", par: 14, car: "tank", tip: "Special car: a tank. Slow, but it climbs anything.",
        build: (t) => t.flat(3).steps(4, 2.4, 0.55).flat(3).boxes(2, 3).flat(7).curve(7, -2.2).steps(3, 2.2, 0.5).flat(4),
    },
    {
        name: "Leap Day", world: "meadow", par: 14, tip: "In the air, → lifts the nose and ← drops it.",
        build: (t) => t.flat(6).kick(8, 2.1).arc(8, 1.4).gap(8, -0.3).land(9, -1.8).flat(9).kick(8, 2.8).arc(10, 1.6).gap(10, 0).land(8, -1.5).kick(7, 2).arc(9, 1.6).gap(9, -1).land(11, -3.6).flat(6),
    },
    {
        name: "School Run", world: "meadow", par: 20, car: "bus", tip: "Special car: the school bus. It's long, tall and loves to tip.",
        build: (t) => t.hills(2, 14, 1.4).flat(4).boxes(2, 2).flat(9).curve(9, 2.6).flat(4).bumps(3, 5, 0.35).kick(7, 1.3).arc(5, 1.1).gap(5, -0.5).land(10, -2).hills(2, 12, 1.5).bridge(13).flat(4),
    },
    {
        name: "Drawbridge", world: "meadow", par: 8, tip: "The bridges come down as you get close. Don't rush them.",
        build: (t) => t.flat(4).drawbridge(9).flat(6).hills(1, 9, 1.3).flat(2).drawbridge(11, 0.6).flat(4),
    },
    {
        name: "Balancing Act", world: "meadow", par: 17, tip: "Let the seesaw tip before you roll off.",
        build: (t) => t.flat(2).seesaw(9).flat(7).hills(2, 9, 1.5).seesaw(8, 0.5).flat(4).seesaw(8, 0.6).flat(3).seesaw(12, 0.6).flat(6).curve(9, -3).bumps(2, 4, 0.5),
    },
    {
        name: "Rickety Bridge", world: "meadow", par: 20, tip: "Steady speed. The planks swing.",
        build: (t) => t.curve(8, 2.4).flat(2).bridge(15).flat(6).bumps(2, 4, 0.5).bridge(20, 1.5).flat(4).boxes(1, 3).flat(8).kick(6, 1.6).arc(7, 1.2).gap(7, -0.5).land(8, -2).hills(2, 8, 1.4).bridge(12, 0),
    },
    {
        name: "Stretch It", world: "meadow", par: 8, car: "limo", tip: "Special car: a stretch limo. Mind your belly on the crests.",
        build: (t) => t.hills(2, 11, 1.1).flat(3).kick(5, 0.9).gap(4, -0.6).flat(6).bridge(12).flat(4),
    },
    {
        name: "Hopscotch", world: "meadow", par: 17, tip: "Short hops. Land level and go again.",
        build: (t) => {
            t.flat(4);
            for (const [gap, up] of [[5, 0.3], [6, 0.6], [6, 0.9], [7, 0.4]]) t.kick(5, 1.2).arc(gap, 1.2).gap(gap, up - 0.8).land(6, -0.8).flat(3);
            return t.curve(9, -2).kick(7, 2.4).arc(11, 1.7).gap(11, -1.5).land(10, -2.6);
        },
    },
    {
        name: "One Wheel", world: "meadow", par: 16, car: "unicycle", tip: "Special car: a unicycle. → leans forward, ← leans back. Don't tip over!",
        build: (t) => t.flat(3).bumps(2, 3, 0.35).curve(5, 1).curve(5, -1).bumps(2, 2.5, 0.4).flat(2).bridge(6).flat(1).bumps(1, 2.4, 0.45).flat(2),
    },
    {
        name: "Loop the Loop", world: "canyon", par: 19, tip: "Hit the arrows flat out and don't let go!",
        build: (t) => t.hills(2, 10, 1.6).flat(8).boost(4).loop(3.6).flat(6).kick(6, 1.6).arc(8, 1.3).gap(8, 0).land(9, -1.6).flat(7).boost(5).loop(4.6).flat(5).hills(2, 9, 1.6),
    },
    {
        name: "Trolley Dash", world: "canyon", par: 9, car: "cart", tip: "Special car: a shopping cart. Tiny wheels, big bumps.",
        build: (t) => t.curve(10, -2.5).bumps(4, 3, 0.3).flat(3).seesaw(8).flat(4).kick(5, 1.2).gap(5, -0.8).flat(6),
    },
    {
        name: "Log Jam", world: "canyon", par: 19, tip: "The logs roll under your wheels. Keep some speed.",
        build: (t) => logPit(logPit(logPit(t.curve(8, 2).flat(3), 7).flat(6).hills(1, 9, 1.8), 10).flat(5).curve(9, 3).flat(4), 12).flat(6).curve(12, -5).hills(1, 8, 1.4),
    },
    {
        name: "Car Crusher", world: "canyon", par: 27, car: "monster", tip: "Special car: a monster truck. Crush everything.",
        build: (t) => t.boxes(2, 1, "junk", 2.8, 1).flat(13).boxes(4, 1, "junk", 2.8, 1).flat(19).curve(7, 3).boxes(2, 2, "junk", 2.8, 1).flat(14).bumps(3, 4.5, 1.1).steps(4, 3.5, 0.7).flat(3).kick(6, 1.6).boxes(3, 1, "junk", 2.8, 1, 7).gap(5, -5).flat(19).curve(8, 2.5).curve(8, -2.5),
    },
    {
        name: "Hot Rod Hills", world: "canyon", par: 20, car: "hotrod", tip: "Special car: the hot rod. Feather the gas or it goes over backwards.",
        build: (t) => t.hills(3, 13, 1.6).flat(5).curve(10, 3.5).flat(3).kick(6, 1.4).arc(10, 1.6).gap(10, -0.6).land(10, -3).flat(6).boxes(2, 4).flat(8).hills(2, 11, 2).flat(4).boost(3).kick(7, 2).arc(13, 1.8, 4).gap(13, -1).land(12, -3),
    },
    {
        name: "Human Cannonball", world: "canyon", par: 10, tip: "Roll onto the cannon and hold on. Keep the nose up in the air.",
        build: (t) => t.flat(6).cannon(18, 11).gap(25, 1).land(6, -1).flat(4).cannon(17, 13).gap(24, 3).flat(6),
    },
    {
        name: "Boulder Run", world: "canyon", par: 17, tip: "Don't look back.",
        build: (t) => {
            t.add({ t: "ball", x: -7, y: 4, r: 2, kind: "boulder", trigger: 2.5 });
            return t.curve(18, -5).bumps(3, 5, 0.4).curve(16, -5).flat(4).kick(7, 1.8).arc(8, 1.3).gap(8, -0.6).land(9, -2.4).curve(14, -4).boxes(1, 3).flat(9).bumps(2, 5, 0.5).curve(12, -4).kick(6, 1.4).arc(7, 1.2).gap(7, -1).land(9, -2);
        },
    },
    {
        name: "Loop and Leap", world: "canyon", par: 21, tip: "Come out of the loop and straight off the ramp.",
        build: (t) => t.flat(5).boost(4).loop(3.8).kick(7, 2).arc(11, 1.6).gap(11, -0.4).land(9, -1.8).hills(2, 9, 1.5).boost(5).loop(4.6).kick(7, 2.3).arc(13, 2, 4).gap(13, -0.5).land(11, -2.8).crumble(6).flat(6),
    },
    {
        name: "Crumble Road", world: "canyon", par: 16, tip: "The slabs drop soon after you touch them. Go!",
        build: (t) => t.flat(4).crumble(7).flat(5).crumble(10).flat(4).hills(1, 9, 1.8).crumble(5).flat(3).crumble(6).flat(5).kick(6, 1.5).arc(7, 1.2).gap(7, -0.4).crumble(7).flat(4).hills(1, 8, 1.6).crumble(12),
    },
    {
        name: "Mobile Home", world: "canyon", par: 11, car: "house", tip: "Special car: a whole house. It's very tall. Go gently.",
        build: (t) => t.hills(2, 12, 1.2).flat(3).bridge(10).flat(4).curve(8, 1.6).flat(3).curve(9, -2).flat(4),
    },
    {
        name: "Tower Topple", world: "canyon", par: 17, tip: "Knock the towers down. Watch out for the red ones.",
        build: (t) => t.flat(4).boxes(1, 6).flat(11).curve(8, 2).boxes(2, 5).flat(10).seesaw(9).flat(4).boxes(1, 4).boxes(1, 1, "tnt", 0.8, 0.8, 4).flat(14).kick(6, 1.5).arc(7, 1.2).gap(7, -0.8).land(8, -2).boxes(3, 5).flat(13).bumps(3, 4, 0.5),
    },
    {
        name: "Wobble Walk", world: "canyon", par: 17, car: "unicycle", tip: "Special car: the unicycle again. Slow and steady over the wobbly bits.",
        build: (t) => t.flat(3).bridge(8).bumps(2, 2.5, 0.4).curve(5, 1.2).flat(1).curve(5, -1.2).bumps(2, 2.4, 0.5).flat(1).bumps(2, 2.5, 0.45).curve(4, -0.8).flat(3),
    },
    {
        name: "Black Ice", world: "frost", par: 19, tip: "No grip on blue ice. Carry your speed.",
        build: (t) => t.flat(3).on("ice").hills(2, 12, 1.5).on("dirt").flat(7).boost(3).on("ice").curve(12, 3.6).flat(4).curve(11, -4.6).on("dirt").flat(6).kick(7, 1.8).arc(8, 1.2).gap(8, -0.4).on("ice").land(9, -1.8).hills(2, 9, 1).on("dirt").flat(6).kick(6, 1.5).gap(6, -0.5).on("ice").flat(8).on("dirt").flat(4),
    },
    {
        name: "Couch Potato", world: "frost", par: 10, car: "couch", tip: "Special car: a sofa on wheels. Down the hill we go.",
        build: (t) => t.curve(12, -3).on("ice").curve(10, -2.5).on("dirt").bumps(3, 3.5, 0.35).kick(5, 1.3).gap(6, -1).land(6, -1).flat(4),
    },
    {
        name: "Ice Breaker", world: "frost", par: 19, car: "bike", tip: "Special car: the dirt bike, on ice. Gently!",
        build: (t) => t.flat(3).on("ice").hills(2, 11, 1.3).on("dirt").flat(6).kick(6, 1.8).arc(9, 1.5).gap(9, -0.4).on("ice").land(9, -2).flat(4).on("dirt").flat(6).steps(4, 3, 0.45).flat(3).boost(3).on("ice").curve(12, 3).flat(3).curve(12, -4.8).on("dirt").flat(7).kick(6, 2).arc(10, 1.8).gap(10, -0.6).land(9, -2.4),
    },
    {
        name: "Special Delivery", world: "frost", par: 20, car: "hauler", cargo: true, tip: "Special car: the six-wheeler. Lose two parcels and it's over.",
        build: (t) => t.hills(2, 14, 1.5).flat(4).bridge(13).flat(5).bumps(3, 5, 0.28).curve(12, 3).flat(4).seesaw(11).flat(5).curve(14, -3.5).hills(2, 10, 1),
    },
    {
        name: "Big Wheel", world: "frost", par: 10, car: "trike", tip: "Special car: one huge wheel. It tips forward easily.",
        build: (t) => t.flat(3).steps(3, 3, 0.5).flat(4).kick(6, 1.6).gap(7, -0.6).land(6, -1.6).bumps(3, 3, 0.45).flat(4),
    },
    {
        name: "Wrecking Yard", world: "frost", par: 22, tip: "Wait for each ball to swing clear, then go.",
        build: (t) => ball(ball(ball(ball(t.flat(8), 1).flat(13), -1).flat(8).hills(1, 10, 1.6).flat(5), 1).flat(6).bridge(12).flat(9), -1).flat(10),
    },
    {
        name: "Swing Time", world: "frost", par: 22, tip: "One touch from a ball and you're scrap. Count the swings.",
        build: (t) => ball(ball(ball(ball(ball(t.flat(8), -1).flat(11).bridge(10).flat(7), 1).flat(9), -1).flat(8).curve(9, 2.4).flat(7), 1).flat(9).kick(6, 1.3).arc(6, 1.1).gap(6, -0.5).land(8, -2.2).flat(9), -1).flat(8),
    },
    {
        name: "Bounce House", world: "frost", par: 19, tip: "Springs throw you up. Level out before you land.",
        build: (t) => t.flat(5).spring(11).arc(8, 3, 3, 1).gap(8, 1).flat(13).spring(13).arc(8, 4, 3, 2.5).gap(8, 2.5).flat(14).curve(9, -2.4).spring(12).arc(9, 3.4).gap(9, 0).flat(5).spring(12, 7).arc(10, 3.4, 4, -1).gap(10, -1).flat(14),
    },
    {
        name: "Fragile!", world: "frost", par: 27, car: "hauler", cargo: true, tip: "Special car: the six-wheeler. Lose two parcels and it's over.",
        build: (t) => t.bumps(3, 6, 0.3).flat(4).on("ice").curve(13, 2.6).on("dirt").flat(6).bridge(15).flat(5).seesaw(12).flat(5).hills(2, 13, 1.5).lift(11, 2.5, 8).flat(8).crumble(6).flat(4).curve(15, -4).bumps(2, 6, 0.35),
    },
    {
        name: "Going Up", world: "works", par: 29, tip: "Stop on the lift and it will carry you.",
        build: (t) => t.flat(4).lift(8, 4.5, 7.4).flat(10).curve(8, -1.5).lift(17, 0, 7, 3.2).flat(8).kick(6, 1.4).arc(7, 1.2).gap(7, -0.4).land(8, -1.4).flat(6).lift(14, 5, 7, 3.2).flat(6).curve(12, -5),
    },
    {
        name: "Tank Trap", world: "works", par: 11, car: "tank", tip: "Special car: the tank. Time the arms, then crawl.",
        build: (t) => mill(t.flat(6), 1, 0.7).crumble(5).flat(4).steps(3, 2.2, 0.5).flat(3),
    },
    {
        name: "Heavy Lifting", world: "works", par: 34, car: "monster", tip: "Special car: the monster truck. Crush, ride, repeat.",
        build: (t) => t.boxes(2, 1, "junk", 2.8, 1).flat(13).lift(9, 4, 8.4).boxes(3, 1, "junk", 2.8, 1, 5).flat(20).lift(18, 1.5, 8, 3.2).flat(8).bumps(3, 4.5, 1.1).kick(6, 1.6).boxes(2, 2, "junk", 2.8, 1, 8).gap(6, -5).flat(19).curve(9, 3).flat(3).curve(9, -3),
    },
    {
        name: "Windmills", world: "works", par: 24, tip: "Watch the arms and time your dash.",
        build: (t) => mill(mill(mill(t.flat(9), 1, 0.9).flat(13).hills(1, 10, 1.6).flat(6), 1, -0.7).flat(12).boxes(1, 3).flat(9), 2, 0.6).flat(10).bridge(12),
    },
    {
        name: "Castle Gate", world: "works", par: 13, car: "house", tip: "Special car: the house. Wait for the drawbridge, then ride the lift.",
        build: (t) => t.flat(4).drawbridge(9, 0, 18).flat(6).lift(9, 3.5, 8.4, 2.4).flat(6),
    },
    {
        name: "Mill Town", world: "works", par: 25, tip: "Windmills and falling floors. Wait first, then don't stop.",
        build: (t) => mill(mill(mill(t.flat(8), 1, 0.8).flat(9).crumble(7).flat(9), 1, 0.9).flat(8).kick(6, 1.4).arc(6, 1.1).gap(6, -0.6).land(8, -2).flat(9), 1, -0.7).flat(5).crumble(8).flat(6).hills(1, 9, 1.6),
    },
    {
        name: "Short Fuse", world: "works", par: 19, tip: "Red crates explode. Hit them fast and level.",
        build: (t) => t.boxes(1, 1, "tnt").flat(12).boxes(2, 2, "crate").boxes(1, 1, "tnt", 0.8, 0.8, 4).flat(14).curve(7, 2.4).flat(4).bridge(12).flat(6).boxes(3, 2, "crate").boxes(1, 2, "tnt", 0.8, 0.8, 5).flat(14).kick(5, 1.2).gap(5, -1.5).boxes(1, 1, "tnt", 0.8, 0.8, 8).flat(16).hills(1, 9, 1.7).boxes(2, 1, "tnt").flat(10),
    },
    {
        name: "Chain Reaction", world: "works", par: 15, car: "bus", tip: "Special car: the bus. Every blast gives you a shove.",
        build: (t) => t.boxes(1, 1, "tnt").flat(13).boxes(1, 1, "tnt").boxes(2, 2, "crate", 0.8, 0.8, 4).boxes(1, 1, "tnt", 0.8, 0.8, 7).flat(17).curve(10, 2.4).flat(5).bridge(13).flat(7).boxes(4, 2).boxes(1, 1, "tnt", 0.8, 0.8, 6).flat(18).hills(1, 12, 1.5).boxes(2, 1, "tnt").flat(13),
    },
    {
        name: "Wheelie Works", world: "works", par: 25, car: "bike", tip: "Special car: the dirt bike. Go easy on the gas.",
        build: (t) => t.bumps(4, 3.5, 0.55).steps(5, 3, 0.45).flat(4).kick(6, 2).arc(9, 1.8).gap(9, -0.5).land(9, -2.6).flat(5).seesaw(7).flat(5).kick(6, 2.4).arc(11, 2).gap(11, -0.5).land(10, -2.8).bumps(3, 4, 0.6).curve(8, 3).flat(2).kick(5, 1.5).arc(9, 2).gap(9, -2).land(9, -3),
    },
    {
        name: "Contraption Alley", world: "works", par: 27, tip: "Stop on the X and the crane lifts you. Fans float you across. Hold on!",
        build: (t) => t.flat(5).crane(9).flat(9).fans(13, 0.5, 3).flat(8).cannon(15, 10).gap(19, 0).land(6, -1).flat(14).lift(10, 3, 7).flat(5).drawbridge(9).flat(6),
    },
    {
        name: "Fan Club", world: "works", par: 32, tip: "Hit the fan pits with some speed and glide. Wait on the X for the crane.",
        build: (t) => t.flat(8).fans(11, 0, 2).flat(6).fans(17, 1, 3).flat(28).crane(10, 1.5).flat(7).fans(21, -1, 4).flat(20).crane(12).flat(6),
    },
    {
        name: "Rocket Canyon", world: "void", par: 16, car: "rocket", tip: "Special car: the rocket car. Hold SPACE to fly the big gaps.",
        build: (t) => t.flat(14).kick(9, 2.5).arc(22, 4, 5).gap(22, 0).land(12, -2.5).flat(14).kick(9, 3).arc(28, 5, 6, 1).gap(28, 1).land(14, -3).flat(5).loop(4.6).flat(24).kick(8, 2.6).arc(20, 4, 5, -1).gap(20, -1).land(12, -2),
    },
    {
        name: "Moonwalk", world: "void", par: 13, car: "moon", gravity: 4.5, tip: "Special car: a moon buggy, in low gravity. Long, floaty jumps.",
        build: (t) => t.flat(5).kick(6, 1.5).gap(14, -0.5).flat(4).bumps(3, 4, 0.6).kick(5, 1.8).gap(18, 0.5).land(6, -1).flat(4),
    },
    {
        name: "Bus to Nowhere", world: "void", par: 22, car: "bus", tip: "Special car: a flying bus. Hit the arrows and hold on.",
        build: (t) => t.flat(8).boost(5).kick(9, 2).arc(14, 2, 4).gap(14, -1).land(13, -3).hills(2, 13, 1.6).seesaw(13).flat(8).boost(5).kick(9, 2.3).arc(17, 2.4, 5).gap(17, -1.5).land(15, -3.6).flat(6).crumble(8).flat(6),
    },
    {
        name: "Cannon Limo", world: "void", par: 11, car: "limo", tip: "Special car: the limo, fired from a cannon. Level out to land.",
        build: (t) => t.flat(6).cannon(19, 10.5, 4).gap(24, 0).land(8, -1).flat(3).drawbridge(10, 0, 18).flat(6),
    },
    {
        name: "Rocket Rings", world: "void", par: 24, car: "rocket", tip: "Special car: the rocket. Save some jet for the last gap.",
        build: (t) => t.flat(12).loop(4.2).flat(6).loop(5.2).flat(22).kick(9, 2.6).arc(24, 4, 5).gap(24, 0).land(12, -2.6).flat(18).loop(5.6).flat(24).kick(9, 3).arc(26, 5, 6).gap(26, -1).land(14, -3),
    },
    {
        name: "Double Trouble", world: "void", par: 25, tip: "Two loops, then a leap. Full throttle.",
        build: (t) => t.flat(6).boost(5).loop(3.8).flat(4).boost(5).loop(4.8).flat(4).boost(3).kick(7, 2.4).arc(14, 2.2, 4).gap(14, -0.5).land(11, -2.8).crumble(8).flat(6).hills(2, 8, 1.7).spring(11).arc(8, 3).gap(8, 0).flat(10).boost(5).loop(4.2).flat(4),
    },
    {
        name: "Hot Rod Heaven", world: "void", par: 21, car: "hotrod", tip: "Special car: the hot rod. Big air, small steering.",
        build: (t) => t.hills(2, 13, 1.8).flat(6).bumps(3, 4, 0.5).flat(4).boost(5).kick(8, 2.4).arc(15, 2, 4).gap(15, -0.8).land(12, -3).flat(5).crumble(9).flat(7).kick(7, 1.8).arc(12, 1.8, 4).gap(12, 0.5).land(10, -2).hills(3, 11, 1.7),
    },
    {
        name: "The Gauntlet", world: "void", par: 38, tip: "Everything at once. Good luck!",
        build: (t) => {
            t.flat(4).boxes(2, 3).flat(9).seesaw(8).flat(6).crumble(7).flat(6).boost(5).loop(4).flat(5).bridge(14).flat(6);
            ball(t, 1).flat(10).kick(7, 1.8).arc(8, 1.4).gap(8, -0.3).land(9, -1.8);
            logPit(t.flat(6), 7).flat(6).spring(11).arc(8, 4.4).gap(8, 0).flat(11).lift(12, 4, 7).flat(8);
            return mill(t, 1, 0.9).flat(8).boxes(1, 1, "tnt").flat(12).kick(7, 2).arc(10, 1.8).gap(10, -1).land(12, -4);
        },
    },
    {
        name: "Vine Valley", world: "jungle", par: 20, tip: "Welcome to the jungle. Rope bridges and fallen logs ahead.",
        build: (t) => logPit(t.hills(2, 12, 1.6).flat(4).bridge(14).flat(6), 8).flat(5).curve(9, 2.6).flat(3).bridge(16, -1).flat(6).hills(2, 10, 1.4).kick(6, 1.5).arc(8, 1.3).gap(8, -0.6).land(9, -2).flat(4),
    },
    {
        name: "Monkey Business", world: "jungle", par: 21, tip: "Seesaws over the swamp. Wait for each one to tip.",
        build: (t) => t.flat(4).seesaw(9).flat(6).bridge(11).flat(4).seesaw(10, 0.5).flat(5).hills(1, 10, 1.6).seesaw(9).flat(3).seesaw(10, -0.5).flat(6).bumps(3, 4, 0.5).bridge(13).flat(4),
    },
    {
        name: "Temple Steps", world: "jungle", par: 19, car: "tank", tip: "Special car: the tank. Up the temple steps and through the crates.",
        build: (t) => t.flat(4).steps(5, 2.4, 0.55).flat(3).boxes(2, 3).flat(8).steps(4, 2.2, 0.6).flat(4).curve(10, -4).boxes(3, 2).flat(9),
    },
    {
        name: "River Ferry", world: "jungle", par: 30, tip: "Stop on each raft and it carries you over the river.",
        build: (t) => logPit(t.flat(5).lift(13, 0, 7, 3).flat(7), 8).flat(6).lift(16, 0.5, 7, 3.4).flat(8).hills(1, 10, 1.2).flat(6).lift(12, 0, 7, 3).flat(6),
    },
    {
        name: "Idol Run", world: "jungle", par: 18, tip: "You took the idol. Now drive!",
        build: (t) => {
            t.add({ t: "ball", x: -7, y: 4, r: 2.2, kind: "boulder", trigger: 2.5 });
            return t.curve(16, -5).bumps(3, 5, 0.4).curve(12, -4).flat(3).crumble(7).flat(4).curve(14, -5).kick(7, 1.6).arc(8, 1.3).gap(8, -0.8).land(9, -2.4).curve(12, -4).bridge(12, -0.5).flat(6).curve(10, -3);
        },
    },
    {
        name: "Bounce Jungle", world: "jungle", par: 21, tip: "Mushroom springs! Keep the nose level in the air.",
        build: (t) => t.flat(5).spring(11).arc(8, 3).gap(8, 0.5).flat(12).hills(1, 10, 1.4).spring(12).arc(9, 3.6).gap(9, 1.5).flat(13).curve(9, -2.4).spring(11).arc(8, 3).gap(8, -0.5).flat(10).bridge(12).flat(4),
    },
    {
        name: "Jungle Express", world: "jungle", par: 22, car: "bus", tip: "Special car: the bus. The bridges come down for you, so don't rush.",
        build: (t) => t.hills(2, 14, 1.3).flat(6).drawbridge(10).flat(8).bridge(13).flat(6).curve(10, 2.2).flat(4).drawbridge(11, 0.4).flat(6).bumps(3, 5, 0.3).flat(4).curve(10, -2.6),
    },
    {
        name: "Ruins Rumble", world: "jungle", par: 22, car: "monster", tip: "Special car: the monster truck. Old ruins, red crates. Smash on through.",
        build: (t) => t.boxes(2, 3).flat(10).boxes(2, 1, "junk", 2.8, 1).flat(14).boxes(1, 1, "tnt").flat(12).curve(8, 2.5).steps(3, 3.4, 0.7).flat(3).boxes(3, 3, "crate", 0.8, 0.8, 3).flat(10).kick(6, 1.6).boxes(2, 1, "junk", 2.8, 1, 7).gap(5, -4).flat(18).boxes(1, 2, "tnt").flat(12),
    },
    {
        name: "Canopy Jets", world: "jungle", par: 20, car: "rocket", tip: "Special car: the rocket. Fly over the treetops. Save some jet!",
        build: (t) => t.flat(12).kick(9, 2.6).arc(20, 4, 5).gap(20, 0).land(10, -2).flat(10).boost(4).loop(4.4).flat(8).boost(4).flat(4).kick(9, 2.4).arc(15, 3.4, 5).gap(15, -0.5).land(18, -1.5).flat(12).kick(8, 2.2).arc(18, 4, 5, -2).gap(18, -2).land(12, -2.5),
    },
    {
        name: "Lost Temple", world: "jungle", par: 40, tip: "The final run. Everything the jungle has.",
        build: (t) => {
            t.flat(4).bridge(12).flat(6).seesaw(9).flat(5).steps(3, 2.6, 0.5).flat(4).boxes(2, 3).flat(10);
            logPit(t, 8).flat(6).spring(11).arc(8, 3).gap(8, 0.5).flat(12).lift(13, 0, 7, 3).flat(9);
            ball(t, 1).flat(9).crumble(7).flat(5).boost(5).loop(4.2).flat(8).bridge(10).flat(6);
            return t.flat(12).curve(14, -2.5).flat(4);
        },
    },
];

export function buildTrack(level: Level): Track {
    return level.build(new Track()).finish().sprinkle();
}
