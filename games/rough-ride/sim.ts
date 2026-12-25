// The physics world: one car, one track and everything lying around on it.
// No drawing and no DOM in here, so levels can be test-driven by a script.

import { Box, Chain, Circle, DistanceJoint, Edge, Polygon, RevoluteJoint, Vec2, WheelJoint, World, type Body, type Contact, type Fixture, type Joint } from "planck";
import { carById, type CarDef } from "./cars";
import { buildTrack, type Level } from "./levels";
import { TRACK_START, type Prop, type Track } from "./track";

export const GRAVITY = 12;
const SUB = 2;
const DT = 1 / 60 / SUB;
const CAT = { world: 1, car: 2, prop: 4, loop: 8 };
const TNT_RADIUS = 4.5;

export interface Input { gas: boolean; reverse: boolean; boost: boolean }

export type Status = "driving" | "wrecked" | "fell" | "stuck" | "lostcargo" | "finished";
export type Fx = { kind: "boom" | "crash" | "spring" | "crumble" | "coin" | "thud" | "splinter" | "crunch"; x: number; y: number; power: number };

export interface Item {
    body: Body;
    prop: Prop | { t: "cargo"; w: number; h: number } | { t: "plank"; w: number };
    gone?: boolean;
    /** Frames until it drops or blows up. */
    timer?: number;
    /** Junk car that has been flattened. */
    crushed?: boolean;
    /** Frames a parcel has been off the truck; it counts as lost after a few. */
    off?: number;
    /** How far along a lift is, 0–1. */
    travel?: number;
    /** Magnet crane: what it's doing, and the cable while it holds the car. */
    phase?: "wait" | "down" | "lift" | "carry" | "lower" | "done";
    cable?: Joint | null;
}

interface Loop { x: number; y: number; r: number; right: Fixture; left: Fixture; passed: boolean }
type Tag = { car?: "wheel" | "hull" | "head"; item?: Item; spring?: number; springX?: number };

/** How tall a junk car is after you've driven over it. */
export const CRUSHED = 0.62;

/** Rough outline of a car: bonnet, roof, boot. */
export const junkOutline = (w: number, h: number): [number, number][] => [
    [-w / 2, -h / 2], [w / 2, -h / 2], [w * 0.48, 0], [w * 0.24, h / 2], [-w * 0.26, h / 2], [-w * 0.48, 0],
];
const junkShape = (w: number, h: number): Polygon => new Polygon(junkOutline(w, h).map(([x, y]) => new Vec2(x, y)));

const tagOf = (f: Fixture): Tag => (f.getUserData() as Tag | null) ?? {};

export class Sim {
    readonly track: Track;
    readonly car: CarDef;
    readonly world: World;
    readonly items: Item[] = [];
    chassis!: Body;
    wheels: Body[] = [];
    helmet: Body | null = null;
    loops: Loop[] = [];
    coins: { x: number; y: number; taken: boolean }[];
    /** Things that happened since the screen last looked. */
    fx: Fx[] = [];
    status: Status = "driving";
    frames = 0;
    coinsTaken = 0;
    boosting = false;
    onPad = false;
    grounded = false;
    fuel = 1;
    private joints: WheelJoint[] = [];
    private ground: Body;
    private wheelMass = 0; // share of the car's mass each wheel has to push
    private springKick = 0;
    private springX = 0;
    private springWait = 0;
    private fatal = false;
    private bestX = 0;
    private still = 0;
    /** Top of the bodywork, where the crane's magnet grabs (car coordinates). */
    readonly roofY: number;
    /** The car is riding the wind over a fan. */
    inFan = false;

    constructor(readonly level: Level) {
        this.world = new World({ gravity: new Vec2(0, -(level.gravity ?? GRAVITY)), allowSleep: true });
        this.car = carById(level.car ?? "pickup");
        this.roofY = Math.max(...this.car.hull.flatMap((h) => h.pts.map(([, y]) => y)));
        this.track = buildTrack(level);
        this.coins = this.track.coins.map((c) => ({ ...c, taken: false }));
        this.ground = this.world.createBody();
        this.buildGround();
        for (const p of this.track.props) this.buildProp(p);
        this.buildCar();
        this.world.on("begin-contact", (c) => this.touch(c));
        this.world.on("post-solve", (c, imp) => {
            const hit = Math.max(...imp.normalImpulses);
            for (const t of [tagOf(c.getFixtureA()), tagOf(c.getFixtureB())]) {
                if (t.item?.prop.t !== "box") continue;
                if (t.item.prop.kind === "crate" && hit > 0.7) t.item.timer = 1;
                if (t.item.prop.kind === "junk" && hit > 3 && !t.item.crushed) t.item.timer ??= 1;
            }
            if (hit > 9 && (tagOf(c.getFixtureA()).car || tagOf(c.getFixtureB()).car)) {
                const p = this.chassis.getPosition();
                this.fx.push({ kind: "thud", x: p.x, y: p.y - 0.8, power: Math.min(1, hit / 30) });
            }
        });
    }

    private buildGround(): void {
        for (const l of this.track.lines) {
            const pts = l.pts.map(([x, y]) => new Vec2(x, y));
            const last = l.pts[l.pts.length - 1];
            if (l.cliffStart) pts.unshift(new Vec2(l.pts[0][0], l.pts[0][1] - 40));
            if (l.cliffEnd) pts.push(new Vec2(last[0], last[1] - 40));
            this.ground.createFixture({ shape: new Chain(pts, false), friction: l.surface === "ice" ? 0.03 : 0.9, filterCategoryBits: CAT.world });
        }
        // A wall behind the start so you can't reverse off the map.
        this.ground.createFixture({ shape: new Edge(new Vec2(TRACK_START, 0), new Vec2(TRACK_START, 30)), filterCategoryBits: CAT.world, filterMaskBits: CAT.car });
    }

    private buildProp(p: Prop): void {
        const w = this.world, g = this.ground;
        const dyn = (x: number, y: number, extra = {}): Body => w.createBody({ type: "dynamic", position: new Vec2(x, y), ...extra });
        const fit = { filterCategoryBits: CAT.prop, filterMaskBits: 0xffff & ~CAT.loop };
        const offGround = { ...fit, filterMaskBits: CAT.car | CAT.prop };
        const add = (body: Body, prop: Item["prop"] = p): Item => {
            const item: Item = { body, prop };
            this.items.push(item);
            return item;
        };
        switch (p.t) {
            case "bridge": {
                const dx = (p.x1 - p.x0) / p.n, dy = (p.y1 - p.y0) / p.n;
                const len = Math.hypot(dx, dy), angle = Math.atan2(dy, dx);
                let prev = g;
                for (let i = 0; i <= p.n; i++) {
                    const at = new Vec2(p.x0 + dx * i, p.y0 + dy * i - 0.1);
                    const b = i === p.n ? g : dyn(at.x + dx / 2, at.y + dy / 2, { angle, angularDamping: 2, linearDamping: 0.3 });
                    if (b !== g) {
                        b.createFixture({ shape: new Box(len / 2 + 0.03, 0.1), density: 3, friction: 0.9, ...offGround, filterGroupIndex: -5 });
                        add(b, { t: "plank", w: len });
                    }
                    w.createJoint(new RevoluteJoint({}, prev, b, at));
                    prev = b;
                }
                break;
            }
            case "seesaw": {
                const b = dyn(p.x, p.y, { angularDamping: 0.6 });
                b.createFixture({ shape: new Box(p.len / 2, 0.11), density: 1, friction: 0.9, ...offGround });
                w.createJoint(new RevoluteJoint({ enableLimit: true, lowerAngle: -0.3, upperAngle: 0.3 }, g, b, new Vec2(p.x, p.y)));
                // Start with the near end down, so there is always a way on.
                b.applyAngularImpulse(b.getInertia() * 1.2, true);
                add(b);
                break;
            }
            case "box": {
                const b = dyn(p.x, p.y), item = add(b);
                const density = { crate: 0.12, junk: 0.9, tnt: 0.2 }[p.kind];
                const shape = p.kind === "junk" ? junkShape(p.w, p.h) : new Box(p.w / 2 - 0.01, p.h / 2 - 0.01);
                b.createFixture({ shape, density, friction: 0.5, ...fit, userData: { item } });
                break;
            }
            case "ball": {
                const log = p.kind === "log";
                const b = w.createBody({ type: p.trigger === undefined ? "dynamic" : "static", position: new Vec2(p.x, p.y), angularDamping: log ? 1.5 : 0 });
                b.createFixture({ shape: new Circle(p.r), density: log ? 0.6 : 0.5, friction: 0.8, ...fit, userData: { item: add(b) } });
                break;
            }
            case "platform": {
                const b = w.createBody({ type: "kinematic", position: new Vec2(p.x, p.y) });
                b.createFixture({ shape: new Box(p.w / 2, 0.2, new Vec2(0, -0.2), 0), friction: 1, ...fit });
                add(b);
                break;
            }
            case "pendulum": {
                const b = dyn(p.x + Math.sin(p.start) * p.len, p.y - Math.cos(p.start) * p.len, { allowSleep: false });
                b.createFixture({ shape: new Circle(p.r), density: 1.4, friction: 0.2, ...fit, userData: { item: add(b) } });
                w.createJoint(new RevoluteJoint({}, g, b, new Vec2(p.x, p.y)));
                break;
            }
            case "spinner": {
                const b = w.createBody({ type: "kinematic", position: new Vec2(p.x, p.y), angularVelocity: p.speed });
                for (let i = 0; i < p.arms; i++) b.createFixture({ shape: new Box(p.r, 0.14, new Vec2(0, 0), (i * Math.PI) / p.arms), friction: 0.2, ...fit });
                add(b);
                break;
            }
            case "crumble": {
                const b = w.createBody({ position: new Vec2(p.x, p.y - 0.25) });
                b.createFixture({ shape: new Box(p.w / 2, 0.25), density: 1, friction: 0.9, ...fit, filterGroupIndex: -6, userData: { item: add(b) } });
                break;
            }
            case "spring": {
                g.createFixture({ shape: new Box(p.w / 2, 0.1, new Vec2(p.x, p.y + 0.06), 0), friction: 0.9, filterCategoryBits: CAT.world, userData: { spring: p.power } });
                break;
            }
            case "loop": {
                // Two half circles. Only the right half is solid on the way in,
                // only the left half once the car is over the top.
                const half = (from: number): Fixture => {
                    const pts = Array.from({ length: 33 }, (_, i) => {
                        const a = from + (Math.PI * i) / 32;
                        return new Vec2(p.x + Math.cos(a) * p.r, p.y + p.r + Math.sin(a) * p.r);
                    });
                    return g.createFixture({ shape: new Chain(pts, false), friction: 0.9, filterCategoryBits: CAT.loop, filterMaskBits: CAT.car });
                };
                const right = half(-Math.PI / 2), left = half(Math.PI / 2);
                left.setSensor(true);
                this.loops.push({ x: p.x, y: p.y + p.r, r: p.r, right, left, passed: false });
                break;
            }
            case "cannon": {
                g.createFixture({ shape: new Box(p.w / 2, 0.1, new Vec2(p.x, p.y + 0.06), 0), friction: 0.9, filterCategoryBits: CAT.world, userData: { spring: p.vy, springX: p.vx } });
                break;
            }
            case "drawbridge": {
                const len = Math.hypot(p.x1 - p.x0, p.y1 - p.y0), flat = Math.atan2(p.y1 - p.y0, p.x1 - p.x0);
                const b = w.createBody({ type: "kinematic", position: new Vec2(p.x1, p.y1), angle: flat - 1.35 });
                b.createFixture({ shape: new Box(len / 2, 0.15, new Vec2(-len / 2, -0.15), 0), friction: 0.9, ...fit });
                add(b);
                break;
            }
            case "crane": {
                // Just the magnet; the gantry is scenery. It never collides, it only holds.
                const b = w.createBody({ type: "kinematic", position: new Vec2(p.x0, p.y0 + p.h) });
                b.createFixture({ shape: new Circle(0.3), isSensor: true, filterCategoryBits: CAT.prop, filterMaskBits: 0 });
                add(b).phase = "wait";
                break;
            }
            case "fan": break; // no body, see drive()
            case "pad": break; // no body, see drive()
        }
    }

    private buildCar(): void {
        const c = this.car, low = Math.min(...c.wheels.map((w) => w.y - w.r));
        const at = new Vec2(0, -low + 0.05);
        this.chassis = this.world.createBody({ type: "dynamic", position: at, allowSleep: false, bullet: true });
        const fit = { filterCategoryBits: CAT.car, filterGroupIndex: -1 };
        for (const h of c.hull) this.chassis.createFixture({ shape: new Polygon(h.pts.map(([x, y]) => new Vec2(x, y))), density: h.density, friction: 0.25, restitution: 0.1, ...fit, userData: { car: "hull" } });
        this.chassis.createFixture({ shape: new Circle(new Vec2(c.head.x, c.head.y), c.head.r), density: 0.05, friction: 0.3, ...fit, userData: { car: "head" } });
        let mass = this.chassis.getMass();
        for (const wh of c.wheels) {
            const pos = Vec2.add(at, new Vec2(wh.x, wh.y));
            const b = this.world.createBody({ type: "dynamic", position: pos, allowSleep: false, bullet: true });
            b.createFixture({ shape: new Circle(wh.r), density: c.wheelDensity, friction: c.grip, restitution: 0.1, ...fit, userData: { car: "wheel" } });
            mass += b.getMass();
            this.wheels.push(b);
            this.joints.push(this.world.createJoint(new WheelJoint({ enableMotor: true, motorSpeed: 0, maxMotorTorque: 0, frequencyHz: c.springHz, dampingRatio: c.springDamp }, this.chassis, b, pos, new Vec2(0, 1)))!);
        }
        this.wheelMass = mass / c.wheels.length;
        if (!this.level.cargo) return;
        for (let i = 0; i < 3; i++) {
            const b = this.world.createBody({ type: "dynamic", position: new Vec2(at.x - 1.78 + i * 0.95, at.y + 0.62) });
            const item: Item = { body: b, prop: { t: "cargo", w: 0.85, h: 0.8 } };
            b.createFixture({ shape: new Box(0.42, 0.4), density: 0.2, friction: 1.4, filterCategoryBits: CAT.prop, filterMaskBits: 0xffff & ~CAT.loop, userData: { item } });
            this.items.push(item);
        }
    }

    private touch(c: Contact): void {
        if (c.getFixtureA().isSensor() || c.getFixtureB().isSensor()) return;
        const a = tagOf(c.getFixtureA()), b = tagOf(c.getFixtureB());
        for (const [me, other] of [[a, b], [b, a]] as const) {
            if (!me.car || other.car) continue;
            const item = other.item;
            if (me.car === "head") {
                // Loose crates only bonk the helmet; everything solid wrecks the car.
                const soft = item && (item.prop.t === "cargo" || (item.prop.t === "box" && item.prop.kind === "crate"));
                if (!soft) this.fatal = true;
            }
            // A wrecking ball wrecks you wherever it hits.
            if (item?.prop.t === "pendulum") this.fatal = true;
            if (other.spring && this.springWait <= 0) { this.springKick = other.spring; this.springX = other.springX ?? 0; }
            if (item?.prop.t === "crumble" && item.timer === undefined) item.timer = 22;
            if (item?.prop.t === "box" && item.prop.kind === "tnt" && item.timer === undefined) item.timer = 5;
            // Knocked crates tumble for a moment, then fall to bits (so they never jam under the car).
            if (item?.prop.t === "box" && item.prop.kind === "crate") item.timer ??= 40;
        }
    }

    get pos(): { x: number; y: number } { return this.chassis.getPosition(); }
    get speed(): number { return this.chassis.getLinearVelocity().length(); }
    /** Parcels still riding on the truck. */
    get cargoLeft(): number {
        return this.items.filter((i) => i.prop.t === "cargo" && (i.off ?? 0) < 15).length;
    }

    /** Parcels may hop about on the truck bed; one that stays off it is lost. */
    private countParcels(): void {
        for (const i of this.items) {
            if (i.prop.t !== "cargo" || (i.off ?? 0) >= 15) continue;
            const at = this.chassis.getLocalPoint(i.body.getPosition());
            const aboard = at.y > 0 && at.y < 4 && at.x > -2.8 && at.x < 2.6;
            i.off = aboard ? 0 : (i.off ?? 0) + 1;
        }
    }

    private carBodies(): Body[] { return [this.chassis, ...this.wheels]; }

    step(input: Input): void {
        this.frames++;
        this.springWait--;
        const driving = this.status === "driving";
        this.movePlatforms();
        for (let s = 0; s < SUB; s++) {
            if (driving) this.drive(input);
            this.world.step(DT, 8, 4);
            this.world.clearForces();
        }
        this.updateItems();
        if (!driving) return;

        if (this.springKick) {
            for (const b of this.carBodies()) b.setLinearVelocity(new Vec2(this.springX || Math.max(b.getLinearVelocity().x, 5), this.springKick));
            this.chassis.setAngularVelocity(this.chassis.getAngularVelocity() * 0.3);
            this.fx.push({ kind: "spring", x: this.pos.x, y: this.pos.y - 0.8, power: 1 });
            this.springKick = 0;
            this.springWait = 25;
        }
        this.updateLoops();

        const p = this.pos;
        for (const c of this.coins) {
            if (c.taken || Math.abs(c.x - p.x) > 2 || Math.abs(c.y - p.y - 0.2) > 1.5) continue;
            c.taken = true;
            this.coinsTaken++;
            this.fx.push({ kind: "coin", x: c.x, y: c.y, power: 1 });
        }

        if (this.fatal) return this.wreck("wrecked");
        if (this.level.cargo) {
            this.countParcels();
            if (this.cargoLeft < 2) return this.wreck("lostcargo");
        }
        if (p.y < this.floorNear(p.x) - 9) return this.wreck("fell");
        if (p.x > this.bestX + 0.3 || this.speed > 0.8) {
            this.bestX = Math.max(this.bestX, p.x);
            this.still = 0;
        } else if (++this.still > 150 && Math.cos(this.chassis.getAngle()) < 0.35) return this.wreck("stuck");
        if (p.x >= this.track.finishX) this.status = "finished";
    }

    /** Height of the nearest road, for deciding when a fall is hopeless. */
    private floorNear(x: number): number {
        let best = 0, d = Infinity;
        for (const l of this.track.lines) for (const [px, py] of l.pts) {
            if (Math.abs(px - x) < d) { d = Math.abs(px - x); best = py; }
        }
        return best;
    }

    private drive(input: Input): void {
        const c = this.car, ch = this.chassis;
        const mass = this.wheelMass * this.wheels.length;
        this.grounded = this.wheelsDown();
        const top = c.top;
        const forward = ch.getWorldVector(new Vec2(1, 0));
        const v = Vec2.dot(ch.getLinearVelocity(), forward);
        this.joints.forEach((j, i) => {
            const r = c.wheels[i].r;
            const full = this.wheelMass * c.accel * r;
            if (input.gas) {
                j.setMotorSpeed(-top / r);
                j.setMaxMotorTorque(v > top ? 0 : full);
            } else if (input.reverse) {
                j.setMotorSpeed((top * 0.5) / r);
                j.setMaxMotorTorque(full);
            } else {
                j.setMotorSpeed(0);
                j.setMaxMotorTorque(full * 0.06);
            }
        });
        if (c.balance && this.grounded) {
            // One wheel: the rider leans (gas forward, brake back) and fights to
            // stay upright, but can only push so hard. Tip too far and over you go.
            const a = ch.getAngle(), spin = ch.getAngularVelocity();
            const lean = input.gas ? -0.22 : input.reverse ? 0.2 : 0;
            const push = Math.max(-1, Math.min(1, (lean - a) * 2.2 - spin * 0.45));
            // Scaled for tipping about the tyre's contact patch, not the body's middle.
            const reach = this.wheels[0] ? Vec2.distance(ch.getPosition(), this.wheels[0].getPosition()) + c.wheels[0].r : 1.5;
            ch.applyTorque(push * c.balance * (ch.getInertia() + ch.getMass() * reach * reach));
        }
        // Fans: wind pushes up, strongest near the fan, and steadies the bobbing.
        this.inFan = false;
        const g = this.level.gravity ?? GRAVITY;
        // The whole car is lifted by the same amount (no lopsided push that would flip it).
        const q = ch.getPosition();
        for (const p of this.track.props) {
            if (p.t !== "fan") continue;
            const d = q.y - p.y;
            if (Math.abs(q.x - p.x) > p.w / 2 || d < 0 || d > p.h) continue;
            const lift = g * p.power * (1 - d / p.h) - ch.getLinearVelocity().y * 1.0;
            for (const b of this.carBodies()) b.applyForceToCenter(new Vec2(0, b.getMass() * lift));
            if (!input.gas && !input.reverse) ch.applyTorque(-ch.getAngularVelocity() * 2 * ch.getInertia());
            this.inFan = true;
        }
        if (!this.grounded) {
            // Airborne: gas lifts the nose, reverse drops it.
            const spin = ch.getAngularVelocity(), dir = input.gas ? 1 : input.reverse ? -1 : 0;
            if (!dir) ch.applyTorque(-spin * 1.5 * ch.getInertia());
            else if (spin * dir < 5) ch.applyTorque(dir * c.air * ch.getInertia() * 1.6);
        }
        this.boosting = false;
        if (c.boost && input.boost && this.fuel > 0) {
            this.boosting = true;
            this.fuel = Math.max(0, this.fuel - DT / 1.8);
            ch.applyForceToCenter(Vec2.mul(forward, c.boost * mass));
        } else if (c.boost) this.fuel = Math.min(1, this.fuel + DT * (this.grounded ? 0.8 : 0.1));
        this.onPad = false;
        const at = this.pos;
        for (const p of this.track.props) {
            if (p.t !== "pad" || at.x < p.x - 0.5 || at.x > p.x + p.len + 0.5 || at.y < p.y || at.y > p.y + 2.5) continue;
            this.onPad = true;
            if (v < 19) ch.applyForceToCenter(new Vec2(p.power * mass, 0));
        }
    }

    private wheelsDown(): boolean {
        for (const w of this.wheels) {
            for (let ce = w.getContactList(); ce; ce = ce.next ?? null) {
                if (ce.contact.isTouching() && !ce.contact.getFixtureA().isSensor() && !ce.contact.getFixtureB().isSensor()) return true;
            }
        }
        return false;
    }

    private movePlatforms(): void {
        const car = this.pos;
        for (const item of this.items) {
            const p = item.prop, at = item.body.getPosition();
            if (p.t === "drawbridge") {
                const flat = Math.atan2(p.y1 - p.y0, p.x1 - p.x0), a = item.body.getAngle();
                if (car.x > p.trigger && a < flat - 0.005) item.body.setAngularVelocity(Math.min(1.2, (flat - a) * 60));
                else item.body.setAngularVelocity(0);
                continue;
            }
            if (p.t === "crane") { this.runCrane(item, p); continue; }
            if (p.t !== "platform") continue;
            const aboard = Math.abs(car.x - at.x) < p.w / 2 - 0.9 && car.y > at.y && car.y < at.y + 3;
            item.travel = Math.max(0, Math.min(1, (item.travel ?? 0) + (aboard ? 1 : Math.abs(car.x - at.x) < p.w ? 0 : -1) / (p.time * 60)));
            const s = (1 - Math.cos(item.travel * Math.PI)) / 2, body = item.body;
            body.setLinearVelocity(new Vec2((p.x + p.dx * s - at.x) * 12, (p.y + p.dy * s - at.y) * 12));
        }
    }

    /** Magnet crane: wait for the car to stop on the X, grab, lift, carry, lower, let go. */
    private runCrane(item: Item, p: Extract<Prop, { t: "crane" }>): void {
        const hook = item.body, at = hook.getPosition(), car = this.pos, top = p.y0 + p.h;
        const roof = this.chassis.getWorldPoint(new Vec2(0, this.roofY));
        let tx = p.x0, ty = top, speed = 3;
        const letGo = (): void => {
            if (item.cable) this.world.destroyJoint(item.cable);
            item.cable = null;
            item.phase = "done";
        };
        if (item.cable && this.status !== "driving") letGo();
        switch (item.phase) {
            case "wait":
                if (this.status === "driving" && Math.abs(car.x - p.x0) < 1.8 && this.speed < 4 && this.grounded) item.phase = "down";
                break;
            case "down": {
                tx = roof.x; ty = roof.y + 0.7; speed = 11;
                // The magnet's pull holds the car still while it comes down.
                for (const b of this.carBodies()) { const v = b.getLinearVelocity(); b.setLinearVelocity(new Vec2(v.x * 0.9, v.y)); }
                if (Math.abs(car.x - p.x0) > 3.4) item.phase = "wait";
                else if (Math.hypot(at.x - tx, at.y - ty) < 0.15) {
                    item.cable = this.world.createJoint(new DistanceJoint({ frequencyHz: 3, dampingRatio: 0.7 }, hook, this.chassis, Vec2.clone(at), roof));
                    item.phase = "lift";
                    this.fx.push({ kind: "thud", x: at.x, y: at.y, power: 0.4 });
                }
                break;
            }
            case "lift":
                speed = 3.5;
                if (at.y > top - 0.05) item.phase = "carry";
                break;
            case "carry":
                tx = p.x1; speed = 6;
                if (Math.abs(at.x - p.x1) < 0.05) item.phase = "lower";
                break;
            case "lower":
                tx = p.x1; ty = p.y1 - 10; speed = 2.5;
                if (this.grounded && car.y < at.y) letGo();
                break;
            case "done":
                tx = p.x1;
                break;
        }
        const dx = tx - at.x, dy = ty - at.y, len = Math.hypot(dx, dy);
        const v = len > 1e-4 ? Math.min(speed, len * 10) / len : 0;
        hook.setLinearVelocity(new Vec2(dx * v, dy * v));
    }

    private updateItems(): void {
        for (const item of this.items) {
            const p = item.prop;
            if (item.gone) continue;
            if (p.t === "ball" && p.trigger !== undefined && item.body.isStatic() && this.pos.x > p.trigger) {
                item.body.setDynamic();
                item.body.setLinearVelocity(new Vec2(9, 0));
                item.body.setAngularVelocity(-4);
            }
            if (item.timer === undefined || item.timer <= 0 || --item.timer > 0) continue;
            if (p.t === "crumble") {
                item.body.setDynamic();
                const at = item.body.getPosition();
                this.fx.push({ kind: "crumble", x: at.x, y: at.y, power: 1 });
            } else if (p.t === "box" && p.kind === "crate") {
                const at = item.body.getPosition();
                this.fx.push({ kind: "splinter", x: at.x, y: at.y, power: 1 });
                item.gone = true;
                this.world.destroyBody(item.body);
            } else if (p.t === "box" && p.kind === "junk") this.crush(item, p.w, p.h);
            else this.explode(item);
        }
    }

    private crush(item: Item, w: number, h: number): void {
        item.crushed = true;
        item.timer = undefined;
        const b = item.body, at = b.getPosition();
        b.destroyFixture(b.getFixtureList()!);
        b.createFixture({ shape: junkShape(w, h * CRUSHED), density: 1.2, friction: 0.5, filterCategoryBits: CAT.prop, filterMaskBits: 0xffff & ~CAT.loop, userData: { item } });
        b.setTransform(new Vec2(at.x, at.y - (h * (1 - CRUSHED)) / 2), b.getAngle());
        this.fx.push({ kind: "crunch", x: at.x, y: at.y, power: 1 });
    }

    private explode(item: Item): void {
        const at = Vec2.clone(item.body.getPosition());
        item.gone = true;
        this.world.destroyBody(item.body);
        this.fx.push({ kind: "boom", x: at.x, y: at.y, power: 1 });
        for (let b: Body | null = this.world.getBodyList(); b; b = b.getNext()) {
            if (!b.isDynamic()) continue;
            const d = Vec2.sub(b.getPosition(), at), dist = Math.max(0.6, d.length());
            if (dist > TNT_RADIUS) continue;
            const car = b === this.chassis || this.wheels.includes(b);
            const kick = (car ? 7 : 13) * (1 - dist / TNT_RADIUS);
            const push = new Vec2((d.x / dist) * kick * (car ? 0.3 : 1), Math.abs(d.y / dist) * kick + kick * 0.5);
            b.setLinearVelocity(Vec2.add(b.getLinearVelocity(), push));
            if (!car) b.setAngularVelocity(b.getAngularVelocity() + kick * 0.6);
        }
        for (const o of this.items) {
            if (o.gone || o.timer !== undefined || o.prop.t !== "box" || o.prop.kind !== "tnt") continue;
            if (Vec2.distance(o.body.getPosition(), at) < TNT_RADIUS * 0.7) o.timer = 6;
        }
    }

    private updateLoops(): void {
        const p = this.pos;
        for (const l of this.loops) {
            const inside = Math.hypot(p.x - l.x, p.y - l.y) < l.r;
            let passed = l.passed;
            if (inside && p.y > l.y + l.r * 0.25 && p.x < l.x - 0.1) passed = true;
            if (p.x < l.x - l.r - 2.5) passed = false;
            if (passed === l.passed) continue;
            l.passed = passed;
            l.right.setSensor(passed);
            l.left.setSensor(!passed);
        }
    }

    /** The car falls apart; the world keeps moving so you can watch. */
    private wreck(status: Status): void {
        this.status = status;
        const at = this.chassis.getPosition(), v = Vec2.clone(this.chassis.getLinearVelocity());
        this.fx.push({ kind: "crash", x: at.x, y: at.y, power: 1 });
        for (const j of this.joints) this.world.destroyJoint(j);
        this.joints = [];
        this.wheels.forEach((w, i) => {
            w.setLinearVelocity(new Vec2(v.x * 0.8 + (i ? 3 : -3), v.y * 0.5 + 5 + i));
            for (let f = w.getFixtureList(); f; f = f.getNext()) f.setRestitution(0.5);
        });
        this.chassis.setLinearVelocity(new Vec2(v.x * 0.5, v.y * 0.4 + 2));
        const h = this.car.head, p = Vec2.clone(this.chassis.getWorldPoint(new Vec2(h.x, h.y)));
        for (let f = this.chassis.getFixtureList(); f;) {
            const next = f.getNext();
            if (tagOf(f).car === "head") this.chassis.destroyFixture(f);
            f = next;
        }
        this.helmet = this.world.createBody({ type: "dynamic", position: p, angularVelocity: 8, linearVelocity: new Vec2(v.x * 0.7, Math.max(6, v.y * 0.5 + 6)) });
        this.helmet.createFixture({ shape: new Circle(h.r), density: 0.5, friction: 0.5, restitution: 0.5, filterCategoryBits: CAT.car, filterGroupIndex: -1 });
    }
}
