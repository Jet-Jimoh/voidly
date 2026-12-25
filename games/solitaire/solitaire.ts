import { getHighScore, updateHighScore } from "../../shared/highscore";
import { perfFrom, reportSolve } from "../../shared/ranks";
import { $ } from "../../src/dom";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";

type Suit = "hearts" | "diamonds" | "clubs" | "spades";

interface Card {
    id: string;
    suit: Suit;
    rank: number; // 1-13, Ace=1, Jack=11, Queen=12, King=13
    faceUp: boolean;
}

type Selection = { zone: "waste" | "tableau"; pileIndex: number; cardIndex: number } | null;

// Everything a move can change, captured before each move so Undo can put
// it back. Cards are copied because moves mutate faceUp in place.
interface Snapshot {
    stock: Card[];
    waste: Card[];
    foundations: Card[][];
    tableau: Card[][];
    moves: number;
}

const SUITS: Suit[] = ["hearts", "diamonds", "clubs", "spades"];
const SUIT_SYMBOLS: Record<Suit, string> = { hearts: "♥", diamonds: "♦", clubs: "♣", spades: "♠" };
const RANK_LABELS: Record<number, string> = { 1: "A", 11: "J", 12: "Q", 13: "K" };
// Fractions of a card's height (not fixed px) — card size itself is fluid
// (see --card-w in solitaire.css), so cascaded offsets scale with it via
// calc(var(--card-h) * ratio) instead of drifting out of sync on phones.
const CASCADE_FACEUP_RATIO = 24 / 84;
const CASCADE_FACEDOWN_RATIO = 8 / 84;

function isRed(suit: Suit): boolean {
    return suit === "hearts" || suit === "diamonds";
}

function rankLabel(rank: number): string {
    return RANK_LABELS[rank] ?? String(rank);
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Solitaire</h1>
    <p>Click a card to select it, then click where it should go (Ctrl+Z to undo)</p>
    <div class="controls-row">
        <p id="timer">Time: 0s</p>
        <p id="moves">Moves: 0</p>
    </div>
    <div class="board-wrap" id="boardWrap">
        <div class="sol-top-row">
            <div class="sol-pile" id="stockPile"></div>
            <div class="sol-pile" id="wastePile"></div>
            <div class="sol-spacer"></div>
            <div class="sol-pile" id="foundation0"></div>
            <div class="sol-pile" id="foundation1"></div>
            <div class="sol-pile" id="foundation2"></div>
            <div class="sol-pile" id="foundation3"></div>
        </div>
        <div class="sol-tableau" id="tableau"></div>
        <div class="game-popup" id="popup">
            <div class="game-popup-card">
                <p id="popupMessage">Ready?</p>
                <p id="highScore" class="high-score">Best: --</p>
                <div class="controls-row">
                    <button id="draw1Btn" class="mode-btn">1 Card Draw</button>
                    <button id="draw3Btn" class="mode-btn">3 Card Draw</button>
                </div>
                <button id="actionBtn" class="btn-danger">Start</button>
            </div>
        </div>
    </div>
    <div class="controls-row">
        <button id="undoBtn">Undo</button>
        <button id="restartBtn" class="btn-danger">New Game</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const stockPileEl = $<HTMLDivElement>(shadow, "#stockPile");
    const wastePileEl = $<HTMLDivElement>(shadow, "#wastePile");
    const tableauEl = $<HTMLDivElement>(shadow, "#tableau");
    const timerEl = $<HTMLParagraphElement>(shadow, "#timer");
    const movesEl = $<HTMLParagraphElement>(shadow, "#moves");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const popupEl = $<HTMLDivElement>(shadow, "#popup");
    const popupMessageEl = $<HTMLParagraphElement>(shadow, "#popupMessage");
    const actionBtn = $<HTMLButtonElement>(shadow, "#actionBtn");
    const restartBtn = $<HTMLButtonElement>(shadow, "#restartBtn");
    const undoBtn = $<HTMLButtonElement>(shadow, "#undoBtn");
    const draw1Btn = $<HTMLButtonElement>(shadow, "#draw1Btn");
    const draw3Btn = $<HTMLButtonElement>(shadow, "#draw3Btn");
    const foundationEls = [0, 1, 2, 3].map((i) => $<HTMLDivElement>(shadow, `#foundation${i}`));

    let stock: Card[] = [];
    let waste: Card[] = [];
    let foundations: Card[][] = [[], [], [], []];
    let tableau: Card[][] = [[], [], [], [], [], [], []];
    const tableauColEls: HTMLDivElement[] = [];
    let selection: Selection = null;
    let drawCount: 1 | 3 = 1;
    let moves = 0;
    let won = false;
    let hasStarted = false;
    let startTime = 0;
    let timerInterval: ReturnType<typeof setInterval> | null = null;
    let history: Snapshot[] = [];

    function copyPile(pile: Card[]): Card[] {
        return pile.map((card) => ({ ...card }));
    }

    function takeSnapshot(): Snapshot {
        return {
            stock: copyPile(stock),
            waste: copyPile(waste),
            foundations: foundations.map(copyPile),
            tableau: tableau.map(copyPile),
            moves,
        };
    }

    function undo(): void {
        if (!hasStarted || won || history.length === 0) return;
        const snap = history.pop()!;
        stock = snap.stock;
        waste = snap.waste;
        foundations = snap.foundations;
        tableau = snap.tableau;
        moves = snap.moves;
        selection = null;
        renderAll();
    }

    function createDeck(): Card[] {
        const deck: Card[] = [];
        for (const suit of SUITS) {
            for (let rank = 1; rank <= 13; rank++) {
                deck.push({ id: `${suit}-${rank}`, suit, rank, faceUp: false });
            }
        }
        return deck;
    }

    function shuffled(deck: Card[]): Card[] {
        const copy = [...deck];
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    }

    function highScoreKey(): string {
        return `solitaire:best-time-sec:draw${drawCount}`;
    }

    function showHighScore(): void {
        const best = getHighScore(highScoreKey());
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}s`;
        highScoreEl.classList.remove("is-new-record");
    }

    // Time already spent on a resumed deal.
    let carriedSeconds = 0;

    // A deal in progress (with its undo history and clock) survives a reload.
    const SAVE_ID = "solitaire";
    interface Saved { now: Snapshot; history: Snapshot[]; drawCount: 1 | 3; seconds: number }
    function persist(): void {
        if (won) return clearGame(SAVE_ID);
        if (!hasStarted && carriedSeconds === 0) return; // an untouched deal isn't worth keeping
        saveGame<Saved>(SAVE_ID, { now: takeSnapshot(), history, drawCount, seconds: timerInterval ? Math.floor((Date.now() - startTime) / 1000) : carriedSeconds });
    }

    function startTimer(): void {
        stopTimer();
        startTime = Date.now() - carriedSeconds * 1000;
        timerEl.textContent = `Time: ${carriedSeconds}s`;
        timerInterval = setInterval(() => {
            timerEl.textContent = `Time: ${Math.floor((Date.now() - startTime) / 1000)}s`;
        }, 1000);
    }

    function stopTimer(): void {
        if (timerInterval) clearInterval(timerInterval);
        timerInterval = null;
    }

    function createCardElement(card: Card): HTMLDivElement {
        const el = document.createElement("div");
        el.classList.add("card");
        if (!card.faceUp) {
            el.classList.add("face-down");
        } else {
            el.classList.add("face-up", isRed(card.suit) ? "red" : "black");
            const label = `${rankLabel(card.rank)}${SUIT_SYMBOLS[card.suit]}`;
            el.innerHTML = `
                <span class="corner top">${label}</span>
                <span class="suit-big">${SUIT_SYMBOLS[card.suit]}</span>
                <span class="corner bottom">${label}</span>
            `;
        }
        return el;
    }

    function deal(): void {
        stock = shuffled(createDeck());
        waste = [];
        foundations = [[], [], [], []];
        tableau = [[], [], [], [], [], [], []];

        for (let col = 0; col < 7; col++) {
            for (let i = 0; i <= col; i++) {
                const card = stock.pop()!;
                card.faceUp = i === col;
                tableau[col].push(card);
            }
        }

        selection = null;
        moves = 0;
        won = false;
        history = [];
    }

    function findFoundationIndexForCard(card: Card): number {
        const existing = foundations.findIndex((pile) => pile.length > 0 && pile[0].suit === card.suit);
        if (existing !== -1) return existing;
        return foundations.findIndex((pile) => pile.length === 0);
    }

    function canPlaceOnFoundationIndex(card: Card, index: number): boolean {
        if (index === -1) return false;
        const pile = foundations[index];
        if (pile.length === 0) return card.rank === 1;
        const top = pile[pile.length - 1];
        return top.suit === card.suit && card.rank === top.rank + 1;
    }

    function canPlaceOnTableau(card: Card, pile: Card[]): boolean {
        if (pile.length === 0) return card.rank === 13;
        const top = pile[pile.length - 1];
        if (!top.faceUp) return false;
        return isRed(top.suit) !== isRed(card.suit) && card.rank === top.rank - 1;
    }

    function getSelectedCards(): Card[] {
        if (!selection) return [];
        if (selection.zone === "waste") {
            return waste.length > 0 ? [waste[waste.length - 1]] : [];
        }
        return tableau[selection.pileIndex].slice(selection.cardIndex);
    }

    function removeSelectedFromSource(): void {
        if (!selection) return;
        if (selection.zone === "waste") {
            waste.pop();
        } else {
            tableau[selection.pileIndex] = tableau[selection.pileIndex].slice(0, selection.cardIndex);
        }
    }

    function flipNewTops(): void {
        tableau.forEach((pile) => {
            if (pile.length > 0 && !pile[pile.length - 1].faceUp) {
                pile[pile.length - 1].faceUp = true;
            }
        });
    }

    function checkWin(): void {
        const total = foundations.reduce((sum, pile) => sum + pile.length, 0);
        if (total !== 52) return;

        won = true;
        stopTimer();
        const elapsed = Math.floor((Date.now() - startTime) / 1000);

        const { best, isNewRecord } = updateHighScore(highScoreKey(), elapsed, "min");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}s!` : `Best: ${best}s`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);

        reportSolve("game-night", "solitaire", perfFrom(drawCount === 3 ? 1500 : 1100, 420, elapsed), true);
        showPopup(`🎉 Solved in ${elapsed}s, ${moves} moves!`, "Play Again");
    }

    function tryMoveSelectionTo(dest: { zone: "tableau" | "foundation"; pileIndex: number }): boolean {
        if (!selection) return false;
        const movingCards = getSelectedCards();
        if (movingCards.length === 0) {
            selection = null;
            return false;
        }

        let success = false;
        const before = takeSnapshot();

        if (dest.zone === "foundation" && movingCards.length === 1) {
            const card = movingCards[0];
            const idx = findFoundationIndexForCard(card);
            if (canPlaceOnFoundationIndex(card, idx)) {
                removeSelectedFromSource();
                foundations[idx].push(card);
                success = true;
            }
        } else if (dest.zone === "tableau") {
            const targetPile = tableau[dest.pileIndex];
            if (canPlaceOnTableau(movingCards[0], targetPile)) {
                removeSelectedFromSource();
                targetPile.push(...movingCards);
                success = true;
            }
        }

        if (success) {
            history.push(before);
            moves++;
            flipNewTops();
            checkWin();
        }

        selection = null;
        return success;
    }

    function onStockClick(): void {
        if (!hasStarted || won) return;
        if (stock.length === 0 && waste.length === 0) return;
        history.push(takeSnapshot());

        if (stock.length === 0) {
            if (waste.length === 0) return;
            stock = waste.reverse().map((c) => ({ ...c, faceUp: false }));
            waste = [];
        } else {
            const n = Math.min(drawCount, stock.length);
            for (let i = 0; i < n; i++) {
                const card = stock.pop()!;
                card.faceUp = true;
                waste.push(card);
            }
        }

        moves++;
        selection = null;
        renderAll();
    }

    function onWasteClick(): void {
        if (!hasStarted || won || waste.length === 0) return;

        if (selection && selection.zone === "waste") {
            selection = null;
        } else {
            selection = { zone: "waste", pileIndex: 0, cardIndex: waste.length - 1 };
        }
        renderAll();
    }

    function onFoundationClick(): void {
        if (!hasStarted || won || !selection) return;
        tryMoveSelectionTo({ zone: "foundation", pileIndex: 0 });
        renderAll();
    }

    function onTableauClick(colIndex: number, cardIndex: number | null): void {
        if (!hasStarted || won) return;

        if (selection) {
            if (tryMoveSelectionTo({ zone: "tableau", pileIndex: colIndex })) {
                renderAll();
                return;
            }
        }

        if (cardIndex === null) {
            selection = null;
            renderAll();
            return;
        }

        const card = tableau[colIndex][cardIndex];
        if (!card.faceUp) {
            selection = null;
            renderAll();
            return;
        }

        if (selection && selection.zone === "tableau" && selection.pileIndex === colIndex && selection.cardIndex === cardIndex) {
            selection = null;
        } else {
            selection = { zone: "tableau", pileIndex: colIndex, cardIndex };
        }
        renderAll();
    }

    function buildBoard(): void {
        tableauEl.innerHTML = "";
        tableauColEls.length = 0;
        for (let col = 0; col < 7; col++) {
            const colEl = document.createElement("div");
            colEl.classList.add("sol-column");
            tableauEl.appendChild(colEl);
            tableauColEls.push(colEl);
        }

        stockPileEl.addEventListener("click", onStockClick);
        wastePileEl.addEventListener("click", onWasteClick);
        foundationEls.forEach((el) => el.addEventListener("click", onFoundationClick));
    }

    function renderStock(): void {
        stockPileEl.innerHTML = "";
        if (stock.length > 0) {
            stockPileEl.appendChild(createCardElement({ id: "back", suit: "spades", rank: 0, faceUp: false }));
        } else {
            const el = document.createElement("div");
            el.classList.add("card", "empty-slot");
            el.textContent = waste.length > 0 ? "↺" : "";
            stockPileEl.appendChild(el);
        }
    }

    function renderWaste(): void {
        wastePileEl.innerHTML = "";
        if (waste.length === 0) {
            const el = document.createElement("div");
            el.classList.add("card", "empty-slot");
            wastePileEl.appendChild(el);
            return;
        }

        const visibleCount = Math.min(drawCount, waste.length);
        const startIdx = waste.length - visibleCount;
        for (let i = startIdx; i < waste.length; i++) {
            const el = createCardElement(waste[i]);
            if (i > startIdx) el.style.marginLeft = "-40px";
            if (i === waste.length - 1) {
                el.classList.toggle("selected", selection?.zone === "waste");
            }
            wastePileEl.appendChild(el);
        }
    }

    function renderFoundations(): void {
        foundationEls.forEach((el, i) => {
            el.innerHTML = "";
            const pile = foundations[i];
            if (pile.length === 0) {
                const empty = document.createElement("div");
                empty.classList.add("card", "empty-slot");
                el.appendChild(empty);
            } else {
                el.appendChild(createCardElement(pile[pile.length - 1]));
            }
        });
    }

    function renderTableau(): void {
        for (let col = 0; col < 7; col++) {
            const colEl = tableauColEls[col];
            colEl.innerHTML = "";
            const pile = tableau[col];

            let topRatio = 0;
            pile.forEach((card, idx) => {
                const el = createCardElement(card);
                el.style.position = "absolute";
                el.style.top = topRatio === 0 ? "0px" : `calc(var(--card-h) * ${topRatio.toFixed(4)})`;
                el.style.left = "0";

                if (card.faceUp) {
                    const isSelected =
                        selection?.zone === "tableau" && selection.pileIndex === col && idx >= selection.cardIndex;
                    el.classList.toggle("selected", !!isSelected);
                    el.addEventListener("click", (event) => {
                        event.stopPropagation();
                        onTableauClick(col, idx);
                    });
                }
                colEl.appendChild(el);

                if (idx === pile.length - 1) {
                    colEl.style.minHeight = `calc(var(--card-h) * ${(topRatio + 1).toFixed(4)})`;
                }
                topRatio += card.faceUp ? CASCADE_FACEUP_RATIO : CASCADE_FACEDOWN_RATIO;
            });

            if (pile.length === 0) {
                colEl.style.minHeight = "var(--card-h)";
            }
            colEl.onclick = pile.length === 0 ? () => onTableauClick(col, null) : null;
        }
    }

    function renderAll(): void {
        renderStock();
        renderWaste();
        renderFoundations();
        renderTableau();
        movesEl.textContent = `Moves: ${moves}`;
        undoBtn.disabled = !hasStarted || won || history.length === 0;
        persist();
    }

    function handleKeydown(event: KeyboardEvent): void {
        if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z") {
            event.preventDefault();
            undo();
        }
    }

    function showPopup(message: string, buttonLabel: string): void {
        popupMessageEl.textContent = message;
        actionBtn.textContent = buttonLabel;
        popupEl.classList.remove("hidden");
    }

    function hidePopup(): void {
        popupEl.classList.add("hidden");
    }

    // Deals a fresh hand and shows it behind the Ready popup, but doesn't
    // start the clock — the timer only ever starts from an explicit Start click.
    function prepareRound(): void {
        hasStarted = false;
        carriedSeconds = 0;
        clearGame(SAVE_ID);
        stopTimer();
        timerEl.textContent = "Time: 0s";
        deal();
        showHighScore();
        renderAll();
        showPopup("Ready?", "Start");
    }

    function beginRun(): void {
        hasStarted = true;
        hidePopup();
        startTimer();
        renderAll();
    }

    function setDrawMode(n: 1 | 3): void {
        drawCount = n;
        draw1Btn.classList.toggle("active", n === 1);
        draw3Btn.classList.toggle("active", n === 3);
        prepareRound();
    }

    restartBtn.addEventListener("click", prepareRound);
    undoBtn.addEventListener("click", undo);
    document.addEventListener("keydown", handleKeydown);
    actionBtn.addEventListener("click", beginRun);
    draw1Btn.addEventListener("click", () => setDrawMode(1));
    draw3Btn.addEventListener("click", () => setDrawMode(3));

    buildBoard();
    const saved = loadGame<Saved>(SAVE_ID);
    if (saved && saved.now?.tableau) {
        drawCount = saved.drawCount;
        draw1Btn.classList.toggle("active", drawCount === 1);
        draw3Btn.classList.toggle("active", drawCount === 3);
        stock = saved.now.stock;
        waste = saved.now.waste;
        foundations = saved.now.foundations;
        tableau = saved.now.tableau;
        moves = saved.now.moves;
        history = saved.history;
        carriedSeconds = saved.seconds;
        selection = null;
        won = false;
        hasStarted = false;
        timerEl.textContent = `Time: ${carriedSeconds}s`;
        showHighScore();
        renderAll();
        showPopup("Resume your game?", "Resume");
    } else setDrawMode(1);

    const onHide = (): void => { if (timerInterval) persist(); };
    window.addEventListener("pagehide", onHide);

    return () => {
        onHide();
        window.removeEventListener("pagehide", onHide);
        stopTimer();
        document.removeEventListener("keydown", handleKeydown);
    };
}
