import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseService, ApiResponse } from './base.service';
import { AppService } from './app.service';
import { GameDataRepository } from '../repository/game-data.repository';
import { GameViewsRepository } from '../repository/game-views.repository';
import { UserGameData, HighScoreMap, GameViewCounts, ProgressMap } from '../../model/game-data.model';

// Game paths look like "/rough-ride". Anything else is rejected so the
// counter collection can't be filled with junk keys.
const GAME_PATH = /^\/[a-z0-9-]{1,40}$/;
// A single batch can't add more than this to one game (offline queues are
// small; this caps abuse of the anonymous endpoint).
const MAX_VIEWS_PER_BATCH = 50;
const MAX_GAMES_PER_BATCH = 60;
// Synced progress: only these key prefixes, string values, bounded size.
const PROGRESS_KEY = /^(voidly-progress:|ai-games:)[A-Za-z0-9:_.-]{1,120}$/;
const PROGRESS_BLOCKED = /^ai-games:(auth-|game-views|muted$)/;
const MAX_PROGRESS_BYTES = 400000;
import { authid } from '../../model/id.model';

@Injectable()
@Bootstrap()
export class GameDataService extends BaseService {
    constructor(
        protected appService: AppService,
        protected gameDataRepository: GameDataRepository,
        protected gameViewsRepository: GameViewsRepository
    ) {
        super(appService);
    }

    async getGameData(authOid: authid): Promise<ApiResponse<UserGameData>> {
        const data = await this.gameDataRepository.getByAuthOid(authOid);
        return new ApiResponse(true, data || null);
    }

    /** Adds a batch of plays (path → count) to the all-player totals. */
    async recordViews(counts: GameViewCounts): Promise<ApiResponse<boolean>> {
        if (!counts || typeof counts !== 'object' || Array.isArray(counts)) {
            return new ApiResponse(false, false, 'counts must be an object');
        }
        const entries = Object.entries(counts)
            .filter(([path, n]) => GAME_PATH.test(path) && typeof n === 'number' && Number.isFinite(n) && n >= 1)
            .slice(0, MAX_GAMES_PER_BATCH);
        await Promise.all(entries.map(([path, n]) =>
            this.gameViewsRepository.increment(path, Math.min(MAX_VIEWS_PER_BATCH, Math.floor(n)))));
        return new ApiResponse(true, true);
    }

    async getViewCounts(): Promise<ApiResponse<GameViewCounts>> {
        const docs = await this.gameViewsRepository.getAll();
        const counts: GameViewCounts = {};
        for (const doc of docs || []) {
            if (doc && GAME_PATH.test(doc.path) && typeof doc.views === 'number') counts[doc.path] = doc.views;
        }
        return new ApiResponse(true, counts);
    }

    /** Keeps only well-formed progress entries, within the size cap. */
    private cleanProgress(progress: unknown): ProgressMap | undefined {
        if (!progress || typeof progress !== 'object' || Array.isArray(progress)) return undefined;
        const out: ProgressMap = {};
        let bytes = 0;
        for (const [key, value] of Object.entries(progress as Record<string, unknown>)) {
            if (typeof value !== 'string' || !PROGRESS_KEY.test(key) || PROGRESS_BLOCKED.test(key)) continue;
            bytes += key.length + value.length;
            if (bytes > MAX_PROGRESS_BYTES) break;
            out[key] = value;
        }
        return out;
    }

    async saveGameData(authOid: authid, highScores: HighScoreMap, recentGames: string[], progress?: unknown): Promise<ApiResponse<UserGameData>> {
        let data = await this.gameDataRepository.getByAuthOid(authOid);
        if (!data) {
            data = new UserGameData();
            data.authOid = authOid;
        }
        data.highScores = highScores || {};
        data.recentGames = recentGames || [];
        const cleaned = this.cleanProgress(progress);
        if (cleaned) data.progress = cleaned;
        const saved = await this.gameDataRepository.save(data);
        return new ApiResponse(true, saved);
    }
}
