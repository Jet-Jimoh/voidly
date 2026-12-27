// Private chats: only the people in one can see it, and everyone in it has an
// account (nobody is anonymous). Shapes shared by the browser and the server.

import type { PlayerTag } from "./profile.model";

export interface PrivateChatView {
    id: string;
    /** The name it was given, or "" (then show who's in it). */
    title: string;
    /** Everyone in it but you. */
    others: PlayerTag[];
    /** You started it, so you can take people out. */
    owner: boolean;
    unread: number;
    lastAt: number;
    /** The newest message, for the list. */
    last?: string;
}

export interface PrivateMessage {
    id: string;
    /** Who wrote it (missing on notes like "Ada added Bo"). */
    from?: PlayerTag;
    text: string;
    at: number;
    mine?: boolean;
}

/** An open chat: who's in it now and its newest messages, oldest first. */
export interface PrivateThread {
    chat: PrivateChatView;
    messages: PrivateMessage[];
    /** There are older ones to load. */
    more: boolean;
}

export const PRIVATE_CHAT_MAX_PEOPLE = 20;
export const PRIVATE_CHAT_TITLE_MAX = 40;
