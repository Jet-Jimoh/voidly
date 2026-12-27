// Head-to-head online matches for games where a turn plays out on its own
// once it's taken (a pool shot, a putt, a throw), and for board games.
//
// The player whose turn it is sends the shot the moment they take it, so both
// screens play it together, and then sends where everything ended up. The other
// side adopts that, so tiny differences between two devices never add up. After
// a reload the match picks up from the last of those.
//
// A game gives it four things: how to start, how to play a shot, how to take
// on a position, and what to show when a match ends early. It calls shoot()
// for your own shots, and settled() whenever a turn has finished playing out,
// whoever took it. Games with nothing to play out just call settled().

import { OnlineGame } from "./online";
import type { RoomView } from "../model/social.model";

interface Packet<Shot, State> {
    s?: Shot;
    e?: State;
    /** The match ended with this. */
    z?: 1;
    /** The same player goes on. */
    again?: boolean;
}

export interface MatchHooks<Shot, State> {
    /** Set up a new game. Both sides get the same `rand`. Called once the room is known. */
    start: (rand: () => number) => void;
    /** Play a shot (theirs, or your own after a reload), then call settled(). */
    shot?: (shot: Shot, by: 0 | 1) => void;
    /** Take on this position at once, dropping anything still playing out. */
    state: (state: State, over: boolean) => void;
    /** Your friend joined, came back, or it's someone else's turn: redraw anything that shows it. */
    changed?: () => void;
    /** It ended without a result (they left, or said no). Show `text`. */
    stopped: (text: string) => void;
    /** You pressed Leave: go back to the ordinary game. */
    left: () => void;
}

/** Repeatable random numbers from some text (the room's id, which both players know). */
export function seeded(text: string): () => number {
    let a = 2166136261;
    for (let i = 0; i < text.length; i++) a = Math.imul(a ^ text.charCodeAt(i), 16777619);
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), a | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const HIDE_CSS = `.match-hide { display: none !important; }`;

export class OnlineMatch<Shot, State> {
    /** Which player you are: 0 goes first (whoever sent the invite). */
    you: 0 | 1 = 0;
    over = false;
    private game: OnlineGame<Packet<Shot, State>>;
    private started = false;
    private inbox: { p: Packet<Shot, State>; mine: boolean }[] = [];
    /** Whose shot is playing out now, if any. */
    private playing: "mine" | "theirs" | null = null;
    private working = false;
    private closed = false;

    constructor(private shadow: ShadowRoot, id: string, private name: string, private hooks: MatchHooks<Shot, State>, private hide: HTMLElement[] = []) {
        if (!shadow.querySelector("style[data-match]")) {
            const style = document.createElement("style");
            style.dataset.match = "";
            style.textContent = HIDE_CSS;
            shadow.appendChild(style);
        }
        for (const el of hide) el.classList.add("match-hide");
        this.game = this.open(id);
    }

    private open(id: string): OnlineGame<Packet<Shot, State>> {
        const game: OnlineGame<Packet<Shot, State>> = new OnlineGame<Packet<Shot, State>>(this.shadow, id, this.name, {
            onMove: ({ data, mine }) => {
                if (this.closed || game !== this.game) return;
                this.begin();
                this.inbox.push({ p: data ?? {}, mine });
                // Several can come at once (after a reload): look at them together.
                queueMicrotask(() => this.work());
            },
            onRoom: (room) => {
                if (this.closed || game !== this.game) return;
                this.begin();
                this.roomChanged(room);
            },
            onLeft: () => {
                this.closed = true;
                this.unhide();
                this.hooks.left();
            },
        });
        return game;
    }

    private unhide(): void {
        for (const el of this.hide) el.classList.remove("match-hide");
    }

    private begin(): void {
        if (this.started) return;
        this.started = true;
        this.you = this.game.youHost ? 0 : 1;
        this.hooks.start(seeded(this.game.id));
    }

    private roomChanged(room: RoomView): void {
        const finishing = this.over || this.inbox.some((m) => m.p.z);
        if ((room.status === "over" && !finishing) || room.status === "declined") {
            this.over = true;
            this.inbox = [];
            this.playing = null;
            const text = room.status === "declined" ? `${this.game.other} can't play right now.` : `${this.game.other} left the game.`;
            this.hooks.stopped(text);
            this.finish();
        }
        this.hooks.changed?.();
    }

    private work(): void {
        if (this.working || this.closed) return;
        this.working = true;
        try {
            for (;;) {
                // Behind by a whole turn or more: jump to the latest position.
                let last = -1;
                this.inbox.forEach((m, i) => { if (m.p.e !== undefined) last = i; });
                const firstEnd = this.inbox.findIndex((m) => m.p.e !== undefined);
                // (Or, after a reload, your own shot when it has already been settled.)
                if (last > firstEnd || (last > 0 && this.inbox[0].mine)) {
                    this.inbox.splice(0, last);
                    this.playing = null;
                }
                const next = this.inbox[0];
                if (!next) break;
                if (next.p.e !== undefined) {
                    if (this.playing) break; // let the shot finish first
                    this.inbox.shift();
                    if (next.p.z) this.over = true;
                    this.hooks.state(next.p.e, !!next.p.z);
                    if (next.p.z) this.finish();
                } else if (next.p.s !== undefined && this.hooks.shot) {
                    if (this.playing) break;
                    this.inbox.shift();
                    this.playing = next.mine ? "mine" : "theirs";
                    this.hooks.shot(next.p.s, next.mine ? this.you : this.you === 0 ? 1 : 0);
                } else this.inbox.shift();
            }
        } finally {
            this.working = false;
        }
        this.hooks.changed?.();
    }

    /** They've joined and nobody has left. */
    get active(): boolean {
        return this.started && this.game.active && !this.over;
    }

    /** Whether you can take a shot, given whose turn the game says it is. */
    yours(turn: number): boolean {
        return this.active && turn === this.you && !this.playing && !this.inbox.length;
    }

    get other(): string {
        return this.game.other;
    }

    /** "You", or your friend's name. */
    nameOf(player: number): string {
        return player === this.you ? "You" : this.game.other;
    }

    /** "You win!" or "Ada wins!" */
    wins(player: number): string {
        return player === this.you ? "You win!" : `${this.game.other} wins!`;
    }

    /** You've taken a shot: send it (your own game plays it as usual). */
    shoot(shot: Shot): void {
        this.playing = "mine";
        void this.game.send({ s: shot, again: true });
    }

    /**
     * A turn has finished playing out and this is where things stand. Sent when
     * it was your turn; for theirs, their own version is taken on instead (state()
     * is called with it). Returns whether it was yours.
     */
    settled(state: State, turn: number, over = false): boolean {
        // Nothing was playing out (e.g. the game was just set up): nothing to tell.
        if (this.hooks.shot && !this.playing) return false;
        const theirs = this.playing === "theirs";
        this.playing = null;
        if (theirs || this.closed) {
            // (Not at once: the game may still be in the middle of finishing the turn.)
            queueMicrotask(() => this.work());
            return false;
        }
        if (over) this.over = true;
        void this.game.send({ e: state, ...(turn === this.you ? { again: true } : {}), ...(over ? { z: 1 as const } : {}) }, over);
        if (over) this.finish();
        this.hooks.changed?.();
        return true;
    }

    /** Text beside your friend's name in the bar. */
    status(turn: number): void {
        this.game.setStatus(this.over || !this.active ? "" : turn === this.you ? "Your turn" : `${this.other}'s turn`);
    }

    private finish(): void {
        this.game.setStatus("");
        const again = document.createElement("button");
        again.type = "button";
        again.textContent = "Rematch";
        again.addEventListener("click", () => void this.rematch(again));
        this.game.setExtra(again);
    }

    /** Invites the same friend again and starts over. */
    async rematch(btn?: HTMLButtonElement): Promise<void> {
        if (!this.over || this.closed) return;
        if (btn) btn.disabled = true;
        const id = await this.game.rematch();
        if (btn) btn.disabled = false;
        if (!id || this.closed) return;
        this.game.discard();
        this.started = false;
        this.over = false;
        this.inbox = [];
        this.playing = null;
        this.game = this.open(id);
    }

    /** The game page is closing: ends the match (a reload doesn't). */
    quit(): void {
        this.closed = true;
        this.game.quit();
    }
}
