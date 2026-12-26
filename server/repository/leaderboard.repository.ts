import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseRepository } from './base.repository';
import { SortOrder } from '../database/operations';

/** One player's best on one board. */
export interface LeaderboardDoc {
    board: string;
    authOid: string;
    name: string;
    value: number;
    at: number;
}

const FIELDS: { [key: string]: 1 } = { board: 1, authOid: 1, name: 1, value: 1, at: 1 };

@Injectable()
@Bootstrap()
export class LeaderboardRepository extends BaseRepository {
    constructor() {
        super('leaderboard', { disableAuditLogs: true, searchGlobalObjects: true });
    }

    mine(board: string, authOid: string): Promise<LeaderboardDoc> {
        return this.context.findOne({ board, authOid }, FIELDS);
    }

    put(doc: LeaderboardDoc): Promise<LeaderboardDoc> {
        return this.context.update({ board: doc.board, authOid: doc.authOid }, { ...doc }, null, { upsert: true });
    }

    top(board: string, mode: 'max' | 'min', limit: number): Promise<LeaderboardDoc[]> {
        const dir = mode === 'max' ? SortOrder.Descending : SortOrder.Ascending;
        return this.context.find({ board }, FIELDS, { sort: { value: dir, at: SortOrder.Ascending }, limit });
    }

    count(query: any): Promise<number> {
        return this.context.count(query);
    }

    /** Every board with how many players are on it. */
    async summary(): Promise<{ board: string; players: number }[]> {
        const docs: LeaderboardDoc[] = await this.context.find({}, { board: 1 });
        const counts = new Map<string, number>();
        for (const d of docs) counts.set(d.board, (counts.get(d.board) || 0) + 1);
        return [...counts].map(([board, players]) => ({ board, players }));
    }

    /** Every board a player is on. */
    ofPlayer(authOid: string): Promise<LeaderboardDoc[]> {
        return this.context.find({ authOid }, FIELDS);
    }

    rename(authOid: string, name: string): Promise<any> {
        return this.context.update({ authOid }, { name }, null, { multi: true });
    }
}
