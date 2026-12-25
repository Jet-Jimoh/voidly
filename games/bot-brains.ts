import { chessLook, chessMove, type ChessAsk, type ChessLook, type ChessReply } from "./chess/chess-bot";
import { fourMove, type FourAsk } from "./connect-four/connect-four-bot";
import { reversiMove, type ReversiAsk } from "./reversi/reversi-bot";

export interface Questions {
    chess: [ChessAsk, ChessReply | null];
    /** A full-strength look at a position, for reviews and hints. */
    look: [{ q: ChessAsk; ms: number; depth: number }, ChessLook | null];
    four: [FourAsk, { col: number; depth: number } | null];
    reversi: [ReversiAsk, { cell: number; depth: number } | null];
}
export type BrainName = keyof Questions;

const BRAINS: { [K in BrainName]: (q: Questions[K][0]) => Questions[K][1] } = {
    chess: (q) => chessMove(q),
    look: ({ q, ms, depth }) => chessLook(q, ms, depth),
    four: (q) => fourMove(q),
    reversi: (q) => reversiMove(q),
};

export function answer<K extends BrainName>(name: K, q: Questions[K][0]): Questions[K][1] {
    return BRAINS[name](q);
}
