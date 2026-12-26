import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseService, ApiResponse } from './base.service';
import { AppService } from './app.service';
import { LeaderboardRepository } from '../repository/leaderboard.repository';
import { PlayerService } from './player.service';
import { BOARD_ID, boardMode, LeaderboardView, BoardSummary } from '../../model/social.model';
import { scoreMode } from '../../model/save.model';

const TOP = 25;
// A finish faster than this (seconds of play) can't be real.
const MIN_FINISH_SECONDS = 20;

let summaryCache: { at: number; data: BoardSummary[] } | null = null; // shared by every copy of the service

@Injectable()
@Bootstrap()
export class LeaderboardService extends BaseService {

    constructor(protected appService: AppService, protected leaderboardRepository: LeaderboardRepository, protected playerService: PlayerService) {
        super(appService);
    }

    /** Records each score if it beats the player's own best on that board. */
    async submit(authOid: string, name: string, scores: unknown): Promise<ApiResponse<number>> {
        if (!Array.isArray(scores)) return new ApiResponse(false, 0, 'scores must be a list');
        let saved = 0;
        for (const s of scores.slice(0, 200)) {
            const board = s && typeof s.board === 'string' ? s.board : '';
            const value = Number(s && s.value);
            if (!BOARD_ID.test(board) || !Number.isFinite(value) || Math.abs(value) > 1e12) continue;
            if (board.startsWith('done:') && value < MIN_FINISH_SECONDS) continue;
            const mode = boardMode(board, scoreMode);
            const mine = await this.leaderboardRepository.mine(board, authOid);
            if (mine && (mode === 'max' ? value <= mine.value : value >= mine.value)) {
                if (mine.name !== name) await this.leaderboardRepository.put({ ...mine, name });
                continue;
            }
            await this.leaderboardRepository.put({ board, authOid, name, value, at: Date.now() });
            saved++;
        }
        if (saved) summaryCache = null;
        return new ApiResponse(true, saved);
    }

    async view(board: string, authOid?: string): Promise<ApiResponse<LeaderboardView>> {
        if (!BOARD_ID.test(board)) return new ApiResponse(false, null, 'Unknown leaderboard.');
        const mode = boardMode(board, scoreMode);
        const docs = await this.leaderboardRepository.top(board, mode, TOP);
        const players = await this.leaderboardRepository.count({ board });
        await this.playerService.ready();
        const tagged = (d: { authOid: string; name: string }) => { const t = this.playerService.tag(d.authOid, d.name); return { name: t.name, user: t.username, avatar: t.avatar, color: t.color }; };
        const top = docs.map((d, i) => ({ ...tagged(d), value: d.value, at: d.at, rank: i + 1 }));
        let me;
        if (authOid) {
            const mine = await this.leaderboardRepository.mine(board, authOid);
            if (mine) {
                const ahead = await this.leaderboardRepository.count({ board, value: mode === 'max' ? { $gt: mine.value } : { $lt: mine.value } });
                me = { ...tagged(mine), value: mine.value, at: mine.at, rank: ahead + 1 };
            }
        }
        return new ApiResponse(true, { board, mode, top, me, players });
    }

    async boards(): Promise<ApiResponse<BoardSummary[]>> {
        if (!summaryCache || Date.now() - summaryCache.at > 60000) {
            summaryCache = { at: Date.now(), data: await this.leaderboardRepository.summary() };
        }
        return new ApiResponse(true, summaryCache.data);
    }
}
