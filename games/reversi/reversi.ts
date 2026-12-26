import { $ } from "../../src/dom";
import { playSuccess, playFail, playPop } from "../../shared/sound";
import { botAt, botRating, tallyName, wireBotPicker } from "../../shared/bots";
import { reportMatch } from "../../shared/ranks";
import { openBotLine } from "../ask-bot";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { OnlineGame, takeOnlineRoom } from "../../shared/online";

const SIZE = 8;
const BOT_THINK_MS = 450;
const TALLY_KEY_PREFIX = "ai-games:reversi:tally";

type Player = 1 | 2;
type Cell = 0 | Player;
type Board = Cell[][];
type Mode = "1p" | "2p" | "online";

const DIRECTIONS: [number, number][] = [
    [-1, -1], [-1, 0], [-1, 1],
    [0, -1], [0, 1],
    [1, -1], [1, 0], [1, 1],
];

interface Tally {
    p1: number;
    p2: number;
}

const TEMPLATE = `
<div class="page-shell">
    <h1>Reversi</h1>
    <p id="modeHint">Place anywhere — lit squares show where you'd flip a line</p>
    <p id="turn">Player 1's turn</p>
    <div class="rv-board" id="board"></div>
    <p id="message"></p>
    <p id="tally">Player 1: 0 | Player 2: 0</p>
    <div class="controls-row" id="modeRow">
        <button id="mode1pBtn" class="mode-btn">1 Player</button>
        <button id="mode2pBtn" class="mode-btn">2 Player</button>
    </div>
    <div class="controls-row" id="difficultyRow"></div>
    <div class="controls-row" id="restartRow">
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
    // Online with a friend: the one who invited is black and goes first.
    let online: OnlineGame<{ r: number; c: number }> | null = null;
    let myPlayer: Player = 1;
    const line = openBotLine();

    const picker = wireBotPicker($<HTMLDivElement>(shadow, "#difficultyRow"), "reversi", () => {
        tally = loadTally();
        renderTally();
        newGame();
    });
    let tally = loadTally();

    function createEmptyBoard(): Board {
        const b = Array.from({ length: SIZE }, () => Array<Cell>(SIZE).fill(0));
        b[3][3] = 2;
        b[3][4] = 1;
        b[4][3] = 1;
        b[4][4] = 2;
        return b;
    }

    function inBounds(r: number, c: number): boolean {
        return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
    }

    function getFlips(b: Board, row: number, col: number, player: Player): [number, number][] {
        if (b[row][col] !== 0) return [];
        const opponent: Player = player === 1 ? 2 : 1;
        const allFlips: [number, number][] = [];

        for (const [dr, dc] of DIRECTIONS) {
            const line: [number, number][] = [];
            let r = row + dr;
            let c = col + dc;
            while (inBounds(r, c) && b[r][c] === opponent) {
                line.push([r, c]);
                r += dr;
                c += dc;
            }
            if (line.length > 0 && inBounds(r, c) && b[r][c] === player) {
                allFlips.push(...line);
            }
        }

        return allFlips;
    }

    // House rule: placement isn't restricted to flip-producing squares — any
    // empty square is a legal move. Flips still happen wherever they apply.
    function getEmptyCells(b: Board): [number, number][] {
        const cells: [number, number][] = [];
        for (let r = 0; r < SIZE; r++) {
            for (let c = 0; c < SIZE; c++) {
                if (b[r][c] === 0) cells.push([r, c]);
            }
        }
        return cells;
    }

    function getFlippingMoves(b: Board, player: Player): [number, number][] {
        return getEmptyCells(b).filter(([r, c]) => getFlips(b, r, c, player).length > 0);
    }

    function applyMove(b: Board, row: number, col: number, player: Player): void {
        const flips = getFlips(b, row, col, player);
        b[row][col] = player;
        flips.forEach(([r, c]) => { b[r][c] = player; });
    }

    function tallyKey(): string {
        return mode === "1p" ? `${TALLY_KEY_PREFIX}:1p:${tallyName(picker.level)}` : `${TALLY_KEY_PREFIX}:2p`;
    }

    function loadTally(): Tally {
        try {
            const raw = localStorage.getItem(tallyKey());
            if (!raw) return { p1: 0, p2: 0 };
            return JSON.parse(raw) as Tally;
        } catch {
            return { p1: 0, p2: 0 };
        }
    }

    function saveTally(): void {
        localStorage.setItem(tallyKey(), JSON.stringify(tally));
    }

    function renderTally(): void {
        tallyEl.style.display = mode === "online" ? "none" : "";
        const p1Label = mode === "1p" ? "You" : "Player 1";
        const p2Label = mode === "1p" ? botAt(picker.level).name : "Player 2";
        tallyEl.textContent = `${p1Label}: ${tally.p1} | ${p2Label}: ${tally.p2}`;
    }

    function buildBoard(): void {
        boardEl.innerHTML = "";
        for (let r = 0; r < SIZE; r++) {
            for (let c = 0; c < SIZE; c++) {
                const cell = document.createElement("div");
                cell.classList.add("rv-cell");
                cell.dataset.row = String(r);
                cell.dataset.col = String(c);

                const disc = document.createElement("div");
                disc.classList.add("rv-disc");
                cell.appendChild(disc);

                cell.addEventListener("click", () => onCellClick(r, c));
                boardEl.appendChild(cell);
            }
        }
    }

    function renderBoard(): void {
        const hintMoves = !gameOver && (mode === "2p" || (mode === "online" ? currentPlayer === myPlayer : currentPlayer === 1))
            ? getFlippingMoves(board, currentPlayer)
            : [];
        const hintSet = new Set(hintMoves.map(([r, c]) => `${r},${c}`));

        boardEl.querySelectorAll<HTMLDivElement>(".rv-cell").forEach((cell) => {
            const r = Number(cell.dataset.row);
            const c = Number(cell.dataset.col);
            const disc = cell.querySelector(".rv-disc") as HTMLDivElement;
            disc.classList.remove("p1", "p2", "hint");

            const value = board[r][c];
            if (value === 1) disc.classList.add("p1");
            else if (value === 2) disc.classList.add("p2");
            else if (hintSet.has(`${r},${c}`)) disc.classList.add("hint");
        });
    }

    function countDiscs(b: Board): { p1: number; p2: number } {
        let p1 = 0, p2 = 0;
        for (const row of b) for (const v of row) {
            if (v === 1) p1++;
            else if (v === 2) p2++;
        }
        return { p1, p2 };
    }

    function updateTurnIndicator(): void {
        if (mode === "online") {
            const who = !online?.active || gameOver ? "" : currentPlayer === myPlayer ? "Your turn" : `${online.other}'s turn`;
            turnEl.textContent = who || " ";
            online?.setStatus(who);
        } else turnEl.textContent = mode === "1p" && currentPlayer === 1
            ? "Your turn"
            : mode === "1p"
                ? `${botAt(picker.level).name} is thinking…`
                : `Player ${currentPlayer}'s turn`;
        turnEl.style.color = currentPlayer === 1 ? "#a8a29e" : "#f8fafc"; // black / white discs
    }

    function finishGame(): void {
        gameOver = true;
        clearGame(SAVE_ID);
        const { p1, p2 } = countDiscs(board);
        let winner: Player | 0;
        if (p1 > p2) winner = 1;
        else if (p2 > p1) winner = 2;
        else winner = 0;

        if (mode === "online") {
            const mine = myPlayer === 1 ? p1 : p2, theirs = myPlayer === 1 ? p2 : p1;
            messageEl.textContent = winner === 0 ? `It's a tie! ${p1}-${p2}` : winner === myPlayer ? `You win! ${mine}-${theirs}` : `${online?.other ?? "Your friend"} wins! ${theirs}-${mine}`;
            messageEl.style.color = winner === 0 ? "var(--warning)" : winner === 1 ? "#a8a29e" : "#f8fafc";
            if (winner === myPlayer) playSuccess();
            else if (winner === 0) playPop();
            else playFail();
            onlineOver();
            return;
        }
        if (mode === "1p") reportMatch("reversi", picker.level, botRating("reversi", picker.level), winner === 1 ? 1 : winner === 2 ? 0 : 0.5);
        if (winner === 0) {
            messageEl.textContent = `It's a tie! ${p1}-${p2}`;
            messageEl.style.color = "var(--warning)";
            playPop();
        } else {
            const label = mode === "1p" ? (winner === 1 ? "You" : botAt(picker.level).name) : `Player ${winner}`;
            const verb = label === "You" ? "win" : "wins";
            messageEl.textContent = `${label} ${verb}! ${p1}-${p2}`;
            messageEl.style.color = winner === 1 ? "#a8a29e" : "#f8fafc";
            if (winner === 1) tally.p1++;
            else tally.p2++;
            saveTally();
            renderTally();

            if (mode === "1p") {
                if (winner === 1) playSuccess();
                else playFail();
            } else {
                playSuccess();
            }
        }
    }

    // With unrestricted placement, the only time nobody can move is once
    // the board is completely full — that's also exactly game over.
    function advanceTurn(): void {
        if (getEmptyCells(board).length === 0) {
            finishGame();
            return;
        }

        currentPlayer = currentPlayer === 1 ? 2 : 1;
        updateTurnIndicator();
        persist();
        scheduleBot();
    }

    // A game in progress survives a reload (board, turn, mode, difficulty).
    const SAVE_ID = "reversi";
    interface Saved { board: Board; currentPlayer: Player; mode: Mode; level: number }
    function persist(): void {
        if (mode === "online") return; // the game lives on the server
        saveGame<Saved>(SAVE_ID, { board, currentPlayer, mode, level: picker.level });
    }

    function scheduleBot(): void {
        if (mode === "1p" && currentPlayer === 2 && !gameOver) {
            boardEl.classList.add("thinking");
            line.ask("reversi", { cells: board.flat(), me: 2, level: picker.level }, BOT_THINK_MS, (a) => {
                boardEl.classList.remove("thinking");
                if (!gameOver && a) playMove(a.cell >> 3, a.cell & 7);
            });
        }
    }

    function playMove(row: number, col: number): void {
        if (board[row][col] !== 0) return;
        messageEl.textContent = "";
        applyMove(board, row, col, currentPlayer);
        renderBoard();
        advanceTurn();
    }

    function onCellClick(row: number, col: number): void {
        if (gameOver) return;
        if (mode === "1p" && currentPlayer === 2) return;
        if (mode === "online") {
            if (!online?.active || currentPlayer !== myPlayer || board[row][col] !== 0) return;
            playMove(row, col);
            void online.send({ r: row, c: col }, gameOver);
            return;
        }
        playMove(row, col);
    }

    // --- Online with a friend ---

    function showLocalControls(show: boolean): void {
        $<HTMLDivElement>(shadow, "#modeRow").style.display = show ? "" : "none";
        $<HTMLDivElement>(shadow, "#restartRow").style.display = show ? "" : "none";
        if (!show) difficultyRowEl.classList.add("hidden");
    }

    function startOnline(id: string): void {
        line.cancel();
        online?.stop();
        mode = "online";
        showLocalControls(false);
        newGame();
        modeHintEl.textContent = "Online game";
        renderTally();
        online = new OnlineGame<{ r: number; c: number }>(shadow, id, "reversi", {
            onMove: ({ data }) => {
                const ok = (n: unknown): n is number => typeof n === "number" && n >= 0 && n < SIZE;
                if (!gameOver && ok(data.r) && ok(data.c)) playMove(data.r, data.c);
            },
            onRoom: (room) => {
                myPlayer = room.youHost ? 1 : 2;
                modeHintEl.textContent = `You're ${myPlayer === 1 ? "black, going first" : "white, going second"}`;
                if (room.status === "over" && !gameOver) {
                    gameOver = true;
                    messageEl.textContent = `${online?.other ?? "Your friend"} left the game.`;
                    onlineOver();
                } else if (room.status === "declined") {
                    messageEl.textContent = `${online?.other ?? "Your friend"} can't play right now.`;
                    onlineOver();
                }
                renderBoard();
                updateTurnIndicator();
            },
            onLeft: () => {
                online = null;
                showLocalControls(true);
                setMode("1p");
            },
        });
    }

    function onlineOver(): void {
        if (!online) return;
        const again = document.createElement("button");
        again.type = "button";
        again.textContent = "Rematch";
        again.addEventListener("click", async () => {
            again.disabled = true;
            const id = await online?.rematch();
            if (id) startOnline(id);
            else again.disabled = false;
        });
        online.setExtra(again);
        online.setStatus("");
    }

    // --- Game/mode lifecycle ---

    function setMode(next: Mode): void {
        line.cancel();
        mode = next;
        mode1pBtn.classList.toggle("active", mode === "1p");
        mode2pBtn.classList.toggle("active", mode === "2p");
        difficultyRowEl.classList.toggle("hidden", mode !== "1p");
        modeHintEl.textContent = mode === "1p"
            ? "You're black, going first — your opponent plays white"
            : "Place anywhere — lit squares show where you'd flip a line";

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
    const onlineRoom = takeOnlineRoom("reversi");
    if (onlineRoom) startOnline(onlineRoom);
    else if (saved && saved.board?.length && saved.mode !== "online") {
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
        // Leaving the page ends an online game (a reload doesn't get here).
        online?.quit();
    };
}
