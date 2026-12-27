// Leaderboards, friends and online games: shapes shared by the browser and the server.

/** One player's best on one board. */
export interface LeaderboardRow {
    name: string;
    /** Their username (for opening their profile), avatar and colour. */
    user?: string;
    avatar?: number;
    color?: number;
    value: number;
    at: number;
    rank?: number;
}

export interface LeaderboardView {
    board: string;
    mode: "max" | "min";
    top: LeaderboardRow[];
    /** Your own place, when signed in and on the board. */
    me?: LeaderboardRow;
    players: number;
}

/** Boards with entries, and how many players are on each. */
export interface BoardSummary {
    board: string;
    players: number;
}

/**
 * Board ids: a high score key (e.g. "snake:best-score", "sudoku:best-time-sec:hard"),
 * or "done:<route>" for the fastest finish of a game with an ending (seconds of play).
 */
export const BOARD_ID = /^(done:\/[a-z0-9-]{1,40}|[a-z0-9-]{1,40}(:[A-Za-z0-9_.-]{1,40}){0,3})$/;
export const boardMode = (board: string, scoreMode: (k: string) => "max" | "min"): "max" | "min" =>
    board.startsWith("done:") ? "min" : scoreMode("ai-games:" + board);

export interface FriendView {
    /** Their username (what friend actions use). */
    name: string;
    /** What to show: their display name, or username. */
    display?: string;
    avatar?: number;
    color?: number;
    /** "friends", or a request waiting on you ("incoming") or on them ("outgoing"). */
    status: "friends" | "incoming" | "outgoing";
    online: boolean;
}

/** Games that can be played online with a friend. */
export const ONLINE_GAMES: Record<string, { label: string; path: string; coop: boolean }> = {
    "connect-four": { label: "Connect Four", path: "/connect-four", coop: false },
    reversi: { label: "Reversi", path: "/reversi", coop: false },
    chess: { label: "Chess", path: "/chess", coop: false },
    battleship: { label: "Battleship", path: "/battleship", coop: false },
    uno: { label: "Uno", path: "/uno", coop: false },
    pool: { label: "Pool", path: "/pool", coop: false },
    bowling: { label: "Bowling", path: "/bowling", coop: false },
    bullseye: { label: "Bullseye", path: "/bullseye", coop: false },
    "shuffle-soccer": { label: "Shuffle Soccer", path: "/shuffle-soccer", coop: false },
    "tank-duel": { label: "Tank Duel", path: "/tank-duel", coop: false },
    "mini-golf": { label: "Mini Golf", path: "/mini-golf", coop: false },
    fairway: { label: "Fairway", path: "/fairway", coop: false },
    sudoku: { label: "Sudoku (together)", path: "/sudoku", coop: true },
};

export interface RoomView {
    id: string;
    game: string;
    host: string;
    guest: string;
    /** You're the host (you sent the invite). */
    youHost: boolean;
    status: "invited" | "active" | "over" | "declined";
    /** Set up by the host when inviting (e.g. a Sudoku puzzle). */
    setup: string;
    /** Every move so far, in order. Each is a small JSON string. */
    moves: string[];
    /** Index into moves after which these were sent (for polling just the new ones). */
    from: number;
    /** Who made each move in `moves`: true = host. */
    byHost: boolean[];
    updatedAt: number;
    /** The other player has the game open right now. */
    otherHere: boolean;
}

/** What the corner card polls for: friend requests and game invites waiting on you. */
export interface SocialPulse {
    requests: number;
    invites: RoomView[];
    /** Private messages you haven't read (missing from an older server). */
    unread?: number;
    /** Send this back as `since` to be told as soon as something changes. */
    stamp?: number;
}
