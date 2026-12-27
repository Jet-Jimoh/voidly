// Playing a game online with a friend. The server only passes moves along:
// each move is a small piece of JSON appended to the room in order, and both
// players' games apply the same moves to stay in step. While the page is on
// screen we ask the server for news and it holds the question open until the
// other player moves, so moves arrive straight away. (A server that answers at
// once with nothing new is just asked again a moment later.)
//
// A game that supports this:
//   1. on mount, checks takeOnlineRoom("<game>"), and if there is one,
//   2. creates an OnlineGame, which replays every move made so far (so a
//      reload picks up where it left off) and then delivers each new move,
//   3. calls send(move) after making its own move locally.

import { apiFetch } from "../src/api";
import { ONLINE_GAMES, type RoomView } from "../model/social.model";

const ROOM_KEY = "voidly-online-room";
const POLL_MS = 1500;
const RETRY_MS = 2500;
/** An answer this quick with no news means the server doesn't hold questions open. */
const HELD_MS = 1000;

/** Remembers which room to open when the game loads (kept through a reload, not between tabs). */
export function setOnlineRoom(id: string, game: string): void {
    try {
        sessionStorage.setItem(ROOM_KEY, JSON.stringify({ id, game }));
    } catch {
        // storage unavailable
    }
}

/** The room waiting for this game, if any. */
export function takeOnlineRoom(game: string): string | null {
    try {
        const r = JSON.parse(sessionStorage.getItem(ROOM_KEY) || "null") as { id?: string; game?: string } | null;
        return r && r.game === game && typeof r.id === "string" ? r.id : null;
    } catch {
        return null;
    }
}

function forgetRoom(id: string): void {
    try {
        const r = JSON.parse(sessionStorage.getItem(ROOM_KEY) || "null") as { id?: string } | null;
        if (r?.id === id) sessionStorage.removeItem(ROOM_KEY);
    } catch {
        // storage unavailable
    }
}

export interface OnlineMove<T> {
    data: T;
    /** You made it (only true while replaying after a reload). */
    mine: boolean;
    index: number;
}

export interface OnlineHandlers<T> {
    /** A move to apply: the other player's, or (when replaying) yours. */
    onMove: (move: OnlineMove<T>) => void;
    /** Something changed: they joined, declined, left, or the game ended. */
    onRoom?: (room: RoomView) => void;
    /** You pressed Leave. */
    onLeft?: () => void;
}

const BAR_CSS = `
.online-bar { display:flex; align-items:center; justify-content:center; flex-wrap:wrap; gap:8px; margin:0 auto 6px; padding:6px 12px;
  border-radius:10px; background:color-mix(in srgb, var(--accent-purple, #8b5cf6) 28%, transparent); font-size:0.85rem; max-width:100%; box-sizing:border-box; }
.online-bar .online-dot { width:8px; height:8px; border-radius:50%; background:#6b7280; }
.online-bar .online-dot.on { background:#22c55e; }
.online-bar button { padding:3px 10px; font-size:0.78rem; }
`;

export class OnlineGame<T> {
    room: RoomView | null = null;
    /** Moves applied so far (yours and theirs). */
    applied = 0;
    private timer = 0;
    private queue: { data: T; over: boolean; done: (ok: boolean) => void }[] = [];
    private sending = false;
    private stopped = false;
    /** Counts questions, so the answer to one we've given up on is ignored. */
    private asked = 0;
    /** The question being held open, if any. Browsers only allow a few requests at once, so old ones mustn't pile up. */
    private holding: AbortController | null = null;
    private readonly onVisible = (): void => {
        if (!document.hidden && !this.sending) void this.poll();
    };
    private bar: HTMLDivElement;
    private text: HTMLSpanElement;
    private dot: HTMLSpanElement;
    private extra: HTMLSpanElement;
    private status = "";

    constructor(shadow: ShadowRoot, readonly id: string, readonly game: string, private handlers: OnlineHandlers<T>) {
        if (!shadow.querySelector("style[data-online]")) {
            const style = document.createElement("style");
            style.dataset.online = "";
            style.textContent = BAR_CSS;
            shadow.appendChild(style);
        }
        this.bar = document.createElement("div");
        this.bar.className = "online-bar";
        this.dot = document.createElement("span");
        this.dot.className = "online-dot";
        this.text = document.createElement("span");
        this.text.textContent = "Connecting…";
        this.extra = document.createElement("span");
        const leave = document.createElement("button");
        leave.type = "button";
        leave.className = "btn-danger";
        leave.textContent = "Leave";
        leave.addEventListener("click", () => this.leave());
        this.bar.append(this.dot, this.text, this.extra, leave);
        const shell = shadow.querySelector(".page-shell");
        const h1 = shell?.querySelector("h1");
        if (h1) h1.after(this.bar);
        else (shell ?? shadow).prepend(this.bar);
        document.addEventListener("visibilitychange", this.onVisible);
        void this.poll();
    }

    get youHost(): boolean {
        return !!this.room?.youHost;
    }

    /** The other player's username. */
    get other(): string {
        return this.room ? (this.room.youHost ? this.room.guest : this.room.host) : "your friend";
    }

    get active(): boolean {
        return this.room?.status === "active";
    }

    /** Text in the bar above the game (e.g. whose turn it is). */
    setStatus(text: string): void {
        this.status = text;
        this.renderBar();
    }

    /** Extra buttons for the bar (e.g. Rematch). */
    setExtra(...els: HTMLElement[]): void {
        this.extra.replaceChildren(...els);
    }

    private renderBar(): void {
        const r = this.room;
        this.dot.classList.toggle("on", !!r?.otherHere);
        const label = ONLINE_GAMES[this.game]?.coop ? "Playing with" : "Online vs";
        if (!r) this.text.textContent = "Connecting…";
        else if (r.status === "invited") this.text.textContent = r.youHost ? `Waiting for ${r.guest} to join…` : "Joining…";
        else if (r.status === "declined") this.text.textContent = `${this.other} said no thanks.`;
        else this.text.textContent = `${label} ${this.other}${this.status ? " · " + this.status : ""}`;
    }

    private async poll(): Promise<void> {
        window.clearTimeout(this.timer);
        // Hidden pages wait for onVisible; sending ends with a fresh question.
        if (this.stopped || document.hidden || this.sending) return;
        const mine = ++this.asked;
        const before = this.room?.status ?? "";
        const from = this.applied;
        const asked = performance.now();
        this.holding?.abort();
        this.holding = new AbortController();
        const r = await apiFetch<RoomView>(`/rooms/room?id=${this.id}&from=${from}&wait=1&st=${before}`, { signal: this.holding.signal });
        if (this.stopped || mine !== this.asked) return;
        if (r?.success && r.data) this.take(r.data);
        else if (r && !r.success) {
            this.text.textContent = r.msg ?? "This game has ended.";
            this.end();
            return;
        }
        // Applying a move can start one of our own, or close the game.
        if (this.stopped || mine !== this.asked) return;
        const status = this.room?.status;
        if (status === "over" || status === "declined") {
            this.end();
            return;
        }
        const news = this.applied > from || status !== before;
        const wait = !r ? RETRY_MS : news || performance.now() - asked > HELD_MS ? 0 : POLL_MS;
        this.timer = window.setTimeout(() => void this.poll(), wait);
    }

    /** Nothing more will happen in this room. */
    private end(): void {
        this.stopped = true;
        this.holding?.abort();
        window.clearTimeout(this.timer);
        document.removeEventListener("visibilitychange", this.onVisible);
        forgetRoom(this.id);
    }

    /** Applies whatever moves in `view` we haven't got yet. */
    private take(view: RoomView): void {
        const before = this.room?.status;
        this.room = view;
        view.moves.forEach((raw, i) => {
            const index = view.from + i;
            if (index < this.applied) return;
            let data: T;
            try {
                data = JSON.parse(raw) as T;
            } catch {
                return;
            }
            this.applied = index + 1;
            this.handlers.onMove({ data, mine: view.byHost[i] === view.youHost, index });
        });
        this.renderBar();
        if (before !== view.status || !before) this.handlers.onRoom?.(view);
    }

    /** Sends your move (already applied on your side). Resolves false if it was refused. */
    send(data: T, over = false): Promise<boolean> {
        return new Promise((done) => {
            this.queue.push({ data, over, done });
            void this.flush();
        });
    }

    private async flush(): Promise<void> {
        if (this.sending) return;
        this.sending = true;
        this.asked++; // an answer already on its way could contain the move we're about to send
        this.holding?.abort();
        try {
            while (this.queue.length && !this.stopped) {
                const job = this.queue[0];
                const at = this.applied;
                const r = await apiFetch<RoomView>("/rooms/move", { method: "POST", body: { id: this.id, at, move: JSON.stringify(job.data), over: job.over } });
                if (!r) {
                    // Offline for a moment: try again shortly.
                    await new Promise((res) => setTimeout(res, 2000));
                    continue;
                }
                if (r.success && r.data) {
                    this.applied = at + 1; // our own move, already shown
                    this.room = { ...r.data, moves: [], byHost: [] };
                    this.renderBar();
                    if (r.data.status !== "active") this.handlers.onRoom?.(this.room);
                    this.queue.shift();
                    job.done(true);
                } else if (r.msg === "out-of-date" && r.data) {
                    // They moved first (only happens when playing together): catch up, then send again.
                    this.take(r.data);
                } else {
                    this.queue.shift();
                    job.done(false);
                    if (r.data) this.take(r.data);
                    if (r.msg && r.msg !== "out-of-date") this.setStatus(r.msg);
                }
            }
        } finally {
            this.sending = false;
        }
        if (this.stopped) return;
        if (this.queue.length) void this.flush();
        else void this.poll();
    }

    /** Ends the game for both of you. */
    leave(): void {
        this.quit();
        this.bar.remove();
        this.handlers.onLeft?.();
    }

    /** Ends the game for both of you without touching the page (used when the page is closing). */
    quit(): void {
        if (!this.stopped && (this.room?.status === "active" || this.room?.status === "invited")) void apiFetch("/rooms/leave", { method: "POST", body: { id: this.id } });
        this.stop();
    }

    /** Stops checking for moves (the game page is closing). Leaving the page ends the game; a reload doesn't. */
    stop(): void {
        this.end();
    }

    /** Takes its bar off the page (a rematch puts up its own). */
    discard(): void {
        this.stop();
        this.bar.remove();
    }

    /** Invites the same friend again; resolves to the new room id. */
    async rematch(setup = ""): Promise<string | null> {
        const r = await apiFetch<RoomView>("/rooms/invite", { method: "POST", body: { name: this.other, game: this.game, setup } });
        if (!r?.success || !r.data) {
            this.setStatus(r?.msg ?? "Couldn't send the invite.");
            return null;
        }
        setOnlineRoom(r.data.id, this.game);
        return r.data.id;
    }
}
