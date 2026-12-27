// "Your profile" in the account panel: picture, display name, a line about
// yourself and a favourite game. What other players see on your profile card.

import { $ } from "../../src/dom";
import { getCurrentUser, isSignedIn, onAuthChange } from "../../src/auth";
import { avatarEl, loadMyProfile, openProfile, saveMyProfile } from "../../src/profile";
import { GAMES } from "../../src/games-list";
import { AVATARS, AVATAR_COLORS, BIO_MAX, DISPLAY_NAME_MAX, type PlayerProfile } from "../../model/profile.model";

export function initProfileEditor(panel: HTMLElement, container: HTMLElement): void {
    const box = document.createElement("div");
    box.className = "profile-edit";
    box.innerHTML = `
        <div class="pe-top">
            <button type="button" class="pe-avatar" aria-label="Change your picture"></button>
            <button type="button" class="pe-change" aria-expanded="false">Change picture</button>
        </div>
        <div class="pe-picker menu-hidden">
            <div class="pe-faces" role="listbox" aria-label="Picture"></div>
            <div class="pe-colors" role="listbox" aria-label="Colour"></div>
        </div>
        <label class="pe-field"><span>Display name</span><input class="account-input pe-display" maxlength="${DISPLAY_NAME_MAX}" placeholder="Shown instead of your username"></label>
        <label class="pe-field"><span>About you</span><input class="account-input pe-bio" maxlength="${BIO_MAX}" placeholder="A line for your profile"></label>
        <label class="pe-field"><span>Favourite game</span><select class="account-input pe-fav"><option value="">None</option></select></label>
        <div class="pe-row"><button type="button" class="pe-save">Save</button><button type="button" class="pe-view">See my card</button><span class="pe-msg" role="status"></span></div>`;
    container.append(box);
    const avatarBtn = $<HTMLButtonElement>(box, ".pe-avatar");
    const picker = $<HTMLDivElement>(box, ".pe-picker");
    const faces = $<HTMLDivElement>(box, ".pe-faces");
    const colors = $<HTMLDivElement>(box, ".pe-colors");
    const nameEl = $<HTMLElement>(document, "#accountMeName");
    const userEl = $<HTMLElement>(document, "#accountUsernameDisplay");
    const headPicture = $<HTMLElement>(document, "#accountMePicture");
    const change = $<HTMLButtonElement>(box, ".pe-change");
    const display = $<HTMLInputElement>(box, ".pe-display");
    const bio = $<HTMLInputElement>(box, ".pe-bio");
    const fav = $<HTMLSelectElement>(box, ".pe-fav");
    const save = $<HTMLButtonElement>(box, ".pe-save");
    const msg = $<HTMLSpanElement>(box, ".pe-msg");
    for (const g of [...GAMES].sort((a, b) => a.label.localeCompare(b.label))) fav.append(new Option(g.label, g.path));
    for (const el of [display, bio]) for (const t of ["keydown", "keyup", "keypress"]) el.addEventListener(t, (e) => e.stopPropagation());

    let profile: PlayerProfile | null = null;
    let avatar = 0, color = 0, loadedFor = "";

    function paintAvatar(): void {
        avatarBtn.replaceChildren(avatarEl({ avatar, color }, 48));
        faces.querySelectorAll("button").forEach((b, i) => b.classList.toggle("on", i === avatar));
        colors.querySelectorAll("button").forEach((b, i) => b.classList.toggle("on", i === color));
        faces.querySelectorAll<HTMLElement>(".avatar").forEach((a) => (a.style.background = AVATAR_COLORS[color]));
    }
    AVATARS.forEach((_, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("aria-label", `Picture ${i + 1}`);
        b.append(avatarEl({ avatar: i, color }, 34));
        b.addEventListener("click", () => { avatar = i; paintAvatar(); });
        faces.append(b);
    });
    AVATAR_COLORS.forEach((c, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "pe-color";
        b.style.background = c;
        b.setAttribute("aria-label", `Colour ${i + 1}`);
        b.addEventListener("click", () => { color = i; paintAvatar(); });
        colors.append(b);
    });
    const showPicker = (on: boolean): void => {
        picker.classList.toggle("menu-hidden", !on);
        change.setAttribute("aria-expanded", String(on));
        change.textContent = on ? "Done" : "Change picture";
    };
    for (const b of [avatarBtn, change]) b.addEventListener("click", () => showPicker(picker.classList.contains("menu-hidden")));
    $<HTMLButtonElement>(box, ".pe-view").addEventListener("click", () => {
        const u = getCurrentUser()?.username;
        if (u) void openProfile(u);
    });

    function fill(p: PlayerProfile): void {
        profile = p;
        avatar = p.avatar;
        color = p.color;
        display.value = p.displayName;
        bio.value = p.bio;
        fav.value = p.favorite;
        nameEl.textContent = p.name;
        userEl.textContent = `@${p.username}`;
        headPicture.replaceChildren(avatarEl(p, 40));
        paintAvatar();
    }

    async function load(): Promise<void> {
        const me = getCurrentUser()?.username;
        if (!me || loadedFor === me) return;
        nameEl.textContent = me;
        userEl.textContent = `@${me}`;
        headPicture.replaceChildren(avatarEl({ avatar, color }, 40));
        paintAvatar();
        const p = await loadMyProfile();
        if (p) { fill(p); loadedFor = me; }
    }

    save.addEventListener("click", async () => {
        save.disabled = true;
        msg.textContent = "Saving…";
        const r = await saveMyProfile({ displayName: display.value, bio: bio.value, favorite: fav.value, avatar, color });
        save.disabled = false;
        if (r.profile) {
            fill(r.profile);
            showPicker(false);
            msg.textContent = "Saved.";
        } else msg.textContent = r.msg ?? "That didn't save.";
    });

    const hook = panel as HTMLElement & { onOpenChange?: (open: boolean) => void };
    const before = hook.onOpenChange;
    hook.onOpenChange = (open) => {
        before?.(open);
        if (open && isSignedIn()) { msg.textContent = ""; void load(); }
    };
    onAuthChange(() => { loadedFor = ""; profile = null; if (isSignedIn()) void load(); });
    void profile;
}
