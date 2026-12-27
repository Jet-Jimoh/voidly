// Player profiles: what you show other players (display name, picture, a line
// about yourself, a favourite game). Shared by the browser and the server.

/** Pictures to choose from (drawn with the app's own icon set). */
export const AVATARS = ["🦊", "🐼", "🐸", "🐯", "🦁", "🐵", "🐧", "🐙", "🦄", "🐲", "👾", "🤖", "🚀", "⚽", "🎮", "🍕", "🐱", "🐶", "🦉", "🐢"];
/** Background colours for the picture. */
export const AVATAR_COLORS = ["#7c5cff", "#ff6b6b", "#ffb84d", "#3ecf8e", "#38bdf8", "#f472b6", "#94a3b8", "#facc15"];

export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 24;
export const BIO_MAX = 80;

/** Enough to show someone anywhere: in a list, a leaderboard, the chat. */
export interface PlayerTag {
    username: string;
    /** What to show: their display name, or their username when they haven't set one. */
    name: string;
    avatar: number;
    color: number;
}

/** Your own profile, as you edit it. */
export interface PlayerProfile extends PlayerTag {
    displayName: string;
    bio: string;
    /** A game's route, e.g. "/snake", or "". */
    favorite: string;
    /** When the account was made (ms since 1970). */
    since: number;
}

/** Someone's profile card. */
export interface PublicProfile extends PlayerProfile {
    friends: number;
    /** Games they've finished, with their best time (seconds of play). */
    finishes: { game: string; secs: number }[];
    /** How many leaderboards they're on. */
    boards: number;
    /** Ids of the achievements they've earned, newest first (missing from older servers). */
    achievements?: string[];
    /** How you and they are linked. */
    link: "you" | "friends" | "incoming" | "outgoing" | "none" | "signed-out";
}

/** Tidies a display name the way the server does (spaces collapsed). */
export const tidyName = (s: string): string => s.replace(/\s+/g, " ").trim();
/** Letters (any language), numbers, spaces and a few marks. */
export const NAME_CHARS = /^[\p{L}\p{N} _.'-]+$/u;
