import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseRepository } from './base.repository';
import { SortOrder } from '../database/operations';

export interface PrivateMessageDoc {
    id?: string;
    chat: string;
    /** Who wrote it; empty for notes such as "Ada added Bo". */
    by: string;
    name: string;
    text: string;
    at: number;
}

@Injectable()
@Bootstrap()
export class PrivateMessageRepository extends BaseRepository {
    constructor() {
        super('private_messages', { disableAuditLogs: true, searchGlobalObjects: true });
    }

    async add(doc: PrivateMessageDoc): Promise<string> {
        const saved = await this.context.insert({ ...doc }, null);
        return String(saved.id || saved._id);
    }

    /** The newest `limit` messages before `before`, oldest first. */
    async page(chat: string, before: number, limit: number): Promise<PrivateMessageDoc[]> {
        const docs: PrivateMessageDoc[] = await this.context.find({ chat, ...(before > 0 ? { at: { $lt: before } } : {}) }, null, { sort: { at: SortOrder.Descending, _id: SortOrder.Descending }, limit } as any);
        return docs.reverse();
    }

    async get(id: string): Promise<PrivateMessageDoc | null> {
        const [doc] = await this.context.find({ _id: this.dbObjectId(id) });
        return doc || null;
    }

    remove(id: string): Promise<boolean> {
        return this.context.remove({ _id: this.dbObjectId(id) }, null);
    }

    removeChat(chat: string): Promise<boolean> {
        return this.context.remove({ chat }, null);
    }

    removeOlderThan(at: number): Promise<boolean> {
        return this.context.remove({ at: { $lt: at } }, null);
    }
}
