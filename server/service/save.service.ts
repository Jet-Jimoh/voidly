import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseService, ApiResponse } from './base.service';
import { AppService } from './app.service';
import { SaveRepository } from '../repository/save.repository';
import { GameDataRepository } from '../repository/game-data.repository';
import { SaveEntries, SaveEntry, isSaveKey, pickEntry, ACHIEVEMENT_KEY, SAVE_MAX_BYTES } from '../../model/save.model';
import { authid } from '../../model/id.model';

// Deleted items are remembered this long so a device that was offline
// doesn't bring them back; after that they are forgotten.
const FORGET_DELETED_MS = 90 * 86400000;
// The browser can't claim a change from the future.
const MAX_CLOCK_AHEAD_MS = 5 * 60000;

// One merge at a time per account, so two devices saving at once can't undo
// each other (shared by every copy of the service: there's one per user).
const queues = new Map<string, Promise<unknown>>();

@Injectable()
@Bootstrap()
export class SaveService extends BaseService {

    constructor(protected appService: AppService, protected saveRepository: SaveRepository, protected gameDataRepository: GameDataRepository) {
        super(appService);
    }

    private serial<T>(key: string, job: () => Promise<T>): Promise<T> {
        const before = queues.get(key) || Promise.resolve();
        const run = before.catch(() => undefined).then(job);
        queues.set(key, run);
        run.finally(() => { if (queues.get(key) === run) queues.delete(key); }).catch(() => undefined);
        return run;
    }

    private async load(authOid: authid): Promise<SaveEntries> {
        const doc = await this.saveRepository.get(authOid);
        if (doc && doc.blob) {
            try { return JSON.parse(doc.blob) as SaveEntries; } catch { return {}; }
        }
        // First time on the new save format: bring over the old all-in-one save.
        // Its items count as very old (t = 1), so any newer change on a device wins.
        const old = await this.gameDataRepository.getByAuthOid(authOid);
        const out: SaveEntries = {};
        if (old) {
            for (const [k, v] of Object.entries(old.highScores || {})) if (typeof v === 'number' && isSaveKey('ai-games:' + k)) out['ai-games:' + k] = { v: String(v), t: 1 };
            for (const [k, v] of Object.entries(old.progress || {})) if (typeof v === 'string' && isSaveKey(k)) out[k] = { v, t: 1 };
        }
        return out;
    }

    async get(authOid: authid): Promise<ApiResponse<{ entries: SaveEntries; now: number }>> {
        return new ApiResponse(true, { entries: await this.load(authOid), now: Date.now() });
    }

    /** Ids of the achievements in someone's save, newest first (for their profile card). */
    async achievements(authOid: authid): Promise<string[]> {
        const entries = await this.load(authOid);
        return Object.entries(entries)
            .filter(([key, e]) => key.startsWith(ACHIEVEMENT_KEY) && e && typeof e.v === 'string')
            .sort(([, a], [, b]) => (Number(b.v) || 0) - (Number(a.v) || 0))
            .map(([key]) => key.slice(ACHIEVEMENT_KEY.length))
            .filter((id) => /^[a-z0-9-]{1,40}$/.test(id))
            .slice(0, 200);
    }

    /** Merges a device's changed items into the account, item by item. */
    merge(authOid: authid, changes: unknown): Promise<ApiResponse<{ now: number; kept: number }>> {
        return this.serial(String(authOid), async () => {
            if (!changes || typeof changes !== 'object' || Array.isArray(changes)) {
                return new ApiResponse(false, null, 'changes must be an object');
            }
            const now = Date.now();
            const entries = await this.load(authOid);
            let kept = 0;
            for (const [key, raw] of Object.entries(changes as Record<string, any>)) {
                if (!isSaveKey(key) || !raw || typeof raw !== 'object') continue;
                const v = raw.v === null ? null : typeof raw.v === 'string' ? raw.v : undefined;
                const t = Number(raw.t);
                if (v === undefined || !Number.isFinite(t) || t < 0) continue;
                const incoming: SaveEntry = { v, t: Math.min(t, now + MAX_CLOCK_AHEAD_MS) };
                const winner = pickEntry(key, entries[key], incoming);
                if (winner) { entries[key] = winner; if (winner === incoming || winner.v === incoming.v) kept++; }
            }
            // Forget long-deleted items; refuse to grow past the size cap.
            let bytes = 0;
            for (const [key, e] of Object.entries(entries)) {
                if (e.v === null && now - e.t > FORGET_DELETED_MS) { delete entries[key]; continue; }
                bytes += key.length + (e.v ? e.v.length : 0);
            }
            if (bytes > SAVE_MAX_BYTES) {
                return new ApiResponse(false, null, 'Your account save is full.');
            }
            await this.saveRepository.put(authOid, JSON.stringify(entries));
            return new ApiResponse(true, { now, kept });
        });
    }
}
