import { reportSolve } from "../../shared/ranks";
import { $ } from "../../src/dom";
import { WORD_LIST } from "../wordle/word-list";
import { bubblyCircle, radialGradient, setupResponsiveCanvas, CANVAS_COLORS } from "../../shared/canvas-theme";
import { playSuccess, playFail } from "../../shared/sound";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";

const MAX_WRONG = 6;
const USED_WORDS_KEY = "ai-games:hangman:used-words";
const STATS_KEY = "ai-games:hangman:stats";
const CANVAS_SIZE = 200;

const KEYBOARD_ROWS = [
    ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
    ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
    ["Z", "X", "C", "V", "B", "N", "M"],
];

interface Stats {
    played: number;
    won: number;
    currentStreak: number;
    maxStreak: number;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Hangman</h1>
    <p>Guess the word one letter at a time before the drawing is complete</p>
    <div class="hm-canvas-wrap">
        <canvas id="gameCanvas" width="200" height="200"></canvas>
    </div>
    <p id="word"></p>
    <p id="message"></p>
    <div class="hm-keyboard" id="keyboard"></div>
    <p id="stats">Played: 0 | Won: 0 | Streak: 0 | Best: 0</p>
    <div class="controls-row">
        <button id="restartBtn" class="btn-danger">New Word</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const canvas = $<HTMLCanvasElement>(shadow, "#gameCanvas");
    const { ctx, destroy: destroyCanvas } = setupResponsiveCanvas(canvas, CANVAS_SIZE, CANVAS_SIZE, () => drawHangman());
    const wordEl = $<HTMLParagraphElement>(shadow, "#word");
    const messageEl = $<HTMLParagraphElement>(shadow, "#message");
    const keyboardEl = $<HTMLDivElement>(shadow, "#keyboard");
    const statsEl = $<HTMLParagraphElement>(shadow, "#stats");
    const restartBtn = $<HTMLButtonElement>(shadow, "#restartBtn");

    let word = "";
    let guessedLetters = new Set<string>();
    let wrongCount = 0;
    let gameOver = false;
    let stats = loadStats();
    const keyButtons = new Map<string, HTMLButtonElement>();

    function loadStats(): Stats {
        try {
            const raw = localStorage.getItem(STATS_KEY);
            if (!raw) return { played: 0, won: 0, currentStreak: 0, maxStreak: 0 };
            return JSON.parse(raw) as Stats;
        } catch {
            return { played: 0, won: 0, currentStreak: 0, maxStreak: 0 };
        }
    }

    function saveStats(): void {
        localStorage.setItem(STATS_KEY, JSON.stringify(stats));
    }

    function renderStats(): void {
        statsEl.textContent = `Played: ${stats.played} | Won: ${stats.won} | Streak: ${stats.currentStreak} | Best: ${stats.maxStreak}`;
    }

    function loadUsedWords(): Set<string> {
        try {
            const raw = localStorage.getItem(USED_WORDS_KEY);
            if (!raw) return new Set();
            return new Set(JSON.parse(raw) as string[]);
        } catch {
            return new Set();
        }
    }

    function saveUsedWords(used: Set<string>): void {
        localStorage.setItem(USED_WORDS_KEY, JSON.stringify([...used]));
    }

    function pickWord(): string {
        let used = loadUsedWords();
        let available = WORD_LIST.filter((w) => !used.has(w));

        if (available.length === 0) {
            used = new Set();
            available = WORD_LIST.slice();
        }

        const chosen = available[Math.floor(Math.random() * available.length)];
        used.add(chosen);
        saveUsedWords(used);
        return chosen;
    }

    function drawHangman(): void {
        ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

        ctx.strokeStyle = CANVAS_COLORS.purpleLight;
        ctx.lineWidth = 6;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";

        ctx.beginPath();
        ctx.moveTo(10, 190);
        ctx.lineTo(90, 190);
        ctx.moveTo(30, 190);
        ctx.lineTo(30, 10);
        ctx.lineTo(120, 10);
        ctx.lineTo(120, 30);
        ctx.stroke();

        ctx.strokeStyle = CANVAS_COLORS.pink;
        ctx.lineWidth = 5;

        if (wrongCount >= 1) {
            bubblyCircle(ctx, 120, 50, 20, {
                fill: radialGradient(ctx, 120, 50, 20, "#e0fbff", CANVAS_COLORS.cyan),
                lineWidth: 4,
            });
        }
        if (wrongCount >= 2) {
            ctx.beginPath();
            ctx.moveTo(120, 70);
            ctx.lineTo(120, 130);
            ctx.stroke();
        }
        if (wrongCount >= 3) {
            ctx.beginPath();
            ctx.moveTo(120, 90);
            ctx.lineTo(95, 110);
            ctx.stroke();
        }
        if (wrongCount >= 4) {
            ctx.beginPath();
            ctx.moveTo(120, 90);
            ctx.lineTo(145, 110);
            ctx.stroke();
        }
        if (wrongCount >= 5) {
            ctx.beginPath();
            ctx.moveTo(120, 130);
            ctx.lineTo(100, 165);
            ctx.stroke();
        }
        if (wrongCount >= 6) {
            ctx.beginPath();
            ctx.moveTo(120, 130);
            ctx.lineTo(140, 165);
            ctx.stroke();
        }
    }

    function renderWord(): void {
        wordEl.textContent = word
            .split("")
            .map((ch) => (guessedLetters.has(ch) ? ch : "_"))
            .join(" ");
    }

    function buildKeyboard(): void {
        keyboardEl.innerHTML = "";
        keyButtons.clear();

        KEYBOARD_ROWS.forEach((row) => {
            const rowEl = document.createElement("div");
            rowEl.classList.add("hm-key-row");

            row.forEach((letter) => {
                const btn = document.createElement("button");
                btn.classList.add("hm-key");
                btn.textContent = letter;
                btn.addEventListener("click", () => guessLetter(letter));
                rowEl.appendChild(btn);
                keyButtons.set(letter, btn);
            });

            keyboardEl.appendChild(rowEl);
        });
    }

    function recordResult(didWin: boolean): void {
        stats.played++;
        // Every body part left undrawn makes the save worth more.
        reportSolve("puzzlemania", "hangman", didWin ? 900 + (MAX_WRONG - wrongCount) * 130 : 1000, didWin);
        if (didWin) {
            stats.won++;
            stats.currentStreak++;
            stats.maxStreak = Math.max(stats.maxStreak, stats.currentStreak);
            playSuccess();
        } else {
            stats.currentStreak = 0;
            playFail();
        }
        saveStats();
        renderStats();
    }

    function guessLetter(letter: string): void {
        if (gameOver || guessedLetters.has(letter)) return;

        guessedLetters.add(letter);
        const btn = keyButtons.get(letter);

        if (!word.includes(letter)) {
            wrongCount++;
            btn?.classList.add("wrong");
            drawHangman();

            if (wrongCount >= MAX_WRONG) {
                gameOver = true;
                messageEl.textContent = `Out of guesses! The word was ${word}.`;
                messageEl.style.color = "var(--danger)";
                recordResult(false);
            }
        } else {
            btn?.classList.add("correct");
            renderWord();

            if ([...word].every((ch) => guessedLetters.has(ch))) {
                gameOver = true;
                messageEl.textContent = "🎉 You saved them!";
                messageEl.style.color = "var(--success)";
                recordResult(true);
            }
        }

        if (btn) btn.disabled = true;
        persist();
    }

    // The word and guesses so far survive a reload.
    const SAVE_ID = "hangman";
    function persist(): void {
        if (gameOver) clearGame(SAVE_ID);
        else saveGame(SAVE_ID, { word, guessed: [...guessedLetters] });
    }

    function handlePhysicalKeydown(event: KeyboardEvent): void {
        if (/^[a-zA-Z]$/.test(event.key)) {
            guessLetter(event.key.toUpperCase());
        }
    }

    function newGame(): void {
        word = pickWord();
        guessedLetters = new Set();
        wrongCount = 0;
        gameOver = false;
        messageEl.textContent = "";

        buildKeyboard();
        renderWord();
        drawHangman();
        renderStats();
        persist();
    }

    document.addEventListener("keydown", handlePhysicalKeydown);
    restartBtn.addEventListener("click", newGame);

    const saved = loadGame<{ word: string; guessed: string[] }>(SAVE_ID);
    if (saved && saved.word) {
        word = saved.word;
        guessedLetters = new Set();
        wrongCount = 0;
        gameOver = false;
        buildKeyboard();
        renderStats();
        // Replay the guesses so the keyboard, word and drawing all match.
        for (const letter of saved.guessed) guessLetter(letter);
        renderWord();
        drawHangman();
    } else newGame();

    return () => {
        document.removeEventListener("keydown", handlePhysicalKeydown);
        destroyCanvas();
    };
}
