import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseService, ApiResponse } from './base.service';
import { AppService } from './app.service';
import { FriendRepository } from '../repository/friend.repository';
import { RoomRepository, RoomDoc } from '../repository/room.repository';
import { PlayerService } from './player.service';
import { PrivateChatService } from './private-chat.service';
import { AuthRepository } from '../repository/auth.repository';
import { listen, stampOf, wake } from '../lib/wake';
import { FriendView, RoomView, SocialPulse, ONLINE_GAMES } from '../../model/social.model';

const ONLINE_MS = 75000; // seen this recently = online
const HERE_MS = 12000; // polled the game this recently = has it open
const MAX_FRIENDS = 200;
const MAX_MOVES = 1000; // some games send two per turn (the shot, then where everything ended up)
const MAX_MOVE_CHARS = 4000;
const MAX_SETUP_CHARS = 2000;
const MAX_OPEN_INVITES = 10;
const ROOM_KEEP_MS = 3 * 86400000;

export interface Me { oid: string; username: string }

// Shared by every copy of the service (the server makes one per signed-in user).
const seen = new Map<string, number>(); // last time each player checked in ("online now")
const holding = new Map<string, number>(); // "room:player" → checks held open, so they count as having the game open
let calls = 0;

@Injectable()
@Bootstrap()
export class SocialService extends BaseService {
    constructor(protected appService: AppService, protected friendRepository: FriendRepository, protected roomRepository: RoomRepository, protected authRepository: AuthRepository, protected playerService: PlayerService, protected privateChatService: PrivateChatService) {
        super(appService);
    }

    private touch(oid: string): void {
        seen.set(oid, Date.now());
        if (seen.size > 20000) seen.clear();
        if (++calls % 200 === 0) this.roomRepository.removeOlderThan(Date.now() - ROOM_KEEP_MS).catch(() => undefined);
    }

    private online(oid: string): boolean {
        return Date.now() - (seen.get(oid) || 0) < ONLINE_MS;
    }

    // ---- friends -------------------------------------------------------

    async friends(me: Me): Promise<ApiResponse<FriendView[]>> {
        this.touch(me.oid);
        const [docs] = await Promise.all([this.friendRepository.of(me.oid), this.playerService.ready()]);
        const list: FriendView[] = docs.map((d) => {
            const mine = d.from === me.oid;
            const other = mine ? d.to : d.from;
            const tag = this.playerService.tag(other, mine ? d.toName : d.fromName);
            return {
                name: mine ? d.toName : d.fromName,
                display: tag.name,
                avatar: tag.avatar,
                color: tag.color,
                status: d.accepted ? 'friends' : mine ? 'outgoing' : 'incoming',
                online: d.accepted && this.online(other),
            } as FriendView;
        });
        list.sort((a, b) => Number(b.status === 'incoming') - Number(a.status === 'incoming') || Number(b.online) - Number(a.online) || (a.display || a.name).localeCompare(b.display || b.name));
        return new ApiResponse(true, list);
    }

    private async findUser(name: unknown): Promise<{ oid: string; username: string } | null> {
        if (typeof name !== 'string' || !name.trim() || name.length > 60) return null;
        const user: any = await this.authRepository.getByUsername(name.trim().toLowerCase());
        return user && user.oid && !user.virtual ? { oid: String(user.oid), username: user.username } : null;
    }

    /** Sends a friend request (or accepts theirs, if they already asked you). */
    async request(me: Me, name: unknown): Promise<ApiResponse<boolean>> {
        const them = await this.findUser(name);
        if (!them) return new ApiResponse(false, false, 'No player with that username.');
        if (them.oid === me.oid) return new ApiResponse(false, false, "That's you!");
        const existing = await this.friendRepository.between(me.oid, them.oid);
        if (existing) {
            if (existing.accepted) return new ApiResponse(false, false, `You and ${them.username} are already friends.`);
            if (existing.from === me.oid) return new ApiResponse(false, false, `Already asked. Waiting for ${them.username}.`);
            await this.friendRepository.accept(them.oid, me.oid);
            wake('user:' + them.oid);
            return new ApiResponse(true, true, `You and ${them.username} are now friends.`);
        }
        if ((await this.friendRepository.of(me.oid)).length >= MAX_FRIENDS) return new ApiResponse(false, false, 'Your friends list is full.');
        await this.friendRepository.add({ from: me.oid, fromName: me.username, to: them.oid, toName: them.username, accepted: false, at: Date.now() });
        wake('user:' + them.oid);
        return new ApiResponse(true, true, `Friend request sent to ${them.username}.`);
    }

    async accept(me: Me, name: unknown): Promise<ApiResponse<boolean>> {
        const them = await this.findUser(name);
        const existing = them && await this.friendRepository.between(me.oid, them.oid);
        if (!them || !existing || existing.from !== them.oid) return new ApiResponse(false, false, 'That request is gone.');
        await this.friendRepository.accept(them.oid, me.oid);
        wake('user:' + them.oid);
        return new ApiResponse(true, true);
    }

    /** Unfriends, declines a request, or cancels one you sent. */
    async remove(me: Me, name: unknown): Promise<ApiResponse<boolean>> {
        const them = await this.findUser(name);
        if (them) {
            await this.friendRepository.removeBetween(me.oid, them.oid);
            wake('user:' + them.oid);
        }
        return new ApiResponse(true, true);
    }

    // ---- online games ---------------------------------------------------

    private view(r: RoomDoc, me: Me, from = 0): RoomView {
        const youHost = r.host === me.oid;
        const otherSeen = youHost ? r.guestSeen : r.hostSeen;
        return {
            id: r.id || String((r as any)._id), game: r.game, host: r.hostName, guest: r.guestName, youHost, status: r.status, setup: r.setup,
            moves: (r.moves || []).slice(from), byHost: (r.byHost || []).slice(from), from, updatedAt: r.updatedAt,
            otherHere: holding.has(`${r.id || String((r as any)._id)}:${youHost ? r.guest : r.host}`) || Date.now() - (otherSeen || 0) < HERE_MS,
        };
    }

    private async roomFor(me: Me, id: unknown): Promise<RoomDoc | null> {
        if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return null;
        const r = await this.roomRepository.get(id);
        return r && (r.host === me.oid || r.guest === me.oid) ? r : null;
    }

    /** Invites a friend to a game. */
    async invite(me: Me, name: unknown, game: unknown, setup: unknown): Promise<ApiResponse<RoomView>> {
        if (typeof game !== 'string' || !ONLINE_GAMES[game]) return new ApiResponse(false, null, "That game can't be played online.");
        const them = await this.findUser(name);
        const link = them && await this.friendRepository.between(me.oid, them.oid);
        if (!them || !link || !link.accepted) return new ApiResponse(false, null, 'You can only invite friends.');
        const open = (await this.roomRepository.openFor(me.oid)).filter((r) => r.host === me.oid && r.status === 'invited');
        if (open.length >= MAX_OPEN_INVITES) return new ApiResponse(false, null, 'Too many invites waiting. Try again later.');
        const now = Date.now();
        const doc: RoomDoc = {
            game, host: me.oid, hostName: me.username, guest: them.oid, guestName: them.username, status: 'invited',
            setup: typeof setup === 'string' ? setup.slice(0, MAX_SETUP_CHARS) : '', moves: [], byHost: [],
            createdAt: now, updatedAt: now, hostSeen: now, guestSeen: 0,
        };
        const saved = await this.roomRepository.add(doc);
        wake('user:' + them.oid);
        return new ApiResponse(true, this.view({ ...doc, id: saved.id }, me));
    }

    async answer(me: Me, id: unknown, join: boolean): Promise<ApiResponse<RoomView>> {
        const r = await this.roomFor(me, id);
        if (!r || r.guest !== me.oid || r.status !== 'invited') return new ApiResponse(false, null, 'That invite has expired.');
        const now = Date.now();
        const changes: Partial<RoomDoc> = { status: join ? 'active' : 'declined', updatedAt: now, guestSeen: now };
        await this.roomRepository.set(r.id!, changes, { status: 'invited' });
        wake('room:' + r.id);
        wake('user:' + me.oid);
        return new ApiResponse(true, this.view({ ...r, ...changes }, me));
    }

    /**
     * The room, with only the moves after `from`. Also marks you as having the
     * game open. With `wait`, holds the answer until there's a move after `from`
     * or the status is no longer `status` (or for a while).
     */
    async room(me: Me, id: unknown, from: number, wait = false, status = ''): Promise<ApiResponse<RoomView>> {
        this.touch(me.oid);
        // Listen before looking, so a move made in between isn't missed.
        const news = wait && typeof id === 'string' ? listen('room:' + id) : null;
        try {
            let r = await this.roomFor(me, id);
            if (!r) return new ApiResponse(false, null, 'That game has ended.');
            if (news && (r.moves || []).length <= from && r.status === status && (status === 'active' || status === 'invited')) {
                const key = `${r.id}:${me.oid}`;
                holding.set(key, (holding.get(key) || 0) + 1);
                try {
                    await news.done;
                } finally {
                    const left = holding.get(key)! - 1;
                    if (left > 0) holding.set(key, left);
                    else holding.delete(key);
                }
                this.touch(me.oid);
                r = await this.roomFor(me, id);
                if (!r) return new ApiResponse(false, null, 'That game has ended.');
            }
            const now = Date.now();
            const seenNow: Partial<RoomDoc> = r.host === me.oid ? { hostSeen: now } : { guestSeen: now };
            this.roomRepository.set(r.id!, seenNow).catch(() => undefined);
            return new ApiResponse(true, this.view({ ...r, ...seenNow }, me, Math.max(0, Math.min(from || 0, (r.moves || []).length))));
        } finally {
            if (news) news.cancel();
        }
    }

    /**
     * Adds your move. `at` is how many moves you'd seen; if someone moved in the
     * meantime it's refused and you catch up first. In a head-to-head game the
     * host moves first and then turns alternate (a move may pass the turn back by
     * sending `again`), checked here so nobody can move twice.
     */
    async move(me: Me, id: unknown, at: unknown, move: unknown, over: boolean): Promise<ApiResponse<RoomView>> {
        const r = await this.roomFor(me, id);
        if (!r) return new ApiResponse(false, null, 'That game has ended.');
        if (r.status !== 'active') return new ApiResponse(false, this.view(r, me), r.status === 'invited' ? 'Waiting for your friend to join.' : 'This game is over.');
        if (typeof move !== 'string' || move.length > MAX_MOVE_CHARS) return new ApiResponse(false, null, 'Bad move.');
        const moves = r.moves || [];
        if (Number(at) !== moves.length) return new ApiResponse(false, this.view(r, me, Math.max(0, Number(at) || 0)), 'out-of-date');
        if (moves.length >= MAX_MOVES) return new ApiResponse(false, null, 'This game is too long.');
        const isHost = r.host === me.oid;
        if (!ONLINE_GAMES[r.game].coop) {
            let parsed: any = {};
            try { parsed = JSON.parse(move); } catch { /* not JSON: an ordinary move */ }
            // Whose turn: host first; a "pass" or "again" is just another move in the list.
            const turnHost = this.hostToMove(r);
            if (turnHost !== isHost && !parsed.resign) return new ApiResponse(false, this.view(r, me, moves.length), "It's not your turn.");
        }
        const now = Date.now();
        const changes: Partial<RoomDoc> = { updatedAt: now, ...(isHost ? { hostSeen: now } : { guestSeen: now }), ...(over ? { status: 'over' as const } : {}) };
        const ok = await this.roomRepository.push(r.id!, move, isHost, moves.length, changes);
        if (!ok) {
            const fresh = await this.roomRepository.get(r.id!);
            return new ApiResponse(false, fresh ? this.view(fresh, me, moves.length) : null, 'out-of-date');
        }
        wake('room:' + r.id);
        return new ApiResponse(true, this.view({ ...r, ...changes, moves: [...moves, move], byHost: [...(r.byHost || []), isHost] }, me, moves.length));
    }

    /** Head-to-head turn order: the host starts; after each move the turn swaps unless that move said {"again":true}. */
    private hostToMove(r: RoomDoc): boolean {
        const i = (r.moves || []).length - 1;
        if (i < 0) return true;
        let again = false;
        try { again = !!JSON.parse(r.moves[i]).again; } catch { /* plain move */ }
        return again ? r.byHost[i] : !r.byHost[i];
    }

    /** Leaves a game (it ends for both). */
    async leave(me: Me, id: unknown): Promise<ApiResponse<boolean>> {
        const r = await this.roomFor(me, id);
        if (r && (r.status === 'active' || r.status === 'invited')) {
            await this.roomRepository.set(r.id!, { status: r.status === 'invited' && r.guest === me.oid ? 'declined' : 'over', updatedAt: Date.now() });
            wake('room:' + r.id);
            wake('user:' + r.guest); // an invite they hadn't answered goes away
        }
        return new ApiResponse(true, true);
    }

    /**
     * Friend requests waiting on you, invites to games and unread private
     * messages. Send back the `stamp` as `since` to have the answer held until
     * something changes.
     */
    async pulse(me: Me, since = -1): Promise<ApiResponse<SocialPulse>> {
        this.touch(me.oid);
        const key = 'user:' + me.oid;
        if (since >= 0 && stampOf(key) === since) {
            await listen(key).done;
            this.touch(me.oid);
        }
        const stamp = stampOf(key);
        const [links, rooms, unread] = await Promise.all([this.friendRepository.of(me.oid), this.roomRepository.openFor(me.oid), this.privateChatService.unread(me.oid)]);
        return new ApiResponse(true, {
            requests: links.filter((d) => !d.accepted && d.to === me.oid).length,
            invites: rooms.filter((r) => r.status === 'invited' && r.guest === me.oid && Date.now() - r.createdAt < 3600000).map((r) => this.view(r, me, (r.moves || []).length)),
            unread,
            stamp,
        });
    }
}
