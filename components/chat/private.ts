// Private chats, in their own tab of the chat panel: a list of your chats, one
// open chat, and who's in it. Only for people with accounts. New messages come
// in with the friend checks (src/social.ts), which the server answers as soon
// as something arrives.

import { apiFetch } from "../../src/api";
import { isSignedIn, onAuthChange } from "../../src/auth";
import { avatarEl, findPlayers, linkToProfile } from "../../src/profile";
import { checkPulse, currentPulse, listFriends, onSocialChange } from "../../src/social";
import type { PlayerTag } from "../../model/profile.model";
import { PRIVATE_CHAT_TITLE_MAX, type PrivateChatView, type PrivateMessage, type PrivateThread } from "../../model/private-chat.model";

const OFFLINE = "Can't reach the chat right now. It may be waking up: try again in a minute.";

export interface PrivateChats {
    /** Shows or hides the tab's contents. */
    show(on: boolean): void;
    /** Opens (or starts) the chat with one person. */
    talkTo(username: string): void;
    unread(): number;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text; // names and messages are always text, never HTML
    return e;
}

function button(label: string, run: () => void, cls = ""): HTMLButtonElement {
    const b = el("button", cls, label);
    b.type = "button";
    b.addEventListener("click", run);
    return b;
}

const timeText = (at: number): string => {
    const d = new Date(at);
    return new Date().toDateString() === d.toDateString() ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" });
};

const titleOf = (c: PrivateChatView): string => c.title || c.others.map((o) => o.name).join(", ") || "Just you";

export function initPrivateChats(box: HTMLElement, onUnread: () => void): PrivateChats {
    let visible = false;
    let view: "list" | "new" | "chat" | "people" = "list";
    let chats: PrivateChatView[] | null = null;
    let open: PrivateChatView | null = null;
    let messages: PrivateMessage[] = [];
    let older = false; // there are earlier messages to load
    let turn = 0; // answers to anything but the newest request are ignored

    // Parts of an open chat that stay put while messages come in.
    const list = el("div", "chat-messages");
    list.setAttribute("aria-live", "polite");
    const note = el("p", "account-error menu-hidden");
    const say = (text: string, good = false): void => {
        note.textContent = text;
        note.classList.toggle("menu-hidden", !text);
        note.classList.toggle("note", good);
    };

    // Keys typed here belong to the chat, not the game underneath. (Escape still closes the panel.)
    for (const type of ["keydown", "keyup", "keypress"]) {
        box.addEventListener(type, (e) => {
            if ((e as KeyboardEvent).key !== "Escape") e.stopPropagation();
        });
    }

    async function post<T>(path: string, body: object): Promise<T | null> {
        const r = await apiFetch<T>(path, { method: "POST", body });
        if (r?.success) {
            say(r.msg ?? "", true);
            return r.data ?? null;
        }
        say(r?.msg ?? OFFLINE);
        return null;
    }

    function head(title: string, back: () => void, ...more: HTMLElement[]): HTMLElement {
        const h = el("div", "pm-head");
        const b = button("‹", back, "pm-back");
        b.setAttribute("aria-label", "Back");
        h.append(b, el("b", "pm-title", title), ...more);
        return h;
    }

    // ---- the list of chats ----
    function showList(): void {
        view = "list";
        open = null;
        turn++;
        say("");
        if (!isSignedIn()) {
            box.replaceChildren(el("p", "chat-empty", "Private chats are between people with accounts. Sign in to start one."));
            return;
        }
        paintList();
        void loadList();
    }

    async function loadList(): Promise<void> {
        const mine = turn;
        const r = await apiFetch<PrivateChatView[]>("/private/chats");
        if (mine !== turn || view !== "list") return;
        if (r?.success && r.data) {
            chats = r.data;
            paintList();
        } else if (!chats) {
            box.querySelector(".pm-list")?.replaceChildren();
            say(r?.msg ?? OFFLINE);
        }
    }

    function paintList(): void {
        const rows = el("div", "chat-messages pm-list");
        if (!chats) rows.append(el("p", "chat-empty", "Loading…"));
        else if (!chats.length) rows.append(el("p", "chat-empty", "No private chats yet. Start one with a friend."));
        for (const c of chats ?? []) {
            const row = button("", () => void openChat(c), `pm-row${c.unread ? " unread" : ""}`);
            const names = el("span", "pm-names");
            names.append(el("b", "", titleOf(c)), el("small", "", c.last || ""));
            const side = el("span", "pm-side");
            side.append(el("small", "", timeText(c.lastAt)));
            if (c.unread) side.append(el("span", "pm-count", c.unread > 9 ? "9+" : String(c.unread)));
            row.append(avatarEl(c.others[0] ?? {}, 32), names, side);
            rows.append(row);
        }
        box.replaceChildren(rows, note, button("New private chat", () => void showNew(), "panel-btn pm-new"));
    }

    // ---- choosing people ----
    /** A search box that suggests players, plus your friends to tap. Calls `pick` with whoever is chosen. */
    function peoplePicker(pick: (t: PlayerTag) => void, skip: () => string[]): HTMLElement {
        const wrap = el("div", "pm-find");
        const input = el("input", "account-input");
        input.type = "text";
        input.maxLength = 40;
        input.placeholder = "Type a username";
        input.setAttribute("aria-label", "Find someone by username");
        const hits = el("div", "pm-hits");
        let friends: PlayerTag[] = [], asked = "", wait = 0;
        const choose = (t: PlayerTag): void => {
            input.value = "";
            asked = "";
            pick(t);
            paint(friends, "Your friends");
        };
        const paint = (tags: PlayerTag[], label: string): void => {
            const left = tags.filter((t) => !skip().includes(t.username));
            hits.replaceChildren();
            if (left.length) hits.append(el("small", "", label));
            for (const t of left) {
                const b = button("", () => choose(t), "pm-hit");
                const names = el("span", "pm-names");
                names.append(el("b", "", t.name));
                if (t.name.toLowerCase() !== t.username) names.append(el("small", "", `@${t.username}`));
                b.append(avatarEl(t, 24), names);
                hits.append(b);
            }
        };
        input.addEventListener("input", () => {
            window.clearTimeout(wait);
            const q = input.value.trim();
            if (q.length < 3) { asked = ""; paint(friends, "Your friends"); return; }
            wait = window.setTimeout(async () => {
                if (q === asked) return;
                asked = q;
                const got = await findPlayers(q);
                if (input.value.trim() === q) paint(got, got.length ? "Players" : "");
            }, 220);
        });
        input.addEventListener("keydown", (e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            const name = input.value.trim().toLowerCase();
            // The server checks the name; this just lets you type it out in full.
            if (name) choose({ username: name, name, avatar: 0, color: 0 });
        });
        wrap.append(input, hits);
        void listFriends().then((f) => {
            friends = (f ?? []).filter((x) => x.status === "friends").map((x) => ({ username: x.name, name: x.display || x.name, avatar: x.avatar ?? 0, color: x.color ?? 0 }));
            if (!input.value.trim()) paint(friends, "Your friends");
        });
        return wrap;
    }

    function showNew(): void {
        view = "new";
        turn++;
        say("");
        const people: PlayerTag[] = [];
        const chips = el("div", "pm-chips");
        const name = el("input", "account-input");
        name.type = "text";
        name.maxLength = PRIVATE_CHAT_TITLE_MAX;
        name.placeholder = "Chat name (optional)";
        name.setAttribute("aria-label", "Chat name");
        const start = button("Start chat", async () => {
            start.disabled = true;
            const c = await post<PrivateChatView>("/private/create", { names: people.map((p) => p.username), title: name.value });
            start.disabled = false;
            if (c && view === "new") void openChat(c);
        }, "panel-btn");
        const paint = (): void => {
            chips.replaceChildren(...people.map((p, i) => {
                const chip = el("span", "pm-chip", p.name);
                const x = button("✕", () => { people.splice(i, 1); paint(); });
                x.setAttribute("aria-label", `Take out ${p.name}`);
                chip.append(x);
                return chip;
            }));
            start.disabled = !people.length;
            name.classList.toggle("menu-hidden", people.length < 2);
        };
        const picker = peoplePicker((t) => {
            if (!people.some((p) => p.username === t.username)) people.push(t);
            say("");
            paint();
        }, () => people.map((p) => p.username));
        paint();
        box.replaceChildren(head("New private chat", showList), chips, picker, name, note, start);
    }

    // ---- one chat ----
    async function openChat(c: PrivateChatView): Promise<void> {
        view = "chat";
        open = c;
        messages = [];
        older = false;
        say("");
        const input = el("input", "account-input");
        input.type = "text";
        input.maxLength = 300;
        input.placeholder = "Say something...";
        input.setAttribute("aria-label", "Message");
        const send = el("button", "panel-btn", "Send");
        send.type = "submit";
        const form = el("form", "chat-form");
        form.autocomplete = "off";
        form.append(input, send);
        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const text = input.value.trim();
            if (!text || send.disabled || !open) return;
            const id = open.id;
            send.disabled = true;
            const m = await post<PrivateMessage>("/private/send", { id, text });
            send.disabled = false;
            if (m && open?.id === id) {
                input.value = "";
                if (!messages.some((x) => x.id === m.id)) messages.push(m);
                paintMessages(true);
            }
            input.focus();
        });
        list.replaceChildren(el("p", "chat-empty", "Loading…"));
        box.replaceChildren(chatHead(), list, form, note);
        if (window.matchMedia("(pointer: fine)").matches) input.focus();
        await refresh(true);
    }

    function chatHead(): HTMLElement {
        return head(titleOf(open!), showList, button("People", showPeople, "pm-people"));
    }

    /** Gets the newest messages (which also marks the chat read). */
    async function refresh(toEnd = false): Promise<void> {
        if (!open) return;
        const mine = ++turn, id = open.id;
        const r = await apiFetch<PrivateThread>(`/private/thread?id=${id}`);
        if (mine !== turn || open?.id !== id) return;
        if (!r) { say(OFFLINE); return; }
        if (!r.success || !r.data) {
            // Taken out of it, or it's gone.
            showList();
            say(r.msg ?? OFFLINE);
            return;
        }
        const { chat, messages: got, more } = r.data;
        // Keep any earlier ones already loaded; everything since is replaced, so deleted ones go.
        const from = got[0]?.at ?? 0;
        const before = messages.filter((m) => m.at < from);
        if (!before.length) older = more;
        messages = [...before, ...got];
        const renamed = titleOf(chat) !== titleOf(open);
        open = chat;
        const cached = chats?.find((c) => c.id === id);
        if (cached) Object.assign(cached, chat);
        if (view === "chat") {
            if (renamed) box.firstElementChild?.replaceWith(chatHead());
            paintMessages(toEnd);
        }
        onUnread();
        // It's read now: let the counts elsewhere catch up. (Reading isn't news, so this doesn't come back here.)
        if (currentPulse().unread) void checkPulse();
    }

    function paintMessages(toEnd = false): void {
        const atEnd = toEnd || list.scrollHeight - list.scrollTop - list.clientHeight < 60;
        const top = list.scrollTop;
        const rows: HTMLElement[] = messages.map(row);
        if (older) rows.unshift(button("Earlier messages", () => void loadOlder(), "chat-link pm-older"));
        if (!messages.length) rows.push(el("p", "chat-empty", "No messages yet. Say hi!"));
        list.replaceChildren(...rows);
        list.scrollTop = atEnd ? list.scrollHeight : top;
    }

    async function loadOlder(): Promise<void> {
        if (!open || !messages.length) return;
        const id = open.id;
        const r = await apiFetch<PrivateThread>(`/private/thread?id=${id}&before=${messages[0].at}`);
        if (open?.id !== id || !r?.success || !r.data) return;
        const height = list.scrollHeight;
        const known = new Set(messages.map((m) => m.id));
        messages = [...r.data.messages.filter((m) => !known.has(m.id)), ...messages];
        older = r.data.more;
        paintMessages();
        list.scrollTop = list.scrollHeight - height;
    }

    function row(m: PrivateMessage): HTMLElement {
        if (!m.from) return el("p", "chat-hidden-note", m.text);
        const r = el("div", `chat-msg${m.mine ? " me" : ""}`);
        const top = el("div", "chat-msg-head");
        const name = el("span", "chat-name", m.from.name);
        linkToProfile(name, m.from.username);
        const more = button("⋯", () => actions(r, m), "chat-more");
        more.setAttribute("aria-label", "Message options");
        top.append(avatarEl(m.from, 18), name, el("span", "chat-time", timeText(m.at)), more);
        r.append(top, el("div", "chat-text", m.text));
        return r;
    }

    function actions(r: HTMLElement, m: PrivateMessage): void {
        const had = r.querySelector(".chat-actions");
        list.querySelectorAll(".chat-actions").forEach((a) => a.remove());
        if (had) return;
        const bar = el("div", "chat-actions");
        if (m.mine) bar.append(button("Delete", async () => {
            bar.remove();
            await post("/private/delete", { id: m.id });
            void refresh();
        }, "btn-danger"));
        else bar.append(button("Report", () => {
            bar.remove();
            if (window.confirm("Send this message to the site's admins? They can't see it otherwise.")) void post("/private/report", { id: m.id });
        }));
        bar.append(button("Cancel", () => bar.remove()));
        r.append(bar);
    }

    // ---- who's in it ----
    function showPeople(): void {
        if (!open) return;
        view = "people";
        const c = open;
        const rows = el("div", "chat-messages pm-list");
        const again = async (): Promise<void> => {
            await refresh();
            if (view === "people" && open?.id === c.id) showPeople();
        };
        for (const p of c.others) {
            const line = el("div", "pm-person");
            const name = el("b", "pm-names", p.name);
            linkToProfile(name, p.username);
            line.append(avatarEl(p, 26), name);
            if (c.owner) line.append(button("Take out", async () => {
                if (!window.confirm(`Take ${p.name} out of this chat?`)) return;
                await post("/private/leave", { id: c.id, name: p.username });
                void again();
            }, "btn-danger"));
            rows.append(line);
        }
        if (!c.others.length) rows.append(el("p", "chat-empty", "Everyone else has left."));
        const picker = peoplePicker(async (t) => {
            await post("/private/add", { id: c.id, name: t.username });
            void again();
        }, () => (open ?? c).others.map((o) => o.username));
        box.replaceChildren(head("People", () => void openChat(open ?? c)), rows, el("small", "", "Add someone"), picker, note, button("Leave chat", async () => {
            if (!window.confirm("Leave this chat? You won't see its messages any more.")) return;
            const r = await apiFetch<boolean>("/private/leave", { method: "POST", body: { id: c.id } });
            if (r?.success) { chats = null; showList(); } else say(r?.msg ?? OFFLINE);
        }, "btn-danger pm-new"));
    }

    // Something arrived: read it if the chat is on screen, else update the list.
    let lastStamp: number | undefined;
    onSocialChange(() => {
        const { stamp } = currentPulse();
        if (stamp !== lastStamp && visible && !document.hidden && isSignedIn()) {
            if (view === "chat") void refresh();
            else if (view === "list") void loadList();
        }
        lastStamp = stamp;
        onUnread();
    });
    onAuthChange(() => {
        chats = null;
        open = null;
        messages = [];
        if (visible) showList();
    });

    return {
        show(on) {
            visible = on;
            box.classList.toggle("menu-hidden", !on);
            if (!on) return;
            if (open && view === "chat") void refresh(true);
            else if (view === "list" || !isSignedIn()) showList();
        },
        talkTo(username) {
            view = "list";
            box.replaceChildren(el("p", "chat-empty", "Opening…"));
            say("");
            void post<PrivateChatView>("/private/create", { names: [username], title: "" }).then((c) => {
                if (c) void openChat(c);
                else { const why = note.textContent ?? ""; showList(); say(why); }
                void checkPulse();
            });
        },
        // A chat that's on screen is being read, so it doesn't count.
        unread: () => (isSignedIn() && !(visible && view === "chat") ? currentPulse().unread ?? 0 : 0),
    };
}
