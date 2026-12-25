import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseRepository } from './base.repository';
import { ChatMessage } from '../../model/chat.model';
import { SortOrder } from '../database/operations';

const FIELDS: { [key: string]: 1 } = { name: 1, signedIn: 1, text: 1, at: 1 };

// The one public chat room: { name, signedIn, text, at } per message.
@Injectable()
@Bootstrap()
export class ChatRepository extends BaseRepository {
    constructor() {
        // One room for everyone: not split up per user like personal data is.
        super('chat_messages', { disableAuditLogs: true, searchGlobalObjects: true });
    }

    add(message: ChatMessage): Promise<ChatMessage> {
        return this.context.insert({ ...message }, null);
    }

    /** The newest `limit` messages, oldest first. */
    async latest(limit: number): Promise<ChatMessage[]> {
        const docs: ChatMessage[] = await this.context.find({}, FIELDS, { sort: { at: SortOrder.Descending }, limit });
        return docs.reverse();
    }

    /** Messages posted after `at`, oldest first. */
    since(at: number, limit: number): Promise<ChatMessage[]> {
        return this.context.find({ at: { $gt: at } }, FIELDS, { sort: { at: SortOrder.Ascending }, limit });
    }

    /** Drops messages older than `at` so the room doesn't grow forever. */
    removeOlderThan(at: number): Promise<boolean> {
        return this.context.remove({ at: { $lt: at } }, null);
    }
}
