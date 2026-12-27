// The friends list in the account panel: add friends by username, answer
// requests, see who's online, and invite a friend to play a game online.

import { $ } from "../../src/dom";
import { isSignedIn, onAuthChange } from "../../src/auth";
import { answerInvite, checkPulse, currentPulse, friendAction, inviteFriend, listFriends, onSocialChange } from "../../src/social";
import { ONLINE_GAMES, type FriendView } from "../../model/social.model";
import { avatarEl, findPlayers, linkToProfile } from "../../src/profile";
import type { PlayerTag } from "../../model/profile.model";

export function initFriends(panel: HTMLElement, container: HTMLElement, isOpen: () => boolean): void {
    const badge = $<HTMLSpanElement>(document, "#accountBadge");
    const box = document.createElement("div");
    box.className = "friends-box";
    box.innerHTML = `
        <h3>Friends</h3>
        <div class="invites-list"></div>
        <form class="friend-add" autocomplete="off">
            <div class="friend-find">
                <input class="account-input" type="text" maxlength="40" placeholder="Friend's name" aria-label="Friend's username or display name" aria-autocomplete="list" role="combobox" aria-expanded="false">
                <div class="friend-suggest menu-hidden" role="listbox"></div>
            </div>
            <button class="panel-btn" type="submit">Add</button>
        </form>
        <p class="friend-msg"></p>
        <div class="friends-list"></div>
        <p class="friend-msg friends-tip">Pick a game and invite a friend. Your moves show up on their screen straight away. 💬 starts a private chat.</p>`;
    container.appendChild(box);
    panel.classList.add("social");
    const form = $<HTMLFormElement>(box, ".friend-add");
    const input = $<HTMLInputElement>(box, ".friend-add input");
    const msg = $<HTMLParagraphElement>(box, ".friend-msg");
    const list = $<HTMLDivElement>(box, ".friends-list");
    const invites = $<HTMLDivElement>(box, ".invites-list");
    let friends: FriendView[] = [];
    let timer = 0;

    for (const t of ["keydown", "keyup", "keypress"]) input.addEventListener(t, (e) => e.stopPropagation());

    // Suggestions after 3 letters, in case of a typo, and to save typing.
    const suggest = $<HTMLDivElement>(box, ".friend-suggest");
    let hits: PlayerTag[] = [], active = -1, asked = "", wait = 0;
    const closeSuggest = (): void => {
        suggest.classList.add("menu-hidden");
        input.setAttribute("aria-expanded", "false");
        active = -1;
    };
    const choose = (t: PlayerTag): void => {
        input.value = t.username;
        closeSuggest();
        form.requestSubmit();
    };
    const paintSuggest = (): void => {
        suggest.replaceChildren();
        if (!hits.length) { closeSuggest(); return; }
        hits.forEach((t, i) => {
            const b = document.createElement("button");
            b.type = "button";
            b.className = `friend-hit${i === active ? " on" : ""}`;
            b.setAttribute("role", "option");
            const names = document.createElement("span");
            names.className = "friend-hit-names";
            const n = document.createElement("b");
            n.textContent = t.name;
            const u = document.createElement("small");
            u.textContent = `@${t.username}`;
            names.append(n, u);
            b.append(avatarEl(t, 26), names);
            // pointerdown so it wins over the input losing focus
            b.addEventListener("pointerdown", (e) => { e.preventDefault(); choose(t); });
            suggest.append(b);
        });
        suggest.classList.remove("menu-hidden");
        input.setAttribute("aria-expanded", "true");
    };
    input.addEventListener("input", () => {
        window.clearTimeout(wait);
        const q = input.value.trim();
        if (q.length < 3) { hits = []; asked = ""; closeSuggest(); return; }
        wait = window.setTimeout(async () => {
            if (q === asked) return;
            asked = q;
            const got = await findPlayers(q);
            if (input.value.trim() !== q) return;
            hits = got;
            active = -1;
            paintSuggest();
        }, 220);
    });
    input.addEventListener("keydown", (e) => {
        if (suggest.classList.contains("menu-hidden") || !hits.length) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            active = (active + (e.key === "ArrowDown" ? 1 : hits.length - 1) + (active < 0 && e.key === "ArrowUp" ? 1 : 0)) % hits.length;
            paintSuggest();
        } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            choose(hits[active]);
        } else if (e.key === "Escape") closeSuggest();
    });
    input.addEventListener("blur", () => window.setTimeout(closeSuggest, 120));

    const say = (text: string): void => {
        msg.textContent = text;
    };

    function button(label: string, run: () => void, danger = false): HTMLButtonElement {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        if (danger) b.className = "btn-danger";
        b.addEventListener("click", run);
        return b;
    }

    function renderInvites(): void {
        invites.replaceChildren();
        for (const inv of currentPulse().invites) {
            const row = document.createElement("div");
            row.className = "friend-row";
            const name = document.createElement("span");
            name.className = "friend-name";
            name.textContent = `🎮 ${inv.host}: ${ONLINE_GAMES[inv.game]?.label ?? inv.game}`;
            row.append(name, button("Join", () => void answerInvite(inv, true)), button("✕", () => void answerInvite(inv, false), true));
            invites.append(row);
        }
    }

    function renderList(): void {
        list.replaceChildren();
        if (!friends.length) {
            const p = document.createElement("p");
            p.className = "friend-msg";
            p.textContent = "No friends yet. Add someone by their username.";
            list.append(p);
        }
        for (const f of friends) {
            const row = document.createElement("div");
            row.className = "friend-row";
            const dot = document.createElement("span");
            dot.className = `friend-dot${f.online ? " on" : ""}`;
            dot.title = f.online ? "Online now" : "Offline";
            const name = document.createElement("span");
            name.className = "friend-name";
            name.textContent = f.display || f.name;
            if (f.display && f.display !== f.name) name.title = `@${f.name}`;
            linkToProfile(name, f.name);
            row.append(avatarEl(f, 26), dot, name);
            const act = async (action: "request" | "accept" | "remove"): Promise<void> => {
                const r = await friendAction(action, f.name);
                if (r.msg) say(r.msg);
                await refresh();
            };
            if (f.status === "incoming") {
                row.append(button("Accept", () => void act("accept")), button("Decline", () => void act("remove"), true));
            } else if (f.status === "outgoing") {
                const tag = document.createElement("span");
                tag.className = "friend-tag";
                tag.textContent = "requested";
                row.append(tag, button("Cancel", () => void act("remove"), true));
            } else {
                const pick = document.createElement("select");
                pick.setAttribute("aria-label", `Game to play with ${f.name}`);
                for (const [id, g] of Object.entries(ONLINE_GAMES)) pick.append(new Option(g.label, id));
                const talk = button("💬", () => document.dispatchEvent(new CustomEvent("voidly-message", { detail: f.name })));
                talk.title = `Message ${f.name}`;
                talk.setAttribute("aria-label", `Message ${f.name}`);
                row.append(talk, pick, button("Invite", async () => {
                    say(`Inviting ${f.name}…`);
                    const err = await inviteFriend(f.name, pick.value);
                    say(err ?? "");
                }), button("✕", () => {
                    if (window.confirm(`Remove ${f.name} from your friends?`)) void act("remove");
                }, true));
            }
            list.append(row);
        }
    }

    async function refresh(): Promise<void> {
        if (!isSignedIn()) return;
        const got = await listFriends();
        if (got) {
            friends = got;
            renderList();
        } else if (!friends.length) say("Can't reach the server right now. It may be waking up.");
    }

    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const name = input.value.trim();
        if (!name) return;
        say("Sending…");
        closeSuggest();
        const r = await friendAction("request", name);
        say(r.msg ?? (r.ok ? "Sent." : "That didn't work."));
        if (r.ok) { input.value = ""; hits = []; asked = ""; }
        await refresh();
    });

    function renderBadge(): void {
        const p = currentPulse();
        const n = p.requests + p.invites.length;
        badge.textContent = n > 9 ? "9+" : String(n);
        badge.classList.toggle("menu-hidden", n === 0 || !isSignedIn());
    }

    onSocialChange(() => {
        renderBadge();
        renderInvites();
        if (isOpen()) void refresh();
    });
    onAuthChange(() => {
        friends = [];
        say("");
        renderList();
        renderBadge();
    });

    // Called when the panel opens/closes: keep the list fresh while it's on screen.
    (panel as HTMLElement & { onOpenChange?: (open: boolean) => void }).onOpenChange = (open) => {
        window.clearInterval(timer);
        if (open && isSignedIn()) {
            void refresh();
            void checkPulse();
            renderInvites();
            timer = window.setInterval(() => void refresh(), 15000);
        }
    };
    renderList();
    renderBadge();
}
