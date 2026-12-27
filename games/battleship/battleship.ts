import { $ } from "../../src/dom";
import { playSuccess, playFail } from "../../shared/sound";
import { botAt, botRating, tallyName, wireBotPicker } from "../../shared/bots";
import { reportMatch } from "../../shared/ranks";
import { pickShot, type Seen } from "./battleship-bot";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";
import { takeOnlineRoom } from "../../shared/online";
import { OnlineMatch, seeded } from "../../shared/online-match";

const SIZE = 10;
const SHIP_SIZES = [5, 4, 3, 3, 2];
const TALLY_KEY_PREFIX = "ai-games:battleship:tally";
const BOT_MOVE_MS = 500;

type CellState = "empty" | "ship" | "hit" | "miss" | "sunk";

interface Ship {
    size: number;
    cells: [number, number][];
    hits: Set<string>;
}

interface Fleet {
    grid: CellState[][];
    ships: Ship[];
}

interface Tally {
    wins: number;
    losses: number;
}

const TEMPLATE = `
<div class="page-shell" data-no-fit>
    <h1>Battleship</h1>
    <p>Click a cell on Enemy Waters to fire — sink the whole fleet first</p>
    <p id="tally">Wins: 0 | Losses: 0</p>
    <div class="bs-boards">
        <div class="bs-board-wrap">
            <h2>Your Fleet</h2>
            <div class="bs-board" id="playerBoard"></div>
        </div>
        <div class="bs-board-wrap">
            <h2>Enemy Waters</h2>
            <div class="bs-board enemy" id="enemyBoard"></div>
        </div>
    </div>
    <p id="message"></p>
    <div class="controls-row" id="difficultyRow"></div>
    <div class="controls-row">
        <button id="restartBtn" class="btn-danger">New Game</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const playerBoardEl = $<HTMLDivElement>(shadow, "#playerBoard");
    const enemyBoardEl = $<HTMLDivElement>(shadow, "#enemyBoard");
    const messageEl = $<HTMLParagraphElement>(shadow, "#message");
    const tallyEl = $<HTMLParagraphElement>(shadow, "#tally");
    const restartBtn = $<HTMLButtonElement>(shadow, "#restartBtn");

    let playerFleet: Fleet;
    let botFleet: Fleet;
    let gameOver = false;
    let playerTurn = true;
    let botTimer: ReturnType<typeof setTimeout> | null = null;
    // Online with a friend: every shot so far, by each player, as row * 10 + column.
    let match: OnlineMatch<never, { s: [number[], number[]] }> | null = null;
    let waters = ""; // what both fleets are laid out from
    let shots: [number[], number[]] = [[], []];

    const picker = wireBotPicker($<HTMLDivElement>(shadow, "#difficultyRow"), "battleship", () => {
        tally = loadTally();
        renderTally();
        newGame();
    });
    let tally = loadTally();

    function tallyKey(): string {
        return `${TALLY_KEY_PREFIX}:${tallyName(picker.level)}`;
    }

    function loadTally(): Tally {
        try {
            const raw = localStorage.getItem(tallyKey());
            if (!raw) return { wins: 0, losses: 0 };
            return JSON.parse(raw) as Tally;
        } catch {
            return { wins: 0, losses: 0 };
        }
    }

    function saveTally(): void {
        localStorage.setItem(tallyKey(), JSON.stringify(tally));
    }

    function renderTally(): void {
        tallyEl.textContent = `Wins: ${tally.wins} | Losses: ${tally.losses}`;
    }

    function createEmptyGrid(): CellState[][] {
        return Array.from({ length: SIZE }, () => Array<CellState>(SIZE).fill("empty"));
    }

    function placeFleetRandomly(rand: () => number = Math.random): Fleet {
        const grid = createEmptyGrid();
        const ships: Ship[] = [];

        for (const size of SHIP_SIZES) {
            let placed = false;
            while (!placed) {
                const horizontal = rand() < 0.5;
                const row = Math.floor(rand() * SIZE);
                const col = Math.floor(rand() * SIZE);
                const cells: [number, number][] = [];
                let valid = true;

                for (let i = 0; i < size; i++) {
                    const r = horizontal ? row : row + i;
                    const c = horizontal ? col + i : col;
                    if (r >= SIZE || c >= SIZE || grid[r][c] !== "empty") {
                        valid = false;
                        break;
                    }
                    cells.push([r, c]);
                }

                if (valid) {
                    cells.forEach(([r, c]) => { grid[r][c] = "ship"; });
                    ships.push({ size, cells, hits: new Set() });
                    placed = true;
                }
            }
        }

        return { grid, ships };
    }

    function fireAt(fleet: Fleet, row: number, col: number): "hit" | "miss" | "sunk" | "already" {
        const state = fleet.grid[row][col];
        if (state === "hit" || state === "miss" || state === "sunk") return "already";

        if (state === "ship") {
            fleet.grid[row][col] = "hit";
            const ship = fleet.ships.find((s) => s.cells.some(([r, c]) => r === row && c === col))!;
            ship.hits.add(`${row},${col}`);
            if (ship.hits.size === ship.size) {
                ship.cells.forEach(([r, c]) => { fleet.grid[r][c] = "sunk"; });
                return "sunk";
            }
            return "hit";
        }

        fleet.grid[row][col] = "miss";
        return "miss";
    }

    function isFleetSunk(fleet: Fleet): boolean {
        return fleet.ships.every((s) => s.hits.size === s.size);
    }

    function buildBoard(el: HTMLDivElement, onClick?: (row: number, col: number) => void): void {
        el.innerHTML = "";
        for (let r = 0; r < SIZE; r++) {
            for (let c = 0; c < SIZE; c++) {
                const cell = document.createElement("div");
                cell.classList.add("bs-cell");
                cell.dataset.row = String(r);
                cell.dataset.col = String(c);
                if (onClick) cell.addEventListener("click", () => onClick(r, c));
                el.appendChild(cell);
            }
        }
    }

    function renderFleet(el: HTMLDivElement, fleet: Fleet, revealShips: boolean): void {
        el.querySelectorAll<HTMLDivElement>(".bs-cell").forEach((cell) => {
            const r = Number(cell.dataset.row);
            const c = Number(cell.dataset.col);
            const state = fleet.grid[r][c];

            cell.className = "bs-cell";
            cell.textContent = "";

            if (state === "hit") {
                cell.classList.add("hit");
                cell.textContent = "✹";
            } else if (state === "miss") {
                cell.classList.add("miss");
                cell.textContent = "•";
            } else if (state === "sunk") {
                cell.classList.add("sunk");
                cell.textContent = "✹";
            } else if (state === "ship" && revealShips) {
                cell.classList.add("ship");
            }
        });
    }

    function renderAll(): void {
        renderFleet(playerBoardEl, playerFleet, true);
        renderFleet(enemyBoardEl, botFleet, false);
    }

    // A battle in progress survives a reload: both fleets, shots and turn.
    const SAVE_ID = "battleship";
    type SavedFleet = { grid: CellState[][]; ships: { size: number; cells: [number, number][]; hits: string[] }[] };
    interface Saved { player: SavedFleet; bot: SavedFleet; playerTurn: boolean; level: number }
    const packFleet = (f: Fleet): SavedFleet => ({ grid: f.grid, ships: f.ships.map((sh) => ({ size: sh.size, cells: sh.cells, hits: [...sh.hits] })) });
    const unpackFleet = (f: SavedFleet): Fleet => ({ grid: f.grid, ships: f.ships.map((sh) => ({ size: sh.size, cells: sh.cells, hits: new Set(sh.hits) })) });
    function persist(): void {
        if (match) return; // the game lives on the server
        if (gameOver) return clearGame(SAVE_ID);
        saveGame<Saved>(SAVE_ID, { player: packFleet(playerFleet), bot: packFleet(botFleet), playerTurn, level: picker.level });
    }

    function endGame(playerWon: boolean): void {
        gameOver = true;
        clearGame(SAVE_ID);
        if (botTimer) clearTimeout(botTimer);
        reportMatch("battleship", picker.level, botRating("battleship", picker.level), playerWon ? 1 : 0);

        if (playerWon) {
            tally.wins++;
            messageEl.textContent = "🎉 You sank the enemy fleet!";
            messageEl.style.color = "var(--success)";
            playSuccess();
        } else {
            tally.losses++;
            messageEl.textContent = `💥 ${botAt(picker.level).name} destroyed your fleet.`;
            messageEl.style.color = "var(--danger)";
            playFail();
        }
        saveTally();
        renderTally();
        renderFleet(playerBoardEl, playerFleet, true);
        renderFleet(enemyBoardEl, botFleet, true);
    }

    // --- Online with a friend ---

    /** Lays both fleets out afresh and plays every shot so far onto them. */
    function layOut(): void {
        const fleets = [0, 1].map((p) => placeFleetRandomly(seeded(`${waters}:${p}`)));
        shots.forEach((list, by) => list.forEach((n) => fireAt(fleets[1 - by], Math.floor(n / SIZE), n % SIZE)));
        playerFleet = fleets[match!.you];
        botFleet = fleets[1 - match!.you];
    }
    const toFire = (): 0 | 1 => (shots[0].length > shots[1].length ? 1 : 0);

    function onlineTurn(note = ""): void {
        playerTurn = match!.yours(toFire());
        match!.status(toFire());
        if (gameOver) return;
        messageEl.textContent = `${note ? note + " " : ""}${toFire() === match!.you ? "Your turn: fire at Enemy Waters." : `${match!.other} is aiming…`}`;
        messageEl.style.color = "var(--text-secondary)";
    }

    function onlineEnd(won: boolean): void {
        gameOver = true;
        messageEl.textContent = won ? `🎉 You sank ${match!.other}'s fleet!` : `💥 ${match!.other} sank your fleet.`;
        messageEl.style.color = won ? "var(--success)" : "var(--danger)";
        if (won) playSuccess();
        else playFail();
        renderFleet(playerBoardEl, playerFleet, true);
        renderFleet(enemyBoardEl, botFleet, true);
    }

    function startOnline(id: string): void {
        match = new OnlineMatch<never, { s: [number[], number[]] }>(shadow, id, "battleship", {
            start: (rand) => {
                waters = String(rand());
                shots = [[], []];
                gameOver = false;
                layOut();
                renderAll();
                onlineTurn();
            },
            state: ({ s: all }, over) => {
                shots = [[...all[0]], [...all[1]]];
                layOut();
                renderAll();
                if (over) return onlineEnd(isFleetSunk(botFleet));
                const last = shots[1 - match!.you].slice(-1)[0];
                const cell = last === undefined ? "" : playerFleet.grid[Math.floor(last / SIZE)][last % SIZE];
                onlineTurn(cell === "sunk" ? `${match!.other} sank one of your ships!` : cell === "hit" ? `${match!.other} hit you!` : cell === "miss" ? `${match!.other} missed.` : "");
            },
            changed: () => { playerTurn = !gameOver && match!.yours(toFire()); match!.status(toFire()); },
            stopped: (text) => {
                gameOver = true;
                messageEl.textContent = text;
                messageEl.style.color = "var(--text-secondary)";
            },
            left: () => {
                match = null;
                newGame();
            },
        }, [tallyEl, $<HTMLDivElement>(shadow, "#difficultyRow"), restartBtn.parentElement!]);
    }

    function botMove(): void {
        // The bot only gets to know what a human opponent would.
        const seen = playerFleet.grid.map((row) => row.map((s): Seen => (s === "ship" || s === "empty" ? "unknown" : s)));
        const afloat = playerFleet.ships.filter((s) => s.hits.size < s.size).map((s) => s.size);
        const [r, c] = pickShot(seen, afloat, picker.level);
        fireAt(playerFleet, r, c);

        renderAll();

        if (isFleetSunk(playerFleet)) {
            endGame(false);
            return;
        }

        playerTurn = true;
        messageEl.textContent = "Your turn — fire at Enemy Waters";
        messageEl.style.color = "var(--text-secondary)";
        persist();
    }

    function onEnemyCellClick(row: number, col: number): void {
        if (gameOver || !playerTurn) return;

        const result = fireAt(botFleet, row, col);
        if (result === "already") return;

        renderAll();

        if (result === "sunk") {
            messageEl.textContent = "You sank a ship!";
            messageEl.style.color = "var(--success)";
        } else if (result === "hit") {
            messageEl.textContent = "Hit!";
            messageEl.style.color = "var(--warning)";
        } else {
            messageEl.textContent = "Miss.";
            messageEl.style.color = "var(--text-secondary)";
        }

        if (match) {
            shots[match.you].push(row * SIZE + col);
            const won = isFleetSunk(botFleet);
            const note = messageEl.textContent ?? "";
            match.settled({ s: shots }, toFire(), won);
            if (won) onlineEnd(true);
            else onlineTurn(note);
            return;
        }

        if (isFleetSunk(botFleet)) {
            endGame(true);
            return;
        }

        playerTurn = false;
        persist();
        botTimer = setTimeout(botMove, BOT_MOVE_MS);
    }

    function newGame(): void {
        if (botTimer) clearTimeout(botTimer);
        playerFleet = placeFleetRandomly();
        botFleet = placeFleetRandomly();
        gameOver = false;
        playerTurn = true;
        messageEl.textContent = "Your turn — fire at Enemy Waters";
        messageEl.style.color = "var(--text-secondary)";
        renderAll();
        persist();
    }

    restartBtn.addEventListener("click", newGame);

    buildBoard(playerBoardEl);
    buildBoard(enemyBoardEl, onEnemyCellClick);
    renderTally();
    const room = takeOnlineRoom("battleship");
    const saved = room ? null : loadGame<Saved>(SAVE_ID);
    if (room) startOnline(room);
    else if (saved && saved.player?.grid) {
        playerFleet = unpackFleet(saved.player);
        botFleet = unpackFleet(saved.bot);
        playerTurn = saved.playerTurn;
        picker.set(saved.level ?? picker.level);
        tally = loadTally();
        renderTally();
        gameOver = false;
        messageEl.textContent = playerTurn ? "Your turn — fire at Enemy Waters" : `${botAt(picker.level).name} is aiming…`;
        messageEl.style.color = "var(--text-secondary)";
        renderAll();
        if (!playerTurn) botTimer = setTimeout(botMove, BOT_MOVE_MS);
    } else newGame();

    return () => {
        match?.quit();
        if (botTimer) clearTimeout(botTimer);
    };
}
