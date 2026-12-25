import { $ } from "../../src/dom";
import { playFail, playPop, playSuccess, playThud } from "../../shared/sound";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { botAt, botRating, wireBotPicker } from "../../shared/bots";
import { getRecord, reportMatch } from "../../shared/ranks";
import * as B from "./engine";
import { HANDS, MIN_BET, RESHUFFLE_AT, START_CHIPS, type Card, type Hand, type Move } from "./engine";

// You and a rival sit at the same table with 1,000 chips each. Ten hands
// against the dealer; whoever ends up with more chips wins the match.

const SAVE_ID = "blackjack";
const STEP_MS = 620;
const SUITS = ["♠", "♥", "♣", "♦"];

type Phase = "bet" | "play" | "result";
interface State {
    level: number;
    /** 1–10. */
    round: number;
    chips: [number, number];
    bets: [number, number];
    hands: [Hand[], Hand[]];
    dealer: Card[];
    shoe: Card[];
    count: number;
    phase: Phase;
    /** Whose cards are being played (0 you, 1 rival, 2 dealer) and which of their hands. */
    seat: number;
    at: number;
    won: [number, number];
}

const TEMPLATE = `
<div class="page-shell" data-no-fit>
    <h1>Blackjack</h1>
    <div class="bj-table">
        <div class="bj-top"><b id="round"></b><span id="lead"></span></div>
        <div class="bj-dealer"><span class="bj-label">Dealer <b id="dealerTotal"></b></span><div class="bj-cards" id="dealer"></div></div>
        <p id="message" role="status"></p>
        <div class="bj-seats">
            <div class="bj-seat" id="seat0"><div class="bj-hands" id="hands0"></div><div class="bj-who"><b>You</b><span id="chips0"></span></div></div>
            <div class="bj-seat" id="seat1"><div class="bj-hands" id="hands1"></div><div class="bj-who"><b id="rival"></b><span id="chips1"></span></div></div>
        </div>
        <div class="bj-controls" id="betRow">
            <button type="button" class="chip" data-add="25">25</button>
            <button type="button" class="chip c100" data-add="100">100</button>
            <button type="button" class="chip c500" data-add="500">500</button>
            <button type="button" class="btn-secondary" id="clearBtn">Clear</button>
            <button type="button" class="btn-secondary" id="allBtn">All in</button>
            <button type="button" class="btn-danger" id="dealBtn">Deal</button>
        </div>
        <div class="bj-controls" id="playRow">
            <button type="button" data-move="hit">Hit</button>
            <button type="button" data-move="stand">Stand</button>
            <button type="button" data-move="double" class="btn-secondary">Double</button>
            <button type="button" data-move="split" class="btn-secondary">Split</button>
        </div>
        <div class="bj-controls" id="nextRow"><button type="button" id="nextBtn" class="btn-danger">Next hand</button></div>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage"></p>
                <p id="record" class="high-score"></p>
                <div class="controls-row" id="difficultyRow"></div>
                <button type="button" id="startBtn" class="btn-danger">Sit down</button>
            </div>
        </div>
    </div>
    <div class="controls-row"><button type="button" id="quitBtn" class="btn-danger">New Match</button></div>
</div>`;

const INTRO = "Ten hands each against the dealer. Finish with more chips than your rival.";
const money = (n: number): string => n.toLocaleString("en-US");

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;
    const el = (id: string): HTMLElement => $<HTMLElement>(shadow, `#${id}`);
    const btn = (id: string): HTMLButtonElement => $<HTMLButtonElement>(shadow, `#${id}`);
    const messageEl = el("message"), popup = el("popup");
    let s: State | null = null;
    let myBet = MIN_BET, lastBet = 100;
    let timer = 0;
    const picker = wireBotPicker(el("difficultyRow"), "blackjack", () => {});
    const later = (fn: () => void, ms = STEP_MS): void => { window.clearTimeout(timer); timer = window.setTimeout(fn, ms); };
    const say = (t: string): void => { messageEl.textContent = t; };
    const rival = (): string => botAt(s?.level ?? picker.level).name;
    /** The bettor who goes first swaps every hand: going second is an advantage. */
    const rivalFirst = (): boolean => !!s && s.round % 2 === 0;

    function menu(note: string): void {
        el("popupMessage").textContent = note;
        const r = getRecord("game-night", "blackjack");
        el("record").textContent = r.n ? `Won ${r.w} of ${r.n} matches` : `You both start with ${money(START_CHIPS)} chips`;
        popup.classList.remove("hidden");
    }

    /** Only cards that weren't on the table last time slide in. */
    let shown = new Set<Card>();
    const cardHtml = (c: Card, hidden = false): string => (hidden
        ? `<span class="bj-card down"></span>`
        : `<span class="bj-card${shown.has(c) ? "" : " new"}${c.s % 2 ? " red" : ""}"><b>${{ 1: "A", 11: "J", 12: "Q", 13: "K" }[c.r] ?? c.r}</b><i>${SUITS[c.s]}</i></span>`);
    const count = (cards: Card[]): string => { const t = B.total(cards); return t.n > 21 ? "Bust" : t.soft && t.n < 21 ? `${t.n - 10}/${t.n}` : String(t.n); };

    function render(): void {
        if (!s) return;
        const { phase } = s, hole = phase === "play" && s.seat < 2;
        el("round").textContent = `Hand ${s.round} of ${HANDS}`;
        const gap = s.chips[0] - s.chips[1];
        el("lead").textContent = phase === "play" ? "" : gap === 0 ? "Level" : gap > 0 ? `You lead by ${money(gap)}` : `${rival()} leads by ${money(-gap)}`;
        el("dealer").innerHTML = s.dealer.map((c, i) => cardHtml(c, hole && i === 1)).join("");
        el("dealerTotal").textContent = s.dealer.length ? (hole ? count(s.dealer.slice(0, 1)) : count(s.dealer)) : "";
        for (const i of [0, 1] as const) {
            const active = phase === "play" && s.seat === i;
            el(`seat${i}`).classList.toggle("on", active);
            el(`hands${i}`).innerHTML = s.hands[i].map((h, k) => {
                const paid = phase === "result" ? B.payout(h, s!.dealer) - h.bet : null;
                const tag = paid === null ? (B.isBlackjack(h) ? "Blackjack" : count(h.cards)) : paid > 0 ? `+${paid}` : paid < 0 ? `−${-paid}` : "Push";
                return `<div class="bj-hand${active && s!.at === k ? " on" : ""}${paid === null ? "" : paid > 0 ? " win" : paid < 0 ? " lose" : ""}"><div class="bj-cards">${h.cards.map((c) => cardHtml(c)).join("")}</div><span class="bj-tag">${tag}</span><small>bet ${money(h.bet)}</small></div>`;
            }).join("") || `<div class="bj-hand empty"><span>${i === 0 ? `Bet ${money(myBet)}` : s.bets[1] ? `Bet ${money(s.bets[1])}` : "Waiting for you"}</span></div>`;
            el(`chips${i}`).textContent = `${money(s.chips[i] - (phase === "bet" ? (i ? s.bets[1] : myBet) : 0))} chips`;
        }
        shown = new Set([...(hole ? s.dealer.slice(0, 1) : s.dealer), ...s.hands.flat().flatMap((h) => h.cards)]);
        el("rival").textContent = `${botAt(s.level).icon} ${rival()}`;
        el("betRow").classList.toggle("hidden", phase !== "bet");
        const mine = phase === "play" && s.seat === 0;
        el("playRow").classList.toggle("hidden", phase !== "play");
        const can = mine && s.hands[0][s.at] ? B.options(s.hands[0][s.at], s.chips[0], s.hands[0].length) : [];
        shadow.querySelectorAll<HTMLButtonElement>("#playRow button").forEach((b) => { b.disabled = !can.includes(b.dataset.move as Move); });
        el("nextRow").classList.toggle("hidden", phase !== "result");
        btn("nextBtn").textContent = matchOver() ? "See the result" : "Next hand";
    }
    const persist = (): void => { if (s) saveGame<State>(SAVE_ID, s); };
    const matchOver = (): boolean => !!s && (s.round >= HANDS || s.chips[0] < 1 || s.chips[1] < 1);

    function deal(): Card {
        const c = s!.shoe.pop()!;
        s!.count += B.tag(c);
        return c;
    }
    function rivalBet(): number {
        return B.botBet({
            mine: s!.chips[1], theirs: s!.chips[0], theirBet: rivalFirst() ? null : myBet,
            handsLeft: HANDS - s!.round + 1, count: s!.count / (s!.shoe.length / 52),
        }, s!.level);
    }

    function openBets(): void {
        if (!s) return;
        s.phase = "bet";
        s.hands = [[], []];
        s.dealer = [];
        s.bets = [0, 0];
        if (s.shoe.length < RESHUFFLE_AT) { s.shoe = B.newShoe(); s.count = 0; }
        if (rivalFirst()) s.bets[1] = rivalBet();
        myBet = Math.min(lastBet, s.chips[0]);
        say(rivalFirst() ? `${rival()} bets ${money(s.bets[1])}. Your bet?` : "Place your bet. You go first this hand.");
        render();
        persist();
    }

    function startHand(): void {
        if (!s || s.phase !== "bet") return;
        lastBet = myBet;
        s.bets[0] = myBet;
        if (!rivalFirst()) s.bets[1] = rivalBet();
        s.phase = "play";
        for (const i of [0, 1] as const) {
            s.chips[i] -= s.bets[i];
            s.hands[i] = [{ cards: [deal(), deal()], bet: s.bets[i] }];
        }
        s.dealer = [deal(), deal()];
        s.seat = rivalFirst() ? 1 : 0;
        s.at = 0;
        playPop();
        say("");
        resume();
    }

    /** Carries on from wherever the hand is: skips finished hands, runs the rival and the dealer. */
    function resume(): void {
        if (!s || s.phase !== "play") return;
        while (s.seat < 2) {
            const h = s.hands[s.seat][s.at];
            if (h && !h.done && !B.isBlackjack(h) && B.total(h.cards).n < 21) break;
            if (s.at + 1 < s.hands[s.seat].length) { s.at++; continue; }
            s.at = 0;
            const last = rivalFirst() ? 0 : 1;
            s.seat = s.seat === last ? 2 : last;
        }
        render();
        persist();
        if (s.seat === 0) say(s.hands[0].length > 1 ? `Your hand ${s.at + 1} of 2.` : "Your move.");
        else if (s.seat === 1) { say(`${rival()} is playing…`); later(rivalStep); } else later(dealerStep);
    }

    function act(m: Move): void {
        if (!s) return;
        const i = s.seat as 0 | 1, h = s.hands[i][s.at];
        if (m === "stand") h.done = true;
        else if (m === "hit") h.cards.push(deal());
        else {
            s.chips[i] -= h.bet;
            if (m === "double") { h.bet *= 2; h.doubled = true; h.cards.push(deal()); h.done = true; } else {
                const c = h.cards.pop()!;
                h.split = true;
                h.cards.push(deal());
                s.hands[i].push({ cards: [c, deal()], bet: h.bet, split: true });
            }
        }
        if (m !== "stand") playPop();
    }

    function rivalStep(): void {
        if (!s || s.seat !== 1) return;
        const h = s.hands[1][s.at], m = B.botMove(h, s.dealer[0], B.options(h, s.chips[1], s.hands[1].length), s.level);
        act(m);
        const text = { hit: "hits", stand: "stands", double: "doubles down", split: "splits" }[m];
        resume();
        say(`${rival()} ${text}.`);
    }

    function dealerStep(): void {
        if (!s) return;
        const live = s.hands.flat().some((h) => B.total(h.cards).n <= 21 && !B.isBlackjack(h));
        if (live && B.total(s.dealer).n < 17) {
            s.dealer.push(deal());
            playPop();
            render();
            persist();
            return later(dealerStep);
        }
        settle();
    }

    function settle(): void {
        if (!s) return;
        s.phase = "result";
        for (const i of [0, 1] as const) {
            const back = s.hands[i].reduce((a, h) => a + B.payout(h, s!.dealer), 0), put = s.hands[i].reduce((a, h) => a + h.bet, 0);
            s.chips[i] += back;
            s.won[i] = back - put;
        }
        const w = s.won[0], d = B.total(s.dealer).n;
        say(`Dealer ${d > 21 ? "busts" : `has ${d}`}. ${w > 0 ? `You win ${money(w)}.` : w < 0 ? `You lose ${money(-w)}.` : "You break even."}`);
        if (w > 0) playSuccess(); else if (w < 0) playThud();
        render();
        persist();
    }

    function nextHand(): void {
        if (!s || s.phase !== "result") return;
        if (!matchOver()) { s.round++; return openBets(); }
        const [a, b] = s.chips, score = a > b ? 1 : a === b ? 0.5 : 0;
        clearGame(SAVE_ID);
        reportMatch("blackjack", s.level, botRating("blackjack", s.level), score);
        if (score === 1) playSuccess(); else if (!score) playFail();
        const end = `${money(a)} to ${money(b)}`;
        picker.set(s.level);
        menu(score === 1 ? `🎉 You beat ${rival()}, ${end}!` : score ? `Dead level at ${money(a)}: a draw.` : `${botAt(s.level).icon} ${rival()} finishes ahead, ${money(b)} to ${money(a)}.`);
        s = null;
    }

    function start(): void {
        s = { level: picker.level, round: 1, chips: [START_CHIPS, START_CHIPS], bets: [0, 0], hands: [[], []], dealer: [], shoe: B.newShoe(), count: 0, phase: "bet", seat: 0, at: 0, won: [0, 0] };
        lastBet = 100;
        popup.classList.add("hidden");
        openBets();
    }

    const setBet = (n: number): void => {
        if (!s || s.phase !== "bet") return;
        myBet = Math.max(Math.min(MIN_BET, s.chips[0]), Math.min(s.chips[0], n));
        render();
    };
    shadow.querySelectorAll<HTMLElement>("[data-add]").forEach((b) => b.addEventListener("click", () => setBet((myBet === MIN_BET && Number(b.dataset.add) > MIN_BET ? 0 : myBet) + Number(b.dataset.add))));
    btn("clearBtn").addEventListener("click", () => setBet(0));
    btn("allBtn").addEventListener("click", () => setBet(Infinity));
    btn("dealBtn").addEventListener("click", startHand);
    btn("nextBtn").addEventListener("click", nextHand);
    btn("startBtn").addEventListener("click", start);
    shadow.querySelectorAll<HTMLElement>("[data-move]").forEach((b) => b.addEventListener("click", () => {
        if (!s || s.phase !== "play" || s.seat !== 0) return;
        act(b.dataset.move as Move);
        resume();
    }));
    btn("quitBtn").addEventListener("click", () => {
        window.clearTimeout(timer);
        clearGame(SAVE_ID);
        s = null;
        menu(INTRO);
    });

    const saved = loadGame<State>(SAVE_ID);
    if (saved?.shoe?.length) {
        s = saved;
        picker.set(s.level);
        popup.classList.add("hidden");
        myBet = Math.min(lastBet, s.chips[0]);
        if (s.phase === "bet") say(s.bets[1] ? `${rival()} bets ${money(s.bets[1])}. Your bet?` : "Place your bet.");
        render();
        resume();
    } else menu(INTRO);

    return () => window.clearTimeout(timer);
}
