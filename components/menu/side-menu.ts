import { navigate } from "../../src/router";
import { $ } from "../../src/dom";
import { GAMES, searchGames, type GameEntry } from "../../src/games-list";
import { gameTile } from "../game-tile/game-tile";
import { getRecentGamePaths } from "../../shared/recent-games";
import { isMuted, toggleMuted } from "../../shared/sound";

export function initSideMenu(): void {
    const toggleBtn = $<HTMLButtonElement>(document, "#menuToggle");
    const backdrop = $<HTMLDivElement>(document, "#menuBackdrop");
    const menu = $<HTMLElement>(document, "#sideMenu");
    const closeBtn = $<HTMLButtonElement>(document, "#menuClose");
    const searchInput = $<HTMLInputElement>(document, "#menuSearch");
    const searchResultsEl = $<HTMLDivElement>(document, "#menuSearchResults");
    const recentSectionEl = $<HTMLDivElement>(document, "#menuRecentSection");
    const recentListEl = $<HTMLDivElement>(document, "#menuRecentList");
    const soundToggleBtn = $<HTMLButtonElement>(document, "#soundToggleBtn");

    function isOpen(): boolean {
        return menu.classList.contains("open");
    }

    function renderSoundToggle(): void {
        soundToggleBtn.textContent = isMuted() ? "🔇 Sound: Off" : "🔊 Sound: On";
    }

    function buildEmptyNote(text: string): HTMLParagraphElement {
        const note = document.createElement("p");
        note.className = "menu-empty";
        note.textContent = text;
        return note;
    }

    function renderRecent(): void {
        recentListEl.innerHTML = "";
        const recent = getRecentGamePaths()
            .map((path) => GAMES.find((g) => g.path === path))
            .filter((g): g is GameEntry => !!g);

        if (recent.length === 0) {
            recentListEl.appendChild(buildEmptyNote("Play a game and it'll show up here."));
            return;
        }
        recentListEl.append(...recent.map((g) => gameTile(g, go)));
    }

    function renderSearch(query: string): void {
        const q = query.trim().toLowerCase();
        searchResultsEl.innerHTML = "";

        if (!q) {
            searchResultsEl.classList.add("menu-hidden");
            recentSectionEl.classList.remove("menu-hidden");
            return;
        }

        recentSectionEl.classList.add("menu-hidden");
        searchResultsEl.classList.remove("menu-hidden");

        const matches = searchGames(q);
        if (matches.length === 0) {
            searchResultsEl.appendChild(buildEmptyNote("No games found."));
            return;
        }
        searchResultsEl.append(...matches.map((g) => gameTile(g, go)));
    }

    function go(path: string): void {
        closeMenu();
        navigate(path);
    }

    function openMenu(): void {
        renderRecent();
        searchInput.value = "";
        renderSearch("");
        menu.classList.add("open");
        backdrop.classList.add("visible");
        menu.setAttribute("aria-hidden", "false");
        document.body.classList.add("menu-open");
        searchInput.focus();
    }

    function closeMenu(): void {
        menu.classList.remove("open");
        backdrop.classList.remove("visible");
        menu.setAttribute("aria-hidden", "true");
        document.body.classList.remove("menu-open");
    }

    toggleBtn.addEventListener("click", () => (isOpen() ? closeMenu() : openMenu()));
    // Chat and Leaderboards open their own panels: get out of the way.
    for (const id of ["chatToggle", "boardsToggle", "achievementsToggle", "feedbackToggle"]) document.getElementById(id)?.addEventListener("click", closeMenu);
    closeBtn.addEventListener("click", closeMenu);
    backdrop.addEventListener("click", closeMenu);
    searchInput.addEventListener("input", () => renderSearch(searchInput.value));
    soundToggleBtn.addEventListener("click", () => {
        toggleMuted();
        renderSoundToggle();
    });
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && isOpen()) closeMenu();
    });

    renderSoundToggle();
}
