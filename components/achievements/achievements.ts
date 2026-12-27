// The achievements panel, opened from the menu: everything there is to earn,
// grouped, with how far along you are. (What they are: src/achievements.ts.)

import { $ } from "../../src/dom";
import { isSignedIn } from "../../src/auth";
import { ACHIEVEMENTS, earnedAt, myAchievements, onAchievement, progressOf, type Achievement } from "../../src/achievements";
import { PAUSE_REQUEST } from "../../shared/pause";

export function initAchievementsPanel(): void {
    const toggleBtn = $<HTMLButtonElement>(document, "#achievementsToggle");
    const backdrop = document.createElement("div");
    backdrop.className = "menu-backdrop chat-backdrop";
    const panel = document.createElement("div");
    panel.className = "chat-panel ach-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Achievements");
    panel.setAttribute("aria-hidden", "true");
    panel.innerHTML = `
        <div class="account-panel-header">
            <h2>Achievements</h2>
            <button class="menu-close" aria-label="Close achievements">&times;</button>
        </div>
        <div class="ach-total"><b></b><div class="ach-bar"><i></i></div></div>
        <div class="ach-list"></div>
        <p class="ach-foot"></p>`;
    document.body.append(backdrop, panel);
    const total = $<HTMLElement>(panel, ".ach-total b");
    const totalBar = $<HTMLElement>(panel, ".ach-total i");
    const list = $<HTMLDivElement>(panel, ".ach-list");
    const foot = $<HTMLParagraphElement>(panel, ".ach-foot");
    const isOpen = (): boolean => panel.classList.contains("open");

    function row(a: Achievement): HTMLElement {
        const when = earnedAt(a.id), have = progressOf(a);
        const el = document.createElement("div");
        el.className = `ach-row${when ? " earned" : ""}`;
        const icon = document.createElement("span");
        icon.className = "ach-icon";
        icon.textContent = a.icon;
        icon.setAttribute("aria-hidden", "true");
        const text = document.createElement("div");
        text.className = "ach-text";
        const name = document.createElement("b");
        name.textContent = a.name;
        const about = document.createElement("span");
        about.textContent = a.about;
        text.append(name, about);
        if (when) {
            const small = document.createElement("small");
            small.textContent = `Earned ${new Date(when).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}`;
            text.append(small);
        } else if (a.goal > 1) {
            const bar = document.createElement("div");
            bar.className = "ach-bar";
            const fill = document.createElement("i");
            fill.style.width = `${(have / a.goal) * 100}%`;
            bar.append(fill);
            const small = document.createElement("small");
            small.textContent = `${Math.floor(have).toLocaleString()} / ${a.goal.toLocaleString()}`;
            text.append(bar, small);
        }
        const mark = document.createElement("span");
        mark.className = "ach-mark";
        mark.textContent = when ? "✓" : "";
        if (when) mark.setAttribute("aria-label", "Earned");
        el.append(icon, text, mark);
        return el;
    }

    function render(): void {
        const mine = myAchievements().length;
        total.textContent = `${mine} of ${ACHIEVEMENTS.length} earned`;
        totalBar.style.width = `${(mine / ACHIEVEMENTS.length) * 100}%`;
        foot.textContent = isSignedIn() ? "They show on your profile card." : "Sign in to keep them on every device and show them on your profile.";
        const groups = new Map<string, Achievement[]>();
        for (const a of ACHIEVEMENTS) groups.set(a.group, [...(groups.get(a.group) ?? []), a]);
        list.replaceChildren(...[...groups].flatMap(([name, items]) => {
            const h = document.createElement("h3");
            h.textContent = `${name} · ${items.filter((a) => earnedAt(a.id)).length}/${items.length}`;
            return [h, ...items.map(row)];
        }));
    }

    function open(): void {
        document.dispatchEvent(new Event(PAUSE_REQUEST));
        render();
        list.scrollTop = 0;
        panel.classList.add("open");
        backdrop.classList.add("visible");
        panel.setAttribute("aria-hidden", "false");
    }

    function close(): void {
        panel.classList.remove("open");
        backdrop.classList.remove("visible");
        panel.setAttribute("aria-hidden", "true");
    }

    toggleBtn.addEventListener("click", () => (isOpen() ? close() : open()));
    $<HTMLButtonElement>(panel, ".menu-close").addEventListener("click", close);
    backdrop.addEventListener("click", close);
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && isOpen()) close();
    });
    onAchievement(() => { if (isOpen()) render(); });
}
