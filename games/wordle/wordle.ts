import { perfFrom, reportSolve } from "../../shared/ranks";
import { $ } from "../../src/dom";
import { WORD_LIST } from "./word-list";
import { GUESS_WORDS } from "./guess-list";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";

const WORD_LENGTH = 5;
const MAX_GUESSES = 6;
const USED_WORDS_KEY = "ai-games:wordle:used-words";
const STATS_KEY = "ai-games:wordle:stats";

type LetterState = "correct" | "present" | "absent";

interface Stats {
    played: number;
    won: number;
    currentStreak: number;
    maxStreak: number;
}

const KEYBOARD_ROWS = [
    ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
    ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
    ["Z", "X", "C", "V", "B", "N", "M", "BACK"],
];

const TEMPLATE = `
<div class="page-shell">
    <h1>Wordle</h1>
    <p id="hint">Guess the 5-letter word in 6 tries</p>
    <div class="wordle-board" id="board"></div>
    <p id="message"></p>
    <div class="wordle-keyboard" id="keyboard"></div>
    <p id="stats">Played: 0 | Won: 0 | Streak: 0 | Best: 0</p>
    <div class="controls-row">
        <button id="enterBtn" class="wordle-enter-btn">Enter</button>
    </div>
    <div class="controls-row wordle-new-word-row">
        <button id="restartBtn" class="btn-danger">New Word</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const boardEl = $<HTMLDivElement>(shadow, "#board");
    const messageEl = $<HTMLParagraphElement>(shadow, "#message");
    const keyboardEl = $<HTMLDivElement>(shadow, "#keyboard");
    const statsEl = $<HTMLParagraphElement>(shadow, "#stats");
    const restartBtn = $<HTMLButtonElement>(shadow, "#restartBtn");
    const enterBtn = $<HTMLButtonElement>(shadow, "#enterBtn");

    let target = "";
    let guesses: string[] = [];
    let currentGuess = "";
    let gameOver = false;
    const keyStates = new Map<string, LetterState>();
    const keyButtons = new Map<string, HTMLButtonElement>();
    let stats = loadStats();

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

    // Picks a target word not yet used this cycle. Once every word in the
    // list has been used, the cycle resets so words start repeating again.
    function pickTargetWord(): string {
        let used = loadUsedWords();
        let available = WORD_LIST.filter((w) => !used.has(w));

        if (available.length === 0) {
            used = new Set();
            available = WORD_LIST.slice();
        }

        const word = available[Math.floor(Math.random() * available.length)];
        used.add(word);
        saveUsedWords(used);
        return word;
    }

    function evaluateGuess(guess: string): LetterState[] {
        const result: LetterState[] = new Array(WORD_LENGTH).fill("absent");
        const targetChars = target.split("");
        const guessChars = guess.split("");
        const used = new Array(WORD_LENGTH).fill(false);

        for (let i = 0; i < WORD_LENGTH; i++) {
            if (guessChars[i] === targetChars[i]) {
                result[i] = "correct";
                used[i] = true;
            }
        }

        for (let i = 0; i < WORD_LENGTH; i++) {
            if (result[i] === "correct") continue;
            const idx = targetChars.findIndex((ch, j) => ch === guessChars[i] && !used[j]);
            if (idx !== -1) {
                result[i] = "present";
                used[idx] = true;
            }
        }

        return result;
    }

    function buildBoard(): void {
        boardEl.innerHTML = "";
        for (let r = 0; r < MAX_GUESSES; r++) {
            const row = document.createElement("div");
            row.classList.add("wordle-row");
            row.dataset.row = String(r);
            for (let c = 0; c < WORD_LENGTH; c++) {
                const tile = document.createElement("div");
                tile.classList.add("wordle-tile");
                row.appendChild(tile);
            }
            boardEl.appendChild(row);
        }
    }

    function buildKeyboard(): void {
        keyboardEl.innerHTML = "";
        keyButtons.clear();

        KEYBOARD_ROWS.forEach((row) => {
            const rowEl = document.createElement("div");
            rowEl.classList.add("wordle-key-row");

            row.forEach((key) => {
                const btn = document.createElement("button");
                btn.classList.add("wordle-key");
                if (key === "BACK") btn.classList.add("wide");
                btn.textContent = key === "BACK" ? "⌫" : key;
                btn.addEventListener("click", () => handleKey(key));
                rowEl.appendChild(btn);
                if (key.length === 1) keyButtons.set(key, btn);
            });

            keyboardEl.appendChild(rowEl);
        });
    }

    function currentRowTiles(): HTMLDivElement[] {
        const row = boardEl.querySelector<HTMLDivElement>(`.wordle-row[data-row="${guesses.length}"]`)!;
        return Array.from(row.querySelectorAll<HTMLDivElement>(".wordle-tile"));
    }

    function updateCurrentRow(): void {
        const tiles = currentRowTiles();
        tiles.forEach((tile, i) => {
            tile.textContent = currentGuess[i] ?? "";
        });
    }

    function shakeCurrentRow(): void {
        const row = boardEl.querySelector<HTMLDivElement>(`.wordle-row[data-row="${guesses.length}"]`)!;
        row.classList.remove("shake");
        void row.offsetWidth;
        row.classList.add("shake");
    }

    function recordKeyStates(guess: string, states: LetterState[]): void {
        const priority: Record<LetterState, number> = { absent: 0, present: 1, correct: 2 };
        guess.split("").forEach((letter, i) => {
            const state = states[i];
            const existing = keyStates.get(letter);
            if (!existing || priority[state] > priority[existing]) {
                keyStates.set(letter, state);
                const btn = keyButtons.get(letter);
                if (btn) {
                    btn.classList.remove("correct", "present", "absent");
                    btn.classList.add(state);
                }
            }
        });
    }

    function recordResult(didWin: boolean): void {
        stats.played++;
        reportSolve("puzzlemania", "wordle", didWin ? perfFrom(1200, 4, guesses.length) : 1100, didWin);
        if (didWin) {
            stats.won++;
            stats.currentStreak++;
            stats.maxStreak = Math.max(stats.maxStreak, stats.currentStreak);
        } else {
            stats.currentStreak = 0;
        }
        saveStats();
        renderStats();
    }

    function submitGuess(): void {
        if (gameOver) return;

        if (currentGuess.length !== WORD_LENGTH) {
            shakeCurrentRow();
            return;
        }

        if (!GUESS_WORDS.has(currentGuess)) {
            messageEl.textContent = "Not in word list";
            messageEl.style.color = "var(--danger)";
            shakeCurrentRow();
            return;
        }

        const states = evaluateGuess(currentGuess);
        const tiles = currentRowTiles();
        const guessIndex = guesses.length;
        const guessWord = currentGuess;

        states.forEach((state, i) => {
            setTimeout(() => {
                tiles[i].classList.remove("flip");
                void tiles[i].offsetWidth;
                tiles[i].classList.add(state, "flip");
            }, i * 250);
        });

        guesses.push(guessWord);
        currentGuess = "";
        messageEl.textContent = "";
        const finished = guessWord === target || guesses.length === MAX_GUESSES;
        if (finished) clearGame(SAVE_ID);
        else persist();

        setTimeout(() => {
            recordKeyStates(guessWord, states);

            if (guessWord === target) {
                gameOver = true;
                messageEl.textContent = `🎉 Solved in ${guessIndex + 1}/${MAX_GUESSES}!`;
                messageEl.style.color = "var(--success)";
                recordResult(true);
            } else if (guesses.length === MAX_GUESSES) {
                gameOver = true;
                messageEl.textContent = `Out of guesses! The word was ${target}.`;
                messageEl.style.color = "var(--danger)";
                recordResult(false);
            }
        }, WORD_LENGTH * 250 + 100);
    }

    function handleKey(key: string): void {
        if (gameOver) return;

        if (key === "ENTER") {
            submitGuess();
        } else if (key === "BACK") {
            currentGuess = currentGuess.slice(0, -1);
            updateCurrentRow();
            persist();
        } else if (currentGuess.length < WORD_LENGTH) {
            currentGuess += key;
            updateCurrentRow();
            persist();
        }
    }

    // A puzzle in progress survives a reload: the word, guesses, and what's typed.
    const SAVE_ID = "wordle";
    function persist(): void {
        if (!gameOver) saveGame(SAVE_ID, { target, guesses, current: currentGuess });
    }

    function resume(saved: { target: string; guesses: string[]; current: string }): void {
        target = saved.target;
        guesses = [];
        currentGuess = "";
        gameOver = false;
        messageEl.textContent = "";
        keyStates.clear();
        buildBoard();
        keyButtons.forEach((btn) => btn.classList.remove("correct", "present", "absent"));
        renderStats();
        // Replay the guesses without the flip animation.
        for (const g of saved.guesses) {
            currentGuess = g;
            updateCurrentRow();
            const states = evaluateGuess(g);
            currentRowTiles().forEach((tile, i) => tile.classList.add(states[i]));
            guesses.push(g);
            recordKeyStates(g, states);
        }
        currentGuess = saved.current ?? "";
        updateCurrentRow();
    }

    function handlePhysicalKeydown(event: KeyboardEvent): void {
        if (event.key === "Enter") {
            handleKey("ENTER");
        } else if (event.key === "Backspace") {
            handleKey("BACK");
        } else if (/^[a-zA-Z]$/.test(event.key)) {
            handleKey(event.key.toUpperCase());
        }
    }

    function newGame(): void {
        target = pickTargetWord();
        guesses = [];
        currentGuess = "";
        gameOver = false;
        messageEl.textContent = "";
        keyStates.clear();

        buildBoard();
        keyButtons.forEach((btn) => btn.classList.remove("correct", "present", "absent"));
        renderStats();
        persist();
    }

    document.addEventListener("keydown", handlePhysicalKeydown);
    restartBtn.addEventListener("click", newGame);
    enterBtn.addEventListener("click", () => handleKey("ENTER"));

    buildKeyboard();
    const saved = loadGame<{ target: string; guesses: string[]; current: string }>(SAVE_ID);
    if (saved && saved.target && saved.guesses.length < MAX_GUESSES && !saved.guesses.includes(saved.target)) resume(saved);
    else newGame();

    return () => {
        document.removeEventListener("keydown", handlePhysicalKeydown);
    };
}
