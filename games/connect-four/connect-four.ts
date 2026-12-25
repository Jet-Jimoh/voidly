import { $ } from "../../src/dom";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { botAt, botRating, tallyName, wireBotPicker } from "../../shared/bots";
import { reportMatch } from "../../shared/ranks";
import { openBotLine } from "../ask-bot";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";

const ROWS = 6;
const COLS = 7;
const BOT_THINK_MS = 500;
const TALLY_KEY_PREFIX = "ai-games:connect-four:tally";

type Player = 1 | 2;
type Cell = 0 | Player;
type Board = Cell[][];
type Mode = "1p" | "2p";

interface Tally {
    p1: number;
    p2: number;
    draws: number;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Connect Four</h1>
    <p id="modeHint">Click a column to drop your disc</p>
    <p id="turn">Player 1's turn</p>
    <div class="c4-board" id="board"></div>
    <p id="message"></p>
    <p id="tally">Player 1: 0 | Player 2: 0 | Draws: 0</p>
    <div class="controls-row">
        <button id="mode1pBtn" class="mode-btn">1 Player</button>
        <button id="mode2pBtn" class="mode-btn">2 Player</button>
    </div>
    <div class="controls-row" id="difficultyRow"></div>
    <div class="controls-row">
        <button id="restartBtn" class="btn-danger">New Game</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const boardEl = $<HTMLDivElement>(shadow, "#board");
    const modeHintEl = $<HTMLParagraphElement>(shadow, "#modeHint");
    const turnEl = $<HTMLParagraphElement>(shadow, "#turn");
    const messageEl = $<HTMLParagraphElement>(shadow, "#message");
    const tallyEl = $<HTMLParagraphElement>(shadow, "#tally");
    const mode1pBtn = $<HTMLButtonElement>(shadow, "#mode1pBtn");
    const mode2pBtn = $<HTMLButtonElement>(shadow, "#mode2pBtn");
    const restartBtn = $<HTMLButtonElement>(shadow, "#restartBtn");
    const difficultyRowEl = $<HTMLDivElement>(shadow, "#difficultyRow");

    let board: Board = createEmptyBoard();
    let currentPlayer: Player = 1;
    let gameOver = false;
    let mode: Mode = "1p";
    const line = openBotLine();

    const picker = wireBotPicker($<HTMLDivElement>(shadow, "#difficultyRow"), "connect-four", () => {
        tally = loadTally();
        renderTally();
        newGame();
    });
    let tally = loadTally();

    function createEmptyBoard(): Board {
        return Array.from({ length: ROWS }, () => Array<Cell>(COLS).fill(0));
    }

    function tallyKey(): string {
        return mode === "1p" ? `${TALLY_KEY_PREFIX}:1p:${tallyName(picker.level)}` : `${TALLY_KEY_PREFIX}:2p`;
    }

    function loadTally(): Tally {
        try {
            const raw = localStorage.getItem(tallyKey());
            if (!raw) return { p1: 0, p2: 0, draws: 0 };
            return JSON.parse(raw) as Tally;
        } catch {
            return { p1: 0, p2: 0, draws: 0 };
        }
    }

    function saveTally(): void {
        localStorage.setItem(tallyKey(), JSON.stringify(tally));
    }

    function buildBoard(): void {
        boardEl.innerHTML = "";
        for (let r = 0; r < ROWS; r++) {
            for (let c = 0; c < COLS; c++) {
                const cell = document.createElement("div");
                cell.classList.add("c4-cell");
                cell.dataset.row = String(r);
                cell.dataset.col = String(c);

                const disc = document.createElement("div");
                disc.classList.add("c4-disc");
                cell.appendChild(disc);

                cell.addEventListener("click", () => onCellClick(c));
                boardEl.appendChild(cell);
            }
        }
    }

    // Restarts a CSS animation on an element even if the class is already
    // present, by removing it, forcing a reflow, then re-adding it.
    function pulseFall(el: HTMLElement, fallRows: number): void {
        el.style.setProperty("--fall-rows", String(fallRows));
        el.classList.remove("falling");
        void el.offsetWidth;
        el.classList.add("falling");
    }

    function renderBoard(animateRow?: number, animateCol?: number): void {
        boardEl.querySelectorAll<HTMLDivElement>(".c4-cell").forEach((cell) => {
            const r = Number(cell.dataset.row);
            const c = Number(cell.dataset.col);
            const disc = cell.querySelector(".c4-disc") as HTMLDivElement;
            disc.classList.remove("p1", "p2");

            const value = board[r][c];
            if (value === 1) disc.classList.add("p1");
            else if (value === 2) disc.classList.add("p2");

            if (r === animateRow && c === animateCol) {
                pulseFall(disc, r + 1);
            }
        });
    }

    function dropRow(b: Board, col: number): number {
        for (let r = ROWS - 1; r >= 0; r--) {
            if (b[r][col] === 0) return r;
        }
        return -1;
    }

    function countDirection(b: Board, row: number, col: number, dr: number, dc: number, player: Player): number {
        let r = row + dr;
        let c = col + dc;
        let count = 0;

        while (r >= 0 && r < ROWS && c >= 0 && c < COLS && b[r][c] === player) {
            count++;
            r += dr;
            c += dc;
        }

        return count;
    }

    function checkWin(b: Board, row: number, col: number, player: Player): boolean {
        const directions: [number, number][] = [
            [0, 1],
            [1, 0],
            [1, 1],
            [1, -1],
        ];

        return directions.some(
            ([dr, dc]) =>
                1 + countDirection(b, row, col, dr, dc, player) + countDirection(b, row, col, -dr, -dc, player) >= 4
        );
    }

    function isBoardFull(b: Board): boolean {
        return b.every((row) => row.every((v) => v !== 0));
    }

    function updateTurnIndicator(): void {
        turnEl.textContent = mode === "1p" && currentPlayer === 1
            ? "Your turn"
            : mode === "1p"
                ? `${botAt(picker.level).name} is thinking…`
                : `Player ${currentPlayer}'s turn`;
        turnEl.style.textDecoration = `underline 4px ${currentPlayer === 1 ? "#ef4444" : "#facc15"}`; // red / yellow checkers
        turnEl.style.textUnderlineOffset = "5px";
        boardEl.classList.toggle("turn-p1", currentPlayer === 1);
        boardEl.classList.toggle("turn-p2", currentPlayer === 2);
    }

    function renderTally(): void {
        const p1Label = mode === "1p" ? "You" : "Player 1";
        const p2Label = mode === "1p" ? botAt(picker.level).name : "Player 2";
        tallyEl.textContent = `${p1Label}: ${tally.p1} | ${p2Label}: ${tally.p2} | Draws: ${tally.draws}`;
    }

    function announceWin(player: Player): void {
        messageEl.textContent = mode === "1p"
            ? (player === 1 ? "You win! 🎉" : `${botAt(picker.level).name} wins!`)
            : `Player ${player} wins!`;
        messageEl.style.color = player === 1 ? "#f87171" : "#facc15";

        if (player === 1) tally.p1++;
        else tally.p2++;
        saveTally();
        renderTally();

        if (mode === "1p") {
            reportMatch("connect-four", picker.level, botRating("connect-four", picker.level), player === 1 ? 1 : 0);
            if (player === 1) playSuccess();
            else playFail();
        } else {
            playSuccess();
        }
    }

    function announceDraw(): void {
        messageEl.textContent = "It's a draw!";
        messageEl.style.color = "var(--warning)";
        tally.draws++;
        if (mode === "1p") reportMatch("connect-four", picker.level, botRating("connect-four", picker.level), 0.5);
        saveTally();
        renderTally();
        playPop();
    }

    function onCellClick(col: number): void {
        if (gameOver) return;
        if (mode === "1p" && currentPlayer === 2) return; // bot's turn, ignore human clicks
        playMove(col);
    }

    function playMove(col: number): void {
        const row = dropRow(board, col);
        if (row === -1) return;

        board[row][col] = currentPlayer;
        renderBoard(row, col);

        if (checkWin(board, row, col, currentPlayer)) {
            gameOver = true;
            clearGame(SAVE_ID);
            announceWin(currentPlayer);
            return;
        }

        if (isBoardFull(board)) {
            gameOver = true;
            clearGame(SAVE_ID);
            announceDraw();
            return;
        }

        currentPlayer = currentPlayer === 1 ? 2 : 1;
        updateTurnIndicator();
        persist();
        scheduleBot();
    }

    // A game in progress survives a reload (board, turn, mode, difficulty).
    const SAVE_ID = "connect-four";
    interface Saved { board: Board; currentPlayer: Player; mode: Mode; level: number }
    function persist(): void {
        saveGame<Saved>(SAVE_ID, { board, currentPlayer, mode, level: picker.level });
    }

    function scheduleBot(): void {
        if (mode === "1p" && currentPlayer === 2 && !gameOver) {
            boardEl.classList.add("thinking");
            line.ask("four", { cells: board.flat(), me: 2, level: picker.level }, BOT_THINK_MS, (a) => {
                boardEl.classList.remove("thinking");
                if (!gameOver && a) playMove(a.col);
            });
        }
    }

    // --- Game/mode lifecycle ---

    function setMode(newMode: Mode): void {
        line.cancel();
        mode = newMode;
        mode1pBtn.classList.toggle("active", mode === "1p");
        mode2pBtn.classList.toggle("active", mode === "2p");
        difficultyRowEl.classList.toggle("hidden", mode !== "1p");
        modeHintEl.textContent = mode === "1p"
            ? "You're red, going first — your opponent plays yellow"
            : "Click a column to drop your disc — local 2-player";

        tally = loadTally();
        renderTally();
        newGame();
    }

    function newGame(): void {
        line.cancel();
        board = createEmptyBoard();
        currentPlayer = 1;
        gameOver = false;
        messageEl.textContent = "";
        boardEl.classList.remove("thinking");
        renderBoard();
        updateTurnIndicator();
        clearGame(SAVE_ID);
    }

    restartBtn.addEventListener("click", newGame);
    mode1pBtn.addEventListener("click", () => setMode("1p"));
    mode2pBtn.addEventListener("click", () => setMode("2p"));

    buildBoard();
    const saved = loadGame<Saved>(SAVE_ID);
    if (saved && saved.board?.length) {
        setMode(saved.mode);
        picker.set(saved.level ?? picker.level);
        tally = loadTally();
        renderTally();
        board = saved.board;
        currentPlayer = saved.currentPlayer;
        renderBoard();
        updateTurnIndicator();
        persist();
        scheduleBot();
    } else setMode("1p");

    return () => {
        line.close();
    };
}
