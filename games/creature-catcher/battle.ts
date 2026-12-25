// Turn-based battle rules without any drawing. The screen asks for a turn and
// then plays back the list of things that happened.

import { ITEMS, MAX_LEVEL, MOVES, SPECIES, effect, stats, xpNeed, type Ail, type Mon } from "./data";

export type Act = { k: "move"; i: number } | { k: "item"; id: string; at: number } | { k: "swap"; i: number } | { k: "run" } | { k: "rest" };

export type Ev =
    | { t: "say"; text: string }
    | { t: "use"; side: 0 | 1; move: string }
    | { t: "hit"; side: 0 | 1; hp: number; dmg: number; k: number }
    | { t: "heal"; side: 0 | 1; hp: number }
    | { t: "faint"; side: 0 | 1 }
    | { t: "enter"; side: 0 | 1; i: number }
    | { t: "bubble"; item: string; wobbles: number; caught: boolean }
    | { t: "level"; i: number; l: number };

export type Result = "win" | "lose" | "caught" | "fled";

const AIL_TEXT: Record<Ail, string> = { burn: "is burning!", poison: "is poisoned!", sleep: "fell asleep!", numb: "went numb!" };
const STAT_TEXT = { atk: "attack", def: "guard", spd: "speed" };
export const MAX_ENERGY = 5;

interface Sit { atk: number; def: number; spd: number; energy: number; sleep: number }
const fresh = (): Sit => ({ atk: 0, def: 0, spd: 0, energy: 2, sleep: 0 });
const boost = (n: number): number => (n >= 0 ? 1 + n * 0.3 : 1 / (1 - n * 0.3));

export class Battle {
    at: [number, number];
    sit: [Sit, Sit] = [fresh(), fresh()];
    ev: Ev[] = [];
    result: Result | null = null;
    /** Your creature fainted: pick another with `send`. */
    mustSwap = false;
    private fought = new Set<number>();
    private tries = 0;

    constructor(readonly team: [Mon[], Mon[]], readonly wild: boolean, readonly smart: number, readonly rnd: () => number = Math.random) {
        this.at = [team[0].findIndex((m) => m.hp > 0), 0];
        this.fought.add(this.at[0]);
    }

    mon(side: 0 | 1): Mon { return this.team[side][this.at[side]]; }
    name(side: 0 | 1): string { return (side ? (this.wild ? "Wild " : "Their ") : "") + SPECIES[this.mon(side).s].name; }
    private say(text: string): void { this.ev.push({ t: "say", text }); }

    speed(side: 0 | 1): number {
        const m = this.mon(side);
        return stats(m).spd * boost(this.sit[side].spd) * (m.a === "numb" ? 0.6 : 1);
    }

    damage(side: 0 | 1, id: string): number {
        const mv = MOVES[id], a = this.mon(side), d = this.mon(side ? 0 : 1), foe = side ? 0 : 1;
        if (!mv.power) return 0;
        const own = SPECIES[a.s].elem.includes(mv.elem) ? 1.25 : 1;
        const atk = stats(a).atk * boost(this.sit[side].atk) * (a.a === "burn" ? 0.8 : 1), def = stats(d).def * boost(this.sit[foe].def);
        return mv.power * Math.pow(atk / def, 0.85) * (0.13 + 0.0065 * a.l) * own * effect(mv.elem, SPECIES[d.s].elem);
    }

    /** Play one full turn. */
    turn(act: Act): void {
        if (this.result || this.mustSwap) return;
        const foeAct = this.think();
        if (act.k === "run") {
            this.tries++;
            if (!this.wild) { this.say("You can't run from a keeper battle!"); return; }
            if (this.rnd() < 0.55 + (this.speed(0) / this.speed(1) - 1) * 0.5 + this.tries * 0.2) { this.say("Got away safely!"); this.result = "fled"; return; }
            this.say("Couldn't get away!");
        } else if (act.k === "swap") this.enter(0, act.i);
        else if (act.k === "item") { if (this.item(act.id, act.at)) return; }
        const mine = act.k === "move" ? this.mon(0).m[act.i] : act.k === "rest" ? "rest" : null;
        const order: (0 | 1)[] = [];
        if (mine) {
            const p = (id: string): number => (id !== "rest" && MOVES[id].first ? 1 : 0);
            const d = p(mine) - p(foeAct) || this.speed(0) - this.speed(1);
            order.push(...((d >= 0 ? [0, 1] : [1, 0]) as (0 | 1)[]));
        } else order.push(1);
        for (const s of order) {
            if (this.result || this.mon(0).hp <= 0 || this.mon(1).hp <= 0) break;
            this.use(s, s ? foeAct : mine!);
        }
        for (const s of [0, 1] as const) this.upkeep(s);
        this.settle();
    }

    /** Send in a replacement after a faint. */
    send(i: number): void {
        this.mustSwap = false;
        this.enter(0, i);
    }

    private enter(side: 0 | 1, i: number): void {
        this.at[side] = i;
        this.sit[side] = fresh();
        if (side === 0) this.fought.add(i);
        else this.fought = new Set([this.at[0]]);
        this.ev.push({ t: "enter", side, i });
        this.say(side ? `They send out ${SPECIES[this.mon(1).s].name}!` : `Go, ${SPECIES[this.mon(0).s].name}!`);
    }

    private use(side: 0 | 1, id: string): void {
        const a = this.mon(side), foe = side ? 0 : 1, d = this.mon(foe), sit = this.sit[side], who = this.name(side);
        if (a.a === "sleep") {
            if (--sit.sleep > 0) { this.say(`${who} is fast asleep.`); return; }
            a.a = undefined;
            this.say(`${who} woke up!`);
        }
        if (a.a === "numb" && this.rnd() < 0.25) { this.say(`${who} is too numb to move!`); return; }
        if (id === "rest") { sit.energy = Math.min(MAX_ENERGY, sit.energy + 1); this.say(`${who} catches its breath. +1 energy`); return; }
        const mv = MOVES[id];
        sit.energy = Math.max(0, sit.energy - mv.cost);
        this.say(`${who} uses ${mv.name}!`);
        this.ev.push({ t: "use", side, move: id });
        if (this.rnd() * 100 >= mv.acc) { this.say("It missed!"); return; }
        if (mv.power) {
            const crit = this.rnd() < 0.06, k = effect(mv.elem, SPECIES[d.s].elem);
            const dmg = Math.min(d.hp, Math.max(1, Math.round(this.damage(side, id) * (0.9 + this.rnd() * 0.2) * (crit ? 1.5 : 1))));
            d.hp -= dmg;
            this.ev.push({ t: "hit", side: foe, hp: d.hp, dmg, k });
            if (crit) this.say("A perfect hit!");
            if (k > 1.3) this.say("It's super strong!");
            else if (k < 0.8) this.say("It's not very strong…");
            if (mv.drain) this.mend(side, dmg * mv.drain);
        }
        if (mv.heal) this.mend(side, stats(a).hp * mv.heal);
        if (mv.ail && d.hp > 0) {
            if (d.a) { if (!mv.power) this.say("But it had no effect."); }
            else if (this.rnd() < mv.ail[1]) {
                d.a = mv.ail[0];
                if (d.a === "sleep") this.sit[foe].sleep = 2 + Math.floor(this.rnd() * 2);
                this.say(`${this.name(foe)} ${AIL_TEXT[d.a]}`);
            }
        }
        if (mv.stat && (mv.stat[0] === "me" || d.hp > 0)) {
            const [w, st, n] = mv.stat, t = w === "me" ? side : foe, before = this.sit[t][st];
            this.sit[t][st] = Math.max(-4, Math.min(4, before + n));
            if (this.sit[t][st] !== before) this.say(`${this.name(t)}'s ${STAT_TEXT[st]} went ${n > 0 ? "up" : "down"}!`);
            else if (!mv.power) this.say(`It can't go any ${n > 0 ? "higher" : "lower"}.`);
        }
    }

    private mend(side: 0 | 1, n: number): void {
        const m = this.mon(side);
        m.hp = Math.min(stats(m).hp, m.hp + Math.max(1, Math.round(n)));
        this.ev.push({ t: "heal", side, hp: m.hp });
    }

    private upkeep(side: 0 | 1): void {
        const m = this.mon(side);
        if (m.hp <= 0 || this.result) return;
        this.sit[side].energy = Math.min(MAX_ENERGY, this.sit[side].energy + 1);
        if (m.a === "burn" || m.a === "poison") {
            const dmg = Math.min(m.hp, Math.max(1, Math.round(stats(m).hp / (m.a === "burn" ? 14 : 10))));
            m.hp -= dmg;
            this.say(`${this.name(side)} is hurt by ${m.a === "burn" ? "its burn" : "poison"}.`);
            this.ev.push({ t: "hit", side, hp: m.hp, dmg, k: 1 });
        }
    }

    private settle(): void {
        if (this.result) return;
        if (this.mon(1).hp <= 0) {
            this.say(`${this.name(1)} fainted!`);
            this.ev.push({ t: "faint", side: 1 });
            this.reward(this.mon(1));
        }
        if (this.mon(0).hp <= 0) {
            this.say(`${this.name(0)} fainted!`);
            this.ev.push({ t: "faint", side: 0 });
            if (!this.team[0].some((m) => m.hp > 0)) { this.result = "lose"; return; }
            this.mustSwap = true;
        }
        if (this.mon(1).hp <= 0) {
            const next = this.team[1].findIndex((m) => m.hp > 0);
            if (next < 0) { this.result = "win"; this.mustSwap = false; }
            else this.enter(1, next);
        }
    }

    /** Everyone learns a bit; those who fought learn most. */
    private reward(foe: Mon): void {
        const base = (10 + foe.l * 3.4) * (1 + SPECIES[foe.s].stage * 0.15 + (SPECIES[foe.s].rare === 3 ? 0.6 : 0)) * (this.wild ? 1 : 1.5);
        this.team[0].forEach((m, i) => {
            if (m.hp <= 0 || m.l >= MAX_LEVEL) return;
            m.x += Math.round(base * (this.fought.has(i) ? 1 : 0.55) * Math.max(0.25, Math.min(2.2, Math.pow(foe.l / m.l, 1.6))));
            while (m.x >= xpNeed(m.l) && m.l < MAX_LEVEL) {
                m.x -= xpNeed(m.l);
                const before = stats(m).hp;
                m.l++;
                m.hp += stats(m).hp - before;
                this.say(`${SPECIES[m.s].name} grew to level ${m.l}!`);
                this.ev.push({ t: "level", i, l: m.l });
                for (const [l, k] of SPECIES[m.s].learn) if (l === m.l && !m.m.includes(k)) {
                    if (m.m.length < 4) { m.m.push(k); this.say(`It learned ${MOVES[k].name}!`); }
                    else this.say(`It can now use ${MOVES[k].name}. Pick moves on the Team screen.`);
                }
            }
        });
    }

    catchChance(item: string): number {
        const m = this.mon(1), rate = [0.8, 0.55, 0.36, 0.14][SPECIES[m.s].rare] * (SPECIES[m.s].stage ? 0.75 : 1);
        return Math.min(1, rate * ITEMS[item].power * (1.15 - 0.8 * (m.hp / stats(m).hp)) * (m.a ? 1.35 : 1));
    }

    /** Returns true when the battle ended with a catch. */
    private item(id: string, at: number): boolean {
        const it = ITEMS[id];
        if (it.kind === "bubble") {
            const p = this.catchChance(id), caught = this.rnd() < p;
            const wobbles = caught ? 3 : Math.min(2, Math.floor(this.rnd() * 2 + p * 1.6));
            this.say(`You throw a ${it.name}!`);
            this.ev.push({ t: "bubble", item: id, wobbles, caught });
            this.say(caught ? `Got it! ${SPECIES[this.mon(1).s].name} is your friend now!` : ["It popped straight out!", "So close!", "Argh, it almost stayed in!"][wobbles]);
            if (caught) this.result = "caught";
            return caught;
        }
        useItem(this.team[0][at], id);
        this.say(`${SPECIES[this.team[0][at].s].name} gets a ${it.name}.`);
        if (at === this.at[0]) this.ev.push({ t: "heal", side: 0, hp: this.mon(0).hp });
        return false;
    }

    /** The other side's choice. */
    private think(): string {
        const m = this.mon(1), me = this.mon(0), sit = this.sit[1], can = m.m.filter((k) => MOVES[k].cost <= sit.energy);
        if (!can.length) return "rest";
        if (this.rnd() > this.smart) return can[Math.floor(this.rnd() * can.length)];
        let best = can[0], top = -1;
        for (const k of can) {
            const mv = MOVES[k], dmg = this.damage(1, k) * (mv.acc / 100);
            let v = dmg >= me.hp ? 400 - mv.cost * 10 : (dmg / me.hp) * 100 * (mv.cost ? 1 - mv.cost * 0.06 : 1);
            if (mv.drain) v += (1 - m.hp / stats(m).hp) * 15;
            if (!mv.power) {
                v = 8;
                if (mv.ail) v = me.a ? 0 : 34;
                if (mv.heal) v = m.hp / stats(m).hp < 0.4 ? 60 : 0;
                if (mv.stat) v = Math.abs(sit[mv.stat[1]]) >= 2 || (mv.stat[0] === "foe" && this.sit[0].atk <= -2) ? 0 : m.hp / stats(m).hp > 0.6 ? 24 : 5;
            }
            v *= 0.85 + this.rnd() * 0.3;
            if (v > top) { top = v; best = k; }
        }
        return best;
    }
}

/** Would this item do anything for this creature? */
export function itemHelps(m: Mon, id: string): boolean {
    const it = ITEMS[id], max = stats(m).hp;
    if (it.kind === "heal") return m.hp > 0 && m.hp < max;
    if (it.kind === "revive") return m.hp <= 0;
    if (it.kind === "cure") return !!m.a && m.hp > 0;
    return false;
}

export function useItem(m: Mon, id: string): void {
    const it = ITEMS[id], max = stats(m).hp;
    if (it.kind === "heal") m.hp = Math.min(max, m.hp + it.power);
    if (it.kind === "revive") { m.hp = Math.round(max * it.power); m.a = undefined; }
    if (it.kind === "cure") m.a = undefined;
}

/** Evolve if it's time. Returns the new name, or null. */
export function evolve(m: Mon): string | null {
    const e = SPECIES[m.s].evolve;
    if (!e || m.l < e.at || m.hp <= 0) return null;
    const before = stats(m).hp;
    m.s = e.into;
    m.hp += stats(m).hp - before;
    return SPECIES[m.s].name;
}
