// Feedback players send from the menu. Only admins can read it.

export const FEEDBACK_MAX_LENGTH = 1500;

export interface FeedbackItem {
    id?: string;
    text: string;
    /** Username of whoever sent it, or null when they weren't signed in. */
    from: string | null;
    /** The page they were on (e.g. "/snake"). */
    page: string;
    at: number;
    /** An admin has dealt with it. */
    done?: boolean;
}

/** What GET /feedback sends: the inbox for admins, nothing for everyone else. */
export interface FeedbackInbox {
    admin: boolean;
    items: FeedbackItem[];
    open: number;
}
