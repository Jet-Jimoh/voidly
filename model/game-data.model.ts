import { BaseModel } from './shared.model';
import { authid, uniqueid } from './id.model';

export interface HighScoreMap {
    [gameKey: string]: number;
}

/**
 * Other saved progress, as raw localStorage values keyed by their full key:
 * coins/upgrades, the clicker, journals, level unlocks, records, in-progress
 * game saves ("voidly-progress:*" and non-numeric "ai-games:*" keys).
 */
export interface ProgressMap {
    [storageKey: string]: string;
}

export class UserGameData implements BaseModel {
    oid?: uniqueid;
    authOid: authid;
    highScores: HighScoreMap;
    recentGames: string[];
    progress?: ProgressMap;
}

/** All-player play count for one game (the hub ranks tile sizes by this). */
export interface GameViewCount {
    path: string;
    views: number;
}

/** Map of game path → play count. */
export interface GameViewCounts {
    [path: string]: number;
}
