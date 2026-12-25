import { getHighScore, updateHighScore } from "../../shared/highscore";
import { perfFrom, reportSolve } from "../../shared/ranks";
import { $ } from "../../src/dom";
import { playSuccess, playFail } from "../../shared/sound";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";

interface Level { pegs: number; colors: number; /** What cracking it is worth, and the guesses that earn exactly that. */ worth: [number, number] }
const LEVELS: Record<string, Level> = {
    easy: { pegs: 3, colors: 5, worth: [650, 5] },
    normal: { pegs: 4, colors: 6, worth: [1050, 6] },
    hard: { pegs: 5, colors: 7, worth: [1450, 7] },
    expert: { pegs: 6, colors: 8, worth: [1850, 8] },
};
const MAX_GUESSES = 10;
const COLORS = ["#8b5cf6", "#3b82f6", "#22d3ee", "#ec4899", "#fbbf24", "#34e5b0", "#f8fafc", "#f97316"];

interface GuessResult {
    code: number[];
    black: number;
    white: number;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Mastermind</h1>
    <p>Crack the color code in ${MAX_GUESSES} guesses or fewer</p>
    <p id="highScore" class="high-score">Best: --</p>
    <div class="mm-current" id="currentGuess"></div>
    <div class="mm-palette" id="palette"></div>
    <p id="message"></p>
    <div class="controls-row" id="levels"><button class="mode-btn" data-level="easy">Easy</button><button class="mode-btn" data-level="normal">Normal</button><button class="mode-btn" data-level="hard">Hard</button><button class="mode-btn" data-level="expert">Expert</button></div>
    <div class="controls-row">
        <button id="submitBtn">Submit Guess</button>
        <button id="restartBtn" class="btn-danger">New Code</button>
    </div>
    <div class="mm-history" id="history"></div>
</div>
`;

export function mount(shadow: ShadowRoot): void {
    shadow.innerHTML += TEMPLATE;

    const currentGuessEl = $<HTMLDivElement>(shadow, "#currentGuess");
    const paletteEl = $<HTMLDivElement>(shadow, "#palette");
    const historyEl = $<HTMLDivElement>(shadow, "#history");
    const messageEl = $<HTMLParagraphElement>(shadow, "#message");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const submitBtn = $<HTMLButtonElement>(shadow, "#submitBtn");
    const restartBtn = $<HTMLButtonElement>(shadow, "#restartBtn");

    let level = "normal";
    // Normal keeps the record it always had.
    const highScoreKey = (): string => (level === "normal" ? "mastermind:best-guesses" : `mastermind:best-guesses:${level}`);
    let secretCode: number[] = [];
    let currentGuess: (number | null)[] = new Array(LEVELS[level].pegs).fill(null);
    let history: GuessResult[] = [];
    let gameOver = false;

    const SAVE_ID = "mastermind";
    interface Saved { secretCode: number[]; history: GuessResult[]; currentGuess: (number | null)[]; level?: string }
    function persist(): void {
        if (gameOver) clearGame(SAVE_ID);
        else saveGame<Saved>(SAVE_ID, { secretCode, history, currentGuess, level });
    }

    function showHighScore(): void {
        const best = getHighScore(highScoreKey());
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best} guesses`;
        highScoreEl.classList.remove("is-new-record");
    }

    function buildCurrentGuessSlots(): void {
        currentGuessEl.innerHTML = "";
        for (let i = 0; i < LEVELS[level].pegs; i++) {
            const slot = document.createElement("div");
            slot.classList.add("mm-peg-slot");
            slot.dataset.index = String(i);
            slot.addEventListener("click", () => clearSlot(i));
            currentGuessEl.appendChild(slot);
        }
    }

    function buildPalette(): void {
        paletteEl.innerHTML = "";
        COLORS.slice(0, LEVELS[level].colors).forEach((color, i) => {
            const swatch = document.createElement("button");
            swatch.classList.add("mm-swatch");
            swatch.style.background = color;
            swatch.addEventListener("click", () => pickColor(i));
            paletteEl.appendChild(swatch);
        });
    }

    function renderCurrentGuess(): void {
        currentGuessEl.querySelectorAll<HTMLDivElement>(".mm-peg-slot").forEach((slot, i) => {
            const colorIndex = currentGuess[i];
            if (colorIndex === null) {
                slot.style.background = "";
                slot.classList.remove("filled");
            } else {
                slot.style.background = COLORS[colorIndex];
                slot.classList.add("filled");
            }
        });
    }

    function pickColor(colorIndex: number): void {
        if (gameOver) return;
        const nextEmpty = currentGuess.indexOf(null);
        if (nextEmpty === -1) return;
        currentGuess[nextEmpty] = colorIndex;
        renderCurrentGuess();
        persist();
    }

    function clearSlot(index: number): void {
        if (gameOver) return;
        currentGuess[index] = null;
        renderCurrentGuess();
        persist();
    }

    function evaluateGuess(guess: number[]): { black: number; white: number } {
        let black = 0;
        const secretRemaining: number[] = [];
        const guessRemaining: number[] = [];

        for (let i = 0; i < LEVELS[level].pegs; i++) {
            if (guess[i] === secretCode[i]) {
                black++;
            } else {
                secretRemaining.push(secretCode[i]);
                guessRemaining.push(guess[i]);
            }
        }

        let white = 0;
        const used = new Array(secretRemaining.length).fill(false);
        for (const g of guessRemaining) {
            const idx = secretRemaining.findIndex((s, i) => s === g && !used[i]);
            if (idx !== -1) {
                white++;
                used[idx] = true;
            }
        }

        return { black, white };
    }

    function renderHistory(): void {
        historyEl.innerHTML = "";
        history.forEach((entry) => {
            const row = document.createElement("div");
            row.classList.add("mm-history-row");

            const pegs = document.createElement("div");
            pegs.classList.add("mm-history-pegs");
            entry.code.forEach((colorIndex) => {
                const peg = document.createElement("div");
                peg.classList.add("mm-history-peg");
                peg.style.background = COLORS[colorIndex];
                pegs.appendChild(peg);
            });

            const feedback = document.createElement("div");
            feedback.classList.add("mm-feedback");
            const dots = [
                ...Array(entry.black).fill("black"),
                ...Array(entry.white).fill("white"),
                ...Array(LEVELS[level].pegs - entry.black - entry.white).fill(""),
            ];
            dots.forEach((kind) => {
                const dot = document.createElement("div");
                dot.classList.add("mm-feedback-dot");
                if (kind) dot.classList.add(kind);
                feedback.appendChild(dot);
            });

            row.appendChild(pegs);
            row.appendChild(feedback);
            historyEl.appendChild(row);
        });
    }

    function submitGuess(): void {
        if (gameOver) return;
        if (currentGuess.some((v) => v === null)) {
            messageEl.textContent = "Fill all the pegs first";
            messageEl.style.color = "var(--warning)";
            return;
        }

        const guess = currentGuess as number[];
        const { black, white } = evaluateGuess(guess);
        history.push({ code: guess, black, white });
        renderHistory();
        messageEl.textContent = "";

        if (black === LEVELS[level].pegs) {
            gameOver = true;
            reportSolve("puzzlemania", "mastermind", perfFrom(...LEVELS[level].worth, history.length), true);
            messageEl.textContent = `🎉 Cracked it in ${history.length} guesses!`;
            messageEl.style.color = "var(--success)";

            const { best, isNewRecord } = updateHighScore(highScoreKey(), history.length, "min");
            highScoreEl.textContent = isNewRecord ? `New Best: ${best} guesses!` : `Best: ${best} guesses`;
            highScoreEl.classList.toggle("is-new-record", isNewRecord);
            if (!isNewRecord) playSuccess();
        } else if (history.length >= MAX_GUESSES) {
            gameOver = true;
            reportSolve("puzzlemania", "mastermind", LEVELS[level].worth[0], false);
            const codeLabel = secretCode.map((i) => i + 1).join("-");
            messageEl.textContent = `Out of guesses! The code was ${codeLabel} (by color order).`;
            messageEl.style.color = "var(--danger)";
            playFail();
        } else {
            currentGuess = new Array(LEVELS[level].pegs).fill(null);
            renderCurrentGuess();
        }
        persist();
    }

    function newGame(): void {
        secretCode = Array.from({ length: LEVELS[level].pegs }, () => Math.floor(Math.random() * LEVELS[level].colors));
        currentGuess = new Array(LEVELS[level].pegs).fill(null);
        history = [];
        gameOver = false;
        messageEl.textContent = "";
        showHighScore();
        renderCurrentGuess();
        renderHistory();
        persist();
    }

    submitBtn.addEventListener("click", submitGuess);
    restartBtn.addEventListener("click", newGame);

    function setLevel(next: string): void {
        level = next;
        currentGuess = new Array(LEVELS[level].pegs).fill(null);
        shadow.querySelectorAll<HTMLElement>("[data-level]").forEach((b) => b.classList.toggle("active", b.dataset.level === level));
        buildCurrentGuessSlots();
        buildPalette();
    }
    shadow.querySelectorAll<HTMLElement>("[data-level]").forEach((b) => b.addEventListener("click", () => {
        setLevel(b.dataset.level!);
        newGame();
    }));

    const saved = loadGame<Saved>(SAVE_ID);
    setLevel(saved?.level && saved.level in LEVELS ? saved.level : "normal");
    if (saved && saved.secretCode?.length === LEVELS[level].pegs) {
        secretCode = saved.secretCode;
        history = saved.history;
        currentGuess = saved.currentGuess;
        showHighScore();
        renderCurrentGuess();
        renderHistory();
    } else newGame();
}
