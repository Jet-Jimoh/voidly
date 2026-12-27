import css from "./level-hub.css?inline";
import { LEVEL_NAME_MAX, LEVEL_NAME_MIN, levelProblem, tidyLevelName, type LevelData, type LevelGame, type SharedLevel } from "../../model/level.model";
import { isSignedIn } from "../../src/auth";
import {
    countPlay, deleteMyLevel, levelLink, likeLevel, MY_LEVELS_MAX, myLevels, myPublicLevels, newKey, publicLevel, publicLevels, publishLevel,
    reportLevel, saveMyLevel, unpublishLevel, type MyLevel,
} from "../../src/levels";

// The level builder's home, shared by every game that has one: your own
// levels (private or public), other players' public ones, and the frame
// around the game's own editor. It covers the game while it's open.

/** What a game provides so its levels can be built and played. */
export interface LevelKit {
    game: LevelGame;
    /** A new level to start from. */
    blank: () => LevelData;
    /** A small picture of a level. */
    thumb: (canvas: HTMLCanvasElement, data: LevelData) => void;
    /** Opens the game's editor in `box`. It changes `data` itself, and calls `changed` after every change. */
    edit: (box: HTMLElement, data: LevelData, changed: () => void) => { destroy: () => void };
    /** Starts playing a player-made level. */
    play: (name: string, data: LevelData, by: string) => void;
    /** Back to the game's own levels. */
    leave: () => void;
}

export interface LevelHub {
    readonly isOpen: boolean;
    /** Opens the hub, or goes back to where a player-made level was started from. */
    open: () => void;
    /** The player-made level being played was beaten, in this many seconds. */
    won: (seconds: number) => void;
    destroy: () => void;
}

/** The public level asked for in the address (?level=…), if any. */
export const linkedLevel = (): string | null => new URLSearchParams(location.search).get("level");

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
}

export function button(text: string, act: () => void, cls = ""): HTMLButtonElement {
    const b = el("button", cls, text);
    b.type = "button";
    b.addEventListener("click", act);
    return b;
}

/** A button that asks "Sure?" and only acts on the second press. */
function sureButton(text: string, act: () => void): HTMLButtonElement {
    let timer = 0;
    const b = button(text, () => {
        clearTimeout(timer);
        if (b.classList.toggle("sure")) {
            b.textContent = "Sure?";
            timer = window.setTimeout(() => { b.classList.remove("sure"); b.textContent = text; }, 4000);
        } else {
            b.textContent = text;
            act();
        }
    }, "lh-quiet");
    return b;
}

const OFFLINE = "Couldn't reach the server. Try again in a moment.";

export function createLevelHub(shadow: ShadowRoot, kit: LevelKit): LevelHub {
    const style = el("style");
    style.textContent = css;
    const root = el("div", "lh");
    root.hidden = true;
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Level builder");
    const top = el("div", "lh-top"), note = el("p", "lh-note"), body = el("div", "lh-body");
    note.setAttribute("aria-live", "polite");
    root.append(top, note, body);
    shadow.append(style, root);

    let tab: "mine" | "public" = "mine";
    let sort: "new" | "top" = "top";
    let editing: { level: MyLevel; stop: () => void } | null = null;
    /** The level being played: your own (which a win proves can be beaten), or someone else's. */
    let playing: { mine: MyLevel | null } | null = null;
    /** Opened from a link; stays at the top of the public list. */
    let linked: SharedLevel | null = null;
    /** Your public levels as the server has them (null until it has answered). */
    let online: Map<string, SharedLevel> | null = null;
    let screen = 0; // goes up with every screen drawn, so late answers know they're too late
    let saveTimer = 0;
    let dead = false;

    /** The site's corner card and game tiles step aside while it's open. */
    function show(on: boolean): void {
        root.hidden = !on;
        document.body.classList.toggle("level-hub-open", on);
    }

    const say = (text: string): void => { note.textContent = text; };

    // --- Saving --------------------------------------------------------------

    function store(level: MyLevel): void {
        if (!saveMyLevel(kit.game, level)) say("Your browser wouldn't save this level: its storage may be full.");
    }

    function flush(): void {
        if (!saveTimer) return;
        clearTimeout(saveTimer);
        saveTimer = 0;
        if (editing) store(editing.level);
    }

    function touched(level: MyLevel): void {
        level.at = Date.now();
        level.dirty = true;
        clearTimeout(saveTimer);
        saveTimer = window.setTimeout(flush, 400);
    }

    // --- Public or private -------------------------------------------------------

    const publicId = (level: MyLevel): string | undefined => (online ? online.get(level.key)?.id : level.publicId);

    /** Works out what's public from the server's own list. */
    async function refreshOnline(): Promise<void> {
        const list = isSignedIn() ? await myPublicLevels(kit.game) : null;
        online = list && new Map(list.map((l) => [l.key, l]));
    }

    /** Why a level can't be made public yet, or null. */
    function notReady(level: MyLevel): string | null {
        if (level.name.length < LEVEL_NAME_MIN) return "Give your level a name first.";
        const problem = levelProblem(kit.game, level.data);
        if (problem) return problem;
        if (!level.data.time) return "Beat your level first (press Play), so everyone knows it can be done.";
        if (!isSignedIn()) return "Sign in to share levels: open the menu and choose Account.";
        return null;
    }

    let busy = false;
    async function makePublic(level: MyLevel, redraw: () => void): Promise<void> {
        const why = notReady(level);
        if (why) return say(why);
        if (busy) return;
        busy = true;
        say("Sharing your level…");
        const sent = JSON.stringify([level.name, level.data]);
        const res = await publishLevel(kit.game, level);
        busy = false;
        if (!res?.success || !res.data) return say(res?.msg || OFFLINE);
        level.publicId = res.data.id;
        if (JSON.stringify([level.name, level.data]) === sent) level.dirty = false; // unless it changed on the way
        store(level);
        await refreshOnline();
        say(`"${level.name}" is public. Anyone can play it now.`);
        redraw();
    }

    async function makePrivate(id: string, level: MyLevel | null, redraw: () => void): Promise<boolean> {
        if (busy) return false;
        busy = true;
        say("Making it private…");
        const res = await unpublishLevel(id);
        busy = false;
        if (!res?.success) {
            say(res?.msg || OFFLINE);
            return false;
        }
        if (level) {
            delete level.publicId;
            store(level);
            online?.delete(level.key);
        } else for (const [key, l] of online ?? []) if (l.id === id) online?.delete(key);
        if (linked?.id === id) linked = null;
        say("It's private now. Only you can see it.");
        redraw();
        return true;
    }

    /** Private | Public, with the current one lit. */
    function visibility(level: MyLevel, redraw: () => void): HTMLElement {
        const id = publicId(level), box = el("div", "lh-switch");
        box.setAttribute("role", "group");
        box.setAttribute("aria-label", "Who can play this level");
        const lock = button("🔒 Private", () => { const now = publicId(level); if (now) void makePrivate(now, level, redraw); });
        const globe = button("🌍 Public", () => { if (!publicId(level)) void makePublic(level, redraw); });
        lock.setAttribute("aria-pressed", String(!id));
        globe.setAttribute("aria-pressed", String(!!id));
        box.append(lock, globe);
        return box;
    }

    async function copyLink(id: string): Promise<void> {
        const link = levelLink(kit.game, id);
        try {
            await navigator.clipboard.writeText(link);
            say("Link copied. Send it to a friend!");
        } catch {
            say(`Here's the link: ${link}`);
        }
    }

    // --- Playing -------------------------------------------------------------------

    function playMine(level: MyLevel): void {
        flush();
        const problem = levelProblem(kit.game, level.data);
        if (problem) return say(problem);
        playing = { mine: level };
        show(false);
        kit.play(level.name, level.data, "you");
    }

    function playShared(l: SharedLevel): void {
        if (!l.mine) countPlay(l.id);
        playing = { mine: null };
        show(false);
        kit.play(l.name, l.data, l.by.name);
    }

    // --- Lists ---------------------------------------------------------------------

    function card(name: string, data: LevelData, info: string): { box: HTMLElement; row: HTMLElement; text: HTMLElement } {
        const box = el("article", "lh-card"), pic = el("canvas"), text = el("div", "lh-info"), row = el("div", "lh-row");
        pic.width = 300;
        pic.height = 120;
        text.append(el("h3", "", name), el("p", "", info));
        box.append(pic, text, row);
        // Drawn a moment later, so a long list still opens at once.
        requestAnimationFrame(() => { if (!dead) kit.thumb(pic, data); });
        return { box, row, text };
    }

    const counts = (l: SharedLevel): string => `▶ ${l.plays} ${l.plays === 1 ? "play" : "plays"} · ❤️ ${l.likes}`;

    function drawTop(): void {
        top.innerHTML = "";
        const tabs = el("div", "lh-tabs");
        for (const [id, label] of [["mine", "My levels"], ["public", "Public levels"]] as const) {
            const b = button(label, () => { tab = id; say(""); draw(); });
            b.setAttribute("aria-pressed", String(tab === id));
            tabs.append(b);
        }
        top.append(el("h2", "", "🛠️ Level builder"), tabs, button("✕ Close", close, "lh-close"));
    }

    function draw(): void {
        screen++;
        root.classList.remove("editing");
        drawTop();
        body.innerHTML = "";
        body.scrollTop = 0;
        if (tab === "mine") drawMine();
        else void drawPublic();
    }

    function drawMine(): void {
        const now = screen, levels = myLevels(kit.game);
        const again = (): void => { if (tab === "mine" && !editing && !root.hidden) draw(); };
        const grid = el("div", "lh-grid");
        const make = button("＋ New level", () => {
            if (levels.length >= MY_LEVELS_MAX) return say(`You can keep ${MY_LEVELS_MAX} levels. Delete one to make room.`);
            openEditor({ key: newKey(), name: `My level ${levels.length + 1}`, data: kit.blank(), at: Date.now() });
        }, "lh-new");
        grid.append(make);
        for (const level of levels) {
            const id = publicId(level), info = [level.data.time ? `✅ Beaten in ${level.data.time.toFixed(1)}s` : "Not beaten yet"];
            const stats = online?.get(level.key);
            if (stats) info.push(counts(stats));
            const { box, row, text } = card(level.name || "No name", level.data, info.join(" · "));
            text.append(visibility(level, again));
            row.append(button("▶ Play", () => playMine(level)), button("✏️ Edit", () => openEditor(level), "btn-secondary"));
            if (id && level.dirty) row.append(button("⬆ Update public copy", () => void makePublic(level, again), "btn-secondary"));
            if (id) row.append(button("🔗 Copy link", () => void copyLink(id), "lh-quiet"));
            row.append(sureButton("Delete", () => void remove(level, again)));
            grid.append(box);
        }
        // Public levels whose own copy isn't on this device any more.
        for (const l of online?.values() ?? []) {
            if (levels.some((m) => m.key === l.key)) continue;
            const { box, row } = card(l.name, l.data, `🌍 Public · ${counts(l)}`);
            row.append(button("▶ Play", () => playShared(l)), button("🔗 Copy link", () => void copyLink(l.id), "lh-quiet"), sureButton("Take down", () => void makePrivate(l.id, null, again)));
            grid.append(box);
        }
        body.append(grid);
        if (!levels.length) body.append(el("p", "lh-empty", "Build your own level, then keep it private or share it with everyone."));
        else if (!isSignedIn()) body.append(el("p", "lh-empty", "These levels are saved on this device. Sign in to keep them with your account and to make them public."));
        if (!online && isSignedIn()) void refreshOnline().then(() => { if (online && now === screen) again(); });
    }

    async function remove(level: MyLevel, redraw: () => void): Promise<void> {
        const id = publicId(level);
        // The public copy goes first: if that fails, nothing is lost and you can try again.
        if (id && !(await makePrivate(id, level, () => {}))) return;
        deleteMyLevel(kit.game, level.key);
        say(`"${level.name}" was deleted.`);
        redraw();
    }

    async function drawPublic(): Promise<void> {
        const now = screen, grid = el("div", "lh-grid"), bar = el("div", "lh-tabs"), status = el("p", "lh-empty", "Getting levels… (the server can take a minute to wake up)");
        for (const [id, label] of [["top", "❤️ Most liked"], ["new", "🆕 Newest"]] as const) {
            const b = button(label, () => { sort = id; draw(); });
            b.setAttribute("aria-pressed", String(sort === id));
            bar.append(b);
        }
        if (linked) grid.append(sharedCard(linked, false));
        body.append(bar, grid, status);
        let page = 0, admin = false;
        const seen = new Set(linked ? [linked.id] : []);
        const more = async (): Promise<void> => {
            const res = await publicLevels(kit.game, sort, page);
            if (now !== screen || dead) return;
            status.textContent = "";
            if (!res) {
                status.append("Couldn't get the public levels right now. ", button("Try again", () => { status.textContent = "Getting levels…"; void more(); }));
                return;
            }
            page++;
            admin = res.admin;
            for (const l of res.levels) if (!seen.has(l.id)) { seen.add(l.id); grid.append(sharedCard(l, admin)); }
            if (res.more) status.append(button("More levels", () => { status.textContent = "Getting levels…"; void more(); }));
            else if (!seen.size) status.textContent = "No public levels yet. Yours could be the first!";
        };
        await more();
    }

    function sharedCard(l: SharedLevel, admin: boolean): HTMLElement {
        const info = (): string => `by ${l.mine ? "you" : l.by.name} · ${counts(l)}`;
        const { box, row, text } = card(l.name, l.data, info());
        const like = button("", () => {
            if (!isSignedIn()) return say("Sign in to like levels: open the menu and choose Account.");
            const on = !l.liked;
            const set = (v: boolean): void => {
                l.liked = v;
                l.likes += v ? 1 : -1;
                showLike();
            };
            set(on);
            void likeLevel(l.id, on).then((res) => { if (!res?.success) { set(!on); say(res?.msg || OFFLINE); } });
        }, "lh-quiet");
        const showLike = (): void => {
            like.textContent = l.liked ? "❤️ Liked" : "🤍 Like";
            like.setAttribute("aria-pressed", String(l.liked));
            text.querySelector("p")!.textContent = info();
        };
        showLike();
        row.append(button("▶ Play", () => playShared(l)), like, button("🔗 Copy link", () => void copyLink(l.id), "lh-quiet"));
        if (admin && !l.mine) row.append(sureButton("Take down", () => void makePrivate(l.id, null, () => { box.remove(); say("That level has been taken down."); })));
        else if (!l.mine) {
            row.append(sureButton("Report", () => {
                if (!isSignedIn()) return say("Sign in to report levels: open the menu and choose Account.");
                void reportLevel(l.id).then((res) => {
                    say(res?.success ? "Thanks for letting us know." : res?.msg || OFFLINE);
                    if (res?.success) box.remove();
                });
            }));
        }
        return box;
    }

    // --- Editing ---------------------------------------------------------------------

    function openEditor(level: MyLevel): void {
        screen++;
        say("");
        root.classList.add("editing");
        body.innerHTML = "";
        const box = el("div", "lh-edit");
        body.append(box);
        const editor = kit.edit(box, level.data, () => touched(level));
        editing = { level, stop: () => editor.destroy() };
        store(level);
        drawEditorTop();
    }

    function drawEditorTop(): void {
        if (!editing) return;
        const { level } = editing;
        top.innerHTML = "";
        const name = el("input", "lh-name");
        name.maxLength = LEVEL_NAME_MAX;
        name.value = level.name;
        name.placeholder = "Level name";
        name.setAttribute("aria-label", "Level name");
        name.addEventListener("input", () => { level.name = tidyLevelName(name.value); touched(level); });
        // Typing isn't a game control (or an editor shortcut).
        for (const t of ["keydown", "keyup", "keypress"]) name.addEventListener(t, (e) => { e.stopPropagation(); if ((e as KeyboardEvent).key === "Enter") name.blur(); });
        const redraw = (): void => { if (editing?.level === level) drawEditorTop(); };
        top.append(button("← My levels", () => { closeEditor(); tab = "mine"; say(""); draw(); }, "lh-quiet"), name, button("▶ Play", () => playMine(level), "btn-danger"), visibility(level, redraw));
        if (publicId(level)) top.append(button("⬆ Update public copy", () => { flush(); void makePublic(level, redraw); }, "btn-secondary"));
    }

    function closeEditor(): void {
        if (!editing) return;
        flush();
        editing.stop();
        editing = null;
    }

    // --- Opening and closing ------------------------------------------------------------

    /** The address goes back to plain "/rough-ride" once you leave the linked level. */
    function dropLink(): void {
        if (linkedLevel()) history.replaceState(history.state, "", location.pathname);
    }

    function open(): void {
        const from = playing;
        playing = null;
        show(true);
        if (editing) return drawEditorTop(); // back from a test drive, just as you left it
        if (from) tab = from.mine ? "mine" : "public";
        say("");
        draw();
        top.querySelector<HTMLButtonElement>(".lh-close")?.focus({ preventScroll: true });
    }

    function close(): void {
        closeEditor();
        screen++;
        show(false);
        body.innerHTML = "";
        playing = null;
        dropLink();
        kit.leave();
    }

    const id = linkedLevel();
    if (id) {
        tab = "public";
        show(true);
        drawTop();
        say("Getting the level you were sent… (the server can take a minute to wake up)");
        const now = screen;
        void publicLevel(id).then(({ level, msg }) => {
            if (dead || now !== screen) return;
            say("");
            if (level && level.game === kit.game) {
                linked = level;
                playShared(level);
                return;
            }
            draw();
            say(msg || "That level is for another game.");
        });
    }

    window.addEventListener("pagehide", flush);

    return {
        get isOpen() { return !root.hidden; },
        open,
        won: (seconds) => {
            const level = playing?.mine;
            if (!level) return;
            const best = Math.max(0.01, Math.round(seconds * 100) / 100);
            if (level.data.time && level.data.time <= best) return;
            level.data.time = best;
            store(level);
        },
        destroy: () => {
            closeEditor();
            dead = true;
            show(false);
            window.removeEventListener("pagehide", flush);
            root.remove();
            style.remove();
        },
    };
}
