// One flight, from the runway to the gate. Everything about it is plain data,
// so a reload can carry on where it was, and it can be run without a screen.
//
// Lengths inside the plane are in "steps": the tail is at x = 0 and the nose
// at the right. Outside, height goes from 0 (ground) to 100, and things ahead
// are measured in seconds of flying.

import { HAIRS, SKINS, cityOf, planeOf, type Airline, type Crowd, type Job, type Offer, type Part } from "./data";

export type Item = "drink" | "meal" | "blanket" | "bag" | "toy" | "tools" | "rubbish";
export const ITEMS: Record<Item, { icon: string; name: string }> = {
    drink: { icon: "🥤", name: "drink" }, meal: { icon: "🍱", name: "meal" }, blanket: { icon: "🧣", name: "blanket" },
    bag: { icon: "🤢", name: "sick bag" }, toy: { icon: "🧸", name: "toy" }, tools: { icon: "🧰", name: "toolbox" },
    rubbish: { icon: "🥡", name: "rubbish" },
};
export type Need = Exclude<Item, "tools"> | "calm";
export const NEED_ICON: Record<Need, string> = { drink: "🥤", meal: "🍱", blanket: "🧣", bag: "🤢", toy: "🧸", calm: "😨", rubbish: "🥡" };

export interface Passenger { x: number; skin: string; hair: string; shirt: string; kid: boolean; mood: number; need: Need | null; left: number; full: number; wait: number; happy: number; blanket: boolean; /** Has finished a drink or meal and will want it taken away. */ litter?: boolean }
export type FaultKind = "engine" | "power" | "toilet" | "leak";
export const FAULTS: Record<FaultKind, { icon: string; name: string; warn: string }> = {
    engine: { icon: "🔥", name: "Engine", warn: "Engine overheating! We're slowing down" },
    power: { icon: "⚡", name: "Power", warn: "Power cut! The galley is dark" },
    toilet: { icon: "🚽", name: "Toilet", warn: "The toilet is blocked" },
    leak: { icon: "💨", name: "Leak", warn: "Air leak! Fly low until it's patched" },
};
export interface Fault { kind: FaultKind; x: number; fix: number; age: number }
export type HazardKind = "storm" | "birds" | "plane" | "wind";
export interface Hazard { kind: HazardKind; /** Seconds ahead. */ x: number; y: number; r: number; hit: boolean; warned: boolean; dodge: number }
export interface Helper { name: string; job: Job; skill: number; x: number; carry: Item | null; aim: number; busy: number; skin: string; hair: string }

export type Phase = "ready" | "roll" | "cruise" | "land" | "stop" | "over";
export interface Flight {
    v: 1; phase: Phase; t: number; offer: Offer; from: string; plane: string; seats: number;
    len: number; /** Where things are along the plane. */ galley: number; toolbox: number; toilet: number; panel: number; engine: number; seat: number;
    /** Takeoff: speed, and where on the runway. */ speed: number; run: number; rotated: number;
    done: number; total: number; y: number; vy: number;
    seated: boolean; x: number; face: number; walk: number | null; goal: Goal | null; hold: number; carry: Item[]; room: number;
    belts: boolean; people: Passenger[]; faults: Fault[]; ahead: Hazard[]; crew: Helper[];
    nextHazard: number; nextFault: number; shake: number; warnedLanding: boolean;
    parts: Record<Part, number>; tips: number; served: number; missed: number; hits: number;
    /** Landing: seconds to the runway's start, tries so far, and how it went. */ dist: number; touch: number; onGrass: boolean; landing: string; rounds: number;
    up: Airline["up"]; bold: number;
    /** Flew into the ground: 1 on the way, 2 coming in to land. */
    crashed?: 1 | 2;
    /** The "too low" warning has been given for this dip. */
    lowWarned?: boolean;
}
export type Goal = { kind: "pick"; item: Item } | { kind: "serve"; i: number } | { kind: "fix"; fault: FaultKind } | { kind: "sit" } | { kind: "bin" };
export interface Input { up: boolean; down: boolean; left: boolean; right: boolean; act: boolean }
export type Note = { text: string; tone: "good" | "bad" | "info"; sound?: "pop" | "good" | "bad" | "ding" | "boom" };

const ROW = 46, SHIRTS = ["#e4572e", "#2e86ab", "#76b041", "#f2c14e", "#8e5bb5", "#e98a9c", "#3fb8af", "#5b6b7d"];
export const RUNWAY = 7.5, ROTATE = [0.62, 0.86], STRIP = 5;
/** How fast a landing plane comes down by itself. */
export const SINK = 5.5;
/** Everyone asks a little less often on a big plane, or there'd be no keeping up. */
const crowded = (seats: number): number => (seats / 8) ** 0.75;
const rest = (f: Flight): number => rnd(15, 34) * crowded(f.seats);
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
const any = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

/** Where along the plane each galley item is kept. */
export const SHELF: Item[] = ["drink", "meal", "blanket", "bag", "toy"];
export const shelfX = (f: Flight, i: Item): number => (i === "tools" ? f.toolbox : f.galley + SHELF.indexOf(i) * 27);
/** The trash can, just past the galley shelves. */
export const binX = (f: Flight): number => f.galley + 5 * 27 + 2;

export function newFlight(a: Airline, offer: Offer): Flight {
    const plane = planeOf(a.plane), seats = plane.seats;
    const toilet = 110, toolbox = 158, galley = 205, first = galley + 5 * 27 + 22, end = first + seats * ROW;
    const kids = offer.crowd === "family" ? 0.6 : 0.14;
    const secs = 62 + Math.min(80, offer.km ** 0.55 * 0.9);
    return {
        v: 1, phase: "ready", t: 0, offer, from: a.at, plane: a.plane, seats, len: end + 150, galley, toolbox, toilet, panel: end + 18, engine: (first + end) / 2, seat: end + 72,
        speed: 0, run: 0, rotated: 0, done: 0, total: secs, y: 0, vy: 0,
        seated: true, x: end + 72, face: 1, walk: null, goal: null, hold: 0, carry: [], room: 2 + a.up.tray,
        belts: true, people: Array.from({ length: seats }, (_, i) => ({
            x: first + 18 + i * ROW, skin: any(SKINS), hair: any(HAIRS), shirt: any(SHIRTS), kid: Math.random() < kids,
            mood: 78, need: null, left: 0, full: 1, wait: rnd(4, 26) * crowded(seats), happy: 0, blanket: false,
        })),
        faults: [], ahead: [], crew: a.crew.map((c, i) => ({ name: c.name, job: c.job, skill: c.skill, x: c.job === "copilot" ? end + 104 : c.job === "mechanic" ? toolbox : galley + 40 + i * 30, carry: null, aim: -1, busy: 0, skin: c.skin, hair: c.hair })),
        nextHazard: 9, nextFault: rnd(18, 40), shake: 0, warnedLanding: false,
        parts: { ...a.parts }, tips: 0, served: 0, missed: 0, hits: 0, dist: 0, touch: 0, onGrass: false, landing: "", rounds: 0,
        up: { ...a.up }, bold: a.flights,
    };
}

const has = (f: Flight, k: FaultKind): boolean => f.faults.some((x) => x.kind === k);
export const rating = (f: Flight): number => Math.max(0, Math.min(5, f.people.reduce((a, p) => a + p.mood, 0) / f.people.length / 20));
const calm = (f: Flight, by: number): void => f.people.forEach((p) => { p.mood = Math.max(0, Math.min(100, p.mood + by)); });

/** What walking up to something and pressing the button would do, if anything. */
export function goalNear(f: Flight): Goal | null {
    const options: [number, Goal][] = [
        ...f.faults.map((x): [number, Goal] => [x.x, { kind: "fix", fault: x.kind }]),
        ...f.people.flatMap((p, i): [number, Goal][] => (p.need ? [[p.x, { kind: "serve", i }]] : [])),
        ...[...SHELF, "tools" as Item].map((item): [number, Goal] => [shelfX(f, item), { kind: "pick", item }]),
        [binX(f), { kind: "bin" }],
        [f.seat, { kind: "sit" }],
    ];
    const near = options.filter(([x]) => Math.abs(x - f.x) < 24).sort((a, b) => Math.abs(a[0] - f.x) - Math.abs(b[0] - f.x));
    return near[0]?.[1] ?? null;
}
export const goalX = (f: Flight, g: Goal): number => (g.kind === "pick" ? shelfX(f, g.item) : g.kind === "serve" ? f.people[g.i].x : g.kind === "fix" ? f.faults.find((x) => x.kind === g.fault)?.x ?? f.x : g.kind === "bin" ? binX(f) : f.seat);

export function leaveSeat(f: Flight): void {
    if (f.phase !== "cruise" || !f.seated) return;
    f.seated = false;
    f.x = f.seat - 30;
    f.face = -1;
}
export function goTo(f: Flight, g: Goal): void {
    if (f.seated) leaveSeat(f);
    if (f.seated) return;
    f.goal = g;
    f.walk = goalX(f, g);
    f.hold = 0;
}

export function step(f: Flight, dt: number, input: Input, note: (n: Note) => void): void {
    if (f.phase === "over") return;
    f.t += dt;
    f.shake = Math.max(0, f.shake - dt * 1.6);
    if (f.phase === "ready") { if (input.up || input.act) f.phase = "roll"; return; }
    if (f.phase === "roll") return takeoff(f, dt, input, note);
    if (f.phase === "stop") {
        f.speed = Math.max(0, f.speed - dt * 0.28);
        f.run += f.speed * dt;
        if (f.speed <= 0) f.phase = "over";
        return;
    }
    if (f.phase === "land") land(f, dt, input, note);
    else cruise(f, dt, input, note);
    cabin(f, dt, input, note);
}

function takeoff(f: Flight, dt: number, input: Input, note: (n: Note) => void): void {
    if (f.y > 0) {
        f.y += dt * 12;
        f.run += dt;
        if (f.y > 45) {
            f.phase = "cruise";
            f.vy = 0;
            f.belts = false;
            note({ text: "We're up! Leave your seat to look after the cabin", tone: "good", sound: "ding" });
        }
        return;
    }
    f.speed = Math.min(1, f.speed + dt * 0.19);
    f.run += f.speed * dt;
    // The up key also starts the engines, so ignore it until it's been let go.
    if (!input.up) f.rotated = 1;
    if (input.up && f.rotated && f.speed > 0.25) {
        if (f.speed < ROTATE[0]) {
            f.parts.wings = Math.max(0, f.parts.wings - 5);
            f.shake = 0.6;
            f.speed -= 0.14;
            f.rotated = 0;
            calm(f, -4);
            note({ text: "Too slow to lift! The tail scraped the runway", tone: "bad", sound: "bad" });
            return;
        }
        const clean = f.speed <= ROTATE[1];
        f.y = 0.5;
        calm(f, clean ? 5 : 0);
        note({ text: clean ? "Lovely takeoff" : "Airborne", tone: clean ? "good" : "info", sound: clean ? "good" : "pop" });
    } else if (f.run > RUNWAY * 0.62) {
        f.y = 0.5;
        f.parts.wheels = Math.max(0, f.parts.wheels - 8);
        f.shake = 1;
        calm(f, -10);
        note({ text: "Off the end of the runway! That scared everyone", tone: "bad", sound: "boom" });
    }
}

/** Moves the plane up or down; shared by cruising and landing. */
function steer(f: Flight, dt: number, up: boolean, down: boolean, power: number): void {
    const grip = 0.6 + (f.parts.wings / 100) * 0.4;
    f.vy += ((up ? 1 : 0) - (down ? 1 : 0)) * power * grip * dt;
    f.vy *= Math.exp(-dt * 1.5);
}

function cruise(f: Flight, dt: number, input: Input, note: (n: Note) => void): void {
    const plane = planeOf(f.plane), pilot = f.crew.find((c) => c.job === "copilot"), weather = f.offer.weather;
    let up = false, down = false;
    if (f.seated) { up = input.up; down = input.down; }
    else {
        // The co-pilot steers around what they've noticed; autopilot alone just holds level.
        const threat = f.ahead.find((h) => h.kind !== "wind" && !h.hit && h.x > -0.4 && h.x < 5 && Math.abs(h.y - f.y) < h.r + 13);
        if (threat && pilot && threat.dodge < [0.6, 0.8, 0.95][pilot.skill - 1]) {
            const over = threat.y + threat.r < 82 && (f.y >= threat.y || threat.y - threat.r < 20);
            up = over;
            down = !over;
        } else if (pilot && has(f, "leak")) down = f.y > 30;
        if (!up && !down) f.vy *= Math.exp(-dt * 3);
        // Nobody flies into the ground while you're in the cabin.
        if (f.y < CLEAR + 4 || (f.y < CLEAR + 16 && f.vy < -8)) { up = true; down = false; }
    }
    steer(f, dt, up, down, 62);
    f.y = Math.min(94, f.y + f.vy * dt);
    if (f.y >= 94) f.vy = Math.min(0, f.vy);
    // Warn while there's still time to pull out: heading for the ground within
    // about two seconds, or already close to it and still coming down.
    const danger = f.vy < 0 && (f.y + f.vy * WARN_SECS < 0 || f.y < CLEAR);
    if (danger && !f.lowWarned) {
        f.lowWarned = true;
        note({ text: "Too low! Pull up!", tone: "bad", sound: "bad" });
    }
    if (f.vy >= 0 || f.y + f.vy * WARN_SECS * 1.5 > 0) f.lowWarned = false;
    if (f.y <= 0) return crash(f, 1, note);

    let pace = plane.speed / 1 * (has(f, "engine") ? 0.6 : 1), inWind = false;
    for (const h of f.ahead) {
        h.x -= dt * (h.kind === "plane" ? 1.35 : 1);
        const gap = Math.abs(h.y - f.y);
        if (h.kind === "wind") {
            if (h.x < 0.3 && h.x > -3 && gap < h.r) inWind = true;
            continue;
        }
        const seen = 6.5 + f.up.radar * 1.5;
        if (!h.warned && h.x < seen) {
            h.warned = true;
            if (gap < h.r + 14) note({ text: `${h.kind === "storm" ? "Storm" : h.kind === "birds" ? "Birds" : "Plane"} ahead!${f.seated ? "" : pilot ? ` ${pilot.name} is watching it` : " Get back to the cockpit"}`, tone: "bad", sound: "ding" });
        }
        if (h.hit || Math.abs(h.x) > (h.kind === "storm" ? 0.7 : 0.25) || gap > h.r + 3) continue;
        h.hit = true;
        f.hits++;
        const hard = h.kind === "plane" ? 1.5 : h.kind === "storm" ? 1 : 0.7;
        f.shake = Math.max(f.shake, hard * 1.4);
        if (h.kind === "birds") f.parts.engine = Math.max(0, f.parts.engine - 16);
        else { f.parts.wings = Math.max(0, f.parts.wings - 10 * hard); f.parts.cabin = Math.max(0, f.parts.cabin - 6 * hard); }
        calm(f, -(f.belts ? 5 : 12) * hard);
        for (const p of f.people) if (!f.belts && !p.need && Math.random() < 0.38) ask(f, p, Math.random() < 0.6 ? "bag" : "calm");
        note({ text: h.kind === "storm" ? `Turbulence!${f.belts ? " Good thing the belts were on" : ""}` : h.kind === "birds" ? "Birds in the engine!" : "Way too close!", tone: "bad", sound: "boom" });
    }
    f.ahead = f.ahead.filter((h) => h.x > -4);
    if (inWind) pace *= 1.7;
    f.speed = pace;
    f.done += pace * dt;
    const left = f.total - f.done;

    f.nextHazard -= dt;
    if (f.nextHazard <= 0 && left > 13) {
        const roll = Math.random(), kind: HazardKind = f.t > 25 && roll < 0.2 ? "wind" : roll < 0.3 && f.y < 60 ? "birds" : roll < 0.42 && f.bold > 1 ? "plane" : "storm";
        const near = Math.max(16, Math.min(84, f.y + rnd(-14, 14)));
        f.ahead.push({ kind, x: 11, y: kind === "wind" ? rnd(25, 80) : kind === "birds" ? rnd(14, 48) : near, r: kind === "storm" ? rnd(11, 15) + weather * 2 : kind === "birds" ? 7 : kind === "plane" ? 6 : 9, hit: false, warned: false, dodge: Math.random() });
        // Bad weather brings storms in pairs, with a gap to fly through.
        if (kind === "storm" && weather === 2 && Math.random() < 0.6) f.ahead.push({ kind, x: 11.5, y: near > 50 ? near - 48 : near + 48, r: 13, hit: false, warned: true, dodge: Math.random() });
        f.nextHazard = rnd(9, 14) - weather * 2;
    }
    f.nextFault -= dt;
    if (f.nextFault <= 0 && left > 16) {
        const worn = (100 - f.parts.engine) * 1.1 + (100 - f.parts.cabin);
        f.nextFault = rnd(16, 30);
        if (Math.random() < 0.12 + worn / 170) {
            const kinds: FaultKind[] = Math.random() < (110 - f.parts.engine) / (220 - f.parts.engine - f.parts.cabin) ? ["engine"] : ["power", "toilet", "leak"];
            const kind = any(kinds);
            if (!has(f, kind)) {
                f.faults.push({ kind, x: kind === "engine" ? f.engine : kind === "power" ? f.panel : kind === "toilet" ? f.toilet : any(f.people).x, fix: 0, age: 0 });
                note({ text: FAULTS[kind].warn, tone: "bad", sound: "bad" });
            }
        }
    }
    if (left < 11 && !f.warnedLanding) {
        f.warnedLanding = true;
        note({ text: `${cityOf(f.offer.to).name} is close. Belts on, and back to your seat`, tone: "info", sound: "ding" });
    }
    if (left <= 0) {
        f.phase = "land";
        f.seated = true;
        f.goal = null;
        f.walk = null;
        f.x = f.seat;
        f.ahead = [];
        f.dist = 13;
        if (!f.belts) { calm(f, -6); f.belts = true; note({ text: "Landing! The belts went on late", tone: "bad", sound: "bad" }); }
        else note({ text: "Follow the arrows down, then pull up just before you touch", tone: "info", sound: "ding" });
    }
}

/** Below this height the ground is close: a warning, and the autopilot climbs. */
export const CLEAR = 14;
/** How many seconds ahead the "too low" warning looks. */
export const WARN_SECS = 1.8;

/** Hitting the ground anywhere but the runway. */
function crash(f: Flight, where: 1 | 2, note: (n: Note) => void): void {
    f.y = 0;
    f.vy = 0;
    f.crashed = where;
    f.seated = true;
    f.goal = null;
    f.walk = null;
    f.x = f.seat;
    f.belts = true;
    f.ahead = [];
    f.touch = 99;
    f.onGrass = true;
    f.landing = "Crashed into the ground";
    calm(f, -70);
    f.parts.wheels = Math.max(0, f.parts.wheels - 60);
    f.parts.wings = Math.max(0, f.parts.wings - 50);
    f.parts.engine = Math.max(0, f.parts.engine - 35);
    f.parts.cabin = Math.max(0, f.parts.cabin - 35);
    f.shake = 2.5;
    f.phase = "stop";
    f.speed = Math.max(f.speed, 0.8);
    f.run = 0;
    // So the scenery carries on from where it was rather than jumping
    // (coming in to land, it already does).
    if (where === 1) f.dist = 13;
    note({ text: "Crash! You flew into the ground", tone: "bad", sound: "boom" });
}

/** The height the landing lights suggest, `dist` seconds from the runway. */
export const glide = (dist: number): number => Math.max(0, Math.min(45, (dist + 1.2) * 3.3));

function land(f: Flight, dt: number, input: Input, note: (n: Note) => void): void {
    f.speed = 1;
    f.dist -= dt;
    steer(f, dt, input.up, input.down, 46);
    // Slow planes sink: a gentle pull up at the end makes a perfect landing.
    f.y += (f.vy - SINK) * dt;
    if (f.y > 60) { f.y = 60; f.vy = Math.min(0, f.vy); }
    if (f.y > 0) {
        if (f.dist < -STRIP) {
            f.dist = 13;
            f.rounds++;
            calm(f, -7);
            note({ text: "Missed the runway. Going around", tone: "bad", sound: "bad" });
        }
        return;
    }
    // Well short of the runway is no landing at all.
    if (f.dist > 1.5) return crash(f, 2, note);
    f.y = 0;
    const fall = SINK - f.vy, worn = 1 + (100 - f.parts.wheels) / 160;
    f.touch = fall * worn;
    f.onGrass = f.dist > 0.15;
    f.landing = f.onGrass ? "Landed short, on the grass" : f.touch < 5 ? "Perfect landing" : f.touch < 9 ? "Good landing" : f.touch < 15 ? "Hard landing" : "Crash landing";
    const k = f.onGrass ? 3 : f.touch < 5 ? 0 : f.touch < 9 ? 1 : f.touch < 15 ? 2 : 4;
    calm(f, [12, 5, -9, -22, -35][k]);
    f.parts.wheels = Math.max(0, f.parts.wheels - [2, 4, 14, 32, 55][k]);
    if (k > 2) f.parts.wings = Math.max(0, f.parts.wings - 25);
    f.shake = [0.15, 0.3, 1, 1.6, 2][k];
    f.phase = "stop";
    f.run = 0;
    note({ text: f.landing, tone: k < 2 ? "good" : "bad", sound: k < 2 ? "good" : "boom" });
}

function ask(f: Flight, p: Passenger, need: Need): void {
    p.need = need;
    p.full = p.left = (f.offer.crowd === "business" ? 15 : 21) * (1 + f.up.seats * 0.18) * (need === "bag" ? 0.8 : 1);
}

function wish(f: Flight, p: Passenger): Need {
    const by: Record<Crowd, [Need, number][]> = {
        mixed: [["drink", 5], ["meal", 4], ["blanket", 2], ["calm", 1]], family: [["drink", 4], ["meal", 5], ["calm", 1], ["blanket", 1]], business: [["drink", 7], ["meal", 5], ["blanket", 1]],
        nervous: [["calm", 5], ["drink", 4], ["meal", 2], ["blanket", 1]], sleepy: [["blanket", 6], ["drink", 3], ["meal", 1]],
    };
    // Finished drinks and meals leave rubbish to be cleared away.
    if (p.litter && Math.random() < 0.55) return "rubbish";
    if (p.kid && Math.random() < 0.45) return "toy";
    const list = by[f.offer.crowd].filter(([n]) => n !== "blanket" || !p.blanket);
    let r = Math.random() * list.reduce((a, [, w]) => a + w, 0);
    return (list.find(([, w]) => (r -= w) < 0) ?? list[0])[0];
}

function please(f: Flight, p: Passenger, byCaptain: boolean, note: (n: Note) => void): void {
    const quick = p.left / p.full;
    p.mood = Math.min(100, p.mood + 9 + quick * 9 + (byCaptain ? 3 : 0));
    p.happy = 1.4;
    if (p.need === "blanket") p.blanket = true;
    if (p.need === "drink" || p.need === "meal") p.litter = true;
    if (p.need === "rubbish") p.litter = false;
    if (p.need !== "bag" && p.need !== "calm" && p.need !== "rubbish") {
        const tip = Math.round((6 + quick * 14) * (1 + f.up.galley * 0.35) * (f.offer.crowd === "business" ? 2 : 1) * planeOf(f.plane).cost ** 0.6);
        f.tips += tip;
        if (byCaptain) note({ text: `+$${tip} tip`, tone: "good", sound: "pop" });
    } else if (byCaptain) note({ text: p.need === "rubbish" ? "Took their rubbish. Put it in the bin by the galley" : "Feeling better", tone: "good", sound: "pop" });
    p.need = null;
    p.wait = rest(f);
    f.served++;
}

function cabin(f: Flight, dt: number, input: Input, note: (n: Note) => void): void {
    const rough = has(f, "toilet") ? 0.35 : 0, thin = has(f, "leak") && f.y > 36 ? 2.2 : 0;
    for (const p of f.people) {
        p.happy = Math.max(0, p.happy - dt);
        p.mood = Math.max(0, p.mood - dt * (rough + thin + (f.belts && f.phase === "cruise" ? 0.3 : 0)));
        if (f.phase !== "cruise") continue;
        if (p.need) {
            p.left -= dt;
            if (p.left <= 0) {
                p.need = null;
                p.wait = rest(f) * 0.6;
                p.mood = Math.max(0, p.mood - 17);
                f.missed++;
                note({ text: "Someone gave up waiting", tone: "bad", sound: "bad" });
            }
        } else if (!f.belts && f.total - f.done > 9 && (p.wait -= dt) <= 0) ask(f, p, wish(f, p));
    }
    for (const x of f.faults) {
        x.age += dt;
        if (x.kind === "engine") f.parts.engine = Math.max(0, f.parts.engine - dt * 0.7);
    }
    if (f.phase !== "cruise") return;
    for (const c of f.crew) help(f, c, dt, note);
    if (f.seated) return;

    // You: walk with the keys, or to wherever you last tapped.
    const pace = 175 * (1 + f.up.shoes * 0.16) * dt, dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (dir) {
        f.walk = null;
        f.goal = null;
        f.face = dir;
        f.hold = 0;
        f.x = Math.max(80, Math.min(f.seat, f.x + dir * pace));
    } else if (f.walk !== null) {
        const gap = f.walk - f.x;
        if (Math.abs(gap) <= pace) { f.x = f.walk; f.walk = null; }
        else { f.face = Math.sign(gap); f.x += f.face * pace; }
        if (f.walk !== null) return;
    }
    if (!f.goal && input.act && !dir) f.goal = goalNear(f);
    const g = f.goal;
    if (!g) return;
    if (g.kind === "sit") { f.seated = true; f.goal = null; f.x = f.seat; f.face = 1; return; }
    if (g.kind === "bin") {
        f.goal = null;
        const junk = f.carry.filter((i) => i === "rubbish").length;
        if (junk) {
            f.carry = f.carry.filter((i) => i !== "rubbish");
            calm(f, 1);
            note({ text: junk > 1 ? `Binned ${junk} lots of rubbish` : "Rubbish binned", tone: "good", sound: "pop" });
        } else if (f.carry.length) {
            const out = f.carry.pop()!;
            note({ text: `Threw away the ${ITEMS[out].name}`, tone: "info", sound: "pop" });
        } else note({ text: "Nothing to throw away", tone: "info" });
        return;
    }
    if (g.kind === "pick") {
        f.goal = null;
        const i = f.carry.indexOf(g.item);
        if (g.item === "tools" && i >= 0) { f.carry.splice(i, 1); return; }
        if (g.item !== "tools" && has(f, "power")) { note({ text: "No power in the galley. Fix it first", tone: "bad", sound: "bad" }); return; }
        if (f.carry.length >= f.room) { note({ text: "Hands full. Tap something you're holding to put it back", tone: "info", sound: "bad" }); return; }
        f.carry.push(g.item);
        note({ text: `Picked up the ${ITEMS[g.item].name}`, tone: "info", sound: "pop" });
        return;
    }
    if (g.kind === "fix") {
        const x = f.faults.find((o) => o.kind === g.fault);
        if (!x) { f.goal = null; return; }
        if (!f.carry.includes("tools")) { f.goal = null; note({ text: "You need the toolbox, at the back", tone: "info", sound: "bad" }); return; }
        x.fix += dt / 2.6;
        if (x.fix >= 1) { mend(f, x, note); f.goal = null; }
        return;
    }
    const p = f.people[g.i];
    if (!p.need) { f.goal = null; return; }
    if (p.need === "calm") {
        f.hold += dt / 1.5;
        if (f.hold >= 1) { f.goal = null; f.hold = 0; please(f, p, true, note); }
        return;
    }
    f.goal = null;
    if (p.need === "rubbish") {
        if (f.carry.length >= f.room) { note({ text: "Hands full. Bin something first", tone: "info", sound: "bad" }); return; }
        f.carry.push("rubbish");
        please(f, p, true, note);
        return;
    }
    const have = f.carry.indexOf(p.need);
    if (have < 0) { note({ text: `They want a ${ITEMS[p.need].name}`, tone: "info", sound: "bad" }); return; }
    f.carry.splice(have, 1);
    please(f, p, true, note);
}

function mend(f: Flight, x: Fault, note: (n: Note) => void): void {
    f.faults = f.faults.filter((o) => o !== x);
    calm(f, 4);
    note({ text: `${FAULTS[x.kind].name} fixed`, tone: "good", sound: "good" });
}

/** Attendants fetch and serve; the mechanic walks to whatever is broken. */
function help(f: Flight, c: Helper, dt: number, note: (n: Note) => void): void {
    if (c.job === "copilot") return;
    const pace = [90, 120, 155][c.skill - 1] * dt;
    const to = (x: number): boolean => {
        const gap = x - c.x;
        if (Math.abs(gap) <= pace) { c.x = x; return true; }
        c.x += Math.sign(gap) * pace;
        return false;
    };
    if (c.job === "mechanic") {
        const x = f.faults[0];
        if (!x) { to(f.toolbox); return; }
        if (to(x.x) && (x.fix += dt / [9, 6, 4][c.skill - 1]) >= 1) mend(f, x, note);
        return;
    }
    // Rubbish in hand goes straight to the bin.
    if (c.carry === "rubbish") { if (to(binX(f)) && (c.busy += dt) > 0.3) { c.carry = null; c.busy = 0; } return; }
    const taken = new Set(f.crew.filter((o) => o !== c).map((o) => o.aim));
    let p = f.people[c.aim];
    if (!p?.need || (c.carry && c.carry !== p.need)) {
        // Whoever has waited longest and nobody else is seeing to.
        const next = f.people.map((q, i) => ({ q, i })).filter(({ q, i }) => q.need && !taken.has(i) && !(f.goal?.kind === "serve" && f.goal.i === i) && !(has(f, "power") && q.need !== "calm" && q.need !== "rubbish")).sort((a, b) => a.q.left - b.q.left)[0];
        c.aim = next ? next.i : -1;
        c.busy = 0;
        c.carry = null;
        p = f.people[c.aim];
        if (!p) { to(f.galley + 60); return; }
    }
    if (p.need === "rubbish") { if (to(p.x) && (c.busy += dt) > 0.3) { please(f, p, false, note); c.carry = "rubbish"; c.busy = 0; c.aim = -1; } return; }
    if (p.need !== "calm" && !c.carry) { if (to(shelfX(f, p.need as Item)) && (c.busy += dt) > 0.5) { c.carry = p.need as Item; c.busy = 0; } return; }
    if (to(p.x) && (c.busy += dt) > (p.need === "calm" ? 1.8 : 0.3)) { please(f, p, false, note); c.carry = null; c.busy = 0; c.aim = -1; }
}

export interface Bill { rows: [string, number][]; total: number; stars: number; landing: string }
/** What a finished flight earned. */
export function settle(f: Flight): Bill {
    const stars = rating(f), crash = f.touch >= 15 || f.onGrass;
    const fares = f.offer.fare * f.seats;
    if (f.crashed) {
        const rows: [string, number][] = [[`${f.seats} tickets`, fares], ["Every ticket refunded", -fares], ["Emergency crews", -Math.round(fares * 0.4)]];
        return { rows, total: rows.reduce((a, r) => a + r[1], 0), stars, landing: f.landing };
    }
    const rows: [string, number][] = [[`${f.seats} tickets`, fares], ["Tips", f.tips]];
    if (stars >= 4) rows.push(["Happy passengers", Math.round(fares * 0.2)]);
    if (f.landing === "Perfect landing") rows.push(["Perfect landing", Math.round(fares * 0.1)]);
    if (stars < 3) rows.push(["Refunds", -Math.round(fares * 0.22 * (3 - stars))]);
    if (crash) rows.push(["Emergency crews", -Math.round(fares * 0.25)]);
    return { rows, total: rows.reduce((a, r) => a + r[1], 0), stars, landing: f.landing };
}
