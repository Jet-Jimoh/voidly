import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseRepository } from './base.repository';

/** A report on a chat message, or a mute put on a poster by an admin. */
export interface ModerationDoc {
    kind: 'report' | 'mute';
    messageId?: string;
    /** Who the mute applies to (user:<id> or ip:<address>). */
    posterKey?: string;
    by: string;
    reason?: string;
    until?: number;
    at: number;
}

@Injectable()
@Bootstrap()
export class ChatModerationRepository extends BaseRepository {
    constructor() {
        super('chat_moderation', { disableAuditLogs: true, searchGlobalObjects: true });
    }

    add(doc: ModerationDoc): Promise<ModerationDoc> {
        return this.context.insert({ ...doc }, null);
    }

    activeMutes(now: number): Promise<ModerationDoc[]> {
        return this.context.find({ kind: 'mute', until: { $gt: now } });
    }

    reportsFor(messageIds: string[]): Promise<ModerationDoc[]> {
        return this.context.find({ kind: 'report', messageId: { $in: messageIds } });
    }

    reportExists(messageId: string, by: string): Promise<ModerationDoc> {
        return this.context.findOne({ kind: 'report', messageId, by });
    }

    unmute(posterKey: string): Promise<boolean> {
        return this.context.remove({ kind: 'mute', posterKey }, null);
    }
}
