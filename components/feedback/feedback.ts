// The feedback panel, opened from the menu. Anyone can send feedback (signed in
// or not). Admins (the usernames in the server's ADMIN_USERNAMES) also see the
// inbox here: everything players have sent, newest first, with Done / Delete.

import { $ } from "../../src/dom";
import { apiFetch } from "../../src/api";
import { getCurrentUser, isSignedIn, onAuthChange } from "../../src/auth";
import { currentPath, innerGame } from "../../src/router";
import { PAUSE_REQUEST } from "../../shared/pause";
import { OPEN_FEEDBACK } from "../../src/partner-games";
import { FEEDBACK_MAX_LENGTH, type FeedbackInbox, type FeedbackItem } from "../../model/feedback.model";

export function initFeedbackPanel(): void {
    const toggleBtn = $<HTMLButtonElement>(document, "#feedbackToggle");
    const badge = $<HTMLSpanElement>(document, "#feedbackBadge");
    const backdrop = document.createElement("div");
    backdrop.className = "menu-backdrop chat-backdrop";
    const panel = document.createElement("div");
    panel.className = "chat-panel fb-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Feedback");
    panel.setAttribute("aria-hidden", "true");
    panel.innerHTML = `
        <div class="account-panel-header">
            <h2>Feedback</h2>
            <button class="menu-close" aria-label="Close feedback">&times;</button>
        </div>
        <div class="fb-body">
            <form class="fb-form">
                <p class="fb-hint">Found a bug, got an idea, or want a game added? Tell us.</p>
                <textarea class="account-input fb-text" rows="5" maxlength="${FEEDBACK_MAX_LENGTH}" placeholder="Your feedback…"></textarea>
                <div class="fb-row">
                    <span class="fb-from"></span>
                    <button class="panel-btn fb-send" type="submit">Send</button>
                </div>
                <p class="fb-status" role="status"></p>
            </form>
            <div class="fb-inbox menu-hidden">
                <div class="fb-inbox-head">
                    <h3>Inbox</h3>
                    <label class="fb-show-done"><input type="checkbox"> Show done</label>
                </div>
                <div class="fb-list"></div>
            </div>
        </div>`;
    document.body.append(backdrop, panel);
    const form = $<HTMLFormElement>(panel, ".fb-form");
    const text = $<HTMLTextAreaElement>(panel, ".fb-text");
    const send = $<HTMLButtonElement>(panel, ".fb-send");
    const from = $<HTMLSpanElement>(panel, ".fb-from");
    const status = $<HTMLParagraphElement>(panel, ".fb-status");
    const inboxEl = $<HTMLDivElement>(panel, ".fb-inbox");
    const list = $<HTMLDivElement>(panel, ".fb-list");
    const showDone = $<HTMLInputElement>(panel, ".fb-show-done input");

    let items: FeedbackItem[] = [];
    let admin = false;
    const isOpen = (): boolean => panel.classList.contains("open");

    function renderFrom(): void {
        from.textContent = isSignedIn() ? `Sent as ${getCurrentUser()?.username}` : "Sent anonymously";
    }

    function setBadge(open: number): void {
        badge.textContent = open > 99 ? "99+" : String(open);
        badge.classList.toggle("menu-hidden", !admin || open === 0);
    }

    function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", txt = ""): HTMLElementTagNameMap[K] {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (txt) e.textContent = txt;
        return e;
    }

    function renderInbox(): void {
        inboxEl.classList.toggle("menu-hidden", !admin);
        if (!admin) return;
        list.innerHTML = "";
        const shown = items.filter((i) => showDone.checked || !i.done);
        if (!shown.length) list.append(el("p", "fb-empty", items.length ? "All dealt with." : "No feedback yet."));
        for (const item of shown) {
            const card = el("div", `fb-item${item.done ? " done" : ""}`);
            const meta = el("div", "fb-meta");
            const when = new Date(item.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
            meta.append(el("strong", "", item.from ?? "Anonymous"), el("span", "", ` · ${when}${item.page ? ` · ${item.page}` : ""}`));
            const body = el("p", "fb-item-text", item.text);
            const actions = el("div", "fb-actions");
            const done = el("button", "fb-act", item.done ? "Reopen" : "✓ Done");
            done.type = "button";
            done.addEventListener("click", () => void act("/feedback/mark", { id: item.id, done: !item.done }));
            const del = el("button", "fb-act fb-del", "Delete");
            del.type = "button";
            del.addEventListener("click", () => {
                if (confirm("Delete this feedback?")) void act("/feedback/delete", { id: item.id });
            });
            actions.append(done, del);
            card.append(meta, body, actions);
            list.append(card);
        }
    }

    async function loadInbox(): Promise<void> {
        if (!isSignedIn()) {
            admin = false;
            items = [];
            setBadge(0);
            renderInbox();
            return;
        }
        const r = await apiFetch<FeedbackInbox>("/feedback");
        if (!r?.success || !r.data) return;
        admin = r.data.admin;
        items = r.data.items;
        setBadge(r.data.open);
        renderInbox();
    }

    async function act(path: string, body: unknown): Promise<void> {
        const r = await apiFetch<boolean>(path, { method: "POST", body });
        if (!r?.success) alert(r?.msg || "Couldn't reach the server.");
        await loadInbox();
    }

    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const msg = text.value.trim();
        if (!msg) {
            status.textContent = "Write something first.";
            return;
        }
        send.disabled = true;
        status.textContent = "Sending…";
        const r = await apiFetch<boolean>("/feedback", { method: "POST", body: { text: msg, page: innerGame() ?? currentPath() } });
        send.disabled = false;
        if (r?.success) {
            text.value = "";
            status.textContent = "Thanks! Your feedback was sent.";
            if (admin) void loadInbox();
        } else {
            status.textContent = r?.msg || "Couldn't reach the server. Check your connection and try again.";
        }
    });
    // Typing here shouldn't steer the game underneath.
    text.addEventListener("keydown", (e) => e.stopPropagation());

    function open(): void {
        panel.classList.add("open");
        backdrop.classList.add("visible");
        panel.setAttribute("aria-hidden", "false");
        document.dispatchEvent(new Event(PAUSE_REQUEST));
        status.textContent = "";
        renderFrom();
        void loadInbox();
        text.focus();
    }

    function close(): void {
        panel.classList.remove("open");
        backdrop.classList.remove("visible");
        panel.setAttribute("aria-hidden", "true");
    }

    toggleBtn.addEventListener("click", () => (isOpen() ? close() : open()));
    $<HTMLButtonElement>(panel, ".menu-close").addEventListener("click", close);
    backdrop.addEventListener("click", close);
    showDone.addEventListener("change", renderInbox);
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && isOpen()) close();
    });
    document.addEventListener("voidly-close-panels", close);
    document.addEventListener(OPEN_FEEDBACK, () => { if (!isOpen()) open(); });
    onAuthChange(() => {
        renderFrom();
        void loadInbox();
    });
    // Admins see how much new feedback there is on the button.
    void loadInbox();
    window.setInterval(() => {
        if (admin && !document.hidden) void loadInbox();
    }, 120000);
}
