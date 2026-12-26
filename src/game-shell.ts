import { currentPath } from "./router";
import { startPlayClock } from "./completion";
import { fitGameArea } from "./fit-game";
import { addProgressReset } from "./progress-reset";
import { addCollectionBar } from "./collection-bar";
import { lookCss } from "./looks";
import { collectionOf, GAMES } from "./games-list";
import { showHowTo } from "./how-to";
import { a11yForShadow } from "./accessibility";
import { showRelated } from "../components/related/related";
import { resetTouchedSaves, discardTouchedSaves } from "../shared/saved-game";

export type GameCleanup = (() => void) | void;
export type GameBuilder = (shadow: ShadowRoot) => GameCleanup;

/**
 * Mounts a game inside its own Shadow DOM so each game's ids/classes/CSS
 * (many reuse #score, #board, #message, etc.) never collide with another
 * game's, even though they now all live in one single-page document.
 * Getting back to the hub is handled by the persistent side menu's "All
 * Games" link (it stays visible above the fullscreen game host).
 */
export function mountGameHost(app: HTMLElement, themeCss: string, gameCss: string, build: GameBuilder, path = currentPath()): () => void {
    app.innerHTML = "";
    document.body.classList.remove("hub-open");
    document.body.classList.add("game-open");

    const host = document.createElement("div");
    host.className = "game-host";

    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `${themeCss}\n\n${lookCss(path)}\n\n${gameCss}`;
    shadow.appendChild(style);
    a11yForShadow(shadow);

    app.appendChild(host);

    resetTouchedSaves();
    const stopClock = startPlayClock(path);
    let cleanupGame = build(shadow);
    const stopGame = (): void => {
        cleanupGame?.();
        cleanupGame = undefined;
    };
    addProgressReset(shadow, path, stopGame);
    // The "how to play" card, once the game has drawn itself (it reads the game's own instructions).
    const cleanupHowTo = showHowTo(shadow, path, GAMES.find((g) => g.path === path)?.label ?? "");
    const cleanupRelated = showRelated(collectionOf(path) ?? path);
    const cleanupBar = addCollectionBar(shadow, path);
    // Size the play area to the screen (height-fit on wide screens, width-fit on tall ones).
    const cleanupFit = fitGameArea(shadow);

    return () => {
        cleanupHowTo();
        cleanupFit();
        cleanupBar();
        cleanupRelated();
        stopGame();
        stopClock();
        // Leaving for the homepage: an unfinished game starts fresh next time.
        // (A reload never runs this, so saves still survive reloads.)
        discardTouchedSaves();
        document.body.classList.remove("game-open");
    };
}
