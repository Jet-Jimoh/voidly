import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseService, ApiResponse } from './base.service';
import { AppService } from './app.service';
import { FeedbackRepository } from '../repository/feedback.repository';
import { FeedbackInbox, FEEDBACK_MAX_LENGTH } from '../../model/feedback.model';
import { Config } from '../config/config';
import { ChatViewer } from './chat.service';

const PER_HOUR = 5; // feedback messages one sender can send an hour
const INBOX_SIZE = 200;

// Shared by every copy of the service (the server makes one per signed-in user).
const recent = new Map<string, number[]>(); // sender → times of their recent feedback

@Injectable()
@Bootstrap()
export class FeedbackService extends BaseService {

    constructor(protected appService: AppService, protected feedbackRepository: FeedbackRepository) {
        super(appService);
    }

    private isAdmin(username: string | null): boolean {
        return !!username && Config.ADMIN_USERNAMES.includes(username.toLowerCase());
    }

    async send(text: unknown, page: unknown, viewer: ChatViewer): Promise<ApiResponse<boolean>> {
        const clean = typeof text === 'string' ? text.trim() : '';
        if (!clean) return new ApiResponse(false, false, 'Write something first.');
        if (clean.length > FEEDBACK_MAX_LENGTH) return new ApiResponse(false, false, `Keep it under ${FEEDBACK_MAX_LENGTH} characters.`);

        const now = Date.now();
        const times = (recent.get(viewer.posterKey) || []).filter((t) => now - t < 3600000);
        if (times.length >= PER_HOUR) return new ApiResponse(false, false, "Thanks! That's plenty for now. Try again in a while.");
        times.push(now);
        recent.set(viewer.posterKey, times);
        if (recent.size > 5000) for (const [k, v] of recent) if (now - v[v.length - 1] > 3600000) recent.delete(k);

        const where = typeof page === 'string' ? page.slice(0, 120) : '';
        await this.feedbackRepository.add({ text: clean, from: viewer.username, page: where, at: now, posterKey: viewer.posterKey });
        return new ApiResponse(true, true);
    }

    /** The inbox, for admins. Everyone else gets an empty one (and admin: false). */
    async inbox(viewer: ChatViewer): Promise<ApiResponse<FeedbackInbox>> {
        if (!this.isAdmin(viewer.username)) return new ApiResponse(true, { admin: false, items: [], open: 0 });
        const [items, open] = await Promise.all([this.feedbackRepository.latest(INBOX_SIZE), this.feedbackRepository.countOpen()]);
        return new ApiResponse(true, { admin: true, items: items.map((d) => ({ id: d.id, text: d.text, from: d.from ?? null, page: d.page || '', at: d.at, done: !!d.done })), open });
    }

    async mark(id: unknown, done: unknown, viewer: ChatViewer): Promise<ApiResponse<boolean>> {
        if (!this.isAdmin(viewer.username)) return new ApiResponse(false, false, 'Only admins can do that.');
        if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return new ApiResponse(false, false, 'Unknown feedback.');
        return new ApiResponse(true, await this.feedbackRepository.setDone(id, done !== false));
    }

    async remove(id: unknown, viewer: ChatViewer): Promise<ApiResponse<boolean>> {
        if (!this.isAdmin(viewer.username)) return new ApiResponse(false, false, 'Only admins can do that.');
        if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return new ApiResponse(false, false, 'Unknown feedback.');
        return new ApiResponse(true, await this.feedbackRepository.delete(id));
    }
}
