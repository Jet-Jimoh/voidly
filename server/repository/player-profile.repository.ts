import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseRepository } from './base.repository';

/** What a player has set on their profile (everything else comes from their account). */
export interface ProfileDoc {
    authOid: string;
    displayName: string;
    avatar: number;
    color: number;
    bio: string;
    favorite: string;
    at: number;
}

const FIELDS: { [key: string]: 1 } = { authOid: 1, displayName: 1, avatar: 1, color: 1, bio: 1, favorite: 1, at: 1 };

@Injectable()
@Bootstrap()
export class PlayerProfileRepository extends BaseRepository {
    constructor() {
        super('player_profiles', { disableAuditLogs: true, searchGlobalObjects: true });
    }

    all(): Promise<ProfileDoc[]> {
        return this.context.find({}, FIELDS);
    }

    put(doc: ProfileDoc): Promise<any> {
        return this.context.update({ authOid: doc.authOid }, { ...doc }, null, { upsert: true });
    }
}
