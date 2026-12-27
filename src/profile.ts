// Player profiles in the browser: loading and saving your own, finding players
// by name, the little round picture used next to names, and the profile card
// that opens when you tap someone's name (in friends, leaderboards or chat).

import { apiFetch } from "./api";
import { isSignedIn } from "./auth";
import { friendAction, openGame } from "./social";
import { formatPlayTime } from "./completion";
import { gameLabel } from "./leaderboards";
import { ACHIEVEMENTS, achievementById, myAchievements } from "./achievements";
import { AVATARS, AVATAR_COLORS, type PlayerProfile, type PlayerTag, type PublicProfile } from "../model/profile.model";

export async function loadMyProfile(): Promise<PlayerProfile | null> {
    const r = await apiFetch<PlayerProfile>("/profile/me");
    return r?.success && r.data ? r.data : null;
}

export async function saveMyProfile(changes: Partial<PlayerProfile>): Promise<{ profile?: PlayerProfile; msg?: string }> {
    const r = await apiFetch<PlayerProfile>("/profile/me", { method: "POST", body: changes });
    if (!r) return { msg: "Can't reach the server right now. Try again in a minute." };
    return r.success && r.data ? { profile: r.data } : { msg: r.msg || "That didn't save." };
}

/** Players matching what's been typed (3 letters or more; typos allowed). */
export async function findPlayers(q: string): Promise<PlayerTag[]> {
    if (q.trim().length < 3) return [];
    const r = await apiFetch<PlayerTag[]>(`/players/search?q=${encodeURIComponent(q.trim())}`);
    return r?.success && r.data ? r.data : [];
}

/** A round picture for a player. */
export function avatarEl(tag: { avatar?: number; color?: number }, size = 28): HTMLSpanElement {
    const a = document.createElement("span");
    a.className = "avatar";
    a.textContent = AVATARS[tag.avatar ?? 0] ?? AVATARS[0];
    a.style.background = AVATAR_COLORS[tag.color ?? 0] ?? AVATAR_COLORS[0];
    a.style.setProperty("--size", `${size}px`);
    a.setAttribute("aria-hidden", "true");
    return a;
}

/** Makes an element open someone's profile card when tapped. */
export function linkToProfile(el: HTMLElement, username: string | undefined): void {
    if (!username) return;
    el.classList.add("profile-link");
    el.setAttribute("role", "button");
    el.tabIndex = 0;
    el.title = `See ${username}'s profile`;
    const go = (e: Event): void => {
        e.stopPropagation();
        void openProfile(username);
    };
    el.addEventListener("click", go);
    el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(e); }
    });
}

let shut: (() => void) | null = null;

/** Opens someone's profile card. */
export async function openProfile(username: string): Promise<void> {
    shut?.();
    const back = document.createElement("div");
    back.className = "profile-backdrop";
    const card = document.createElement("div");
    card.className = "profile-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", `${username}'s profile`);
    card.innerHTML = `<button class="menu-close profile-close" aria-label="Close profile">&times;</button><p class="profile-loading">Loading…</p>`;
    back.append(card);
    document.body.append(back);
    const close = (): void => {
        back.remove();
        document.removeEventListener("keydown", esc, true);
        if (shut === close) shut = null;
    };
    const esc = (e: KeyboardEvent): void => {
        if (e.key === "Escape") { e.stopPropagation(); close(); }
    };
    shut = close;
    document.addEventListener("keydown", esc, true);
    back.addEventListener("click", (e) => { if (e.target === back) close(); });
    card.querySelector(".profile-close")!.addEventListener("click", close);

    const r = await apiFetch<PublicProfile>(`/profile?u=${encodeURIComponent(username)}`);
    if (shut !== close) return;
    const p = r?.success ? r.data : null;
    const loading = card.querySelector(".profile-loading")!;
    if (!p) {
        loading.textContent = r ? r.msg || "No player with that name." : "Can't reach the server right now.";
        return;
    }
    loading.remove();
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] => {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text) e.textContent = text;
        return e;
    };
    const head = el("div", "profile-head");
    const names = el("div", "profile-names");
    names.append(el("h2", "", p.name), el("p", "profile-user", `@${p.username}`));
    head.append(avatarEl(p, 64), names);
    card.append(head);
    if (p.bio) card.append(el("p", "profile-bio", p.bio));
    const facts = el("div", "profile-facts");
    const fact = (n: string | number, label: string): void => {
        const f = el("div", "profile-fact");
        f.append(el("b", "", String(n)), el("small", "", label));
        facts.append(f);
    };
    fact(p.friends, p.friends === 1 ? "friend" : "friends");
    fact(p.finishes.length, p.finishes.length === 1 ? "game finished" : "games finished");
    fact(p.boards, p.boards === 1 ? "leaderboard" : "leaderboards");
    card.append(facts);
    if (p.favorite) {
        const fav = el("p", "profile-line");
        const go = el("button", "profile-game", gameLabel(p.favorite));
        go.type = "button";
        go.addEventListener("click", () => { close(); openGame(p.favorite); });
        fav.append("Favourite game: ", go);
        card.append(fav);
    }
    // Your own come from this device, so one you've just earned is there already.
    const badges = (p.link === "you" ? myAchievements() : p.achievements ?? []).flatMap((id) => achievementById(id) ?? []);
    if (badges.length) {
        const SHOWN = 8;
        card.append(el("h3", "profile-sub", `Achievements · ${badges.length} of ${ACHIEVEMENTS.length}`));
        const row = el("div", "profile-badges");
        for (const a of badges.slice(0, badges.length > SHOWN ? SHOWN - 1 : SHOWN)) {
            const b = el("span", "profile-badge", a.icon);
            b.title = `${a.name}: ${a.about}`;
            b.setAttribute("role", "img");
            b.setAttribute("aria-label", b.title);
            row.append(b);
        }
        if (badges.length > SHOWN) row.append(el("span", "profile-badge more", `+${badges.length - SHOWN + 1}`));
        card.append(row);
    }
    if (p.finishes.length) {
        card.append(el("h3", "profile-sub", "Fastest finishes"));
        const list = el("div", "profile-finishes");
        for (const f of p.finishes.slice(0, 5)) {
            const row = el("div", "profile-finish");
            row.append(el("span", "", gameLabel(f.game)), el("b", "", formatPlayTime(f.secs)));
            list.append(row);
        }
        card.append(list);
    }
    if (p.since) card.append(el("p", "profile-since", `Playing since ${new Date(p.since).toLocaleDateString([], { month: "long", year: "numeric" })}`));

    // What you can do about them.
    const act = el("div", "profile-actions");
    const status = el("p", "profile-status");
    const button = (label: string, run?: () => Promise<void>): HTMLButtonElement => {
        const b = el("button", "panel-btn", label);
        b.type = "button";
        if (run) b.addEventListener("click", async () => { b.disabled = true; await run(); });
        else b.disabled = true;
        return b;
    };
    const friendly = async (action: "request" | "accept"): Promise<void> => {
        const res = await friendAction(action, p.username);
        status.textContent = res.msg ?? (res.ok ? "Done." : "That didn't work.");
        act.replaceChildren(button(res.ok ? (action === "accept" ? "Friends" : "Request sent") : "Try again"));
    };
    if (p.link === "none") act.append(button("Add friend", () => friendly("request")));
    else if (p.link === "incoming") act.append(button("Accept friend request", () => friendly("accept")));
    else if (p.link === "outgoing") act.append(button("Friend request sent"));
    else if (p.link === "friends") act.append(button("Friends"));
    else if (p.link === "signed-out" && !isSignedIn()) act.append(el("p", "profile-status", "Sign in to add friends."));
    if (act.childElementCount) card.append(act, status);
}
