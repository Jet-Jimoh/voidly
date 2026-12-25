import { getRecord, reportSolve } from "../../shared/ranks";
import { getHighScore, updateHighScore } from "../../shared/highscore";
import { $ } from "../../src/dom";
import { saveGame, loadGame, clearGame } from "../../shared/saved-game";

const SIZE = 4;
const HIGH_SCORE_KEY = "2048:best-score";
const SWIPE_THRESHOLD = 24;

type Direction = "left" | "right" | "up" | "down";

interface Tile {
    id: number;
    row: number;
    col: number;
    value: number;
}

interface LineCell {
    row: number;
    col: number;
}

/** Played for score, so the score itself sets what the game was worth. */
const worthOf = (score: number): number => Math.round(1400 + 320 * Math.log2(Math.max(1200, score) / 20000));

const TEMPLATE = `
<div class="page-shell">
    <h1>2048</h1>
    <p>Combine tiles with Arrow Keys or WASD — swipe works too</p>
    <p id="score">Score: 0</p>
    <p id="highScore" class="high-score">Best: --</p>
    <div class="board-2048" id="board"></div>
    <p id="message"></p>
    <div class="controls-row">
        <button id="restartBtn" class="btn-danger">New Game</button>
    </div>
</div>
`;

export function mount(shadow: ShadowRoot): () => void {
    shadow.innerHTML += TEMPLATE;

    const boardEl = $<HTMLDivElement>(shadow, "#board");
    const scoreEl = $<HTMLParagraphElement>(shadow, "#score");
    const highScoreEl = $<HTMLParagraphElement>(shadow, "#highScore");
    const messageEl = $<HTMLParagraphElement>(shadow, "#message");
    const restartBtn = $<HTMLButtonElement>(shadow, "#restartBtn");

    let tiles: Tile[] = [];
    const tileElements = new Map<number, HTMLDivElement>();
    let nextTileId = 1;
    let score = 0;
    let won = false;
    let over = false;

    function createTile(row: number, col: number, value: number): Tile {
        return { id: nextTileId++, row, col, value };
    }

    function tileAt(row: number, col: number): Tile | undefined {
        return tiles.find((t) => t.row === row && t.col === col);
    }

    function getEmptyPositions(): LineCell[] {
        const occupied = new Set(tiles.map((t) => `${t.row},${t.col}`));
        const empty: LineCell[] = [];
        for (let r = 0; r < SIZE; r++) {
            for (let c = 0; c < SIZE; c++) {
                if (!occupied.has(`${r},${c}`)) empty.push({ row: r, col: c });
            }
        }
        return empty;
    }

    function spawnRandomTile(): Tile | null {
        const empty = getEmptyPositions();
        if (empty.length === 0) return null;
        const { row, col } = empty[Math.floor(Math.random() * empty.length)];
        const tile = createTile(row, col, Math.random() < 0.9 ? 2 : 4);
        tiles.push(tile);
        return tile;
    }

    function hasAnyMerge(): boolean {
        const grid: (number | undefined)[][] = Array.from({ length: SIZE }, () => Array(SIZE).fill(undefined));
        tiles.forEach((t) => { grid[t.row][t.col] = t.value; });

        for (let r = 0; r < SIZE; r++) {
            for (let c = 0; c < SIZE; c++) {
                const v = grid[r][c];
                if (v === undefined) continue;
                if (c < SIZE - 1 && grid[r][c + 1] === v) return true;
                if (r < SIZE - 1 && grid[r + 1][c] === v) return true;
            }
        }
        return false;
    }

    function getLines(direction: Direction): LineCell[][] {
        const lines: LineCell[][] = [];

        if (direction === "left" || direction === "right") {
            for (let row = 0; row < SIZE; row++) {
                const cols = [0, 1, 2, 3];
                if (direction === "right") cols.reverse();
                lines.push(cols.map((col) => ({ row, col })));
            }
        } else {
            for (let col = 0; col < SIZE; col++) {
                const rows = [0, 1, 2, 3];
                if (direction === "down") rows.reverse();
                lines.push(rows.map((row) => ({ row, col })));
            }
        }

        return lines;
    }

    function move(direction: Direction): void {
        if (over) return;

        const lines = getLines(direction);
        let moved = false;
        let gained = 0;
        const removedIds = new Set<number>();
        const mergedIds = new Set<number>();

        for (const line of lines) {
            const lineTiles = line
                .map(({ row, col }) => tileAt(row, col))
                .filter((t): t is Tile => Boolean(t));

            const result: Tile[] = [];
            const mergedThisLine = new Set<number>();

            for (const tile of lineTiles) {
                const last = result[result.length - 1];
                if (last && last.value === tile.value && !mergedThisLine.has(last.id)) {
                    last.value *= 2;
                    mergedThisLine.add(last.id);
                    mergedIds.add(last.id);
                    gained += last.value;
                    removedIds.add(tile.id);
                } else {
                    result.push(tile);
                }
            }

            result.forEach((tile, index) => {
                const { row, col } = line[index];
                if (tile.row !== row || tile.col !== col) moved = true;
                tile.row = row;
                tile.col = col;
            });
        }

        if (!moved && removedIds.size === 0) return;

        tiles = tiles.filter((t) => !removedIds.has(t.id));
        score += gained;

        const spawned = spawnRandomTile();
        const newlySpawnedIds = new Set<number>(spawned ? [spawned.id] : []);

        render(newlySpawnedIds, mergedIds);
        checkGameState();
    }

    function checkGameState(): void {
        scoreEl.textContent = `Score: ${score}`;
        const { best, isNewRecord } = updateHighScore(HIGH_SCORE_KEY, score, "max");
        highScoreEl.textContent = isNewRecord ? `New Best: ${best}!` : `Best: ${best}`;
        highScoreEl.classList.toggle("is-new-record", isNewRecord);

        if (!won && tiles.some((t) => t.value === 2048)) {
            won = true;
            messageEl.textContent = "🎉 You reached 2048! Keep going or start a new game.";
            messageEl.style.color = "var(--success)";
        }

        if (getEmptyPositions().length === 0 && !hasAnyMerge()) {
            over = true;
            reportSolve("puzzlemania", "2048", worthOf(score), worthOf(score) >= getRecord("puzzlemania", "2048").r - 60);
            messageEl.textContent = `Game Over! Final Score: ${score}`;
            messageEl.style.color = "var(--danger)";
        }
        persist();
    }

    // The board survives a reload; a finished game is forgotten.
    const SAVE_ID = "2048";
    interface Saved { tiles: { row: number; col: number; value: number }[]; score: number; won: boolean }
    function persist(): void {
        if (over) clearGame(SAVE_ID);
        else saveGame<Saved>(SAVE_ID, { tiles: tiles.map(({ row, col, value }) => ({ row, col, value })), score, won });
    }

    function resume(saved: Saved): void {
        tiles = [];
        tileElements.clear();
        boardEl.innerHTML = "";
        renderEmptyCells();
        score = saved.score;
        won = saved.won;
        over = false;
        messageEl.textContent = "";
        for (const t of saved.tiles) tiles.push(createTile(t.row, t.col, t.value));
        render(new Set(tiles.map((t) => t.id)), new Set());
        scoreEl.textContent = `Score: ${score}`;
        const best = getHighScore(HIGH_SCORE_KEY);
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
    }

    function tileLevel(value: number): number {
        return Math.min(Math.round(Math.log2(value)), 11);
    }

    // Restarts a CSS animation on an element even if the class is already
    // present, by removing it, forcing a reflow, then re-adding it.
    function pulse(el: HTMLElement, className: string): void {
        el.classList.remove(className);
        void el.offsetWidth;
        el.classList.add(className);
    }

    function renderEmptyCells(): void {
        for (let row = 0; row < SIZE; row++) {
            for (let col = 0; col < SIZE; col++) {
                const cell = document.createElement("div");
                cell.className = "cell-bg";
                cell.style.setProperty("--row", String(row));
                cell.style.setProperty("--col", String(col));
                boardEl.appendChild(cell);
            }
        }
    }

    function render(newlySpawnedIds: Set<number>, mergedIds: Set<number>): void {
        const seen = new Set<number>();

        for (const tile of tiles) {
            seen.add(tile.id);

            let el = tileElements.get(tile.id);
            if (!el) {
                el = document.createElement("div");
                boardEl.appendChild(el);
                tileElements.set(tile.id, el);
            }

            el.className = `tile tile-lvl-${tileLevel(tile.value)}`;
            el.textContent = String(tile.value);
            el.style.setProperty("--row", String(tile.row));
            el.style.setProperty("--col", String(tile.col));

            if (newlySpawnedIds.has(tile.id)) pulse(el, "tile-new");
            if (mergedIds.has(tile.id)) pulse(el, "tile-merged");
        }

        for (const [id, el] of tileElements) {
            if (!seen.has(id)) {
                el.remove();
                tileElements.delete(id);
            }
        }
    }

    function newGame(): void {
        tiles = [];
        tileElements.clear();
        boardEl.innerHTML = "";
        renderEmptyCells();

        score = 0;
        won = false;
        over = false;
        messageEl.textContent = "";

        const first = spawnRandomTile();
        const second = spawnRandomTile();
        const initialIds = new Set<number>();
        if (first) initialIds.add(first.id);
        if (second) initialIds.add(second.id);

        render(initialIds, new Set());
        scoreEl.textContent = "Score: 0";

        const best = getHighScore(HIGH_SCORE_KEY);
        highScoreEl.textContent = best === null ? "Best: --" : `Best: ${best}`;
        highScoreEl.classList.remove("is-new-record");
        persist();
    }

    const KEY_DIRECTIONS: Record<string, Direction> = {
        ArrowLeft: "left",
        ArrowRight: "right",
        ArrowUp: "up",
        ArrowDown: "down",
        a: "left",
        d: "right",
        w: "up",
        s: "down",
    };

    function handleKeydown(event: KeyboardEvent): void {
        const direction = KEY_DIRECTIONS[event.key];
        if (direction) {
            event.preventDefault();
            move(direction);
        }
    }

    // Swipe support so the board is playable on touch screens, not just keyboard.
    let touchStartX = 0;
    let touchStartY = 0;

    function handlePointerDown(event: PointerEvent): void {
        touchStartX = event.clientX;
        touchStartY = event.clientY;
    }

    function handlePointerUp(event: PointerEvent): void {
        const dx = event.clientX - touchStartX;
        const dy = event.clientY - touchStartY;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);

        if (Math.max(absX, absY) < SWIPE_THRESHOLD) return;

        if (absX > absY) {
            move(dx > 0 ? "right" : "left");
        } else {
            move(dy > 0 ? "down" : "up");
        }
    }

    document.addEventListener("keydown", handleKeydown);
    boardEl.addEventListener("pointerdown", handlePointerDown);
    boardEl.addEventListener("pointerup", handlePointerUp);

    restartBtn.addEventListener("click", newGame);

    const saved = loadGame<Saved>(SAVE_ID);
    if (saved && saved.tiles?.length) resume(saved);
    else newGame();

    return () => {
        document.removeEventListener("keydown", handleKeydown);
    };
}
