import { getHighScore, updateHighScore } from "../../shared/highscore";
import { perfFrom, reportSolve } from "../../shared/ranks";
import { $ } from "../../src/dom";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";

type Difficulty = "easy" | "normal" | "hard" | "expert";

const ALL_EMOJIS = ["🍎", "🍌", "🍇", "🍓", "🍍", "🍒", "🍉", "🍊", "🥝", "🍑", "🍋", "🥭", "🍈", "🍐", "🥕", "🌽", "🍄", "🥑", "🌶️", "🥥"];

// Every difficulty but Expert is 4 rows tall; only the column count (and so the card
// count) grows, so the board gets wider rather than taller and tiles stay
// the same fixed size (set in CSS) across all three modes.
const BOARD_COLUMNS: Record<Difficulty, number> = {
    easy: 3,
    normal: 4,
    hard: 7,
    expert: 8,
};

const PAIR_COUNT: Record<Difficulty, number> = {
    easy: BOARD_COLUMNS.easy * 2,
    normal: BOARD_COLUMNS.normal * 2,
    hard: BOARD_COLUMNS.hard * 2,
    expert: 20,
};
/** What a win is worth, and the number of tries that earns exactly that. */
const WORTH: Record<Difficulty, [number, number]> = { easy: [650, 11], normal: [850, 15], hard: [1250, 28], expert: [1650, 44] };

function shuffle<T>(a: T[]): T[] {
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Card Matching Game</h1>
    <div class="controls-row">
        <button id="diffEasyBtn" class="diff-btn">Easy</button>
        <button id="diffNormalBtn" class="diff-btn">Normal</button>
        <button id="diffHardBtn" class="diff-btn">Hard</button>
        <button id="diffExpertBtn" class="diff-btn">Expert</button>
    </div>
    <div class="board" id="board">
        <!-- Cards will be dynamically added here -->
    </div>
    <button id="restartBtn">Restart Game</button>
    <div id="stats">
        <p>Tries: <span id="tries">0</span></p>
        <p>Matches: <span id="matches">0</span></p>
    </div>
    <p id="highScore" class="high-score">Best: --</p>
    <div id="result"></div>
</div>
`;

export function mount(shadow: ShadowRoot): void {
    shadow.innerHTML += TEMPLATE;

    let cards: HTMLDivElement[] = [];
    let flippedCards: HTMLDivElement[] = [];
    let matchedCards = 0;
    let totalMatches = PAIR_COUNT.normal;
    let tries = 0;
    let difficulty: Difficulty = "normal";

    const board = $<HTMLDivElement>(shadow, "#board");
    const triesEl = $<HTMLSpanElement>(shadow, "#tries");
    const matchesEl = $<HTMLSpanElement>(shadow, "#matches");
    const resultEl = $<HTMLDivElement>(shadow, "#result");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const diffButtons: Record<Difficulty, HTMLButtonElement> = {
        easy: $<HTMLButtonElement>(shadow, "#diffEasyBtn"),
        normal: $<HTMLButtonElement>(shadow, "#diffNormalBtn"),
        hard: $<HTMLButtonElement>(shadow, "#diffHardBtn"),
        expert: $<HTMLButtonElement>(shadow, "#diffExpertBtn"),
    };

    function highScoreKey(): string {
        return `matching:best-tries:${difficulty}`;
    }

    function showHighScore(): void {
        const best = getHighScore(highScoreKey());
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best} tries`;
        highScoreEl.classList.remove("is-new-record");
    }

    // An unfinished board survives a reload: card layout, found pairs, tries.
    const SAVE_ID = "matching";
    interface Saved { difficulty: Difficulty; values: string[]; matched: number[]; tries: number }
    function persist(): void {
        if (matchedCards === totalMatches) return clearGame(SAVE_ID);
        saveGame<Saved>(SAVE_ID, {
            difficulty,
            values: cards.map((c) => c.dataset.value ?? ""),
            matched: cards.flatMap((c, i) => (c.classList.contains("matched") ? [i] : [])),
            tries,
        });
    }

    function createBoard(values?: string[]): void {
        totalMatches = PAIR_COUNT[difficulty];
        const emojis = ALL_EMOJIS.slice(0, totalMatches);
        const shuffledValues = values ?? shuffle([...emojis, ...emojis]);

        // Forty cards stand upright on a phone, five across.
        const cols = difficulty === "expert" && window.innerWidth < window.innerHeight ? 5 : BOARD_COLUMNS[difficulty];
        board.style.setProperty("--cols", String(cols));

        board.innerHTML = "";
        cards = [];

        shuffledValues.forEach((value) => {
            const card = document.createElement("div");
            card.classList.add("card");
            card.dataset.value = value;
            card.addEventListener("click", flipCard);
            board.appendChild(card);
            cards.push(card);
        });
    }

    function flipCard(event: MouseEvent): void {
        const card = event.currentTarget as HTMLDivElement;

        if (card.classList.contains("flipped") || flippedCards.length === 2) {
            return;
        }

        card.classList.add("flipped");
        card.textContent = card.dataset.value ?? "";
        flippedCards.push(card);

        if (flippedCards.length === 2) {
            tries++;
            triesEl.textContent = String(tries);
            checkMatch();
        }
    }

    function checkMatch(): void {
        const [card1, card2] = flippedCards;

        if (card1.dataset.value === card2.dataset.value) {
            card1.classList.add("matched");
            card2.classList.add("matched");
            matchedCards++;
            matchesEl.textContent = String(matchedCards);

            if (matchedCards === totalMatches) {
                resultEl.textContent = "You win! All matches found!";
                reportSolve("puzzlemania", "matching", perfFrom(...WORTH[difficulty], tries), true);

                const { best, isNewRecord } = updateHighScore(highScoreKey(), tries, "min");
                highScoreEl.textContent = isNewRecord ? `New Best: ${best} tries!` : `Best: ${best} tries`;
                highScoreEl.classList.toggle("is-new-record", isNewRecord);
            }

            flippedCards = [];
            persist();
        } else {
            setTimeout(() => {
                card1.classList.remove("flipped");
                card2.classList.remove("flipped");
                card1.textContent = "";
                card2.textContent = "";
                flippedCards = [];
            }, 1000);
            persist();
        }
    }

    function restartGame(): void {
        flippedCards = [];
        matchedCards = 0;
        tries = 0;
        resultEl.textContent = "";
        triesEl.textContent = "0";
        matchesEl.textContent = "0";
        showHighScore();
        createBoard();
        persist();
    }

    function setDifficulty(next: Difficulty): void {
        difficulty = next;
        (Object.keys(diffButtons) as Difficulty[]).forEach((key) => {
            diffButtons[key].classList.toggle("active", key === next);
        });
        restartGame();
    }

    $<HTMLButtonElement>(shadow, "#restartBtn").addEventListener("click", restartGame);
    diffButtons.easy.addEventListener("click", () => setDifficulty("easy"));
    diffButtons.normal.addEventListener("click", () => setDifficulty("normal"));
    diffButtons.hard.addEventListener("click", () => setDifficulty("hard"));
    diffButtons.expert.addEventListener("click", () => setDifficulty("expert"));

    const saved = loadGame<Saved>(SAVE_ID);
    if (saved && saved.values?.length && saved.difficulty in diffButtons) {
        difficulty = saved.difficulty;
        (Object.keys(diffButtons) as Difficulty[]).forEach((key) => diffButtons[key].classList.toggle("active", key === difficulty));
        showHighScore();
        createBoard(saved.values);
        for (const i of saved.matched) {
            const card = cards[i];
            if (!card) continue;
            card.classList.add("flipped", "matched");
            card.textContent = card.dataset.value ?? "";
        }
        matchedCards = saved.matched.length / 2;
        tries = saved.tries;
        triesEl.textContent = String(tries);
        matchesEl.textContent = String(matchedCards);
    } else setDifficulty("normal");
}
