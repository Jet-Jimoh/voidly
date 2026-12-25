/** One chat room message, as stored and as sent to the browser. */
export interface ChatMessage {
    id?: string;
    /** The poster's username, or "Anonymous" when they weren't signed in. */
    name: string;
    signedIn: boolean;
    text: string;
    /** When it was posted (ms since 1970). */
    at: number;
}

/** Longest message allowed, in characters. */
export const CHAT_MAX_LENGTH = 300;
