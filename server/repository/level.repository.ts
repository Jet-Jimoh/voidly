import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseRepository } from './base.repository';
import { SortOrder } from '../database/operations';

/** A level a player made public. (Private ones live only in their own save.) */
export interface LevelDoc {
    id?: string;
    game: string;
    authOid: string;
    username: string;
    /** The maker's own id for the level. */
    key: string;
    name: string;
    /** The level itself, as checked JSON. */
    data: string;
    at: number;
    plays: number;
    likes: number;
    likedBy: string[];
    reportedBy: string[];
    /** Taken down after reports. */
    hidden: boolean;
}

const CARD: { [key: string]: 1 } = { game: 1, authOid: 1, username: 1, key: 1, name: 1, at: 1, plays: 1, likes: 1, likedBy: 1, hidden: 1, data: 1 };

@Injectable()
@Bootstrap()
export class LevelRepository extends BaseRepository {
    constructor() {
        super('shared_levels', { disableAuditLogs: true, searchGlobalObjects: true });
    }

    /** A page of public levels. */
    page(game: string, top: boolean, skip: number, limit: number): Promise<LevelDoc[]> {
        const sort = top ? { likes: SortOrder.Descending, plays: SortOrder.Descending, _id: SortOrder.Descending } : { at: SortOrder.Descending, _id: SortOrder.Descending };
        return this.context.find({ game, hidden: false }, CARD, { sort, skip, limit } as any);
    }

    ofPlayer(game: string, authOid: string): Promise<LevelDoc[]> {
        return this.context.find({ game, authOid }, CARD);
    }

    async get(id: string): Promise<LevelDoc | null> {
        const [doc] = await this.context.find({ _id: this.dbObjectId(id) });
        return doc || null;
    }

    async byKey(game: string, authOid: string, key: string): Promise<LevelDoc | null> {
        const [doc] = await this.context.find({ game, authOid, key });
        return doc || null;
    }

    async add(doc: LevelDoc): Promise<string> {
        await this.context.insert({ ...doc }, null);
        return (await this.byKey(doc.game, doc.authOid, doc.key)).id;
    }

    set(id: string, changes: Partial<LevelDoc>): Promise<boolean> {
        return this.context.updateIf({ _id: this.dbObjectId(id) }, { $set: changes });
    }

    played(id: string): Promise<boolean> {
        return this.context.updateIf({ _id: this.dbObjectId(id), hidden: false }, { $inc: { plays: 1 } });
    }

    /** Likes or unlikes, counting each player once. */
    like(id: string, who: string, on: boolean): Promise<boolean> {
        return on
            ? this.context.updateIf({ _id: this.dbObjectId(id), hidden: false, likedBy: { $ne: who } }, { $push: { likedBy: who }, $inc: { likes: 1 } })
            : this.context.updateIf({ _id: this.dbObjectId(id), likedBy: who }, { $pull: { likedBy: who }, $inc: { likes: -1 } });
    }

    report(id: string, who: string): Promise<boolean> {
        return this.context.updateIf({ _id: this.dbObjectId(id), reportedBy: { $ne: who } }, { $push: { reportedBy: who } });
    }

    delete(id: string): Promise<boolean> {
        return this.context.remove({ _id: this.dbObjectId(id) }, null);
    }
}
