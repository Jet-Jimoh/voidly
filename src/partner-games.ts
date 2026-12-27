// Games made by other developers, shown through the embed codes their sites
// (idev.games, Playgama) give out for other sites to use. They're listed in their own section below Voidly's
// games, clearly marked as not made here, and each opens in a frame on its own
// page. They need an internet connection and don't use Voidly's saves,
// leaderboards or accounts.

/** Event that opens the feedback panel (see components/feedback/feedback.ts). */
export const OPEN_FEEDBACK = "voidly-open-feedback";

export interface PartnerGame {
    slug: string;
    name: string;
    /** The embed link the site gave out. */
    src: string;
    /** The game's picture on that site. */
    thumb: string;
    /** The site it comes from. */
    site: string;
    /** Who made it, when the site says. */
    by?: string;
    /** Made for tall screens (otherwise wide). */
    portrait: boolean;
}

export const PARTNER_GAMES_LIVE = true;

const IDEV = "idev.games";
const PLAYGAMA = "Playgama";
/** Voidly's Playgama partner id, part of every Playgama embed link. */
const PG_ID = "?clid=p_cbe523b0-ffd4-4764-9c5d-28ab12cb3a19";
const pg = (slug: string): string => `https://playgama.com/export/game/${slug}${PG_ID}`;

export const PARTNER_GAMES: PartnerGame[] = [
    { slug: "reaction", name: "Reaction", src: "https://idev.games/embed/reaction", thumb: "https://idev.games/cachedImages/20/5XMIuL.jpg", site: IDEV, by: "tristangre97", portrait: false },
    { slug: "sillysnake", name: "SillySnake", src: "https://idev.games/embed/sillysnake", thumb: "https://idev.games/cachedImages/55/29691.jpg", site: IDEV, by: "faunaface", portrait: false },
    { slug: "super-bounce-ball-maze", name: "Super Bounce Ball Maze", src: "https://idev.games/embed/super-bounce-ball-maze", thumb: "https://idev.games/cachedImages/14/40812.jpg", site: IDEV, by: "PrettyFlyGames", portrait: false },
    { slug: "sky-jumper", name: "Sky Jumper", src: "https://idev.games/embed/sky-jumper", thumb: "https://idev.games/cachedImages/2221/rss36r.jpg", site: IDEV, by: "Game Rocker", portrait: false },
    { slug: "happy-glass", name: "Happy Glass", src: pg("happy-glass--draw-to-fill"), thumb: "https://static.playgama.com/p-img/pg/happy-glass--draw-to-fill/big-preview/35878d2afc07449592742bf11dff96e1_og.jpg", site: PLAYGAMA, portrait: false },
    { slug: "obby-skateboard-race", name: "Obby: Skateboard Race", src: pg("obby-skateboard-race"), thumb: "https://static.playgama.com/p-img/pg/preview/f35ee25271fc48159d28b12840ab6ccf_og.jpg", site: PLAYGAMA, portrait: false },
    { slug: "dummy-archers", name: "Dummy Archers", src: pg("dummy-archers"), thumb: "https://static.playgama.com/p-img/pg/dummy-archers/big_preview/544748d4e1ad4a0fae650cdd1ec28ea6_og.jpg", site: PLAYGAMA, portrait: false },
    { slug: "chess-online", name: "Chess Online", src: pg("chess-online-multiplayer"), thumb: "https://static.playgama.com/p-img/pg/preview/dd9781afd09a46418fea5d992bb7edfa_og.jpg", site: PLAYGAMA, portrait: false },
    { slug: "super-realistic-ragdoll", name: "Super Realistic Ragdoll", src: pg("super-realistic-ragdoll"), thumb: "https://static.playgama.com/p-img/pg/preview/2f7bf900d6b6402bbeead17f50ede1bf_og.jpg", site: PLAYGAMA, portrait: false },
    { slug: "snake-2048", name: "Snake 2048", src: `https://snake-2048.com/export${PG_ID}`, thumb: "https://snake-2048.com/og-image.png", site: PLAYGAMA, portrait: false },
    { slug: "obby-draw-and-jump", name: "Obby: Draw and Jump", src: pg("obby-online-with-friends-draw-and-jump"), thumb: "https://static.playgama.com/p-img/pg/obby-online-with-friends-draw-and-jump/big-preview/3c06bf3c9b5b423eb49942e2266884bc_og.jpg", site: PLAYGAMA, portrait: false },
    { slug: "obby-parkour-ragdoll", name: "Obby: Parkour with Ragdoll", src: pg("obby-parkour-with-ragdoll"), thumb: "https://static.playgama.com/p-img/pg/preview/5f8e668f4ba6413c87b486c7804c86f0_og.jpg", site: PLAYGAMA, portrait: false },
    { slug: "escape-chase", name: "Escape Chase", src: pg("escape-chase"), thumb: "https://static.playgama.com/p-img/pg/escape-chase/big_preview/a8963590b47b4fb3a9671772d16dfa76_og.jpg", site: PLAYGAMA, portrait: false },
    { slug: "skyblock-3d-survival", name: "Skyblock 3D: Survival", src: pg("skyblock-3d-survival"), thumb: "https://static.playgama.com/p-img/pg/skyblock-3d-survival/big-preview/72e42708a4ac4232b2a94960817f73d4?width=448", site: PLAYGAMA, portrait: false },
    { slug: "brawl-online", name: "Brawl Online", src: pg("brawl-simulator-3d"), thumb: "https://static.playgama.com/p-img/pg/preview/768df1ac6122475cb2b290982b3b4d60_og.jpg", site: PLAYGAMA, portrait: false },
    { slug: "moto-x3m", name: "Moto X3M", src: pg("moto-x3m"), thumb: "https://static.playgama.com/p-img/pg/moto-x3m/big_preview/6863e1c77f624087bae1d217cdf4c240?width=448", site: PLAYGAMA, portrait: false },
    { slug: "qb-legend", name: "2 Minute Football QB Legend", src: pg("2-minute-football-qb-legend"), thumb: "https://static.playgama.com/p-img/pg/preview/c636ca027221477282964a767b7c2764?width=448", site: PLAYGAMA, portrait: false },
    { slug: "rivals-fps", name: "Rivals FPS", src: pg("rivals-fps-online-shooter"), thumb: "https://static.playgama.com/p-img/pg/rivals-fps-online-shooter/big_preview/f09adf25db724a509d28d6427dfd4d7c?width=448", site: PLAYGAMA, portrait: false },
    { slug: "eat-blobs-simulator", name: "Eat Blobs Simulator", src: pg("eat-blobs-simulator"), thumb: "https://static.playgama.com/p-img/pg/preview/28cc9d6a2b0a4937946f760ba68fc864?width=448", site: PLAYGAMA, portrait: false },
    { slug: "bridge-builder", name: "Bridge Builder", src: pg("bridge-builder"), thumb: "https://static.playgama.com/p-img/pg/bridge-builder/big_preview/f06368cc8ef74b2bbc0ad820a3e48b75?width=448", site: PLAYGAMA, portrait: false },
    { slug: "geometry-vibes-3d", name: "Geometry Vibes 3D", src: pg("geometry-vibes-3d"), thumb: "https://static.playgama.com/p-img/pg/geometry-vibes-3d/big-preview/e7be47ba3f314b8e8222b723a2cb5a90?width=448", site: PLAYGAMA, portrait: false },
    { slug: "basket-random", name: "Basket Random", src: pg("basket-random"), thumb: "https://static.playgama.com/p-img/pg/basket-random/big_preview/796d7aa5c7c84741ae37cd1ae3da9c77?width=448", site: PLAYGAMA, portrait: false },
    { slug: "doodles-alive", name: "Doodles Alive!", src: pg("doodles-alive"), thumb: "https://static.playgama.com/p-img/pg/preview/64ff7fdd1bac46dc96ae5b5714ddb430?width=448", site: PLAYGAMA, portrait: false },
    { slug: "ants-color-puzzle", name: "Ants: Color Puzzle", src: pg("ants-color-puzzle"), thumb: "https://static.playgama.com/p-img/pg/ants-color-puzzle/big_preview/8ae67da9b983496b9c2a744e4b3775cc?width=448", site: PLAYGAMA, portrait: false },
    { slug: "the-machinegg", name: "The MachinEGG", src: pg("the-machinegg"), thumb: "https://static.playgama.com/p-img/pg/preview/dbb4502a6808438f91981df948d73467?width=448", site: PLAYGAMA, portrait: false },
    { slug: "car-destruction-king", name: "Car Destruction King", src: pg("car-destruction-king"), thumb: "https://static.playgama.com/p-img/pg/car-destruction-king/big_preview/0ca8f4094cfd4826b9888ea1d094bdd7?width=448", site: PLAYGAMA, portrait: false },
    { slug: "voxplode", name: "Voxplode", src: pg("voxplode-destruction-sim"), thumb: "https://static.playgama.com/p-img/pg/preview/9c0f18452bf741a38ef156ef78c32c48?width=448", site: PLAYGAMA, portrait: false },
    { slug: "deepmine", name: "DeepMine", src: pg("deepmine"), thumb: "https://static.playgama.com/p-img/pg/preview/c4069f773eeb4ea5a6466002e3df360e?width=448", site: PLAYGAMA, portrait: false },
    { slug: "trench-tycoon", name: "Trench Tycoon", src: pg("trench-tycoon-toy-army-defense"), thumb: "https://static.playgama.com/p-img/pg/trench-tycoon-toy-army-defense/big_preview/10b62995aabb470294005875dfabd5ee?width=448", site: PLAYGAMA, portrait: false },
    { slug: "click-click-clicker", name: "Click Click Clicker", src: pg("click-click-clicker-playgama"), thumb: "https://static.playgama.com/p-img/pg/preview/4083c58da2634ef3b3527985a4f29c82?width=448", site: PLAYGAMA, portrait: false },
    { slug: "ragdoll-soccer", name: "Ragdoll Soccer", src: pg("ragdoll-soccer"), thumb: "https://static.playgama.com/p-img/pg/preview/2dd0a34fe0324e53b5448ad109d38e5b?width=448", site: PLAYGAMA, portrait: false },
    { slug: "robby-escape-the-rooms", name: "Robby: Escape The Rooms", src: pg("robby-escape-the-rooms"), thumb: "https://static.playgama.com/p-img/pg/robby-escape-the-rooms/big-preview/72b8ee8a068b4ffbbc9311d12beaa239_og.jpg", site: PLAYGAMA, portrait: false },
];

export const partnerPath = (g: PartnerGame): string => `/more/${g.slug}`;

/** The section under the main games on the homepage. */
export function partnerSection(onPick: (path: string) => void): HTMLElement {
    const section = document.createElement("section");
    section.className = "partner-section";
    const h = document.createElement("h2");
    h.textContent = "More games from other creators";
    const note = document.createElement("p");
    note.className = "partner-note";
    note.textContent = "These games were not made by Voidly. They belong to their own developers and are shared through game sites (idev.games and Playgama) that allow them to be embedded here. They need an internet connection, and don't use your Voidly saves or leaderboards.";
    const grid = document.createElement("div");
    grid.className = "game-grid partner-grid";
    for (const g of PARTNER_GAMES) {
        const btn = document.createElement("button");
        btn.className = "game-btn partner-tile";
        const art = document.createElement("img");
        art.className = "game-thumb";
        art.src = g.thumb;
        art.alt = "";
        art.loading = "lazy";
        art.draggable = false;
        const name = document.createElement("span");
        name.className = "game-name";
        name.textContent = g.name;
        const tag = document.createElement("span");
        tag.className = "partner-badge";
        tag.textContent = g.site;
        btn.append(art, tag, name);
        btn.addEventListener("click", () => onPick(partnerPath(g)));
        grid.append(btn);
    }
    // How to ask for more: the two catalogues, and a link that opens Feedback.
    const ask = document.createElement("p");
    ask.className = "partner-ask";
    const link = (href: string, text: string): HTMLAnchorElement => {
        const a = document.createElement("a");
        a.href = href;
        a.textContent = text;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        return a;
    };
    const feedback = document.createElement("a");
    feedback.href = "#";
    feedback.textContent = "Feedback";
    feedback.addEventListener("click", (e) => {
        e.preventDefault();
        document.dispatchEvent(new Event(OPEN_FEEDBACK));
    });
    ask.append("Want a game? Go to ", link("https://widgets.playgama.com", "widgets.playgama.com"), " or ", link("https://idev.games/games", "idev.games/games"), " and send the name in ", feedback);
    section.append(h, note, grid, ask);
    return section;
}

/** A partner game's page: the game in a frame, sized to the screen, with credit. */
export function mountPartnerGame(app: HTMLElement, g: PartnerGame): () => void {
    app.innerHTML = "";
    document.body.classList.remove("hub-open");
    document.body.classList.add("game-open");
    const page = document.createElement("div");
    page.className = `partner-page ${g.portrait ? "tall" : "wide"}`;
    const head = document.createElement("div");
    head.className = "partner-head";
    const title = document.createElement("h1");
    title.textContent = g.name;
    const credit = document.createElement("p");
    credit.className = "partner-credit";
    credit.textContent = g.by ? `Not made by Voidly · by ${g.by} on ${g.site}` : `Not made by Voidly · from ${g.site}`;
    const full = document.createElement("button");
    full.type = "button";
    full.className = "partner-full";
    full.textContent = "⛶ Full screen";
    head.append(title, credit, full);
    const box = document.createElement("div");
    box.className = "partner-frame";
    page.append(head, box);
    app.append(page);

    const show = (): void => {
        if (!navigator.onLine) {
            box.innerHTML = "";
            const p = document.createElement("p");
            p.className = "partner-offline";
            p.textContent = "This game needs an internet connection. Voidly's own games still work offline.";
            box.append(p);
            return;
        }
        if (box.querySelector("iframe")) return;
        box.innerHTML = "";
        const frame = document.createElement("iframe");
        frame.src = g.src;
        frame.title = g.name;
        // Only what games need: no camera, microphone, location or payments.
        frame.allow = "fullscreen; autoplay; gamepad; accelerometer; gyroscope; clipboard-write; screen-wake-lock";
        frame.allowFullscreen = true;
        frame.setAttribute("allowtransparency", "true");
        box.append(frame);
    };
    show();
    window.addEventListener("online", show);
    full.addEventListener("click", () => void box.requestFullscreen?.().catch(() => undefined));
    return () => {
        window.removeEventListener("online", show);
        document.body.classList.remove("game-open");
    };
}
