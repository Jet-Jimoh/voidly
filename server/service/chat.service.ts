import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseService, ApiResponse } from './base.service';
import { AppService } from './app.service';
import { ChatRepository } from '../repository/chat.repository';
import { ChatMessage, CHAT_MAX_LENGTH } from '../../model/chat.model';

const ANONYMOUS = 'Anonymous';
const HISTORY = 60; // messages sent when the room is opened
const KEEP_DAYS = 14; // older messages are deleted
// Flood control, per poster (username, or network address when anonymous).
const MIN_GAP_MS = 1500;
const BURST = 6; // at most this many messages…
const BURST_WINDOW_MS = 30000; // …in this long

// Rude words are starred out (the arcade is for all ages). Matches whole
// words and common stretched spellings ("fuuu**"). Words below but are tabed far so they don't show up in the editor normaly.
                                                                                                                                                                                                                                                                                        const RUDE = ['fuck', 'fucking', 'fucker', 'shit', 'bitch', 'asshole', 'cunt', 'dick', 'pussy', 'bastard', 'slut', 'whore', 'nigger', 'nigga', 'faggot', 'fag', 'retard'];
const RUDE_PATTERN = new RegExp(`\\b(${RUDE.map((w) => w.split('').map((c) => `${c}+`).join('')).join('|')})\\b`, 'gi');

@Injectable()
@Bootstrap()
export class ChatService extends BaseService {
    private recent = new Map<string, number[]>(); // poster → times of their recent messages
    private posts = 0;

    constructor(protected appService: AppService, protected chatRepository: ChatRepository) {
        super(appService);
    }

    async getMessages(after?: number): Promise<ApiResponse<ChatMessage[]>> {
        const messages = after && after > 0 ? await this.chatRepository.since(after, 100) : await this.chatRepository.latest(HISTORY);
        return new ApiResponse(true, messages.map((m) => ({ id: m.id, name: m.name, signedIn: !!m.signedIn, text: m.text, at: m.at })));
    }

    /** Posts a message as `username`, or as Anonymous when there isn't one. */
    async post(rawText: unknown, username: string | null, posterKey: string): Promise<ApiResponse<ChatMessage>> {
        const text = this.clean(rawText);
        if (!text) {
            return new ApiResponse(false, null, 'Type a message first.');
        }
        if (text.length > CHAT_MAX_LENGTH) {
            return new ApiResponse(false, null, `Messages can be up to ${CHAT_MAX_LENGTH} characters.`);
        }
        const wait = this.floodWait(posterKey);
        if (wait) {
            return new ApiResponse(false, null, `Slow down a little. Try again in ${Math.ceil(wait / 1000)}s.`);
        }

        const message: ChatMessage = {
            name: username || ANONYMOUS,
            signedIn: !!username,
            text: text.replace(RUDE_PATTERN, (w) => w[0] + '*'.repeat(w.length - 1)),
            at: Date.now(),
        };
        const saved = await this.chatRepository.add(message);

        if (++this.posts % 50 === 0) {
            this.chatRepository.removeOlderThan(Date.now() - KEEP_DAYS * 86400000).catch(() => undefined);
        }
        return new ApiResponse(true, { id: saved.id, ...message });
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
    private floodWait(key: string): number {
        const now = Date.now();
        const times = (this.recent.get(key) || []).filter((t) => now - t < BURST_WINDOW_MS);
        let wait = 0;
        if (times.length && now - times[times.length - 1] < MIN_GAP_MS) {
            wait = MIN_GAP_MS - (now - times[times.length - 1]);
        }
        else if (times.length >= BURST) {
            wait = BURST_WINDOW_MS - (now - times[0]);
        }
        if (!wait) {
            times.push(now);
        }
        this.recent.set(key, times);
        if (this.recent.size > 5000) {
            this.recent.clear(); // keep memory bounded
        }
        return wait;
    }
}
