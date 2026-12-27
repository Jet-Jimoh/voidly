// Friends and game invites. While signed in, asks the server for friend
// requests, invites and unread private messages; the server holds the question
// open until something changes, so they show up straight away. (The account
// button shows a count, and an invite pops up with Join / No thanks.)

import { apiFetch } from "./api";
import { isSignedIn, onAuthChange } from "./auth";
import { navigate, openInside } from "./router";
import { collectionOf } from "./games-list";
import { setOnlineRoom } from "../shared/online";
import { ONLINE_GAMES, type FriendView, type RoomView, type SocialPulse } from "../model/social.model";

const PULSE_MS = 20000; // between checks when the server can't hold one open
const events = new EventTarget();
let pulse: SocialPulse = { requests: 0, invites: [] };
let asked = 0; // the answer to anything but the newest question is ignored
let pulseTimer = 0;
/** The question being held open, if any. Browsers only allow a few requests at once, so old ones mustn't pile up. */
let holding: AbortController | null = null;
const shownInvites = new Set<string>();
const inviteToasts = new Map<string, HTMLElement>(); // invite id → its pop-up

export function onSocialChange(cb: () => void): void {
    events.addEventListener("change", cb);
}

export const currentPulse = (): SocialPulse => pulse;

/** Opens a game page (inside its collection when it lives in one). */
export function openGame(path: string): void {
    const inside = collectionOf(path);
    if (inside) openInside(inside, path);
    else navigate(path);
}

export async function listFriends(): Promise<FriendView[] | null> {
    const r = await apiFetch<FriendView[]>("/friends");
    return r?.success && r.data ? r.data : null;
}

export async function friendAction(action: "request" | "accept" | "remove", name: string): Promise<{ ok: boolean; msg?: string }> {
    const r = await apiFetch<boolean>(`/friends/${action}`, { method: "POST", body: { name } });
    if (!r) return { ok: false, msg: "Can't reach the server. It may be waking up: try again in a minute." };
    void checkPulse();
    return { ok: r.success, msg: r.msg };
}

/** Invites a friend and opens the game to wait for them. */
export async function inviteFriend(name: string, game: string): Promise<string | null> {
    const r = await apiFetch<RoomView>("/rooms/invite", { method: "POST", body: { name, game } });
    if (!r) return "Can't reach the server. Try again in a minute.";
    if (!r.success || !r.data) return r.msg ?? "Couldn't send the invite.";
    setOnlineRoom(r.data.id, game);
    document.dispatchEvent(new Event("voidly-close-panels"));
    openGame(ONLINE_GAMES[game].path);
    return null;
}

export async function answerInvite(room: RoomView, join: boolean): Promise<void> {
    const pop = inviteToasts.get(room.id);
    if (pop) dismiss(pop);
    const r = await apiFetch<RoomView>("/rooms/answer", { method: "POST", body: { id: room.id, join } });
    pulse = { ...pulse, invites: pulse.invites.filter((i) => i.id !== room.id) };
    events.dispatchEvent(new Event("change"));
    if (!join) return;
    if (!r?.success) {
        toast(r?.msg ?? "That invite has expired.");
        return;
    }
    setOnlineRoom(room.id, room.game);
    document.dispatchEvent(new Event("voidly-close-panels"));
    openGame(ONLINE_GAMES[room.game]?.path ?? "/");
}

/** Checks now, then keeps listening. `since` is where the last answer left off. */
async function checkPulse(since?: number): Promise<void> {
    window.clearTimeout(pulseTimer);
    if (!isSignedIn() || document.hidden) return; // started again when that changes
    const mine = ++asked;
    holding?.abort();
    holding = new AbortController();
    const r = await apiFetch<SocialPulse>(`/social/pulse${since === undefined ? "" : `?since=${since}`}`, { signal: holding.signal });
    if (mine !== asked) return;
    const stamp = r?.success ? r.data?.stamp : undefined;
    pulseTimer = window.setTimeout(() => void checkPulse(stamp), stamp === undefined ? PULSE_MS : 200);
    if (!r?.success || !r.data) return;
    pulse = r.data;
    events.dispatchEvent(new Event("change"));
    for (const [id, el] of inviteToasts) if (!pulse.invites.some((i) => i.id === id)) dismiss(el);
    for (const inv of pulse.invites) {
        if (shownInvites.has(inv.id)) continue;
        shownInvites.add(inv.id);
        inviteToast(inv);
    }
}

function toast(text: string): HTMLDivElement {
    const el = document.createElement("div");
    el.className = "finish-toast invite";
    const b = document.createElement("b");
    b.textContent = text;
    el.append(b);
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add("show"));
    setTimeout(() => dismiss(el), 6000);
    return el;
}

function dismiss(el: HTMLElement): void {
    for (const [id, t] of inviteToasts) if (t === el) inviteToasts.delete(id);
    el.classList.remove("show");
    setTimeout(() => el.remove(), 400);
}

function inviteToast(inv: RoomView): void {
    const el = document.createElement("div");
    el.className = "finish-toast invite";
    const b = document.createElement("b");
    b.textContent = `${inv.host} invited you to ${ONLINE_GAMES[inv.game]?.label ?? inv.game}`;
    const row = document.createElement("div");
    row.className = "toast-actions";
    const join = document.createElement("button");
    join.textContent = "Join";
    const no = document.createElement("button");
    no.className = "btn-danger";
    no.textContent = "No thanks";
    join.addEventListener("click", () => {
        dismiss(el);
        void answerInvite(inv, true);
    });
    no.addEventListener("click", () => {
        dismiss(el);
        void answerInvite(inv, false);
    });
    row.append(join, no);
    el.append(b, row);
    inviteToasts.set(inv.id, el);
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add("show"));
    // Still listed in the account panel if this goes away.
    setTimeout(() => dismiss(el), 30000);
}

export function initSocial(): void {
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) void checkPulse();
    });
    onAuthChange(() => {
        asked++;
        holding?.abort();
        pulse = { requests: 0, invites: [] };
        events.dispatchEvent(new Event("change"));
        void checkPulse();
    });
    void checkPulse();
}

export { checkPulse };
