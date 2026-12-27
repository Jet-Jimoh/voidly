import { $ } from "../../src/dom";
import { playFail, playPop, playSuccess, playThud } from "../../shared/sound";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { takeOnlineRoom } from "../../shared/online";
import { OnlineMatch } from "../../shared/online-match";
import { botAt, botRating, wireBotPicker, type Bot } from "../../shared/bots";
import { getRecord, reportMatch } from "../../shared/ranks";
import * as U from "./engine";
import { COLORS, COLOR_NAME, SKILL, type Card, type Color, type Game } from "./engine";

const SAVE_ID = "uno";
const BOT_MS = 950;

/** An online game as sent: cards by number, seats in the order the players joined, and what just happened. */
interface OnlineTable { h: number[][]; d: number[]; p: number[]; c: Color; t: number; o: number; w: number | null; dr: number | null; si: number | null; say: string }
const CARDS = U.deck();
const cardsOf = (ids: number[]): Card[] => ids.map((id) => CARDS[id]);
const idsOf = (cards: Card[]): number[] => cards.map((c) => c.id);
const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

interface Saved { g: Game; level: number; log: string }

const TEMPLATE = `
<div class="page-shell" data-no-fit>
    <h1>Uno</h1>
    <div class="uno-table" id="table">
        <div class="uno-foes" id="foes"></div>
        <div class="uno-mid">
            <button type="button" class="uno-card back" id="drawPile" aria-label="Draw a card"><span>DRAW</span></button>
            <div id="pile"></div>
            <div class="uno-now"><i id="dir"></i><b id="colorName"></b></div>
        </div>
        <p id="message" role="status"></p>
        <div class="uno-hand" id="hand"></div>
        <div class="uno-actions">
            <button type="button" id="unoBtn">UNO!</button>
            <button type="button" id="keepBtn" class="btn-secondary">Keep it</button>
            <button type="button" id="catchBtn" class="btn-danger">Caught you!</button>
        </div>
        <div class="uno-pick hidden" id="pick"><div><p>Pick a colour</p><div class="uno-pick-row" id="pickRow"></div></div></div>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage"></p>
                <p id="record" class="high-score"></p>
                <div class="controls-row" id="difficultyRow"></div>
                <div class="controls-row" id="seats">
                    <button type="button" class="mode-btn" data-n="2">1 rival</button>
                    <button type="button" class="mode-btn" data-n="3">2 rivals</button>
                    <button type="button" class="mode-btn" data-n="4">3 rivals</button>
                    <button type="button" class="mode-btn" id="stackBtn"></button>
                </div>
                <button type="button" id="startBtn" class="btn-danger">Deal</button>
            </div>
        </div>
    </div>
    <div class="controls-row"><button type="button" id="quitBtn" class="btn-danger">New Game</button></div>
</div>`;

const FACE: Record<string, string> = { skip: "⊘", rev: "⇄", wild: "★" };
const said = (c: Card): string => `${c.c ? COLOR_NAME[c.c] + " " : ""}${{ skip: "skip", rev: "reverse", wild: "wild", "+4": "wild +4" }[c.f as string] ?? c.f}`;

function cardHtml(c: Card): string {
    const face = FACE[c.f] ?? c.f;
    return `<span class="corner">${face}</span><span class="face">${face}</span><span class="corner end">${face}</span>`;
}

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const el = (id: string): HTMLElement => $<HTMLElement>(shadow, `#${id}`);
    const btn = (id: string): HTMLButtonElement => $<HTMLButtonElement>(shadow, `#${id}`);
    const foesEl = el("foes"), handEl = el("hand"), pileEl = el("pile"), messageEl = el("message"), popup = el("popup"), pickEl = el("pick");
    const drawBtn = btn("drawPile"), unoBtn = btn("unoBtn"), keepBtn = btn("keepBtn"), catchBtn = btn("catchBtn"), stackBtn = btn("stackBtn");

    let g: Game | null = null;
    let players = 2, stacking = false;
    /** You've pressed UNO! ahead of playing your second-to-last card. */
    let armed = false;
    let timer = 0;
    let pending: number | null = null;
    let match: OnlineMatch<never, OnlineTable> | null = null;
    let told = ""; // what your friend is told about your turn ("played red 5.")
    const picker = wireBotPicker(el("difficultyRow"), "uno", () => renderMenu());

    /** With more than one rival, the ones either side of your pick on the ladder join in. */
    function rivals(n: number): Bot[] {
        const L = picker.level;
        return [L, L > 1 ? L - 1 : 3, L === 1 ? 2 : L < 10 ? L + 1 : 8].slice(0, n - 1).map(botAt);
    }
    let foes = rivals(players);
    const nameOf = (i: number): string => (i === 0 ? "You" : foes[i - 1].name);
    const say = (text: string): void => { messageEl.textContent = text; };

    function renderMenu(note?: string): void {
        if (note) el("popupMessage").innerHTML = note;
        shadow.querySelectorAll<HTMLElement>("#seats [data-n]").forEach((b) => b.classList.toggle("active", Number(b.dataset.n) === players));
        stackBtn.textContent = `Stack +2/+4: ${stacking ? "On" : "Off"}`;
        stackBtn.classList.toggle("active", stacking);
        const r = getRecord("game-night", "uno");
        el("record").textContent = r.n ? `Won ${r.w} of ${r.n}` : "First to empty their hand wins";
    }

    /** It's your turn (and, online, your friend is there to play). */
    const myTurn = (): boolean => !!g && g.turn === 0 && (!match || match.yours(match.you));

    function render(): void {
        if (!g) return;
        const mine = myTurn() && g.winner === null, can = new Set(mine ? U.playable(g).map((c) => c.id) : []);
        foesEl.innerHTML = foes.map((b, k) => {
            const i = k + 1, n = g!.hands[i].length;
            return `<div class="uno-foe${g!.turn === i ? " on" : ""}"><span class="who"><i>${b.icon}</i>${esc(b.name)}</span>
                <span class="fan" style="--n:${Math.min(n, 12)}">${"<i></i>".repeat(Math.min(n, 12))}</span><b>${n === 1 ? "1 card!" : `${n} cards`}</b></div>`;
        }).join("");
        const top = U.top(g);
        if (pileEl.dataset.id !== `${top.id}${g.color}`) pileEl.innerHTML = `<div class="uno-card c-${top.c ?? "w"}" style="--now:var(--uno-${g.color})">${cardHtml(top)}</div>`;
        pileEl.dataset.id = `${top.id}${g.color}`;
        el("table").dataset.color = g.color;
        el("colorName").textContent = COLOR_NAME[g.color];
        el("dir").textContent = foes.length > 1 ? (g.dir === 1 ? "↻" : "↺") : "";
        const order = (c: Card): number => (c.c ? COLORS.indexOf(c.c) : 9) * 100 + ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "skip", "rev", "+2", "wild", "+4"].indexOf(c.f);
        const hand = [...g.hands[0]].sort((a, b) => order(a) - order(b));
        handEl.style.setProperty("--count", String(hand.length));
        handEl.innerHTML = "";
        for (const c of hand) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = `uno-card c-${c.c ?? "w"}${can.has(c.id) ? " can" : ""}`;
            b.innerHTML = cardHtml(c);
            b.setAttribute("aria-label", said(c));
            b.disabled = !can.has(c.id);
            b.addEventListener("click", () => choose(c));
            handEl.appendChild(b);
        }
        drawBtn.disabled = !mine || g.drew !== null;
        drawBtn.classList.toggle("urge", mine && !can.size);
        drawBtn.firstElementChild!.textContent = g.owed ? `DRAW ${g.owed}` : "DRAW";
        keepBtn.classList.toggle("hidden", !mine || g.drew === null);
        // (Online it has to be called before you play: afterwards it's already your friend's turn.)
        const late = g.silent === 0 && !match;
        unoBtn.classList.toggle("hidden", !(late || (mine && g.hands[0].length === 2 && can.size > 0)));
        unoBtn.classList.toggle("armed", armed);
        catchBtn.classList.toggle("hidden", !g.silent || (!!match && !mine));
    }

    function persist(): void {
        if (match) {
            send();
            return;
        }
        if (g && g.winner === null) saveGame<Saved>(SAVE_ID, { g, level: picker.level, log: messageEl.textContent ?? "" });
        else clearGame(SAVE_ID);
    }

    function prompt(): string {
        if (!g || g.turn !== 0) return "";
        if (g.owed) return U.playable(g).length ? ` Stack on it, or draw ${g.owed}.` : ` You draw ${g.owed}.`;
        return U.playable(g).length ? " Your turn." : " Nothing fits: draw a card.";
    }

    /** Called once a turn has been taken by anyone. */
    function next(text: string): void {
        if (!g) return;
        if (g.winner !== null) return finish();
        say(text + (match && g.turn !== 0 ? ` ${match.other}'s turn.` : prompt()));
        render();
        persist();
        window.clearTimeout(timer);
        if (g.turn !== 0 && !match) timer = window.setTimeout(botTurn, BOT_MS);
    }

    function afterPlay(who: number, card: Card, called: boolean): void {
        playPop();
        const left = g!.hands[who].length;
        g!.silent = left === 1 && !called ? who : null;
        const you = who === 0;
        told = `played ${said(card)}${card.c ? "" : `, now ${COLOR_NAME[g!.color]}`}.${left === 1 && called ? " “Uno!”" : ""}`;
        next(`${nameOf(who)} played ${said(card)}${card.c ? "" : `, now ${COLOR_NAME[g!.color]}`}.${left === 1 && called ? ` ${you ? "You call" : `${nameOf(who)} calls`} “Uno!”` : ""}`);
    }

    function choose(c: Card): void {
        if (!g || !myTurn() || !U.canPlay(g, c)) return;
        if (!c.c && g.hands[0].length > 1) {
            pending = c.id;
            pickEl.classList.remove("hidden");
            return;
        }
        commit(c.id, "r");
    }
    function commit(id: number, color: Color): void {
        const card = U.play(g!, id, color), called = armed;
        armed = false;
        afterPlay(0, card, called);
    }

    function botTurn(): void {
        if (!g || g.winner !== null || g.turn === 0) return;
        const who = g.turn, level = foes[who - 1].level;
        if (g.silent !== null && g.silent !== who) {
            const slow = g.silent;
            g.silent = null;
            if (Math.random() < SKILL[level - 1].spot) {
                U.give(g, slow, 2);
                playThud();
                say(`${nameOf(who)} caught ${slow === 0 ? "you" : nameOf(slow)} not calling Uno: 2 more cards!`);
                render();
                persist();
                timer = window.setTimeout(botTurn, BOT_MS * 1.3);
                return;
            }
        }
        const c = U.botChoice(g, level);
        if (c.card) {
            const card = U.play(g, c.card.id, c.color);
            afterPlay(who, card, Math.random() >= SKILL[level - 1].forget);
        } else if (g.drew !== null) {
            U.pass(g);
            next(`${nameOf(who)} kept the card.`);
        } else {
            const n = U.drawTurn(g).length;
            next(`${nameOf(who)} drew ${n === 1 ? "a card" : `${n} cards`}.`);
        }
    }

    // --- Online with a friend ---

    /** Your own seat is always 0 here; as sent, 0 is whoever went first. */
    const seat = (i: number | null): number | null => (i === null || match!.you === 0 ? i : 1 - i);
    const inOrder = <T>(two: T[]): T[] => (match!.you === 0 ? two : [two[1], two[0]]);

    function send(over = false): void {
        if (!g) return;
        const table: OnlineTable = { h: inOrder(g.hands).map(idsOf), d: idsOf(g.draw), p: idsOf(g.pile), c: g.color, t: seat(g.turn)!, o: g.owed, w: seat(g.winner), dr: g.drew, si: seat(g.silent), say: told };
        match!.settled(table, table.t, over);
        render();
    }

    function onlineEnd(): void {
        const won = g!.winner === 0;
        if (won) playSuccess(); else playFail();
        say("");
        render();
        el("popupMessage").textContent = won ? "🎉 You're out of cards. You win!" : `${match!.other} went out first. You had ${g!.hands[0].length} left.`;
        timer = window.setTimeout(() => popup.classList.remove("hidden"), 700);
    }

    function startOnline(id: string): void {
        btn("startBtn").textContent = "Rematch";
        match = new OnlineMatch<never, OnlineTable>(shadow, id, "uno", {
            start: (rand) => {
                window.clearTimeout(timer);
                foes = [{ ...botAt(1), icon: "🙂", name: match!.other }];
                g = U.deal(2, false, 0, rand);
                if (match!.you === 1) { g.hands.reverse(); g.turn = 1; }
                armed = false;
                pending = null;
                popup.classList.add("hidden");
                pickEl.classList.add("hidden");
                say(g.turn === 0 ? "You go first. Match the colour or the number." : `${match!.other} goes first.`);
                render();
            },
            state: (t, over) => {
                const base = g ?? U.deal(2, false, 0);
                g = { ...base, hands: inOrder(t.h).map(cardsOf), draw: cardsOf(t.d), pile: cardsOf(t.p), color: t.c, turn: seat(t.t)!, dir: 1, owed: t.o, winner: seat(t.w), drew: t.dr, silent: seat(t.si) };
                armed = false;
                if (over) return onlineEnd();
                popup.classList.add("hidden");
                playPop();
                say(`${t.say ? `${match!.other} ${t.say}` : ""}${g.turn === 0 ? prompt() : ""}`);
                render();
            },
            changed: () => {
                if (foes[0] && match) foes[0].name = match.other;
                match?.status(seat(g?.turn ?? 0)!);
                render();
            },
            stopped: (text) => {
                pickEl.classList.add("hidden");
                el("popupMessage").textContent = text;
                popup.classList.remove("hidden");
            },
            left: () => {
                match = null;
                g = null;
                foes = rivals(players);
                btn("startBtn").textContent = "Deal";
                renderMenu("Match the colour or the number. Say “Uno!” on your last card.");
                popup.classList.remove("hidden");
            },
        }, [el("difficultyRow"), el("seats"), el("record"), btn("quitBtn").parentElement!]);
    }

    function finish(): void {
        if (match) {
            send(true);
            onlineEnd();
            return;
        }
        const won = g!.winner === 0, rating = Math.round(foes.reduce((a, b) => a + botRating("uno", b.level), 0) / foes.length);
        clearGame(SAVE_ID);
        reportMatch("uno", picker.level, rating, won ? 1 : 0, foes.length);
        if (won) playSuccess(); else playFail();
        say("");
        render();
        picker.set(picker.level);
        renderMenu(won ? "🎉 You're out of cards. You win!" : `${foes[g!.winner! - 1].icon} ${nameOf(g!.winner!)} went out first. You had ${g!.hands[0].length} left.`);
        timer = window.setTimeout(() => popup.classList.remove("hidden"), 700);
    }

    function start(): void {
        foes = rivals(players);
        g = U.deal(players, stacking, Math.floor(Math.random() * players));
        armed = false;
        popup.classList.add("hidden");
        next(g.turn === 0 ? "Match the colour or the number." : `${nameOf(g.turn)} goes first.`);
    }

    COLORS.forEach((c) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `pick-${c}`;
        b.textContent = COLOR_NAME[c];
        b.addEventListener("click", () => {
            pickEl.classList.add("hidden");
            if (pending !== null) commit(pending, c);
            pending = null;
        });
        el("pickRow").appendChild(b);
    });
    pickEl.addEventListener("click", (e) => { if (e.target === pickEl) { pending = null; pickEl.classList.add("hidden"); } });
    drawBtn.addEventListener("click", () => {
        if (!g || !myTurn() || g.drew !== null) return;
        g.silent = null;
        armed = false;
        const got = U.drawTurn(g);
        playThud();
        told = `drew ${got.length === 1 ? "a card" : `${got.length} cards`}.`;
        if (g.drew !== null) {
            say(`You drew ${said(got[0])}. Play it or keep it.`);
            render();
            persist();
        } else next(`You drew ${got.length === 1 ? said(got[0]) : `${got.length} cards`}.`);
    });
    keepBtn.addEventListener("click", () => { if (g && myTurn() && g.drew !== null) { told = "drew a card and kept it."; U.pass(g); next("You kept it."); } });
    unoBtn.addEventListener("click", () => {
        if (!g) return;
        if (g.silent === 0) { g.silent = null; say("“Uno!” Just in time."); } else armed = !armed;
        render();
    });
    catchBtn.addEventListener("click", () => {
        if (!g?.silent || (match && !myTurn())) return;
        const who = g.silent;
        g.silent = null;
        U.give(g, who, 2);
        playSuccess();
        told = "caught you not calling Uno: 2 more cards!";
        say(`You caught ${nameOf(who)}! They draw 2.${prompt()}`);
        render();
        persist();
    });
    shadow.querySelectorAll<HTMLElement>("#seats [data-n]").forEach((b) => b.addEventListener("click", () => { players = Number(b.dataset.n); renderMenu(); }));
    stackBtn.addEventListener("click", () => { stacking = !stacking; renderMenu(); });
    btn("startBtn").addEventListener("click", () => (match ? void match.rematch() : start()));
    btn("quitBtn").addEventListener("click", () => {
        window.clearTimeout(timer);
        clearGame(SAVE_ID);
        pickEl.classList.add("hidden");
        renderMenu("Match the colour or the number. Say “Uno!” on your last card.");
        popup.classList.remove("hidden");
    });

    const room = takeOnlineRoom("uno");
    const saved = room ? null : loadGame<Saved>(SAVE_ID);
    renderMenu("Match the colour or the number. Say “Uno!” on your last card.");
    if (room) startOnline(room);
    else if (saved?.g?.hands?.length) {
        g = saved.g;
        players = g.hands.length;
        stacking = g.stacking;
        picker.set(saved.level);
        foes = rivals(players);
        renderMenu();
        popup.classList.add("hidden");
        say(saved.log);
        render();
        persist();
        if (g.turn !== 0) timer = window.setTimeout(botTurn, BOT_MS);
    }

    return () => {
        match?.quit();
        window.clearTimeout(timer);
    };
}
