/** One chat room message, as stored and as sent to the browser. */
export interface ChatMessage {
    id?: string;
    /** The poster's username, or "Anonymous" when they weren't signed in. */
    name: string;
    signedIn: boolean;
    /** The poster's username when signed in (name is their display name). */
    user?: string;
    text: string;
    /** When it was posted (ms since 1970). */
    at: number;
    /** You posted it (you can delete it). */
    mine?: boolean;
    /** Admins only: how many people reported it. */
    reports?: number;
}

/** What the chat room sends back when it's polled. */
export interface ChatUpdate {
    messages: ChatMessage[];
    /** Messages taken down since you last looked: remove them. */
    removed: string[];
    /** You can delete any message and mute posters. */
    admin: boolean;
}

/** Longest message allowed, in characters. */
export const CHAT_MAX_LENGTH = 300;
