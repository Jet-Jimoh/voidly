// The rules of chess, with nothing about drawing or thinking in them:
// castling, en passant, promotion, check, and the automatic draws. Board rows
// run 0 = rank 8 (black's back rank) to 7 = rank 1.

import type { ChessAsk, ChessReply } from "./chess-bot";

export const SIZE = 8;

export type Color = "w" | "b";
export type PieceType = "p" | "n" | "b" | "r" | "q" | "k";

export interface Piece {
    type: PieceType;
    color: Color;
}

export type Square = Piece | null;
export type Board = Square[][];

export interface Castling {
    wK: boolean;
    wQ: boolean;
    bK: boolean;
    bQ: boolean;
}

export interface GameState {
    board: Board;
    turn: Color;
    castling: Castling;
    // Square a pawn can capture into en passant this move, if any.
    enPassant: [number, number] | null;
    // Plies since the last capture or pawn move (50-move rule = 100 plies).
    halfmove: number;
}

export interface Move {
    from: [number, number];
    to: [number, number];
    promotion?: PieceType;
    castle?: "K" | "Q";
    enPassant?: boolean;
}

// Text-style (not emoji) glyphs; the same solid shapes are used for both
// sides and colored with CSS so they match the arcade theme.
export const GLYPH: Record<PieceType, string> = {
    k: "♚︎", q: "♛︎", r: "♜︎", b: "♝︎", n: "♞︎", p: "♟︎",
};

export const PIECE_NAME: Record<PieceType, string> = {
    k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn",
};

export const KNIGHT_STEPS: [number, number][] = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
export const KING_STEPS: [number, number][] = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
export const ROOK_DIRS: [number, number][] = [[-1, 0], [1, 0], [0, -1], [0, 1]];
export const BISHOP_DIRS: [number, number][] = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
export const FILES = "abcdefgh";

// ---------------------------------------------------------------------------
// Rules engine (pure functions over GameState)
// ---------------------------------------------------------------------------

export function inBounds(r: number, c: number): boolean {
    return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
}

export function opposite(color: Color): Color {
    return color === "w" ? "b" : "w";
}

export function initialState(): GameState {
    const back: PieceType[] = ["r", "n", "b", "q", "k", "b", "n", "r"];
    const board: Board = Array.from({ length: SIZE }, () => Array<Square>(SIZE).fill(null));
    for (let c = 0; c < SIZE; c++) {
        board[0][c] = { type: back[c], color: "b" };
        board[1][c] = { type: "p", color: "b" };
        board[6][c] = { type: "p", color: "w" };
        board[7][c] = { type: back[c], color: "w" };
    }
    return {
        board,
        turn: "w",
        castling: { wK: true, wQ: true, bK: true, bQ: true },
        enPassant: null,
        halfmove: 0,
    };
}

export function cloneState(s: GameState): GameState {
    return {
        board: s.board.map((row) => row.slice()),
        turn: s.turn,
        castling: { ...s.castling },
        enPassant: s.enPassant ? [s.enPassant[0], s.enPassant[1]] : null,
        halfmove: s.halfmove,
    };
}

export function findKing(board: Board, color: Color): [number, number] | null {
    for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
            const p = board[r][c];
            if (p && p.type === "k" && p.color === color) return [r, c];
        }
    }
    return null;
}

// Is (r, c) attacked by any piece of color `by`?
export function isAttacked(board: Board, r: number, c: number, by: Color): boolean {
    // Pawns attack diagonally forward; white pawns move toward row 0.
    const pawnRow = by === "w" ? r + 1 : r - 1;
    for (const dc of [-1, 1]) {
        const pc = c + dc;
        if (inBounds(pawnRow, pc)) {
            const p = board[pawnRow][pc];
            if (p && p.color === by && p.type === "p") return true;
        }
    }
    for (const [dr, dc] of KNIGHT_STEPS) {
        const nr = r + dr, nc = c + dc;
        if (inBounds(nr, nc)) {
            const p = board[nr][nc];
            if (p && p.color === by && p.type === "n") return true;
        }
    }
    for (const [dr, dc] of KING_STEPS) {
        const nr = r + dr, nc = c + dc;
        if (inBounds(nr, nc)) {
            const p = board[nr][nc];
            if (p && p.color === by && p.type === "k") return true;
        }
    }
    for (const [dr, dc] of ROOK_DIRS) {
        let nr = r + dr, nc = c + dc;
        while (inBounds(nr, nc)) {
            const p = board[nr][nc];
            if (p) {
                if (p.color === by && (p.type === "r" || p.type === "q")) return true;
                break;
            }
            nr += dr; nc += dc;
        }
    }
    for (const [dr, dc] of BISHOP_DIRS) {
        let nr = r + dr, nc = c + dc;
        while (inBounds(nr, nc)) {
            const p = board[nr][nc];
            if (p) {
                if (p.color === by && (p.type === "b" || p.type === "q")) return true;
                break;
            }
            nr += dr; nc += dc;
        }
    }
    return false;
}

export function inCheck(s: GameState, color: Color): boolean {
    const king = findKing(s.board, color);
    return king ? isAttacked(s.board, king[0], king[1], opposite(color)) : false;
}

export function pseudoMoves(s: GameState): Move[] {
    const moves: Move[] = [];
    const { board, turn } = s;
    const forward = turn === "w" ? -1 : 1;
    const startRow = turn === "w" ? 6 : 1;
    const promoRow = turn === "w" ? 0 : 7;

    const addPawnMove = (from: [number, number], to: [number, number], enPassant = false): void => {
        if (to[0] === promoRow) {
            for (const promotion of ["q", "r", "b", "n"] as PieceType[]) moves.push({ from, to, promotion });
        } else {
            moves.push(enPassant ? { from, to, enPassant } : { from, to });
        }
    };

    const slide = (r: number, c: number, dirs: [number, number][]): void => {
        for (const [dr, dc] of dirs) {
            let nr = r + dr, nc = c + dc;
            while (inBounds(nr, nc)) {
                const target = board[nr][nc];
                if (!target) {
                    moves.push({ from: [r, c], to: [nr, nc] });
                } else {
                    if (target.color !== turn) moves.push({ from: [r, c], to: [nr, nc] });
                    break;
                }
                nr += dr; nc += dc;
            }
        }
    };

    const step = (r: number, c: number, steps: [number, number][]): void => {
        for (const [dr, dc] of steps) {
            const nr = r + dr, nc = c + dc;
            if (!inBounds(nr, nc)) continue;
            const target = board[nr][nc];
            if (!target || target.color !== turn) moves.push({ from: [r, c], to: [nr, nc] });
        }
    };

    for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
            const piece = board[r][c];
            if (!piece || piece.color !== turn) continue;

            switch (piece.type) {
                case "p": {
                    const r1 = r + forward;
                    if (inBounds(r1, c) && !board[r1][c]) {
                        addPawnMove([r, c], [r1, c]);
                        const r2 = r + forward * 2;
                        if (r === startRow && !board[r2][c]) moves.push({ from: [r, c], to: [r2, c] });
                    }
                    for (const dc of [-1, 1]) {
                        const nc = c + dc;
                        if (!inBounds(r1, nc)) continue;
                        const target = board[r1][nc];
                        if (target && target.color !== turn) {
                            addPawnMove([r, c], [r1, nc]);
                        } else if (s.enPassant && s.enPassant[0] === r1 && s.enPassant[1] === nc) {
                            addPawnMove([r, c], [r1, nc], true);
                        }
                    }
                    break;
                }
                case "n": step(r, c, KNIGHT_STEPS); break;
                case "b": slide(r, c, BISHOP_DIRS); break;
                case "r": slide(r, c, ROOK_DIRS); break;
                case "q": slide(r, c, ROOK_DIRS); slide(r, c, BISHOP_DIRS); break;
                case "k": {
                    step(r, c, KING_STEPS);
                    // Castling: rights intact, squares between empty, and the
                    // king doesn't start in, pass through, or land in check.
                    const homeRow = turn === "w" ? 7 : 0;
                    if (r === homeRow && c === 4) {
                        const enemy = opposite(turn);
                        const canK = turn === "w" ? s.castling.wK : s.castling.bK;
                        const canQ = turn === "w" ? s.castling.wQ : s.castling.bQ;
                        if (canK && !board[r][5] && !board[r][6]
                            && board[r][7]?.type === "r" && board[r][7]?.color === turn
                            && !isAttacked(board, r, 4, enemy) && !isAttacked(board, r, 5, enemy) && !isAttacked(board, r, 6, enemy)) {
                            moves.push({ from: [r, 4], to: [r, 6], castle: "K" });
                        }
                        if (canQ && !board[r][3] && !board[r][2] && !board[r][1]
                            && board[r][0]?.type === "r" && board[r][0]?.color === turn
                            && !isAttacked(board, r, 4, enemy) && !isAttacked(board, r, 3, enemy) && !isAttacked(board, r, 2, enemy)) {
                            moves.push({ from: [r, 4], to: [r, 2], castle: "Q" });
                        }
                    }
                    break;
                }
            }
        }
    }
    return moves;
}

export function applyMove(s: GameState, m: Move): GameState {
    const next = cloneState(s);
    const { board } = next;
    const [fr, fc] = m.from;
    const [tr, tc] = m.to;
    const piece = board[fr][fc]!;
    const captured = board[tr][tc];

    board[tr][tc] = m.promotion ? { type: m.promotion, color: piece.color } : piece;
    board[fr][fc] = null;

    if (m.enPassant) board[fr][tc] = null;
    if (m.castle === "K") { board[fr][5] = board[fr][7]; board[fr][7] = null; }
    if (m.castle === "Q") { board[fr][3] = board[fr][0]; board[fr][0] = null; }

    // Moving the king or a rook — or capturing a rook on its home square —
    // removes the matching castling right.
    if (piece.type === "k") {
        if (piece.color === "w") { next.castling.wK = false; next.castling.wQ = false; }
        else { next.castling.bK = false; next.castling.bQ = false; }
    }
    const touch = (r: number, c: number): void => {
        if (r === 7 && c === 0) next.castling.wQ = false;
        if (r === 7 && c === 7) next.castling.wK = false;
        if (r === 0 && c === 0) next.castling.bQ = false;
        if (r === 0 && c === 7) next.castling.bK = false;
    };
    touch(fr, fc);
    touch(tr, tc);

    next.enPassant = piece.type === "p" && Math.abs(tr - fr) === 2 ? [(fr + tr) / 2, fc] : null;
    next.halfmove = piece.type === "p" || captured || m.enPassant ? 0 : s.halfmove + 1;
    next.turn = opposite(s.turn);
    return next;
}

export function legalMoves(s: GameState): Move[] {
    return pseudoMoves(s).filter((m) => !inCheck(applyMove(s, m), s.turn));
}

export function insufficientMaterial(board: Board): boolean {
    const minors: { color: Color; type: PieceType; squareColor: number }[] = [];
    for (let r = 0; r < SIZE; r++) {
        for (let c = 0; c < SIZE; c++) {
            const p = board[r][c];
            if (!p || p.type === "k") continue;
            if (p.type === "p" || p.type === "r" || p.type === "q") return false;
            minors.push({ color: p.color, type: p.type, squareColor: (r + c) % 2 });
        }
    }
    if (minors.length <= 1) return true; // K v K, K+minor v K
    // K+B v K+B with both bishops on the same square color.
    return minors.every((m) => m.type === "b") && minors.every((m) => m.squareColor === minors[0].squareColor);
}

// Repetition key: everything that makes two positions "the same" for the
// threefold rule (board, side to move, castling rights, en passant square).
export function positionKey(s: GameState): string {
    let key = "";
    for (const row of s.board) {
        for (const p of row) key += p ? (p.color === "w" ? p.type.toUpperCase() : p.type) : ".";
    }
    const c = s.castling;
    return `${key}${s.turn}${c.wK ? "K" : ""}${c.wQ ? "Q" : ""}${c.bK ? "k" : ""}${c.bQ ? "q" : ""}${s.enPassant ? s.enPassant.join(",") : "-"}`;
}

export function squareName(r: number, c: number): string {
    return `${FILES[c]}${SIZE - r}`;
}

export function isCapture(s: GameState, m: Move): boolean {
    return !!m.enPassant || !!s.board[m.to[0]][m.to[1]];
}

// ---------------------------------------------------------------------------
// Notation
// ---------------------------------------------------------------------------

export function fromFen(fen: string): GameState {
    const [rows, turn = "w", rights = "-", ep = "-", half = "0"] = fen.split(" ");
    const board: Board = rows.split("/").map((row) => [...row].flatMap((ch): Square[] => (/\d/.test(ch)
        ? Array<Square>(Number(ch)).fill(null)
        : [{ type: ch.toLowerCase() as PieceType, color: ch === ch.toLowerCase() ? "b" : "w" }])));
    return {
        board, turn: turn as Color,
        castling: { wK: rights.includes("K"), wQ: rights.includes("Q"), bK: rights.includes("k"), bQ: rights.includes("q") },
        enPassant: ep === "-" ? null : [SIZE - Number(ep[1]), FILES.indexOf(ep[0])],
        halfmove: Number(half),
    };
}

const rightsOf = (c: Castling): string => `${c.wK ? "K" : ""}${c.wQ ? "Q" : ""}${c.bK ? "k" : ""}${c.bQ ? "q" : ""}`;
const flat = (s: GameState): string => s.board.map((row) => row.map((p) => (p ? (p.color === "w" ? p.type.toUpperCase() : p.type) : ".")).join("")).join("");

export function toFen(s: GameState): string {
    const rows = s.board.map((row) => row.map((p) => (p ? (p.color === "w" ? p.type.toUpperCase() : p.type) : ".")).join("").replace(/\.+/g, (d) => String(d.length))).join("/");
    return `${rows} ${s.turn} ${rightsOf(s.castling) || "-"} ${s.enPassant ? squareName(...s.enPassant) : "-"} ${s.halfmove} 1`;
}

/** What the engine needs to know about a position. */
export function toAsk(s: GameState, history: GameState[], level: number): ChessAsk {
    return {
        board: flat(s), white: s.turn === "w", castling: rightsOf(s.castling),
        ep: s.enPassant ? s.enPassant[0] * SIZE + s.enPassant[1] : -1,
        halfmove: s.halfmove, seen: [...history, s].map((x) => flat(x) + x.turn), level,
    };
}

/** The engine's answer as one of the legal moves here. */
export function matchReply(legal: Move[], a: Pick<ChessReply, "from" | "to" | "promotion"> | null): Move | undefined {
    return a ? legal.find((m) => m.from[0] * SIZE + m.from[1] === a.from && m.to[0] * SIZE + m.to[1] === a.to && (m.promotion ?? "") === (a.promotion ?? "")) : undefined;
}

/** A move as "e2e4", or "e7e8q" for a promotion. */
export const uci = (m: Move): string => squareName(...m.from) + squareName(...m.to) + (m.promotion ?? "");
export const fromUci = (s: GameState, text: string): Move | undefined => legalMoves(s).find((m) => uci(m) === text);

/** A move the way it's written on a score sheet, like "Nxe5+". */
export function san(s: GameState, m: Move): string {
    const next = applyMove(s, m);
    const end = inCheck(next, next.turn) ? (legalMoves(next).length ? "+" : "#") : "";
    if (m.castle) return (m.castle === "K" ? "O-O" : "O-O-O") + end;
    const type = s.board[m.from[0]][m.from[1]]!.type, takes = isCapture(s, m), to = squareName(...m.to);
    if (type === "p") return `${takes ? `${FILES[m.from[1]]}x` : ""}${to}${m.promotion ? `=${m.promotion.toUpperCase()}` : ""}${end}`;
    // Say which knight (or rook...) when two of them could go there.
    const twins = legalMoves(s).filter((o) => o.to[0] === m.to[0] && o.to[1] === m.to[1] && (o.from[0] !== m.from[0] || o.from[1] !== m.from[1]) && s.board[o.from[0]][o.from[1]]!.type === type);
    const which = !twins.length ? "" : twins.every((o) => o.from[1] !== m.from[1]) ? FILES[m.from[1]] : twins.every((o) => o.from[0] !== m.from[0]) ? String(SIZE - m.from[0]) : squareName(...m.from);
    return `${type.toUpperCase()}${which}${takes ? "x" : ""}${to}${end}`;
}

export const fromSan = (s: GameState, text: string): Move | undefined => {
    const bare = text.replace(/[+#]/g, "");
    return legalMoves(s).find((m) => san(s, m).replace(/[+#]/g, "") === bare);
};

/** Why the game is over in this position, or null if it isn't. `seen` counts how often it has come up. */
export function outcome(s: GameState, seen = 1): { winner: Color | null; reason: string } | null {
    if (!legalMoves(s).length) return inCheck(s, s.turn) ? { winner: opposite(s.turn), reason: "checkmate" } : { winner: null, reason: "stalemate" };
    if (insufficientMaterial(s.board)) return { winner: null, reason: "not enough pieces left to win" };
    if (s.halfmove >= 100) return { winner: null, reason: "50 moves without a capture or pawn move" };
    if (seen >= 3) return { winner: null, reason: "the same position three times" };
    return null;
}
