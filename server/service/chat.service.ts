import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseService, ApiResponse } from './base.service';
import { AppService } from './app.service';
import { ChatRepository } from '../repository/chat.repository';
import { ChatModerationRepository } from '../repository/chat-moderation.repository';
import { ChatMessage, ChatUpdate, CHAT_MAX_LENGTH } from '../../model/chat.model';
import { Config } from '../config/config';

/** Who is reading or posting. */
export interface ChatViewer { username: string | null; posterKey: string; /** Display name to post under, when they've set one. */ display?: string }

const REPORTS_TO_HIDE = 3; // this many different people reporting a message takes it down
const MUTE_HOURS_MAX = 24 * 30;

const ANONYMOUS = 'Anonymous';
const HISTORY = 60; // messages sent when the room is opened
const KEEP_DAYS = 14; // older messages are deleted
// Flood control, per poster (username, or network address when anonymous).
const MIN_GAP_MS = 1500;
const BURST = 6; // at most this many messages…
const BURST_WINDOW_MS = 30000; // …in this long
// Private chats are real conversations, so they can go a lot quicker.
const PRIVATE_GAP_MS = 300;
const PRIVATE_BURST = 25;

// Rude words are starred out (the arcade is for all ages). Matches whole
// words and common stretched spellings ("fuuu**"). Words below but are tabed far so they don't show up in the editor normaly.
                                                                                                                                                                                                                                                                                        const RUDE = ['fuck', 'fucking', 'fucker', 'shit', 'bitch', 'asshole', 'cunt', 'dick', 'pussy', 'bastard', 'slut', 'whore', 'nigger', 'nigga', 'faggot', 'fag', 'retard'];
export const RUDE_PATTERN = new RegExp(`\\b(${RUDE.map((w) => w.split('').map((c) => `${c}+`).join('')).join('|')})\\b`, 'gi');

// Shared by every copy of the service (the server makes one per signed-in user).
const shared = {
    recent: new Map<string, number[]>(), // poster → times of their recent messages
    posts: 0,
    removed: [] as { id: string; at: number }[], // recently taken-down messages, so open chat windows drop them too
    mutes: new Map<string, number>(), // muted posters (posterKey → until), refreshed from the database now and then
    mutesLoaded: 0,
};

@Injectable()
@Bootstrap()
export class ChatService extends BaseService {

    constructor(protected appService: AppService, protected chatRepository: ChatRepository, protected moderationRepository: ChatModerationRepository) {
        super(appService);
    }

    isAdmin(username: string | null): boolean {
        return !!username && Config.ADMIN_USERNAMES.includes(username.toLowerCase());
    }

    private async mutedUntil(posterKey: string): Promise<number> {
        const now = Date.now();
        if (now - shared.mutesLoaded > 60000) {
            const docs = await this.moderationRepository.activeMutes(now);
            shared.mutes = new Map(docs.map((d) => [d.posterKey!, d.until!]));
            shared.mutesLoaded = now;
        }
        const until = shared.mutes.get(posterKey) || 0;
        return until > now ? until : 0;
    }

    async getMessages(after: number, viewer: ChatViewer): Promise<ApiResponse<ChatUpdate>> {
        const docs: (ChatMessage & { posterKey?: string })[] = after && after > 0 ? await this.chatRepository.since(after, 100) : await this.chatRepository.latest(HISTORY);
        const admin = this.isAdmin(viewer.username);
        const reports = new Map<string, number>();
        if (admin && docs.length) {
            for (const r of await this.moderationRepository.reportsFor(docs.map((d) => d.id!))) reports.set(r.messageId!, (reports.get(r.messageId!) || 0) + 1);
        }
        const messages = docs.map((m) => ({
            id: m.id, name: m.name, signedIn: !!m.signedIn, text: m.text, at: m.at,
            ...(m.posterKey === viewer.posterKey ? { mine: true } : {}),
            ...(admin && reports.get(m.id!) ? { reports: reports.get(m.id!) } : {}),
        }));
        const since = after > 0 ? after - 120000 : Infinity;
        const removed = shared.removed.filter((r) => r.at >= since).map((r) => r.id);
        return new ApiResponse(true, { messages, removed, admin });
    }

    private takeDown(ids: string[]): void {
        const now = Date.now();
        for (const id of ids) shared.removed.push({ id, at: now });
        shared.removed = shared.removed.filter((r) => now - r.at < 3600000).slice(-500);
    }

    /** Deletes a message: your own, or anyone's if you're an admin. */
    async remove(id: unknown, viewer: ChatViewer): Promise<ApiResponse<boolean>> {
        const msg = typeof id === 'string' && /^[a-f0-9]{24}$/.test(id) ? await this.chatRepository.get(id) : null;
        if (!msg || msg.removed) return new ApiResponse(true, true);
        if (msg.posterKey !== viewer.posterKey && !this.isAdmin(viewer.username)) return new ApiResponse(false, false, 'You can only delete your own messages.');
        await this.chatRepository.hide(id as string);
        this.takeDown([id as string]);
        return new ApiResponse(true, true);
    }

    /** Reports a message. Enough different reports take it down. */
    async report(id: unknown, viewer: ChatViewer): Promise<ApiResponse<boolean>> {
        const msg = typeof id === 'string' && /^[a-f0-9]{24}$/.test(id) ? await this.chatRepository.get(id) : null;
        if (!msg || msg.removed) return new ApiResponse(true, true);
        if (await this.moderationRepository.reportExists(id as string, viewer.posterKey)) return new ApiResponse(true, true, 'Already reported.');
        await this.moderationRepository.add({ kind: 'report', messageId: id as string, by: viewer.posterKey, at: Date.now() });
        const count = (await this.moderationRepository.reportsFor([id as string])).length;
        if (count >= REPORTS_TO_HIDE) {
            await this.chatRepository.hide(id as string);
            this.takeDown([id as string]);
        }
        return new ApiResponse(true, true, 'Thanks. The message was reported.');
    }

    /** Admins: stops whoever wrote this message from posting for a while, and takes down what they said. */
    async mute(id: unknown, hours: unknown, viewer: ChatViewer): Promise<ApiResponse<boolean>> {
        if (!this.isAdmin(viewer.username)) return new ApiResponse(false, false, 'Only admins can mute.');
        const msg = typeof id === 'string' && /^[a-f0-9]{24}$/.test(id) ? await this.chatRepository.get(id) : null;
        if (!msg || !msg.posterKey) return new ApiResponse(false, false, 'Message not found.');
        if (msg.posterKey === viewer.posterKey) return new ApiResponse(false, false, "You can't mute yourself.");
        const h = Math.max(1, Math.min(MUTE_HOURS_MAX, Number(hours) || 24));
        const until = Date.now() + h * 3600000;
        await this.moderationRepository.add({ kind: 'mute', posterKey: msg.posterKey, by: viewer.posterKey, until, at: Date.now() });
        shared.mutes.set(msg.posterKey, until);
        this.takeDown(await this.chatRepository.hideAllFrom(msg.posterKey));
        return new ApiResponse(true, true, `${msg.name} can't post for ${h} hour${h === 1 ? '' : 's'}.`);
    }

    /** What someone typed, ready to post (rude words starred out), or why they can't post it. Counts towards their limit. */
    async check(raw: unknown, posterKey: string, isPrivate = false): Promise<{ text?: string; problem?: string }> {
        const muted = await this.mutedUntil(posterKey);
        if (muted) {
            const mins = Math.ceil((muted - Date.now()) / 60000);
            return { problem: `You've been muted by an admin. Try again in ${mins >= 120 ? Math.round(mins / 60) + ' hours' : mins + ' min'}.` };
        }
        const text = this.clean(raw);
        if (!text) return { problem: 'Type a message first.' };
        if (text.length > CHAT_MAX_LENGTH) return { problem: `Messages can be up to ${CHAT_MAX_LENGTH} characters.` };
        const wait = isPrivate ? this.floodWait('private:' + posterKey, PRIVATE_GAP_MS, PRIVATE_BURST) : this.floodWait(posterKey);
        if (wait) return { problem: `Slow down a little. Try again in ${Math.ceil(wait / 1000)}s.` };
        return { text: this.star(text) };
    }

    private star(text: string): string {
        return text.replace(RUDE_PATTERN, (w) => w[0] + '*'.repeat(w.length - 1));
    }

    /** Tidies a short name someone typed (e.g. for a private chat). */
    tidy(raw: unknown): string {
        return this.star(this.clean(raw));
    }

    /** Posts a message as `username`, or as Anonymous when there isn't one. */
    async post(rawText: unknown, viewer: ChatViewer): Promise<ApiResponse<ChatMessage>> {
        const { username, posterKey } = viewer;
        const checked = await this.check(rawText, posterKey);
        if (!checked.text) return new ApiResponse(false, null, checked.problem);

        const message: ChatMessage = {
            name: username ? viewer.display || username : ANONYMOUS,
            signedIn: !!username,
            ...(username ? { user: username } : {}),
            text: checked.text,
            at: Date.now(),
        };
        const saved = await this.chatRepository.add({ ...message, posterKey } as ChatMessage);

        if (++shared.posts % 50 === 0) {
            this.chatRepository.removeOlderThan(Date.now() - KEEP_DAYS * 86400000).catch(() => undefined);
        }
        return new ApiResponse(true, { id: saved.id, ...message, mine: true });
    }

    /** Plain text only: no control characters, whitespace squashed. */
    private clean(raw: unknown): string {
        if (typeof raw !== 'string') {
            return '';
        }
        // eslint-disable-next-line no-control-regex
        return raw.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
    }

    /** How long this poster must wait before posting again (0 = they can post now). */
    private floodWait(key: string, gap = MIN_GAP_MS, burst = BURST): number {
        const now = Date.now();
        const times = (shared.recent.get(key) || []).filter((t) => now - t < BURST_WINDOW_MS);
        let wait = 0;
        if (times.length && now - times[times.length - 1] < gap) {
            wait = gap - (now - times[times.length - 1]);
        }
        else if (times.length >= burst) {
            wait = BURST_WINDOW_MS - (now - times[0]);
        }
        if (!wait) {
            times.push(now);
        }
        shared.recent.set(key, times);
        if (shared.recent.size > 5000) {
            shared.recent.clear(); // keep memory bounded
        }
        return wait;
    }
}
