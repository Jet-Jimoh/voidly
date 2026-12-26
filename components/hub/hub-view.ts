import { navigate } from "../../src/router";
import { HUB_GAMES } from "../../src/games-list";
import { rankedTileSizes } from "../../shared/game-views";
import { cachedCounts, fetchGlobalCounts } from "../../src/global-views";
import { gameTile } from "../game-tile/game-tile";
import { partnerSection, PARTNER_GAMES_LIVE } from "../../src/partner-games";
import type { GameViewCounts } from "../../model/game-data.model";

// The app-card (home/menu/settings) normally floats fixed over the corner
// (see app-card.css) so it stays reachable while a game is running. On the
// hub specifically, it's moved into the grid as a real 1x1 tile instead —
// the same DOM node (not a clone), so its menu/settings buttons keep
// working unchanged. It has to be moved back out to <body> before the next
// route clears out #app, or it'd be destroyed along with the grid; that's
// what the returned cleanup does.
export function renderHub(app: HTMLElement): () => void {
    document.body.classList.remove("game-open");
    document.body.classList.add("hub-open");
    app.innerHTML = "";

    const shell = document.createElement("div");
    shell.className = "hub-shell";

    const grid = document.createElement("div");
    grid.className = "game-grid";

    const appCard = document.getElementById("appCard");
    if (appCard) {
        appCard.classList.add("in-grid");
        grid.appendChild(appCard);
    }

    // Tile size follows how often each game is played (relative ranking):
    // all-player totals from the server, or this device's own counts when
    // offline. Draw right away from what we have, then refresh sizes once
    // the server answers.
    const tiles = new Map<string, HTMLButtonElement>();
    const applySizes = (counts: GameViewCounts): void => {
        const sizes = rankedTileSizes(HUB_GAMES, counts);
        tiles.forEach((btn, path) => {
            btn.classList.remove("size-lg", "size-md");
            const size = sizes.get(path);
            if (size) btn.classList.add(`size-${size}`);
        });
    };
    HUB_GAMES.forEach((game) => {
        const btn = gameTile(game, navigate);
        tiles.set(game.path, btn);
        grid.appendChild(btn);
    });

    shell.appendChild(grid);
    // Below Voidly's own games: games by other creators, clearly marked.
    if (PARTNER_GAMES_LIVE) shell.appendChild(partnerSection(navigate));
    app.appendChild(shell);

    applySizes(cachedCounts().counts);
    let disposed = false;
    void fetchGlobalCounts().then((counts) => {
        if (!disposed && counts) applySizes(counts);
    });

    return () => {
        disposed = true;
        if (appCard) {
            appCard.classList.remove("in-grid");
            document.body.prepend(appCard);
        }
    };
}
