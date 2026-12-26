import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseRepository } from './base.repository';

/** An online game between two friends: the host invites, the guest joins, and moves are appended in order. */
export interface RoomDoc {
    id?: string;
    game: string;
    host: string;
    hostName: string;
    guest: string;
    guestName: string;
    status: 'invited' | 'active' | 'over' | 'declined';
    setup: string;
    moves: string[];
    byHost: boolean[];
    createdAt: number;
    updatedAt: number;
    hostSeen: number;
    guestSeen: number;
}

@Injectable()
@Bootstrap()
export class RoomRepository extends BaseRepository {
    constructor() {
        super('game_rooms', { disableAuditLogs: true, searchGlobalObjects: true });
    }

    async get(id: string): Promise<RoomDoc> {
        const doc = await this.context.findOne({ _id: this.dbObjectId(id) });
        if (doc) doc.id = String(doc._id);
        return doc;
    }

    add(doc: RoomDoc): Promise<RoomDoc> {
        return this.context.insert({ ...doc }, null);
    }

    /** Sets fields on the room. */
    set(id: string, changes: Partial<RoomDoc>, extraQuery: any = {}): Promise<boolean> {
        return this.context.updateIf({ _id: this.dbObjectId(id), ...extraQuery }, { $set: changes });
    }

    /** Adds a move, only if the room still has `moveCount` moves (so two moves can't land at once). */
    push(id: string, move: string, byHost: boolean, moveCount: number, changes: Partial<RoomDoc>): Promise<boolean> {
        return this.context.updateIf(
            { _id: this.dbObjectId(id), status: 'active', moves: { $size: moveCount } },
            { $push: { moves: move, byHost }, $set: changes });
    }

    /** Invites waiting on this player, and their games still going. */
    openFor(oid: string): Promise<RoomDoc[]> {
        // (find() fills in id.)
        return this.context.find({ $or: [{ guest: oid }, { host: oid }], status: { $in: ['invited', 'active'] } });
    }

    removeOlderThan(at: number): Promise<boolean> {
        return this.context.remove({ updatedAt: { $lt: at } }, null);
    }
}
