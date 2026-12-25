// One football match, 7 against 7, with no drawing in it so it can be tested
// by letting two computer teams play. Team 0 always attacks to the right.

export const PW = 1100; // pitch size in px
export const PH = 640;
export const GOAL_H = 130; // goal mouth
export const GOAL_D = 34; // how deep the net is
export const BAR = 34; // crossbar height
export const HALF_FRAMES = 44 * 82; // about 82 seconds a half
const DT_FRICTION = 0.978;

export interface Stats { pace: number; shot: number; pass: number; tackle: number }
export interface Side { name: string; color: string; color2: string; players: { name: string; stats: Stats }[] }
export interface Controls { x: number; y: number; sprint: boolean; pass: boolean; shoot: boolean }

export interface Man {
    team: 0 | 1;
    role: number; // index in FORMATION
    x: number; y: number;
    vx: number; vy: number;
    fx: number; fy: number; // facing
    stats: Stats;
    stun: number; // frames on the floor
    slide: number; // frames of slide tackle left
    cool: number; // frames before touching the ball again
    stamina: number;
    run: number; // animation clock
    cards: number; // yellow cards this match
    off: boolean; // sent off
}

export type Phase = "kickoff" | "play" | "restart" | "goal" | "halftime" | "over";
export type Event =
    | { t: "goal"; team: 0 | 1; by: string; own: boolean }
    | { t: "foul"; team: 0 | 1; by: string; card: "yellow" | "red" | null; penalty: boolean }
    | { t: "header"; by: string }
    | { t: "kick" | "save" | "tackle" | "whistle" | "post" };

/** x along the pitch from your own goal (0) to theirs (1), y across. */
export const FORMATION: [number, number][] = [[0.03, 0.5], [0.24, 0.26], [0.24, 0.74], [0.48, 0.16], [0.42, 0.5], [0.48, 0.84], [0.7, 0.5]];

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

export class Match {
    men: Man[] = [];
    ball = { x: PW / 2, y: PH / 2, z: 0, vx: 0, vy: 0, vz: 0 };
    owner: Man | null = null;
    lastTouch: Man | null = null;
    score: [number, number] = [0, 0];
    half = 1;
    clock = 0;
    phase: Phase = "kickoff";
    wait = 60;
    kickTeam: 0 | 1 = 0;
    events: Event[] = [];
    /** Who each human is steering right now (null for a computer team). */
    active: [Man | null, Man | null] = [null, null];
    charge: [number, number] = [0, 0];
    shots: [number, number] = [0, 0];
    fouls: [number, number] = [0, 0];
    /** Who scored last (for the celebration). */
    scorer: 0 | 1 | null = null;
    /** How long each human has held pass (a long hold lofts a through ball). */
    passHold: [number, number] = [0, 0];
    private input: [Controls | null, Controls | null] = [null, null];
    private hadPass = [false, false];
    private hadShoot = [false, false];
    private target: Man | null = null; // who a pass is meant for
    private holdTimer = 0;
    private aiThink = 0;

    /** `smart` 0–1 per team is how sharp the computer plays. */
    /** -1 defensive, 0 balanced, 1 attacking, per team. */
    tactic: [number, number];

    constructor(readonly sides: [Side, Side], readonly human: [boolean, boolean], readonly smart: [number, number], tactic: [number, number] = [0, 0]) {
        this.tactic = [...tactic];
        for (const team of [0, 1] as const) {
            FORMATION.forEach((_, role) => this.men.push({
                team, role, x: 0, y: 0, vx: 0, vy: 0, fx: team ? -1 : 1, fy: 0, stats: sides[team].players[role].stats,
                stun: 0, slide: 0, cool: 0, stamina: 1, run: 0, cards: 0, off: false,
            }));
        }
        this.lineUp(0);
    }

    private goalX(team: 0 | 1): number { return team === 0 ? PW : 0; } // the goal this team attacks
    team(t: 0 | 1): Man[] { return this.men.filter((m) => m.team === t && !m.off); }

    private spot(m: Man): { x: number; y: number } {
        const [a0, b] = FORMATION[m.role];
        // Attacking pushes everyone up the pitch; defensive sits deep.
        const a = m.role === 0 ? a0 : clamp(a0 + this.tactic[m.team] * (m.role >= 3 ? 0.08 : 0.05), 0.12, 0.82);
        return { x: m.team ? PW * (1 - a) : PW * a, y: PH * b };
    }

    private lineUp(kick: 0 | 1): void {
        for (const m of this.men) {
            if (m.off) { m.x = PW / 2 + (m.team ? 40 : -40); m.y = -30; continue; }
            const s = this.spot(m), own = m.team ? PW - s.x : s.x;
            const d = Math.min(own, PW / 2 - 60);
            m.x = m.team ? PW - d : d;
            m.y = s.y;
            m.vx = m.vy = m.stun = m.slide = m.cool = 0;
            m.fx = m.team ? -1 : 1;
            m.fy = 0;
        }
        const st = this.men.find((m) => m.team === kick && m.role === 6 && !m.off) ?? this.team(kick).find((m) => m.role !== 0) ?? this.team(kick)[0];
        st.x = PW / 2 - (kick ? -8 : 8);
        st.y = PH / 2;
        this.ball = { x: PW / 2, y: PH / 2, z: 0, vx: 0, vy: 0, vz: 0 };
        this.owner = st;
        this.lastTouch = st;
        this.kickTeam = kick;
        this.target = null;
        this.phase = "kickoff";
        this.wait = 50;
    }

    /** Give the ball to `team` at a spot on the edge of the pitch. */
    private restart(team: 0 | 1, x: number, y: number, keeper = false): void {
        const squad = this.team(team).filter((m) => (keeper ? m.role === 0 : m.role !== 0));
        const taker = squad.reduce((a, b) => (dist(a, { x, y }) < dist(b, { x, y }) ? a : b));
        taker.x = x;
        taker.y = y;
        taker.vx = taker.vy = taker.stun = taker.slide = 0;
        taker.fx = Math.sign(PW / 2 - x) || 1;
        taker.fy = keeper ? 0 : Math.sign(PH / 2 - y) * 0.6;
        for (const m of this.men) {
            if (m.team === team || m.off) continue;
            const d = dist(m, { x, y });
            if (d < 90) {
                const a = Math.atan2(PH / 2 - y, PW / 2 - x);
                m.x = clamp(x + Math.cos(a) * 95 + (m.x - x) * 0.3, 10, PW - 10);
                m.y = clamp(y + Math.sin(a) * 95 + (m.y - y) * 0.3, 10, PH - 10);
            }
        }
        this.ball = { x, y, z: 0, vx: 0, vy: 0, vz: 0 };
        this.owner = taker;
        this.lastTouch = taker;
        this.target = null;
        this.holdTimer = 0;
        this.phase = "restart";
        this.wait = 35;
        this.events.push({ t: "whistle" });
    }

    step(input: [Controls | null, Controls | null]): void {
        if (this.phase === "over") return;
        this.input = input;
        if (this.phase === "goal" || this.phase === "halftime") {
            this.moveBall();
            if (--this.wait <= 0) {
                if (this.phase === "halftime") { this.half = 2; this.clock = 0; this.lineUp(1); }
                else this.lineUp(this.kickTeam);
            }
            return;
        }
        if (this.wait > 0) {
            this.wait--;
            this.pickActive();
            this.rememberButtons(input);
            return;
        }
        this.phase = "play";
        this.clock++;
        if (this.clock >= HALF_FRAMES && !this.dangerous()) {
            this.events.push({ t: "whistle" });
            this.phase = this.half === 1 ? "halftime" : "over";
            this.wait = 130;
            this.owner = null;
            return;
        }
        this.aiThink++;
        // A computer team chasing the game in the second half throws men forward.
        if (this.aiThink % 300 === 0) for (const t of [0, 1] as const) {
            if (this.human[t]) continue;
            const diff = this.score[t] - this.score[t === 0 ? 1 : 0];
            this.tactic[t] = this.half === 2 && this.clock > HALF_FRAMES * 0.4 ? (diff < 0 ? 1 : diff > 0 ? -1 : 0) : 0;
        }
        this.pickActive();
        for (const m of this.men) if (!m.off) this.think(m, input[m.team]);
        for (const t of [0, 1] as const) if (input[t]) this.humanButtons(t, input[t]!);
        this.rememberButtons(input);
        this.separate();
        this.moveBall();
        this.contest();
        this.outOfPlay();
    }

    /** Don't blow the whistle while a shot is on its way in. */
    private dangerous(): boolean {
        return !this.owner && Math.abs(this.ball.vx) > 3 && this.clock < HALF_FRAMES + 120;
    }

    private rememberButtons(input: [Controls | null, Controls | null]): void {
        for (const t of [0, 1]) { this.hadPass[t] = !!input[t]?.pass; this.hadShoot[t] = !!input[t]?.shoot; }
    }

    private pickActive(): void {
        for (const t of [0, 1] as const) {
            if (!this.human[t]) { this.active[t] = null; continue; }
            if (this.owner?.team === t) { this.active[t] = this.owner; continue; }
            if (this.target?.team === t && !this.owner) { this.active[t] = this.target; continue; }
            const cur = this.active[t], near = this.nearest(t);
            // Only swap when somebody else is clearly closer, so control doesn't flicker.
            if (!cur || cur.role === 0 || cur.stun > 0 || this.eta(near) + 18 < this.eta(cur)) this.active[t] = near;
        }
    }

    private eta(m: Man): number {
        return dist(m, { x: this.ball.x + this.ball.vx * 8, y: this.ball.y + this.ball.vy * 8 });
    }

    private nearest(t: 0 | 1, skip?: Man | null): Man {
        return this.team(t).filter((m) => m.role !== 0 && m !== skip && m.stun <= 0).reduce<Man | null>((a, b) => (!a || this.eta(b) < this.eta(a) ? b : a), null) ?? this.team(t)[4];
    }

    private speedOf(m: Man, sprint: boolean): number {
        const base = 1.75 + m.stats.pace * 0.085;
        return base * (sprint && m.stamina > 0.05 ? 1.3 : 1) * (this.owner === m ? 0.92 : 1);
    }

    private go(m: Man, dx: number, dy: number, sprint: boolean): void {
        const len = Math.hypot(dx, dy);
        const run = sprint && m.stamina > 0.05 && len > 0.1;
        m.stamina = clamp(m.stamina + (run ? -0.0045 : 0.0025), 0, 1);
        const v = len > 0.05 ? this.speedOf(m, run) * Math.min(1, len) : 0;
        const tx = len > 0.05 ? (dx / len) * v : 0, ty = len > 0.05 ? (dy / len) * v : 0;
        m.vx += (tx - m.vx) * 0.22;
        m.vy += (ty - m.vy) * 0.22;
        if (len > 0.05) {
            m.fx += (dx / len - m.fx) * 0.3;
            m.fy += (dy / len - m.fy) * 0.3;
        }
    }

    private goTo(m: Man, x: number, y: number, sprint = false): void {
        const dx = x - m.x, dy = y - m.y, d = Math.hypot(dx, dy);
        if (d < 4) this.go(m, 0, 0, false);
        else this.go(m, (dx / d) * Math.min(1, d / 14), (dy / d) * Math.min(1, d / 14), sprint && d > 30);
    }

    private think(m: Man, ctl: Controls | null): void {
        m.cool = Math.max(0, m.cool - 1);
        m.run += Math.hypot(m.vx, m.vy);
        if (m.stun > 0) {
            m.stun--;
            m.vx *= 0.85;
            m.vy *= 0.85;
        } else if (m.slide > 0) {
            m.slide--;
            m.vx *= 0.96;
            m.vy *= 0.96;
            if (m.slide === 0) m.stun = 26;
        } else if (m === this.active[m.team] && ctl) this.go(m, ctl.x, ctl.y, ctl.sprint);
        else if (m.role === 0) this.keeper(m);
        else if (m === this.owner) this.carry(m);
        else this.support(m);
        m.x = clamp(m.x + m.vx, -12, PW + 12);
        m.y = clamp(m.y + m.vy, -12, PH + 12);
    }

    private keeper(m: Man): void {
        const own = m.team === 0 ? 0 : PW, out = m.team === 0 ? 1 : -1, b = this.ball;
        if (this.owner === m) {
            // Hold it a moment, then give it to somebody free.
            this.go(m, 0, 0, false);
            if (++this.holdTimer > 45) this.pass(m, m.team === 0 ? 1 : -1, (Math.random() - 0.5) * 1.4);
            return;
        }
        const incoming = !this.owner && b.vx * out < -2.2;
        if (incoming) {
            // Shot: move to where it will cross the line.
            const frames = Math.max(1, (own + out * 14 - b.x) / b.vx);
            const y = clamp(b.y + b.vy * frames * 0.82, PH / 2 - GOAL_H / 2, PH / 2 + GOAL_H / 2);
            const d = y - m.y, reach = 2.1 + m.stats.tackle * 0.14;
            m.vx += (clamp(own + out * 14 - m.x, -2, 2) - m.vx) * 0.3;
            m.vy += (clamp(d, -reach, reach) - m.vy) * 0.4;
            m.fx = out;
            return;
        }
        const loose = !this.owner && dist(m, b) < 130 && Math.abs(b.x - own) < 150 && Math.abs(b.y - PH / 2) < 170;
        if (loose && this.nearest(m.team === 0 ? 1 : 0) && dist(m, b) < dist(this.nearest(m.team === 0 ? 1 : 0), b) + 10) return this.goTo(m, b.x, b.y, true);
        const off = clamp(Math.abs(b.x - own) * 0.16, 16, 70);
        const ang = Math.atan2(b.y - PH / 2, Math.abs(b.x - own) + 40);
        this.goTo(m, own + out * off, PH / 2 + Math.sin(ang) * (GOAL_H / 2 - 8));
    }

    /** Computer player with the ball. */
    private carry(m: Man): void {
        const gx = this.goalX(m.team), smart = this.smart[m.team], dir = m.team === 0 ? 1 : -1;
        const d = Math.hypot(gx - m.x, PH / 2 - m.y);
        const foes = this.team(m.team === 0 ? 1 : 0).filter((f) => f.stun <= 0);
        const near = foes.reduce((a, b) => (dist(a, m) < dist(b, m) ? a : b)), press = dist(near, m);
        this.holdTimer++;
        const decide = this.aiThink % Math.round(22 - smart * 12) === m.role % 5;
        if (decide && this.holdTimer > 8) {
            const range = 190 + m.stats.shot * 9;
            if (d < range && Math.random() < 0.3 + smart * 0.4 + (d < 150 ? 0.3 : 0)) {
                const corner = (Math.random() < 0.5 ? -1 : 1) * GOAL_H * (0.22 + smart * 0.17);
                return this.shoot(m, PH / 2 + corner, clamp(0.35 + d / 600 + Math.random() * 0.2, 0.3, 0.95));
            }
            if (press < 46 || this.holdTimer > 110 || Math.random() < 0.06 + smart * 0.1) {
                const best = this.bestMate(m, dir, 0, 0.5 + smart * 0.5);
                if (best && (press < 46 || best.score > 60)) return this.passTo(m, best.man);
            }
        }
        // Head for goal, bending away from the closest defender.
        let dx = gx - m.x, dy = (PH / 2 - m.y) * (d < 320 ? 1 : 0.35);
        const len = Math.hypot(dx, dy) || 1;
        dx /= len;
        dy /= len;
        if (press < 90) {
            const ax = (m.x - near.x) / press, ay = (m.y - near.y) / press, w = (90 - press) / 90;
            const ahead = (near.x - m.x) * dir > -5;
            if (ahead) { dy += (ay || 0.5) * w * 1.7; dx += ax * w * 0.4; }
        }
        if (m.y < 30) dy += 0.6;
        if (m.y > PH - 30) dy -= 0.6;
        this.go(m, dx, dy, press < 110 || d < 260);
    }

    /** Computer player without the ball. */
    private support(m: Man): void {
        const b = this.ball, smart = this.smart[m.team], home = this.spot(m), mine = this.owner?.team === m.team;
        const human = this.active[m.team];
        if (this.target === m && !this.owner) {
            return this.goTo(m, b.x + b.vx * 7, b.y + b.vy * 7, true);
        }
        if (!mine) {
            const chaser = this.nearest(m.team, human);
            // With a human on the team, team-mates cover instead of piling in.
            const chase = m === chaser && (!human || !this.owner || smart > 0.6);
            if (chase) {
                const o = this.owner;
                // Sometimes they go to ground for it, which can be a foul.
                if (o && o.role !== 0 && m.cool <= 0 && dist(m, o) < 28 && Math.random() < 0.012 + smart * 0.02) return this.slideIn(m, o.x - m.x, o.y - m.y);
                const lead = this.owner ? 5 + smart * 8 : 7;
                const vx = this.owner ? this.owner.vx : b.vx, vy = this.owner ? this.owner.vy : b.vy;
                this.goTo(m, b.x + vx * lead, b.y + vy * lead, true);
                return;
            }
        }
        // Shape slides with the ball; attackers push on when we have it.
        const dir = m.team === 0 ? 1 : -1, shift = (b.x - PW / 2) * (mine ? 0.62 : 0.5) + (mine ? dir * 70 : -dir * 25);
        let x = clamp(home.x + shift, 40, PW - 40), y = home.y + (b.y - PH / 2) * 0.28;
        if (!mine && m.role <= 2) {
            // Defenders sit between their attacker and the goal.
            const foes = this.team(m.team === 0 ? 1 : 0).filter((f) => f.role >= 3);
            const foe = foes.reduce((p, q) => (Math.hypot(p.x - x, p.y - y) < Math.hypot(q.x - x, q.y - y) ? p : q));
            const own = m.team === 0 ? 0 : PW;
            if (Math.hypot(foe.x - x, foe.y - y) < 170) {
                const k = 0.3 + smart * 0.45;
                x += (foe.x + (own - foe.x) * 0.14 - x) * k;
                y += (foe.y + (PH / 2 - foe.y) * 0.14 - y) * k;
            }
        } else if (mine && this.owner) {
            y += Math.sin(this.aiThink * 0.012 + m.role * 2) * 36;
            if (dist(m, this.owner) < 70) y += m.y > this.owner.y ? 60 : -60;
        }
        this.goTo(m, x, clamp(y, 24, PH - 24), Math.hypot(x - m.x, y - m.y) > 120);
    }

    // --- Kicking ------------------------------------------------------------

    private kick(m: Man, vx: number, vy: number, vz: number): void {
        this.owner = null;
        this.lastTouch = m;
        m.cool = 16;
        this.holdTimer = 0;
        Object.assign(this.ball, { vx, vy, vz, z: Math.max(this.ball.z, 1) });
        this.events.push({ t: "kick" });
    }

    /** Team-mate who'd be best to pass to when aiming (ax, ay). */
    private bestMate(m: Man, ax: number, ay: number, care: number): { man: Man; score: number } | null {
        const len = Math.hypot(ax, ay) || 1, foes = this.team(m.team === 0 ? 1 : 0), dir = m.team === 0 ? 1 : -1;
        let best: { man: Man; score: number } | null = null;
        for (const k of this.team(m.team)) {
            if (k === m || k.role === 0 || k.stun > 0) continue;
            const dx = k.x - m.x, dy = k.y - m.y, d = Math.hypot(dx, dy);
            if (d < 35 || d > 620) continue;
            const cos = (dx * ax + dy * ay) / (d * len);
            let score = cos * 160 - Math.abs(d - 190) * 0.22 + dx * dir * 0.12;
            for (const f of foes) {
                const t = clamp(((f.x - m.x) * dx + (f.y - m.y) * dy) / (d * d), 0, 1);
                const gap = Math.hypot(m.x + dx * t - f.x, m.y + dy * t - f.y);
                if (gap < 34) score -= (34 - gap) * 2.6 * care;
            }
            if (!best || score > best.score) best = { man: k, score };
        }
        return best;
    }

    private pass(m: Man, ax: number, ay: number): void {
        const best = this.bestMate(m, ax, ay, 0.5);
        if (best) this.passTo(m, best.man);
        else this.kick(m, ax * 6, ay * 6, 1);
    }

    private passTo(m: Man, to: Man): void {
        const d0 = dist(m, to), v = clamp(3.8 + d0 * 0.0165, 4.6, 12);
        const lead = d0 / v * 0.8;
        const err = (11 - m.stats.pass) * 0.006 * (Math.random() - 0.5) * 2;
        const a = Math.atan2(to.y + to.vy * lead - m.y, to.x + to.vx * lead - m.x) + err;
        this.target = to;
        this.kick(m, Math.cos(a) * v, Math.sin(a) * v, d0 > 260 ? 2.6 : 0.4);
    }

    /** A lofted ball into space ahead of a team-mate. */
    private lob(m: Man, ax: number, ay: number, hold: number): void {
        const power = clamp(hold / 40, 0.3, 1), dir = m.team === 0 ? 1 : -1;
        const best = this.bestMate(m, ax, ay, 0.15);
        if (!best) { this.kick(m, ax * (6 + power * 5), ay * (6 + power * 5), 3.4 + power * 1.6); return; }
        const k = best.man, tx = clamp(k.x + dir * (50 + power * 60) + k.vx * 14, 20, PW - 20), ty = clamp(k.y + k.vy * 14, 20, PH - 20);
        const d = Math.hypot(tx - m.x, ty - m.y), v = clamp(3.5 + d * 0.012, 5, 11.5), a = Math.atan2(ty - m.y, tx - m.x);
        this.target = k;
        this.kick(m, Math.cos(a) * v, Math.sin(a) * v, 3.2 + power * 1.4);
    }

    private shoot(m: Man, y: number, power: number): void {
        const gx = this.goalX(m.team), v = 7.5 + power * 6 + m.stats.shot * 0.22;
        const d = Math.hypot(gx - m.x, y - m.y);
        const err = (0.02 + (11 - m.stats.shot) * 0.011 + Math.max(0, power - 0.8) * 0.28) * (Math.random() - 0.5) * 2;
        const a = Math.atan2(y - m.y, gx - m.x) + err;
        this.target = null;
        this.shots[m.team]++;
        this.kick(m, Math.cos(a) * v, Math.sin(a) * v, power * 3.1 + d * 0.0012);
    }

    private humanButtons(t: 0 | 1, c: Controls): void {
        const m = this.active[t];
        const passed = c.pass && !this.hadPass[t], let_go = !c.shoot && this.hadShoot[t];
        if (!m || m.stun > 0 || m.slide > 0) { this.charge[t] = 0; this.passHold[t] = 0; return; }
        if (this.owner !== m) {
            this.charge[t] = 0;
            this.passHold[t] = 0;
            if (passed) {
                // Switch to the next closest player.
                const other = this.nearest(t, m);
                if (!this.target || this.target.team !== t) this.active[t] = other;
            } else if (c.shoot && !this.hadShoot[t]) this.slideIn(m, c.x || m.fx, c.y || (c.x ? 0 : m.fy));
            return;
        }
        const aim = Math.hypot(c.x, c.y) > 0.2 ? c : { x: m.fx, y: m.fy };
        // Tap pass for a ground pass; hold it for a lofted ball over the top.
        if (c.pass) { this.passHold[t]++; this.charge[t] = 0; return; }
        if (this.hadPass[t] && this.passHold[t] > 0) {
            const hold = this.passHold[t];
            this.passHold[t] = 0;
            return hold < 12 ? this.pass(m, aim.x, aim.y) : this.lob(m, aim.x, aim.y, hold);
        }
        if (c.shoot) this.charge[t] = Math.min(1, this.charge[t] + 1 / 42);
        else if (let_go && this.charge[t] > 0) {
            const gx = this.goalX(t), dir = t === 0 ? 1 : -1;
            const power = Math.max(0.15, this.charge[t]);
            this.charge[t] = 0;
            // Facing goal: up/down picks the corner. Facing away: just boot it that way.
            if (aim.x * dir > -0.3 || Math.abs(gx - m.x) < 200) return this.shoot(m, PH / 2 + clamp(aim.y * 1.3, -1, 1) * GOAL_H * 0.4, power);
            this.kick(m, aim.x * (6 + power * 6), aim.y * (6 + power * 6), 1 + power * 3);
        }
    }

    private slideIn(m: Man, dx: number, dy: number): void {
        const len = Math.hypot(dx, dy) || 1;
        m.vx = (dx / len) * 5;
        m.vy = (dy / len) * 5;
        m.fx = dx / len;
        m.fy = dy / len;
        m.slide = 16;
    }

    // --- The ball -------------------------------------------------------------

    private moveBall(): void {
        const b = this.ball, o = this.owner;
        if (o) {
            const len = Math.hypot(o.fx, o.fy) || 1, tap = 11 + Math.sin(o.run * 0.16) * 3;
            b.x += (o.x + (o.fx / len) * tap - b.x) * 0.5;
            b.y += (o.y + (o.fy / len) * tap - b.y) * 0.5;
            b.z = o.role === 0 ? 10 : 0;
            b.vx = o.vx;
            b.vy = o.vy;
            b.vz = 0;
            return;
        }
        b.x += b.vx;
        b.y += b.vy;
        b.z += b.vz;
        b.vz -= 0.16;
        if (b.z <= 0) {
            b.z = 0;
            b.vz = b.vz < -0.8 ? -b.vz * 0.5 : 0;
            b.vx *= DT_FRICTION;
            b.vy *= DT_FRICTION;
        } else { b.vx *= 0.994; b.vy *= 0.994; }
        const inGoal = b.x < 0 || b.x > PW;
        if (inGoal && Math.abs(b.y - PH / 2) < GOAL_H / 2 + 6) {
            // The net catches it.
            if (b.x < -GOAL_D + 4 || b.x > PW + GOAL_D - 4) { b.vx *= -0.15; b.x = clamp(b.x, -GOAL_D + 4, PW + GOAL_D - 4); }
            b.vx *= 0.86;
        }
    }

    /** Who gets the ball: picking it up, saves, and tackles. */
    private contest(): void {
        const b = this.ball, o = this.owner;
        if (o) {
            for (const m of this.men) {
                if (m.off || m.team === o.team || m.stun > 0 || m.cool > 0 || o.role === 0) continue;
                const d = dist(m, b);
                if (m.slide > 0 && d < 24 && dist(m, o) < 17) {
                    // Slides that take the man and not the ball, or come from behind, are fouls.
                    const behind = m.fx * o.fx + m.fy * o.fy > 0.55;
                    const missed = d > 17 || Math.random() > 0.8 + (m.stats.tackle - 5) * 0.03;
                    if (missed || (behind && Math.random() < 0.55)) return this.foul(m, o, behind);
                }
                if (m.slide > 0 ? d < 19 : d < 13) {
                    const edge = (m.stats.tackle - o.stats.pace * 0.5 - o.stats.pass * 0.5) * 0.03;
                    const human = m === this.active[m.team];
                    const chance = m.slide > 0 ? 0.8 + edge : human ? 0.07 + edge * 0.3 : 0.025 + this.smart[m.team] * 0.05 + edge * 0.3;
                    if (Math.random() >= chance) { if (m.slide > 0) m.cool = 20; continue; }
                    this.events.push({ t: "tackle" });
                    o.stun = m.slide > 0 ? 34 : 14;
                    o.cool = 30;
                    m.slide = 0;
                    this.take(m);
                    return;
                }
            }
            return;
        }
        if (this.header()) return;
        let best: Man | null = null, bd = 1e9;
        for (const m of this.men) {
            if (m.off || m.cool > 0 || m.stun > 0) continue;
            const d = dist(m, b), keeper = m.role === 0;
            const reach = keeper ? 17 + m.stats.tackle * 0.5 : 14, high = keeper ? BAR : 20;
            if (d < reach && b.z < high && d < bd) { best = m; bd = d; }
        }
        if (!best) return;
        const v = Math.hypot(b.vx, b.vy);
        if (best.role === 0 && this.lastTouch?.team !== best.team && v > 5) {
            this.events.push({ t: "save" });
            // Hard shots get pushed away, or squirm through.
            const hold = 1.15 - v * 0.06 + best.stats.tackle * 0.03 - bd * 0.012;
            if (Math.random() > hold) {
                best.cool = 12;
                if (Math.random() < 0.3) { b.vx *= 0.75; return; }
                b.vx *= -0.35;
                b.vy = (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 3);
                b.vz = 1.5;
                this.lastTouch = best;
                return;
            }
        } else if (v > 8.5 && best !== this.target && Math.random() < 0.55) {
            // Too fast to trap: deflection.
            best.cool = 10;
            this.lastTouch = best;
            b.vx *= 0.5;
            b.vy = b.vy * 0.5 + (Math.random() - 0.5) * 4;
            return;
        }
        this.take(best);
    }

    /** A ball in the air at head height: heads and volleys at goal, or clearances. */
    private header(): boolean {
        const b = this.ball;
        if (b.z < 14 || b.z > 40) return false;
        for (const m of this.men) {
            if (m.off || m.role === 0 || m.cool > 0 || m.stun > 0 || m.slide > 0 || dist(m, b) > 17) continue;
            const ctl = m === this.active[m.team] ? this.input[m.team] : null;
            const gx = this.goalX(m.team), own = m.team === 0 ? 0 : PW, dGoal = Math.hypot(gx - m.x, PH / 2 - m.y);
            let ty: number, tx: number;
            if (ctl) {
                if (!ctl.shoot && !ctl.pass) continue;
                if (ctl.pass) { tx = m.x + (ctl.x || m.fx) * 160; ty = m.y + (ctl.y || m.fy) * 160; }
                else { tx = gx; ty = PH / 2 + clamp(ctl.y * 1.3, -1, 1) * GOAL_H * 0.38; }
            } else if (dGoal < 300 && Math.random() < 0.3 + this.smart[m.team] * 0.4) {
                tx = gx; ty = PH / 2 + (Math.random() - 0.5) * GOAL_H * 0.8;
            } else if (Math.abs(m.x - own) < PW * 0.4) {
                tx = m.x + (m.team === 0 ? 1 : -1) * 260; ty = m.y + (Math.random() - 0.5) * 260;
            } else continue;
            const atGoal = tx === gx;
            const v = atGoal ? 7.5 + m.stats.shot * 0.3 : 7, a = Math.atan2(ty - m.y, tx - m.x) + (Math.random() - 0.5) * (atGoal ? 0.12 : 0.3);
            if (atGoal) this.shots[m.team]++;
            this.target = null;
            this.kick(m, Math.cos(a) * v, Math.sin(a) * v, atGoal ? 0.6 : 2.2);
            this.events.push({ t: "header", by: this.sides[m.team].players[m.role].name });
            return true;
        }
        return false;
    }

    private foul(by: Man, victim: Man, behind: boolean): void {
        const team = by.team, fouled = victim.team;
        this.fouls[team]++;
        by.slide = 0;
        by.stun = 22;
        by.cool = 30;
        victim.stun = 40;
        const roll = Math.random();
        let card: "yellow" | "red" | null = null;
        if (roll < (behind ? 0.08 : 0.02)) card = "red";
        else if (roll < (behind ? 0.5 : 0.22)) card = by.cards ? "red" : "yellow";
        if (card === "yellow") by.cards++;
        const b = this.ball, x = victim.x, y = victim.y;
        // In the box that the fouled team attacks: a penalty.
        const penalty = Math.abs(x - this.goalX(fouled)) < 160 && Math.abs(y - PH / 2) < 165;
        this.events.push({ t: "foul", team, by: this.sides[team].players[by.role].name, card, penalty });
        if (card === "red") by.off = true;
        b.vx = b.vy = 0;
        if (penalty) this.penalty(fouled);
        else this.restart(fouled, clamp(x, 12, PW - 12), clamp(y, 12, PH - 12));
        if (by.off) { by.x = PW / 2 + (team ? 40 : -40); by.y = -30; }
        this.wait = 60;
    }

    private penalty(team: 0 | 1): void {
        const spotX = team === 0 ? PW - 112 : 112, dir = team === 0 ? 1 : -1;
        const squad = this.team(team).filter((m) => m.role !== 0);
        const taker = squad.reduce((a, b) => (b.stats.shot > a.stats.shot ? b : a));
        for (const m of this.men) {
            if (m.off) continue;
            m.vx = m.vy = m.slide = m.stun = 0;
            if (m === taker) continue;
            if (m.role === 0 && m.team !== team) { m.x = this.goalX(team) - dir * 10; m.y = PH / 2; continue; }
            // Everyone else waits outside the box.
            if ((m.x - (spotX - dir * 60)) * dir > 0) m.x = spotX - dir * (70 + Math.random() * 60);
        }
        taker.x = spotX - dir * 14;
        taker.y = PH / 2;
        taker.fx = dir;
        taker.fy = 0;
        this.ball = { x: spotX, y: PH / 2, z: 0, vx: 0, vy: 0, vz: 0 };
        this.owner = taker;
        this.lastTouch = taker;
        this.target = null;
        this.holdTimer = 0;
        this.phase = "restart";
    }

    private take(m: Man): void {
        this.owner = m;
        this.lastTouch = m;
        this.target = null;
        this.holdTimer = 0;
        if (this.human[m.team]) this.active[m.team] = m;
        this.charge[m.team] = 0;
    }

    private outOfPlay(): void {
        const b = this.ball, last = this.lastTouch?.team ?? 0;
        if (this.owner) {
            // Dribbling over the line gives it away.
            if (b.x > -4 && b.x < PW + 4 && b.y > -4 && b.y < PH + 4) return;
            if (this.owner.role === 0) return;
        }
        const left = b.x < 0, right = b.x > PW;
        if (left || right) {
            const off = Math.abs(b.y - PH / 2);
            if (off < GOAL_H / 2 && b.z < BAR) {
                const team: 0 | 1 = right ? 0 : 1, by = this.lastTouch!;
                this.score[team]++;
                const own = by.team !== team;
                // A keeper's touch on the way in isn't an own goal worth naming.
                this.events.push({ t: "goal", team, own: own && by.role !== 0, by: this.sides[by.team].players[by.role].name });
                this.scorer = team;
                this.owner = null;
                this.kickTeam = team === 0 ? 1 : 0;
                this.phase = "goal";
                this.wait = 130;
                return;
            }
            if (off < GOAL_H / 2 + 5 && b.z < BAR + 5 && Math.abs(b.vx) > 2) {
                this.events.push({ t: "post" });
                b.vx *= -0.6;
                b.x = left ? 2 : PW - 2;
                return;
            }
            const defending: 0 | 1 = left ? 0 : 1;
            if (last === defending) this.restart(defending === 0 ? 1 : 0, left ? 8 : PW - 8, b.y < PH / 2 ? 8 : PH - 8);
            else this.restart(defending, left ? 55 : PW - 55, PH / 2, true);
        } else if (b.y < 0 || b.y > PH) this.restart(last === 0 ? 1 : 0, clamp(b.x, 10, PW - 10), b.y < 0 ? 6 : PH - 6);
    }

    private separate(): void {
        for (let i = 0; i < this.men.length; i++) for (let j = i + 1; j < this.men.length; j++) {
            const a = this.men[i], c = this.men[j], dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy);
            if (a.off || c.off) continue;
            if (d > 15 || d < 0.01 || a.slide > 0 || c.slide > 0) continue;
            const push = (15 - d) / 2 / d;
            a.x -= dx * push * 0.5;
            a.y -= dy * push * 0.5;
            c.x += dx * push * 0.5;
            c.y += dy * push * 0.5;
        }
    }
}
