import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseService, ApiResponse } from './base.service';
import { AppService } from './app.service';
import { AuthRepository } from '../repository/auth.repository';
import { PlayerProfileRepository, ProfileDoc } from '../repository/player-profile.repository';
import { LeaderboardRepository } from '../repository/leaderboard.repository';
import { FriendRepository } from '../repository/friend.repository';
import { RUDE_PATTERN } from './chat.service';
import { SaveService } from './save.service';
import { AuthId } from '../../model/id.model';
import { AVATARS, AVATAR_COLORS, BIO_MAX, DISPLAY_NAME_MAX, DISPLAY_NAME_MIN, NAME_CHARS, tidyName, type PlayerProfile, type PlayerTag, type PublicProfile } from '../../model/profile.model';

interface Player { oid: string; username: string; since: number; profile: ProfileDoc | null }

const REFRESH_MS = 60000;
const SEARCH_LIMIT = 6;
const RUDE = new RegExp(RUDE_PATTERN.source, 'i');

// Everyone's names and pictures, kept in memory: the player list is small, and
// it's needed on every leaderboard, friends list and chat message. Shared by
// every copy of the service (the server makes one per signed-in user).
const cache = {
    byOid: new Map<string, Player>(),
    byName: new Map<string, string>(), // username → oid
    loadedAt: 0,
    loading: null as Promise<void> | null,
};
const searches = new Map<string, number[]>(); // who's searching, and when (to stop scraping)

/** Edit distance between two short strings. */
function distance(a: string, b: string): number {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        let prev = row[0];
        row[0] = i;
        for (let j = 1; j <= b.length; j++) {
            const keep = row[j];
            row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
            prev = keep;
        }
    }
    return row[b.length];
}

/** How well `q` matches a name: 0 best, Infinity no match. Allows a typo or two. */
function matchScore(q: string, name: string): number {
    if (!name) return Infinity;
    if (name.startsWith(q)) return 0;
    if (name.includes(q)) return 1;
    const slack = q.length <= 4 ? 1 : 2;
    const d = Math.min(distance(q, name.slice(0, q.length)), distance(q, name.slice(0, q.length + 1)), distance(q, name.slice(0, Math.max(1, q.length - 1))), distance(q, name));
    return d <= slack ? 2 + d : Infinity;
}

@Injectable()
@Bootstrap()
export class PlayerService extends BaseService {
    constructor(protected appService: AppService, protected authRepository: AuthRepository, protected profileRepository: PlayerProfileRepository,
        protected leaderboardRepository: LeaderboardRepository, protected friendRepository: FriendRepository,
        protected saveService: SaveService) {
        super(appService);
    }

    /** Loads (or refreshes) the player list. */
    async ready(force = false): Promise<void> {
        if (!force && Date.now() - cache.loadedAt < REFRESH_MS) return;
        if (cache.loading) return cache.loading;
        cache.loading = (async () => {
            try {
                const [users, profiles] = await Promise.all([this.authRepository.players(), this.profileRepository.all()]);
                const prof = new Map(profiles.map((p) => [p.authOid, p]));
                const byOid = new Map<string, Player>(), byName = new Map<string, string>();
                for (const u of users) {
                    if (!u.oid || !u.username) continue;
                    const oid = String(u.oid);
                    // A record's id starts with the time it was made.
                    const since = u.id && /^[0-9a-f]{24}$/.test(u.id) ? parseInt(u.id.slice(0, 8), 16) * 1000 : 0;
                    byOid.set(oid, { oid, username: u.username, since, profile: prof.get(oid) || null });
                    byName.set(u.username, oid);
                }
                cache.byOid = byOid;
                cache.byName = byName;
                cache.loadedAt = Date.now();
            } finally {
                cache.loading = null;
            }
        })();
        return cache.loading;
    }

    /** Someone's tag, from the list as it stands (no waiting). */
    tag(oid: string, fallback: string): PlayerTag {
        const p = cache.byOid.get(String(oid));
        if (!p) return { username: fallback, name: fallback, avatar: 0, color: 0 };
        return { username: p.username, name: p.profile?.displayName || p.username, avatar: p.profile?.avatar ?? 0, color: p.profile?.color ?? 0 };
    }

    /** Display name for someone, or `fallback` if they haven't set one. */
    nameOf(oid: string, fallback: string): string {
        return this.tag(oid, fallback).name;
    }

    private full(p: Player): PlayerProfile {
        const pr = p.profile;
        return {
            username: p.username, name: pr?.displayName || p.username, displayName: pr?.displayName || '',
            avatar: pr?.avatar ?? 0, color: pr?.color ?? 0, bio: pr?.bio || '', favorite: pr?.favorite || '', since: p.since,
        };
    }

    async mine(oid: string, username: string): Promise<ApiResponse<PlayerProfile>> {
        await this.ready();
        let p = cache.byOid.get(oid);
        if (!p) { await this.ready(true); p = cache.byOid.get(oid); }
        if (!p) p = { oid, username, since: 0, profile: null };
        return new ApiResponse(true, this.full(p));
    }

    async update(oid: string, username: string, body: any): Promise<ApiResponse<PlayerProfile>> {
        await this.ready();
        const p = cache.byOid.get(oid) || { oid, username, since: 0, profile: null };
        const was = p.profile;
        const displayName = tidyName(typeof body?.displayName === 'string' ? body.displayName : was?.displayName || '');
        if (displayName) {
            if (displayName.length < DISPLAY_NAME_MIN || displayName.length > DISPLAY_NAME_MAX) return new ApiResponse(false, null, `Display names are ${DISPLAY_NAME_MIN} to ${DISPLAY_NAME_MAX} characters.`);
            if (!NAME_CHARS.test(displayName)) return new ApiResponse(false, null, 'Display names can use letters, numbers, spaces and . _ - \'');
            if (RUDE.test(displayName)) return new ApiResponse(false, null, 'Please pick a different display name.');
            // Nobody can take a name that looks like someone else's.
            const lower = displayName.toLowerCase();
            for (const other of cache.byOid.values()) {
                if (other.oid === oid) continue;
                if (other.username === lower || (other.profile?.displayName || '').toLowerCase() === lower) return new ApiResponse(false, null, 'Someone else already uses that name.');
            }
        }
        const bio = tidyName(typeof body?.bio === 'string' ? body.bio : was?.bio || '');
        if (bio.length > BIO_MAX) return new ApiResponse(false, null, `Keep it under ${BIO_MAX} characters.`);
        if (RUDE.test(bio)) return new ApiResponse(false, null, 'Please keep your profile friendly.');
        const pick = (v: unknown, n: number, keep: number): number => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < n ? (v as number) : keep);
        const favorite = typeof body?.favorite === 'string' ? body.favorite : was?.favorite || '';
        if (favorite && !/^\/[a-z0-9-]{1,40}$/.test(favorite)) return new ApiResponse(false, null, 'Unknown game.');
        const doc: ProfileDoc = {
            authOid: oid, displayName, bio, favorite,
            avatar: pick(body?.avatar, AVATARS.length, was?.avatar ?? 0), color: pick(body?.color, AVATAR_COLORS.length, was?.color ?? 0), at: Date.now(),
        };
        await this.profileRepository.put(doc);
        p.profile = doc;
        cache.byOid.set(oid, p);
        cache.byName.set(p.username, oid);
        // Leaderboards keep a copy of the name to show.
        this.leaderboardRepository.rename(oid, displayName || p.username).catch(() => undefined);
        return new ApiResponse(true, this.full(p));
    }

    async card(username: unknown, viewerOid: string | null): Promise<ApiResponse<PublicProfile>> {
        if (typeof username !== 'string' || username.length > 60) return new ApiResponse(false, null, 'No player with that name.');
        await this.ready();
        let oid = cache.byName.get(username.trim().toLowerCase());
        if (!oid) { await this.ready(true); oid = cache.byName.get(username.trim().toLowerCase()); }
        const p = oid && cache.byOid.get(oid);
        if (!p) return new ApiResponse(false, null, 'No player with that name.');
        const [boards, links, achievements] = await Promise.all([
            this.leaderboardRepository.ofPlayer(p.oid), this.friendRepository.of(p.oid),
            this.saveService.achievements(AuthId(p.oid)).catch((): string[] => []), // the card still opens without them
        ]);
        const finishes = boards.filter((b) => b.board.startsWith('done:')).map((b) => ({ game: b.board.slice(5), secs: b.value })).sort((a, b) => a.secs - b.secs);
        let link: PublicProfile['link'] = viewerOid ? 'none' : 'signed-out';
        if (viewerOid === p.oid) link = 'you';
        else if (viewerOid) {
            const l = links.find((d) => d.from === viewerOid || d.to === viewerOid);
            if (l) link = l.accepted ? 'friends' : l.from === viewerOid ? 'outgoing' : 'incoming';
        }
        return new ApiResponse(true, { ...this.full(p), friends: links.filter((d) => d.accepted).length, finishes, boards: boards.length, achievements, link });
    }

    /** Players whose username or display name matches `q` (typos allowed), best first. */
    async search(q: unknown, viewerOid: string): Promise<ApiResponse<PlayerTag[]>> {
        const text = typeof q === 'string' ? tidyName(q).toLowerCase() : '';
        if (text.length < 3 || text.length > 40) return new ApiResponse(true, []);
        const now = Date.now(), times = (searches.get(viewerOid) || []).filter((t) => now - t < 10000);
        if (times.length >= 25) return new ApiResponse(false, [], 'Slow down a little.');
        times.push(now);
        searches.set(viewerOid, times);
        if (searches.size > 5000) searches.clear();
        await this.ready();
        const hits: { p: Player; score: number }[] = [];
        for (const p of cache.byOid.values()) {
            if (p.oid === viewerOid) continue;
            const score = Math.min(matchScore(text, p.username), matchScore(text, (p.profile?.displayName || '').toLowerCase()) + 0.5);
            if (score < Infinity) hits.push({ p, score });
        }
        hits.sort((a, b) => a.score - b.score || a.p.username.length - b.p.username.length || a.p.username.localeCompare(b.p.username));
        return new ApiResponse(true, hits.slice(0, SEARCH_LIMIT).map(({ p }) => this.tag(p.oid, p.username)));
    }
}
