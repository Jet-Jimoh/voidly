import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseRepository } from './base.repository';
import { SortOrder } from '../database/operations';

/** A private chat. `members` are account ids; `names` the usernames that go with them, in the same order. */
export interface PrivateChatDoc {
    id?: string;
    title: string;
    owner: string;
    members: string[];
    names: string[];
    /** People who left on their own: only their friends can bring them back. */
    left: string[];
    /** Messages each member hasn't read. */
    unread: { [oid: string]: number };
    lastAt: number;
    last: string;
    createdAt: number;
}

@Injectable()
@Bootstrap()
export class PrivateChatRepository extends BaseRepository {
    constructor() {
        super('private_chats', { disableAuditLogs: true, searchGlobalObjects: true });
    }

    async get(id: string): Promise<PrivateChatDoc | null> {
        const [doc] = await this.context.find({ _id: this.dbObjectId(id) });
        return doc || null;
    }

    of(oid: string): Promise<PrivateChatDoc[]> {
        return this.context.find({ members: oid }, null, { sort: { lastAt: SortOrder.Descending }, limit: 200 } as any);
    }

    async add(doc: PrivateChatDoc): Promise<string> {
        const saved = await this.context.insert({ ...doc }, null);
        return String(saved.id || saved._id);
    }

    /** Adds someone who isn't in it yet, if there's room. */
    join(id: string, oid: string, name: string, max: number): Promise<boolean> {
        return this.context.updateIf(
            { _id: this.dbObjectId(id), members: { $ne: oid }, [`members.${max - 1}`]: { $exists: false } },
            { $push: { members: oid, names: name }, $pull: { left: oid }, $set: { [`unread.${oid}`]: 0 } });
    }

    /** Takes someone out. */
    part(id: string, oid: string, name: string, byChoice: boolean): Promise<boolean> {
        return this.context.updateIf(
            { _id: this.dbObjectId(id), members: oid },
            { $pull: { members: oid, names: name }, $unset: { [`unread.${oid}`]: '' }, ...(byChoice ? { $addToSet: { left: oid } } : {}) });
    }

    set(id: string, changes: Partial<PrivateChatDoc>): Promise<boolean> {
        return this.context.updateIf({ _id: this.dbObjectId(id) }, { $set: changes });
    }

    /** A new message: moves the chat to the top and counts it as unread for `others`. */
    bump(id: string, last: string, at: number, others: string[]): Promise<boolean> {
        const inc: { [key: string]: number } = {};
        for (const o of others) inc[`unread.${o}`] = 1;
        return this.context.updateIf({ _id: this.dbObjectId(id) }, { $set: { last, lastAt: at }, ...(others.length ? { $inc: inc } : {}) });
    }

    read(id: string, oid: string): Promise<boolean> {
        return this.context.updateIf({ _id: this.dbObjectId(id), members: oid }, { $set: { [`unread.${oid}`]: 0 } });
    }

    remove(id: string): Promise<boolean> {
        return this.context.remove({ _id: this.dbObjectId(id) }, null);
    }
}
