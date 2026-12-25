// Save/restore an in-progress puzzle or board game so it survives a page
// reload. Leaving the game for the homepage (in-app navigation) throws the
// save away, so coming back from the hub starts fresh. Each game decides what its state is and
// calls saveGame after every move; on mount it calls loadGame and, if there
// is a saved game, resumes it instead of starting fresh. clearGame when the
// game ends (win/lose) so the next visit starts a new one.
//
// Stored under "voidly-progress:" (not "ai-games:", whose numeric keys are
// synced as high scores).

const PREFIX = "voidly-progress:save:";

// Saves the game currently on screen has used; discarded when you leave it.
const touched = new Set<string>();

/** Called when a game is opened: start tracking afresh. */
export function resetTouchedSaves(): void {
    touched.clear();
}

/** Called when you navigate away from a game inside the app (not on reload). */
export function discardTouchedSaves(): void {
    for (const id of touched) clearGame(id);
    touched.clear();
}

export function saveGame<T>(id: string, state: T): void {
    touched.add(id);
    try {
        localStorage.setItem(PREFIX + id, JSON.stringify({ v: 1, at: Date.now(), state }));
    } catch {
        // storage full/unavailable: the game just won't resume
    }
}

export function loadGame<T>(id: string): T | null {
    touched.add(id);
    try {
        const raw = localStorage.getItem(PREFIX + id);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { v: number; state: T };
        return parsed && parsed.v === 1 ? parsed.state : null;
    } catch {
        return null;
    }
}

export function clearGame(id: string): void {
    try {
        localStorage.removeItem(PREFIX + id);
    } catch {
        // ignore
    }
}
