// The chat room: one shared room for everyone. Messages show your username
// when you're signed in, or "Anonymous" when you're not; the server decides
// which, from your session, so nobody can post under someone else's name.
// While the panel is open it checks for new messages every few seconds;
// while it's closed, about once a minute (for the unread badge).

import { $ } from "../../src/dom";
import { apiFetch } from "../../src/api";
import { getCurrentUser, isSignedIn, onAuthChange } from "../../src/auth";
import { PAUSE_REQUEST } from "../../shared/pause";
import type { ChatMessage } from "../../model/chat.model";

const OPEN_POLL_MS = 3000;
const CLOSED_POLL_MS = 60000;
const MAX_SHOWN = 200;
const SEEN_KEY = "voidly-chat-seen"; // newest message time you've seen

export function initChatPanel(): void {
    const toggleBtn = $<HTMLButtonElement>(document, "#chatToggle");
    const badge = $<HTMLSpanElement>(document, "#chatBadge");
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

    const isOpen = (): boolean => panel.classList.contains("open");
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
    }

    function renderPostingAs(): void {
        const user = getCurrentUser();
        postingAs.textContent = isSignedIn() && user ? `Posting as ${user.username}` : "Posting as Anonymous. Sign in to use your username.";
    }

    function updateBadge(): void {
        const unread = isOpen() ? 0 : messages.filter((m) => m.at > seen()).length;
        badge.textContent = unread > 9 ? "9+" : String(unread);
        badge.classList.toggle("menu-hidden", unread === 0);
    }

    const timeText = (at: number): string => {
        const d = new Date(at);
        const today = new Date().toDateString() === d.toDateString();
        return today ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" });
    };

    function messageRow(m: ChatMessage): HTMLDivElement {
        const row = document.createElement("div");
        const me = isSignedIn() && m.signedIn && m.name === getCurrentUser()?.username;
        row.className = `chat-msg${m.signedIn ? "" : " anon"}${me ? " me" : ""}`;
        const head = document.createElement("div");
        head.className = "chat-msg-head";
        const name = document.createElement("span");
        name.className = "chat-name";
        name.textContent = m.name;
        const time = document.createElement("span");
        time.className = "chat-time";
        time.textContent = timeText(m.at);
        head.append(name, time);
        const text = document.createElement("div");
        text.className = "chat-text";
        text.textContent = m.text; // plain text: never HTML
        row.append(head, text);
        return row;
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
            list.appendChild(messageRow(m));
        }
        while (messages.length > MAX_SHOWN) {
            messages.shift();
            list.firstElementChild?.remove();
        }
        if (nearBottom || fresh.some((m) => m.signedIn && m.name === getCurrentUser()?.username)) list.scrollTop = list.scrollHeight;
        if (isOpen()) markSeen();
        else updateBadge();
    }

    function rerender(): void {
        list.replaceChildren(...messages.map(messageRow));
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
            const result = await apiFetch<ChatMessage[]>(`/chat/messages${loaded ? `?after=${newest}` : ""}`);
            if (result && result.success && Array.isArray(result.data)) {
                const first = !loaded;
                loaded = true;
                addMessages(result.data);
                if (first && !messages.length) showEmpty();
                if (first && isOpen()) list.scrollTop = list.scrollHeight;
                setStatus("ok");
            } else {
                setStatus("down");
            }
        }
        timer = window.setTimeout(poll, isOpen() ? OPEN_POLL_MS : CLOSED_POLL_MS);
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

    function openPanel(): void {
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
        list.scrollTop = list.scrollHeight;
        markSeen();
        void poll();
        // Focusing pops up the keyboard on phones; only do it where there's a real one.
        if (window.matchMedia("(pointer: fine)").matches) input.focus();
    }

    function closePanel(): void {
        panel.classList.remove("open");
        backdrop.classList.remove("visible");
        panel.setAttribute("aria-hidden", "true");
        input.blur();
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
        rerender(); // your own messages get highlighted
    });

    renderPostingAs();
    void poll();
}
