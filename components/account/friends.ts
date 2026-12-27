// The friends list in the account panel: add friends by username, answer
// requests, see who's online, and invite a friend to play a game online.

import { $ } from "../../src/dom";
import { isSignedIn, onAuthChange } from "../../src/auth";
import { answerInvite, checkPulse, currentPulse, friendAction, inviteFriend, listFriends, onSocialChange } from "../../src/social";
import { ONLINE_GAMES, type FriendView } from "../../model/social.model";
import { avatarEl, findPlayers, linkToProfile, openProfile } from "../../src/profile";
import type { PlayerTag } from "../../model/profile.model";

export function initFriends(panel: HTMLElement, container: HTMLElement, isOpen: () => boolean): void {
    const badge = $<HTMLSpanElement>(document, "#accountBadge");
    const box = document.createElement("div");
    box.className = "friends-box";
    box.innerHTML = `
        <div class="invites-list"></div>
        <form class="friend-add" autocomplete="off">
            <div class="friend-find">
                <input class="account-input" type="text" maxlength="40" placeholder="Add a friend by name" aria-label="Friend's username or display name" aria-autocomplete="list" role="combobox" aria-expanded="false">
                <div class="friend-suggest menu-hidden" role="listbox"></div>
            </div>
            <button class="panel-btn" type="submit">Add</button>
        </form>
        <p class="friend-msg" role="status"></p>
        <div class="friends-list"></div>`;
    container.appendChild(box);
    panel.classList.add("social");
    const form = $<HTMLFormElement>(box, ".friend-add");
    const input = $<HTMLInputElement>(box, ".friend-add input");
    const msg = $<HTMLParagraphElement>(box, ".friend-msg");
    const list = $<HTMLDivElement>(box, ".friends-list");
    const invites = $<HTMLDivElement>(box, ".invites-list");
    let friends: FriendView[] = [];
    let timer = 0;
    // The one friend whose extra buttons are showing, and the game last picked for each.
    let opened: { name: string; what: "play" | "more" } | null = null;
    const picked = new Map<string, string>();
    const tabBadge = $<HTMLSpanElement>(document, "#accountTabBadge");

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

    function heading(text: string): HTMLHeadingElement {
        const h = document.createElement("h3");
        h.textContent = text;
        return h;
    }

    function renderInvites(): void {
        invites.replaceChildren();
        const waiting = currentPulse().invites;
        if (waiting.length) invites.append(heading("Game invites"));
        for (const inv of waiting) {
            const row = document.createElement("div");
            row.className = "friend-row friend-new";
            const name = document.createElement("span");
            name.className = "friend-name";
            name.textContent = `🎮 ${inv.host}: ${ONLINE_GAMES[inv.game]?.label ?? inv.game}`;
            const no = button("✕", () => void answerInvite(inv, false), true);
            no.setAttribute("aria-label", `Turn down ${inv.host}'s invite`);
            row.append(name, button("Join", () => void answerInvite(inv, true)), no);
            invites.append(row);
        }
    }

    const act = async (action: "request" | "accept" | "remove", name: string): Promise<void> => {
        const r = await friendAction(action, name);
        if (r.msg) say(r.msg);
        await refresh();
    };

    function friendRow(f: FriendView): HTMLDivElement {
        const row = document.createElement("div");
        row.className = `friend-row${f.status === "incoming" ? " friend-new" : ""}`;
        const names = document.createElement("div");
        names.className = "friend-names";
        const name = document.createElement("span");
        name.className = "friend-name";
        name.textContent = f.display || f.name;
        if (f.display && f.display !== f.name) name.title = `@${f.name}`;
        linkToProfile(name, f.name);
        names.append(name);
        const picture = document.createElement("span");
        picture.className = "friend-picture";
        picture.append(avatarEl(f, 32));
        row.append(picture, names);
        if (f.status === "incoming") {
            row.append(button("Accept", () => void act("accept", f.name)), button("Decline", () => void act("remove", f.name), true));
            return row;
        }
        if (f.status === "outgoing") {
            row.append(button("Cancel", () => void act("remove", f.name), true));
            return row;
        }
        const dot = document.createElement("i");
        dot.className = `friend-dot${f.online ? " on" : ""}`;
        dot.title = f.online ? "Online now" : "Offline";
        picture.append(dot);

        const toggle = (what: "play" | "more"): void => {
            opened = opened?.name === f.name && opened.what === what ? null : { name: f.name, what };
            renderList();
        };
        const isOpened = (what: string): boolean => opened?.name === f.name && opened.what === what;
        const talk = button("💬", () => document.dispatchEvent(new CustomEvent("voidly-message", { detail: f.name })));
        talk.title = `Message ${f.name}`;
        talk.setAttribute("aria-label", `Message ${f.name}`);
        const play = button("Play", () => toggle("play"));
        play.setAttribute("aria-label", `Play with ${f.name}`);
        play.setAttribute("aria-expanded", String(isOpened("play")));
        const more = button("⋯", () => toggle("more"));
        more.title = "More";
        more.setAttribute("aria-label", `More for ${f.name}`);
        more.setAttribute("aria-expanded", String(isOpened("more")));
        for (const b of [talk, more]) b.classList.add("friend-quiet");
        row.append(talk, play, more);

        if (isOpened("play")) {
            const pick = document.createElement("select");
            pick.setAttribute("aria-label", `Game to play with ${f.name}`);
            for (const [id, g] of Object.entries(ONLINE_GAMES)) pick.append(new Option(g.label, id));
            const last = picked.get(f.name);
            if (last) pick.value = last;
            pick.addEventListener("change", () => picked.set(f.name, pick.value));
            const drawer = document.createElement("div");
            drawer.className = "friend-drawer";
            drawer.append(pick, button("Invite", async () => {
                say(`Inviting ${f.name}…`);
                const err = await inviteFriend(f.name, pick.value);
                say(err ?? "");
            }));
            row.append(drawer);
        } else if (isOpened("more")) {
            const drawer = document.createElement("div");
            drawer.className = "friend-drawer";
            const card = button("See profile", () => void openProfile(f.name));
            card.classList.add("friend-quiet");
            drawer.append(card, button("Remove friend", () => {
                if (window.confirm(`Remove ${f.name} from your friends?`)) void act("remove", f.name);
            }, true));
            row.append(drawer);
        }
        return row;
    }

    function renderList(): void {
        list.replaceChildren();
        if (!friends.length) {
            const p = document.createElement("p");
            p.className = "friend-msg friend-none";
            p.textContent = "No friends yet. Type someone's name above to send a request. Once they accept, you can play and chat together.";
            list.append(p);
            return;
        }
        const incoming = friends.filter((f) => f.status === "incoming");
        const outgoing = friends.filter((f) => f.status === "outgoing");
        const mine = friends.filter((f) => f.status !== "incoming" && f.status !== "outgoing").sort((a, b) => Number(b.online) - Number(a.online));
        const online = mine.filter((f) => f.online).length;
        const sections: [string, FriendView[]][] = [
            ["Friend requests", incoming],
            [`Friends${online ? ` · ${online} online` : ""}`, mine],
            ["Waiting for an answer", outgoing],
        ];
        for (const [title, people] of sections) if (people.length) list.append(heading(title), ...people.map(friendRow));
    }

    async function refresh(): Promise<void> {
        if (!isSignedIn()) return;
        const got = await listFriends();
        if (got) {
            // Leave the list alone when nothing changed, so an open menu isn't pulled away.
            if (JSON.stringify(got) === JSON.stringify(friends)) return;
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
        tabBadge.textContent = badge.textContent;
        tabBadge.classList.toggle("menu-hidden", n === 0);
    }

    onSocialChange(() => {
        renderBadge();
        renderInvites();
        if (isOpen()) void refresh();
    });
    onAuthChange(() => {
        friends = [];
        opened = null;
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
