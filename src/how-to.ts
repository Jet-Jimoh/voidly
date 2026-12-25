// "How to play" pop-up shown when a game opens. Most players skip the small
// instruction line under a game's title, so it is repeated here in a card
// they have to dismiss. A checkbox hides it for that game for good.
//
// The text normally comes from the game itself (the first plain paragraph
// after its <h1>, read once the game has mounted, so values filled in at
// runtime are right). Games without such a line get one from HOW_TO below.

const HIDDEN_KEY = "ai-games:howto-hidden"; // a JSON list of game paths; syncs with the account like other progress

/** Explanations for games that don't have an instruction line of their own. */
const HOW_TO: Record<string, string> = {
    "/matching": "Flip two cards at a time · find every matching pair · fewer moves is better",
    "/chess": "Click a piece, then click where it should go · checkmate the other king to win",
    "/airline-captain": "Fly passengers between airports and get paid · keep the cabin happy · spend your earnings on better planes and new routes",
    "/iron-rails": "Tap a city, then another, to lay track between them · trains run on their own and earn money · reach the goals to unlock more of the world",
    "/uno": "Match the top card by colour or number · action cards skip, reverse and make others draw · first to play all their cards wins",
    "/blackjack": "Get closer to 21 than the dealer without going over · Hit for another card, Stand to stop",
    "/star-clicker": "Tap the star to earn stardust · buy upgrades that earn it for you · keep growing, even while you're away",
    "/zoo-keeper": "Build enclosures and buy animals · keep them fed and happy · visitors pay to come in, so grow your zoo",
    "/traffic-jam": "Slide the cars along their lanes · clear a path so the red car can drive out the exit",
    "/word-search": "Find every hidden word in the grid · drag across the letters to mark a word · words can run in any direction",
    "/color-sort": "Tap a tube, then another, to pour the top colour across · you can only pour onto the same colour or into an empty tube · finish with one colour per tube",
    // These games replace their line with whose turn it is, so explain them here.
    "/connect-four": "Click a column to drop your disc · get four in a row (across, down or diagonal) before your opponent",
    "/reversi": "Place a disc so it traps a line of the other colour between two of yours · those discs flip to your colour · most discs at the end wins",
};

function hiddenSet(): Set<string> {
    try {
        const raw = localStorage.getItem(HIDDEN_KEY);
        const list: unknown = raw ? JSON.parse(raw) : [];
        return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : []);
    } catch {
        return new Set();
    }
}

function hide(path: string): void {
    const set = hiddenSet();
    set.add(path);
    try {
        localStorage.setItem(HIDDEN_KEY, JSON.stringify([...set]));
    } catch {
        // storage unavailable: it will just show again next time
    }
}

/** The game's own instruction line, if it has one. */
function gameInstructions(shadow: ShadowRoot): { title: string; text: string } {
    const h1 = shadow.querySelector("h1");
    const title = h1?.textContent?.trim() ?? "";
    // Most games mark it as #hint / #modeHint; older ones put a plain <p> right after the title.
    let text = shadow.querySelector("#hint, #modeHint, p.hint")?.textContent?.trim() ?? "";
    for (let el = h1?.nextElementSibling ?? null; el && !text; el = el.nextElementSibling) {
        if (el.tagName !== "P") continue;
        if (el.id || el.classList.contains("high-score")) break;
        text = el.textContent?.trim() ?? "";
    }
    return { title, text };
}

const CSS = `
.howto-back { position: fixed; inset: 0; z-index: 50; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(6, 4, 16, 0.62); }
.howto-card { width: min(440px, 100%); max-height: 90vh; overflow-y: auto; padding: 22px 22px 18px; border-radius: var(--radius, 16px); background: var(--bg-panel, #1a1633); color: var(--text-primary, #fff); border: 2px solid rgba(255, 255, 255, 0.14); box-shadow: 0 18px 50px rgba(0, 0, 0, 0.5); text-align: left; font-family: inherit; }
.howto-card h2 { margin: 0 0 4px; font-size: 1.35rem; }
.howto-card .howto-kicker { margin: 0 0 12px; font-size: 0.78rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--accent-cyan, #22d3ee); }
.howto-card ul { margin: 0 0 16px; padding-left: 20px; }
.howto-card li { margin: 0 0 6px; line-height: 1.4; font-size: 0.95rem; }
.howto-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.howto-card label { display: flex; align-items: center; gap: 8px; font-size: 0.85rem; color: var(--text-secondary, #b8b3d6); cursor: pointer; }
.howto-card input { width: 18px; height: 18px; margin: 0; accent-color: var(--accent-purple-light, #a78bfa); }
.howto-card button { margin: 0; }
`;

/** Shows the pop-up for `path` unless it was hidden for good. Returns a cleanup. */
export function showHowTo(shadow: ShadowRoot, path: string, fallbackTitle: string): () => void {
    if (hiddenSet().has(path)) return () => {};
    const own = gameInstructions(shadow);
    const text = HOW_TO[path] || own.text;
    if (!text) return () => {};
    const title = own.title || fallbackTitle;

    const style = document.createElement("style");
    style.textContent = CSS;
    const back = document.createElement("div");
    back.className = "howto-back";
    back.setAttribute("role", "dialog");
    back.setAttribute("aria-modal", "true");
    back.setAttribute("aria-label", `How to play ${title}`);
    const card = document.createElement("div");
    card.className = "howto-card";
    const kicker = document.createElement("p");
    kicker.className = "howto-kicker";
    kicker.textContent = "How to play";
    const h2 = document.createElement("h2");
    h2.textContent = title;
    const list = document.createElement("ul");
    for (const part of text.split(/\s+[·•]\s+/)) {
        const li = document.createElement("li");
        li.textContent = part.trim();
        if (li.textContent) list.appendChild(li);
    }
    const row = document.createElement("div");
    row.className = "howto-row";
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    label.append(box, "Don't show this again for this game");
    const ok = document.createElement("button");
    ok.type = "button";
    ok.className = "btn-danger";
    ok.textContent = "Got it";
    row.append(label, ok);
    card.append(kicker, h2, list, row);
    back.appendChild(card);
    shadow.append(style, back);

    // While it's open, keys belong to the pop-up, not the game behind it.
    const onKey = (e: KeyboardEvent): void => {
        if (e.target === box && e.key === " ") return;
        // Typing in a text box elsewhere (the chat panel) isn't for this pop-up.
        const typingIn = e.composedPath()[0];
        if (typingIn instanceof HTMLElement && (typingIn.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(typingIn.tagName))) return;
        e.stopImmediatePropagation();
        if (e.key === "Enter" || e.key === "Escape" || (e.key === " " && e.target !== ok)) {
            e.preventDefault();
            close();
        }
    };
    function close(): void {
        if (box.checked) hide(path);
        cleanup();
    }
    function cleanup(): void {
        document.removeEventListener("keydown", onKey, true);
        back.remove();
        style.remove();
    }
    document.addEventListener("keydown", onKey, true);
    ok.addEventListener("click", close);
    back.addEventListener("pointerdown", (e) => e.stopPropagation());
    back.addEventListener("click", (e) => { if (e.target === back) close(); });
    requestAnimationFrame(() => ok.focus({ preventScroll: true }));
    return cleanup;
}
