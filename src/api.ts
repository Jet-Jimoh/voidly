// Low-level HTTP layer for talking to the server/ backend. Owns the session
// token; higher-level account logic lives in auth.ts, built on top of this.

import { UserHeaderKey } from "../model/user.model";
import { ApiResponse } from "../model/shared.model";

const TOKEN_KEY = "ai-games:auth-token";

/**
 * Where the API lives. Locally it's "/api" on the same site (Vite proxies it
 * to the server on :8080). The GitHub Pages build sets VITE_API_URL to the
 * hosted server (e.g. https://voidly-api.onrender.com), since Pages can't run one.
 */
const API_BASE = `${(import.meta.env.VITE_API_URL ?? "").trim().replace(/\/+$/, "")}/api`;

export function getToken(): string | null {
    try {
        return localStorage.getItem(TOKEN_KEY);
    } catch {
        return null;
    }
}

export function setToken(token: string | null): void {
    try {
        if (token) localStorage.setItem(TOKEN_KEY, token);
        else localStorage.removeItem(TOKEN_KEY);
    } catch {
        // localStorage unavailable — session just won't persist across reloads
    }
}

interface ApiFetchOptions {
    method?: "GET" | "POST";
    body?: unknown;
    /** Let the request finish even if the page is closing (small bodies only). */
    keepalive?: boolean;
    /** Aborting gives up on the request (the result is then `null`). */
    signal?: AbortSignal;
}

/**
 * Calls `/api${path}`, attaching the stored bearer token when present and
 * persisting any rotated token the server sends back (see Session.start in
 * server/lib/session.ts, which reissues tokens close to expiry). Never
 * throws.
 *
 * Returns `null` when the server couldn't be reached or didn't send back a
 * real response (network failure, malformed body) — a transport problem,
 * not an answer. Callers must NOT treat `null` as "the account/session is
 * invalid": a dropped connection is not the server saying no. Sign-in state
 * is meant to persist until the user explicitly signs out (see auth.ts's
 * restoreSession), so only an actual 401/failure response from the server
 * should ever clear it.
 */
export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<ApiResponse<T> | null> {
    const token = getToken();
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers[UserHeaderKey.Authorization] = `Bearer ${token}`;

    // Give up eventually rather than leave a button waiting forever. Long
    // enough for the free hosted server to wake up (about a minute).
    const stop = new AbortController();
    const giveUp = (): void => stop.abort();
    const timer = window.setTimeout(giveUp, 90000);
    if (options.signal?.aborted) giveUp();
    options.signal?.addEventListener("abort", giveUp);

    const body = options.body !== undefined ? JSON.stringify(options.body) : undefined;
    let res: Response;
    try {
        res = await fetch(`${API_BASE}${path}`, {
            method: options.method ?? "GET",
            headers,
            body,
            // Browsers cap keepalive bodies at 64 KB; bigger ones go as a normal request.
            keepalive: options.keepalive && (body?.length ?? 0) < 60000,
            signal: stop.signal,
        });
    } catch {
        window.clearTimeout(timer);
        return null;
    }

    const refreshed = res.headers.get(UserHeaderKey.Authorization);
    if (refreshed) setToken(refreshed.replace(/^Bearer /i, ""));

    // A real 401 from our own server IS the server saying the token is
    // invalid — unlike the transport failures above, this is safe to act on.
    if (res.status === 401) setToken(null);

    try {
        return (await res.json()) as ApiResponse<T>;
    } catch {
        return null;
    } finally {
        window.clearTimeout(timer);
        options.signal?.removeEventListener("abort", giveUp);
    }
}
