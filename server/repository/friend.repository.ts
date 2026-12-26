import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseRepository } from './base.repository';

/** A friendship or a request: `from` asked `to`. */
export interface FriendDoc {
    id?: string;
    from: string;
    fromName: string;
    to: string;
    toName: string;
    accepted: boolean;
    at: number;
}

@Injectable()
@Bootstrap()
export class FriendRepository extends BaseRepository {
    constructor() {
        super('friends', { disableAuditLogs: true, searchGlobalObjects: true });
    }

    /** Everything involving this player. */
    of(oid: string): Promise<FriendDoc[]> {
        return this.context.find({ $or: [{ from: oid }, { to: oid }] });
    }

    between(a: string, b: string): Promise<FriendDoc> {
        return this.context.findOne({ $or: [{ from: a, to: b }, { from: b, to: a }] });
    }

    add(doc: FriendDoc): Promise<FriendDoc> {
        return this.context.insert({ ...doc }, null);
    }

    accept(from: string, to: string): Promise<any> {
        return this.context.update({ from, to }, { accepted: true }, null);
    }

    removeBetween(a: string, b: string): Promise<boolean> {
        return this.context.remove({ $or: [{ from: a, to: b }, { from: b, to: a }] }, null);
    }
}
