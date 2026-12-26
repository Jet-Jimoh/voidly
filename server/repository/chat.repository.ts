import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseRepository } from './base.repository';
import { ChatMessage } from '../../model/chat.model';
import { SortOrder } from '../database/operations';

const FIELDS: { [key: string]: 1 } = { name: 1, signedIn: 1, user: 1, text: 1, at: 1, posterKey: 1 };
const SHOWN = { removed: { $ne: true } };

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
        const docs: ChatMessage[] = await this.context.find({ ...SHOWN }, FIELDS, { sort: { at: SortOrder.Descending }, limit });
        return docs.reverse();
    }

    /** Messages posted after `at`, oldest first. */
    since(at: number, limit: number): Promise<ChatMessage[]> {
        return this.context.find({ at: { $gt: at }, ...SHOWN }, FIELDS, { sort: { at: SortOrder.Ascending }, limit });
    }

    get(id: string): Promise<ChatMessage & { posterKey?: string; removed?: boolean }> {
        return this.context.findOne({ _id: this.dbObjectId(id) }, { ...FIELDS, removed: 1 });
    }

    /** Hides a message for everyone. */
    hide(id: string): Promise<boolean> {
        return this.context.updateIf({ _id: this.dbObjectId(id) }, { $set: { removed: true } });
    }

    /** Hides everything a poster has said (used when an admin mutes them). */
    async hideAllFrom(posterKey: string): Promise<string[]> {
        const docs: ChatMessage[] = await this.context.find({ posterKey, ...SHOWN }, { _id: 1 });
        for (const d of docs) await this.hide(d.id!);
        return docs.map((d) => d.id!);
    }

    /** Drops messages older than `at` so the room doesn't grow forever. */
    removeOlderThan(at: number): Promise<boolean> {
        return this.context.remove({ at: { $lt: at } }, null);
    }
}
