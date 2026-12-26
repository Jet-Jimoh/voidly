// Account state, built on top of api.ts. Sign-in is always optional — when
// signed out, nothing here is exercised and the app behaves exactly as it
// did before accounts existed (see shared/highscore.ts, shared/recent-games.ts).

import { apiFetch, setToken, getToken } from "./api";
import type { UserAuth } from "../model/auth.model";

const USER_KEY = "ai-games:auth-user";
/** What the server says when the signed-in account no longer exists (see AuthService.login). */
const ACCOUNT_GONE = "username or password incorrect";

export interface StoredUser {
    oid: string;
    username: string;
}

const authEvents = new EventTarget();

export function onAuthChange(callback: () => void): void {
    authEvents.addEventListener("change", callback);
}

function emitAuthChange(): void {
    authEvents.dispatchEvent(new Event("change"));
}

function loadUser(): StoredUser | null {
    try {
        const raw = localStorage.getItem(USER_KEY);
        return raw ? (JSON.parse(raw) as StoredUser) : null;
    } catch {
        return null;
    }
}

function persistUser(user: StoredUser | null): void {
    try {
        if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
        else localStorage.removeItem(USER_KEY);
    } catch {
        // localStorage unavailable — falls back to session-only auth state
    }
}

export function getCurrentUser(): StoredUser | null {
    return getToken() ? loadUser() : null;
}

export function isSignedIn(): boolean {
    return getCurrentUser() !== null;
}

function applyAuthResult(data: UserAuth): void {
    setToken(data.token ?? null);
    persistUser({ oid: data.oid as string, username: data.username });
    emitAuthChange();
}

export interface AuthResult {
    success: boolean;
    msg?: string;
}

export async function signUp(username: string, password: string): Promise<AuthResult> {
    const result = await apiFetch<UserAuth>("/auth/create", { method: "POST", body: { username, password } });
    if (!result) return { success: false, msg: "Could not reach the server. Try again." };
    if (result.success && result.data) applyAuthResult(result.data);
    return { success: result.success, msg: result.msg };
}

export async function signIn(username: string, password: string): Promise<AuthResult> {
    const result = await apiFetch<UserAuth>("/auth", { method: "POST", body: { username, password } });
    if (!result) return { success: false, msg: "Could not reach the server. Try again." };
    if (result.success && result.data) applyAuthResult(result.data);
    return { success: result.success, msg: result.msg };
}

export function signOut(): void {
    setToken(null);
    persistUser(null);
    emitAuthChange();
}

/**
 * Validates/refreshes a stored session token at startup. Only signs out on
 * an explicit rejection from the server (expired/invalid token) — a
 * network hiccup or unreachable backend leaves the stored session alone,
 * since sign-in is meant to persist until the user chooses to sign out,
 * not until the app happens to fail one request. See apiFetch's `null`
 * contract in api.ts.
 */
export async function restoreSession(): Promise<void> {
    if (!getToken()) return;

    const result = await apiFetch<UserAuth>("/auth", { method: "POST" });
    if (!result) return;

    if (result.success && result.data) {
        applyAuthResult(result.data);
    } else if (!getToken() || result.msg === ACCOUNT_GONE) {
        // The server said the token is invalid (a 401, which apiFetch already
        // acted on), or the account no longer exists.
        signOut();
    }
    // Any other failure is the server having trouble (waking up, database
    // busy): keep the sign-in and check again next time.
}
