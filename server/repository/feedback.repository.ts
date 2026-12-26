import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseRepository } from './base.repository';
import { FeedbackItem } from '../../model/feedback.model';
import { SortOrder } from '../database/operations';

const FIELDS: { [key: string]: 1 } = { text: 1, from: 1, page: 1, at: 1, done: 1 };

// Feedback from players: one shared inbox, read by admins.
@Injectable()
@Bootstrap()
export class FeedbackRepository extends BaseRepository {
    constructor() {
        super('feedback', { disableAuditLogs: true, searchGlobalObjects: true });
    }

    add(item: FeedbackItem & { posterKey: string }): Promise<FeedbackItem> {
        return this.context.insert({ ...item }, null);
    }

    /** Newest first. */
    latest(limit: number): Promise<FeedbackItem[]> {
        return this.context.find({}, FIELDS, { sort: { at: SortOrder.Descending }, limit });
    }

    countOpen(): Promise<number> {
        return this.context.count({ done: { $ne: true } });
    }

    setDone(id: string, done: boolean): Promise<boolean> {
        return this.context.updateIf({ _id: this.dbObjectId(id) }, { $set: { done } });
    }

    delete(id: string): Promise<boolean> {
        return this.context.remove({ _id: this.dbObjectId(id) }, null);
    }
}
