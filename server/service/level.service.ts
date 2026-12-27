import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseService, ApiResponse } from './base.service';
import { AppService } from './app.service';
import { ChatService, ChatViewer, RUDE_PATTERN } from './chat.service';
import { PlayerService } from './player.service';
import { LevelDoc, LevelRepository } from '../repository/level.repository';
import { cleanLevel, levelProblem, tidyLevelName, LEVEL_GAMES, LEVEL_NAME_MIN, type LevelGame, type SharedLevel, type SharedLevels } from '../../model/level.model';

const PAGE = 24;
const MAX_PER_PLAYER = 30; // public levels one player can have in a game
const PER_HOUR = 20; // times a player can publish or update in an hour
const REPORTS_TO_HIDE = 3; // this many different people reporting a level takes it down

// Shared by every copy of the service (the server makes one per signed-in user).
const published = new Map<string, number[]>(); // player → times they published lately
const played = new Map<string, number>(); // "player level" → when that play was counted

const isId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
const isGame = (game: unknown): game is LevelGame => LEVEL_GAMES.includes(game as LevelGame);
const rude = (s: string): boolean => s.search(RUDE_PATTERN) >= 0;

/** Who's asking: their account id (null when signed out), name, and a key that tells visitors apart. */
export interface LevelViewer extends ChatViewer { oid: string | null }

// Levels players made and chose to share. Private levels never come here.
@Injectable()
@Bootstrap()
export class LevelService extends BaseService {
    constructor(protected appService: AppService, protected levelRepository: LevelRepository, protected playerService: PlayerService, protected chatService: ChatService) {
        super(appService);
    }

    private card(d: LevelDoc, viewer: LevelViewer): SharedLevel {
        return {
            id: d.id, game: d.game as LevelGame, key: d.key, name: d.name, by: this.playerService.tag(d.authOid, d.username), at: d.at,
            plays: d.plays || 0, likes: Math.max(0, d.likes || 0), liked: !!viewer.oid && (d.likedBy || []).includes(viewer.oid), mine: !!viewer.oid && d.authOid === viewer.oid, data: JSON.parse(d.data),
        };
    }

    async list(game: unknown, sort: unknown, page: unknown, viewer: LevelViewer): Promise<ApiResponse<SharedLevels>> {
        if (!isGame(game)) return new ApiResponse(false, null, 'Unknown game.');
        await this.playerService.ready();
        const n = Math.min(200, Math.max(0, Math.floor(Number(page)) || 0));
        const docs = await this.levelRepository.page(game, sort === 'top', n * PAGE, PAGE + 1);
        return new ApiResponse(true, { levels: docs.slice(0, PAGE).map((d) => this.card(d, viewer)), more: docs.length > PAGE, admin: this.chatService.isAdmin(viewer.username) });
    }

    /** Your own public levels (ones taken down aren't public any more). */
    async mine(game: unknown, viewer: LevelViewer): Promise<ApiResponse<SharedLevel[]>> {
        if (!isGame(game) || !viewer.oid) return new ApiResponse(false, null, 'Unknown game.');
        const docs = await this.levelRepository.ofPlayer(game, viewer.oid);
        return new ApiResponse(true, docs.filter((d) => !d.hidden).map((d) => this.card(d, viewer)));
    }

    async one(id: unknown, viewer: LevelViewer): Promise<ApiResponse<SharedLevel>> {
        const d = isId(id) ? await this.levelRepository.get(id) : null;
        if (!d || d.hidden) return new ApiResponse(false, null, "That level isn't public any more.");
        await this.playerService.ready();
        return new ApiResponse(true, this.card(d, viewer));
    }

    /** Makes a level public, or updates the public copy of it. */
    async publish(body: any, viewer: LevelViewer): Promise<ApiResponse<{ id: string }>> {
        const game = body?.game, key = body?.key;
        if (!isGame(game) || typeof key !== 'string' || !/^[a-z0-9]{6,20}$/.test(key) || !viewer.oid) return new ApiResponse(false, null, "That level didn't come through properly.");
        const name = tidyLevelName(body.name), data = cleanLevel(game, body.data);
        if (name.length < LEVEL_NAME_MIN) return new ApiResponse(false, null, 'Give your level a name first.');
        if (rude(name)) return new ApiResponse(false, null, 'Please pick a friendlier name.');
        if (!data) return new ApiResponse(false, null, "That level didn't come through properly.");
        const problem = levelProblem(game, data);
        if (problem) return new ApiResponse(false, null, problem);
        if (!data.time) return new ApiResponse(false, null, 'Beat your level first, so everyone knows it can be done.');

        const now = Date.now();
        const times = (published.get(viewer.oid) || []).filter((t) => now - t < 3600000);
        if (times.length >= PER_HOUR) return new ApiResponse(false, null, "That's plenty for now. Try again in a while.");

        const fresh = { name, data: JSON.stringify(data), at: now, username: viewer.username };
        const had = await this.levelRepository.byKey(game, viewer.oid, key);
        if (had?.hidden) return new ApiResponse(false, null, 'This level was taken down after players reported it.');
        let id: string;
        if (had) {
            await this.levelRepository.set(had.id, fresh);
            id = had.id;
        } else {
            if ((await this.levelRepository.ofPlayer(game, viewer.oid)).length >= MAX_PER_PLAYER) return new ApiResponse(false, null, `You can have ${MAX_PER_PLAYER} public levels in a game. Make one private first.`);
            id = await this.levelRepository.add({ ...fresh, game, authOid: viewer.oid, key, plays: 0, likes: 0, likedBy: [], reportedBy: [], hidden: false });
        }
        times.push(now);
        published.set(viewer.oid, times);
        return new ApiResponse(true, { id });
    }

    /** Back to private: the public copy goes away. The maker or an admin can do it. */
    async unpublish(id: unknown, viewer: LevelViewer): Promise<ApiResponse<boolean>> {
        const d = isId(id) ? await this.levelRepository.get(id) : null;
        if (!d) return new ApiResponse(true, true); // already gone
        if (d.authOid !== viewer.oid) {
            if (!this.chatService.isAdmin(viewer.username)) return new ApiResponse(false, false, "That isn't your level.");
            return new ApiResponse(true, await this.levelRepository.set(d.id, { hidden: true }));
        }
        // One taken down after reports stays on record, so it can't just be posted again.
        return new ApiResponse(true, d.hidden ? true : await this.levelRepository.delete(d.id));
    }

    async play(id: unknown, viewer: LevelViewer): Promise<ApiResponse<boolean>> {
        if (!isId(id)) return new ApiResponse(false, false, 'Unknown level.');
        const now = Date.now(), who = `${viewer.posterKey} ${id}`;
        if (now - (played.get(who) || 0) < 86400000) return new ApiResponse(true, false); // once a day each
        if (played.size > 20000) for (const [k, t] of played) if (now - t > 3600000) played.delete(k);
        played.set(who, now);
        return new ApiResponse(true, await this.levelRepository.played(id));
    }

    async like(id: unknown, on: unknown, viewer: LevelViewer): Promise<ApiResponse<boolean>> {
        if (!isId(id) || !viewer.oid) return new ApiResponse(false, false, 'Unknown level.');
        await this.levelRepository.like(id, viewer.oid, on !== false);
        return new ApiResponse(true, true);
    }

    async report(id: unknown, viewer: LevelViewer): Promise<ApiResponse<boolean>> {
        const d = isId(id) ? await this.levelRepository.get(id) : null;
        if (!d) return new ApiResponse(false, false, 'Unknown level.');
        if (d.authOid === viewer.oid) return new ApiResponse(false, false, "That's your own level.");
        await this.levelRepository.report(d.id, viewer.oid);
        if (new Set([...(d.reportedBy || []), viewer.oid]).size >= REPORTS_TO_HIDE) await this.levelRepository.set(d.id, { hidden: true });
        return new ApiResponse(true, true);
    }
}
