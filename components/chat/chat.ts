// The chat room: one shared room for everyone. Messages show your username
// when you're signed in, or "Anonymous" when you're not; the server decides
// which, from your session, so nobody can post under someone else's name.
// While the panel is open it checks for new messages every few seconds;
// while it's closed, about once a minute (for the unread badge).

import { $ } from "../../src/dom";
import { apiFetch } from "../../src/api";
import { getCurrentUser, isSignedIn, onAuthChange } from "../../src/auth";
import { PAUSE_REQUEST } from "../../shared/pause";
import type { ChatMessage, ChatUpdate } from "../../model/chat.model";
import { linkToProfile } from "../../src/profile";
import { initPrivateChats } from "./private";

const OPEN_POLL_MS = 3000;
const CLOSED_POLL_MS = 60000;
const MAX_SHOWN = 200;
const SEEN_KEY = "voidly-chat-seen"; // newest message time you've seen
const HIDDEN_KEY = "voidly-progress:chat-hidden"; // names you've hidden (kept with your account)

export function initChatPanel(): void {
    const toggleBtn = $<HTMLButtonElement>(document, "#chatToggle");
    const badge = $<HTMLSpanElement>(document, "#chatBadge");
    const menuBadge = $<HTMLSpanElement>(document, "#menuBadge"); // chat is inside the menu: show unread on its button too
    const backdrop = $<HTMLDivElement>(document, "#chatBackdrop");
    const panel = $<HTMLDivElement>(document, "#chatPanel");
    const closeBtn = $<HTMLButtonElement>(document, "#chatClose");
    const statusEl = $<HTMLSpanElement>(document, "#chatStatus");
    const list = $<HTMLDivElement>(document, "#chatMessages");
    const form = $<HTMLFormElement>(document, "#chatForm");
    const input = $<HTMLInputElement>(document, "#chatInput");
    const sendBtn = $<HTMLButtonElement>(document, "#chatSend");
    const errorEl = $<HTMLParagraphElement>(document, "#chatError");
    const postingAs = $<HTMLParagraphElement>(document, "#chatPostingAs");

    const messages: ChatMessage[] = [];
    const ids = new Set<string>();
    let newest = 0; // time of the newest message we have
    let loaded = false; // got the room's history at least once
    let timer = 0;
    let busy = false;
    let admin = false;

    const hiddenNames = (): string[] => {
        try {
            const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) || "[]");
            return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
        } catch {
            return [];
        }
    };
    const setHidden = (names: string[]): void => {
        try {
            if (names.length) localStorage.setItem(HIDDEN_KEY, JSON.stringify(names));
            else localStorage.removeItem(HIDDEN_KEY);
        } catch { /* storage unavailable */ }
    };
    const isHidden = (m: ChatMessage): boolean => hiddenNames().includes(m.name) && !m.mine;
    const hiddenNote = document.createElement("p");
    hiddenNote.className = "chat-hidden-note menu-hidden";
    postingAs.after(hiddenNote);

    // Everyone / Private
    const tabAll = $<HTMLButtonElement>(document, "#chatTabAll");
    const tabPrivate = $<HTMLButtonElement>(document, "#chatTabPrivate");
    const privateBadge = $<HTMLSpanElement>(document, "#chatPrivateBadge");
    const privates = initPrivateChats($<HTMLDivElement>(document, "#chatPrivate"), () => updateBadge());
    let onPrivate = false;
    function setTab(priv: boolean): void {
        onPrivate = priv;
        panel.classList.toggle("private", priv);
        tabAll.setAttribute("aria-selected", String(!priv));
        tabPrivate.setAttribute("aria-selected", String(priv));
        privates.show(priv && isOpen());
        if (!priv && isOpen()) {
            list.scrollTop = list.scrollHeight;
            markSeen();
        } else updateBadge();
    }

    const isOpen = (): boolean => panel.classList.contains("open");
    const reading = (): boolean => isOpen() && !onPrivate; // the public room is on screen
    const seen = (): number => Number(localStorage.getItem(SEEN_KEY)) || 0;
    const markSeen = (): void => {
        try { localStorage.setItem(SEEN_KEY, String(newest)); } catch { /* storage unavailable */ }
        updateBadge();
    };

    function setStatus(state: "ok" | "connecting" | "down"): void {
        statusEl.className = `chat-status ${state}`;
        statusEl.title = state === "ok" ? "Connected" : state === "connecting" ? "Connecting…" : "Can't reach the chat right now";
    }

    function showError(msg: string): void {
        errorEl.textContent = msg;
        errorEl.classList.remove("menu-hidden");
    }
    function clearError(): void {
        errorEl.textContent = "";
        errorEl.classList.add("menu-hidden");
        errorEl.classList.remove("note");
    }

    function renderPostingAs(): void {
        const user = getCurrentUser();
        postingAs.textContent = isSignedIn() && user ? `Posting as ${user.username}` : "Posting as Anonymous. Sign in to use your username.";
    }

    function renderHiddenNote(): void {
        const names = hiddenNames();
        hiddenNote.classList.toggle("menu-hidden", names.length === 0);
        hiddenNote.replaceChildren(`Hidden: ${names.join(", ")} `);
        const showAll = document.createElement("button");
        showAll.type = "button";
        showAll.className = "chat-link";
        showAll.textContent = "Show again";
        showAll.addEventListener("click", () => {
            setHidden([]);
            renderHiddenNote();
            rerender();
        });
        hiddenNote.append(showAll);
    }

    function updateBadge(): void {
        const privately = privates.unread();
        privateBadge.textContent = privately > 9 ? "9+" : String(privately);
        privateBadge.classList.toggle("menu-hidden", privately === 0);
        const unread = (reading() ? 0 : messages.filter((m) => m.at > seen() && !isHidden(m)).length) + (isOpen() ? 0 : privately);
        badge.textContent = unread > 9 ? "9+" : String(unread);
        badge.classList.toggle("menu-hidden", unread === 0);
        menuBadge.textContent = badge.textContent;
        menuBadge.classList.toggle("menu-hidden", unread === 0);
    }

    const timeText = (at: number): string => {
        const d = new Date(at);
        const today = new Date().toDateString() === d.toDateString();
        return today ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" });
    };

    function messageRow(m: ChatMessage): HTMLDivElement {
        const row = document.createElement("div");
        const me = !!m.mine || (isSignedIn() && m.signedIn && (m.user ?? m.name) === getCurrentUser()?.username);
        row.className = `chat-msg${m.signedIn ? "" : " anon"}${me ? " me" : ""}`;
        if (m.id) row.dataset.id = m.id;
        const head = document.createElement("div");
        head.className = "chat-msg-head";
        const name = document.createElement("span");
        name.className = "chat-name";
        name.textContent = m.name;
        if (m.user) { linkToProfile(name, m.user); if (m.user !== m.name.toLowerCase()) name.title = `@${m.user}`; }
        const time = document.createElement("span");
        time.className = "chat-time";
        time.textContent = timeText(m.at);
        head.append(name, time);
        if (m.reports) {
            const flag = document.createElement("span");
            flag.className = "chat-reports";
            flag.textContent = `⚑ ${m.reports}`;
            flag.title = `Reported by ${m.reports}`;
            head.append(flag);
        }
        const text = document.createElement("div");
        text.className = "chat-text";
        text.textContent = m.text; // plain text: never HTML
        row.append(head, text);
        if (m.id) {
            const more = document.createElement("button");
            more.type = "button";
            more.className = "chat-more";
            more.setAttribute("aria-label", "Message options");
            more.textContent = "⋯";
            more.addEventListener("click", () => toggleActions(row, m));
            head.append(more);
        }
        return row;
    }

    function toggleActions(row: HTMLDivElement, m: ChatMessage): void {
        const open = row.querySelector(".chat-actions");
        list.querySelectorAll(".chat-actions").forEach((a) => a.remove());
        if (open) return;
        const bar = document.createElement("div");
        bar.className = "chat-actions";
        const action = (label: string, run: () => void | Promise<void>, danger = false): void => {
            const b = document.createElement("button");
            b.type = "button";
            b.textContent = label;
            if (danger) b.className = "btn-danger";
            b.addEventListener("click", () => {
                bar.remove();
                void run();
            });
            bar.append(b);
        };
        const call = async (path: string, body: object): Promise<void> => {
            const r = await apiFetch<boolean>(path, { method: "POST", body });
            if (!r) showError("Couldn't reach the chat. Try again.");
            else if (!r.success) showError(r.msg ?? "That didn't work.");
            else if (r.msg) showNote(r.msg);
            void poll();
        };
        if (m.mine || admin) action("Delete", () => {
            removeIds([m.id!]);
            return call("/chat/delete", { id: m.id });
        }, true);
        if (!m.mine) {
            action("Report", () => call("/chat/report", { id: m.id }));
            action(m.name === "Anonymous" ? "Hide all Anonymous" : `Hide ${m.name}`, () => {
                setHidden([...new Set([...hiddenNames(), m.name])]);
                renderHiddenNote();
                rerender();
            });
        }
        if (admin && !m.mine) {
            action("Mute 1 day", () => call("/chat/mute", { id: m.id, hours: 24 }), true);
            action("Mute 1 week", () => call("/chat/mute", { id: m.id, hours: 168 }), true);
        }
        action("Cancel", () => undefined);
        row.append(bar);
    }

    function showNote(msg: string): void {
        errorEl.textContent = msg;
        errorEl.classList.remove("menu-hidden");
        errorEl.classList.add("note");
        window.setTimeout(() => {
            if (errorEl.textContent === msg) clearError();
        }, 4000);
    }

    function removeIds(gone: string[]): void {
        if (!gone.length) return;
        const set = new Set(gone);
        for (let i = messages.length - 1; i >= 0; i--) if (messages[i].id && set.has(messages[i].id!)) messages.splice(i, 1);
        list.querySelectorAll<HTMLElement>(".chat-msg").forEach((row) => {
            if (row.dataset.id && set.has(row.dataset.id)) row.remove();
        });
        updateBadge();
    }

    function addMessages(incoming: ChatMessage[]): void {
        const fresh = incoming.filter((m) => m && typeof m.text === "string" && !(m.id && ids.has(m.id)));
        if (!fresh.length) return;
        const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
        for (const m of fresh) {
            if (m.id) ids.add(m.id);
            messages.push(m);
            newest = Math.max(newest, m.at);
            list.querySelector(".chat-empty")?.remove();
            if (!isHidden(m)) list.appendChild(messageRow(m));
        }
        if (messages.length > MAX_SHOWN) {
            messages.splice(0, messages.length - MAX_SHOWN);
            rerender();
        }
        if (nearBottom || fresh.some((m) => m.mine)) list.scrollTop = list.scrollHeight;
        if (reading()) markSeen();
        else updateBadge();
    }

    function rerender(): void {
        list.replaceChildren(...messages.filter((m) => !isHidden(m)).map(messageRow));
        if (!messages.length && loaded) showEmpty();
        list.scrollTop = list.scrollHeight;
    }

    function showEmpty(): void {
        const p = document.createElement("p");
        p.className = "chat-empty";
        p.textContent = "No messages yet. Say hi!";
        list.replaceChildren(p);
    }

    async function poll(): Promise<void> {
        window.clearTimeout(timer);
        if (!document.hidden) {
            const result = await apiFetch<ChatUpdate | ChatMessage[]>(`/chat/messages${loaded ? `?after=${newest}` : ""}`);
            if (result && result.success && result.data) {
                const first = !loaded;
                loaded = true;
                // (Older servers sent just the list.)
                const update: ChatUpdate = Array.isArray(result.data) ? { messages: result.data, removed: [], admin: false } : result.data;
                if (update.admin !== admin) {
                    admin = update.admin;
                    if (!first) rerender();
                }
                removeIds(update.removed || []);
                addMessages(update.messages || []);
                if (first && !messages.length) showEmpty();
                if (first && isOpen()) list.scrollTop = list.scrollHeight;
                setStatus("ok");
            } else {
                setStatus("down");
            }
        }
        timer = window.setTimeout(poll, reading() ? OPEN_POLL_MS : CLOSED_POLL_MS);
    }

    async function send(event: Event): Promise<void> {
        event.preventDefault();
        const text = input.value.trim();
        if (!text || busy) return;
        busy = true;
        sendBtn.disabled = true;
        clearError();
        const result = await apiFetch<ChatMessage>("/chat/messages", { method: "POST", body: { text } });
        busy = false;
        sendBtn.disabled = false;
        if (result && result.success && result.data) {
            input.value = "";
            addMessages([result.data]);
            list.scrollTop = list.scrollHeight;
        } else {
            showError(result?.msg ?? "Couldn't send. Check your connection and try again.");
        }
        input.focus();
    }

    function openPanel(tab?: boolean): void {
        // Pause whatever game is running so it doesn't carry on behind the chat.
        document.dispatchEvent(new Event(PAUSE_REQUEST));
        panel.classList.add("open");
        backdrop.classList.add("visible");
        panel.setAttribute("aria-hidden", "false");
        renderPostingAs();
        if (!loaded) {
            setStatus("connecting");
            const p = document.createElement("p");
            p.className = "chat-empty";
            p.textContent = "Loading messages…";
            list.replaceChildren(p);
        }
        // Straight to your private messages if that's what's waiting.
        setTab(tab ?? (onPrivate || privates.unread() > 0));
        void poll();
        // Focusing pops up the keyboard on phones; only do it where there's a real one.
        if (!onPrivate && window.matchMedia("(pointer: fine)").matches) input.focus();
    }

    function closePanel(): void {
        panel.classList.remove("open");
        backdrop.classList.remove("visible");
        panel.setAttribute("aria-hidden", "true");
        input.blur();
        privates.show(false);
        clearError();
        void poll(); // reschedules at the slower closed rate
    }

    // Keys typed into the chat belong to the chat, not the game underneath.
    for (const type of ["keydown", "keyup", "keypress"]) {
        input.addEventListener(type, (e) => {
            if ((e as KeyboardEvent).key === "Escape" && type === "keydown") closePanel();
            e.stopPropagation();
        });
    }

    toggleBtn.addEventListener("click", () => (isOpen() ? closePanel() : openPanel()));
    closeBtn.addEventListener("click", closePanel);
    tabAll.addEventListener("click", () => setTab(false));
    tabPrivate.addEventListener("click", () => setTab(true));
    // The 💬 buttons elsewhere on the site
    document.addEventListener("voidly-message", (e) => {
        document.dispatchEvent(new Event("voidly-close-panels"));
        openPanel(true);
        privates.talkTo((e as CustomEvent<string>).detail);
    });
    backdrop.addEventListener("click", closePanel);
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && isOpen()) closePanel();
    });
    form.addEventListener("submit", (e) => void send(e));
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) void poll();
    });
    onAuthChange(() => {
        renderPostingAs();
        // Who "you" are changed: reload the room so your own messages are marked.
        messages.length = 0;
        ids.clear();
        loaded = false;
        newest = 0;
        void poll();
    });

    renderPostingAs();
    renderHiddenNote();
    void poll();
}
