import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseService, ApiResponse } from './base.service';
import { AppService } from './app.service';
import { ChatService } from './chat.service';
import { FeedbackService } from './feedback.service';
import { PlayerService } from './player.service';
import { AuthRepository } from '../repository/auth.repository';
import { FriendRepository } from '../repository/friend.repository';
import { PrivateChatDoc, PrivateChatRepository } from '../repository/private-chat.repository';
import { PrivateMessageDoc, PrivateMessageRepository } from '../repository/private-message.repository';
import { PRIVATE_CHAT_MAX_PEOPLE, PRIVATE_CHAT_TITLE_MAX, PrivateChatView, PrivateMessage, PrivateThread } from '../../model/private-chat.model';
import { wake } from '../lib/wake';

interface Person { oid: string; username: string }

const PAGE = 60; // messages sent at a time
const KEEP_DAYS = 90; // older messages are deleted
const MAX_CHATS = 100; // per person
const NEW_CHATS_PER_HOUR = 20;
const PREVIEW = 80;

// Shared by every copy of the service (the server makes one per signed-in user).
const started = new Map<string, number[]>(); // who → when they started chats lately
let posts = 0;

/**
 * Private chats between people with accounts. Every call checks you're in the
 * chat first; to anyone else it looks like it doesn't exist.
 */
@Injectable()
@Bootstrap()
export class PrivateChatService extends BaseService {
    constructor(protected appService: AppService, protected chatRepository: PrivateChatRepository, protected messageRepository: PrivateMessageRepository, protected chatService: ChatService,
        protected feedbackService: FeedbackService, protected playerService: PlayerService, protected authRepository: AuthRepository, protected friendRepository: FriendRepository) {
        super(appService);
    }

    private view(c: PrivateChatDoc, me: Person): PrivateChatView {
        return {
            id: c.id!, title: c.title, owner: c.owner === me.oid,
            others: c.members.map((oid, i) => ({ oid, name: c.names[i] })).filter((m) => m.oid !== me.oid).map((m) => this.playerService.tag(m.oid, m.name)),
            unread: (c.unread || {})[me.oid] || 0, lastAt: c.lastAt, last: c.last,
        };
    }

    private messageView(m: PrivateMessageDoc, me: Person): PrivateMessage {
        return { id: m.id!, text: m.text, at: m.at, ...(m.by ? { from: this.playerService.tag(m.by, m.name) } : {}), ...(m.by === me.oid ? { mine: true } : {}) };
    }

    private async chatFor(me: Person, id: unknown): Promise<PrivateChatDoc | null> {
        if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return null;
        const c = await this.chatRepository.get(id);
        return c && c.members.includes(me.oid) ? c : null;
    }

    private async person(name: unknown): Promise<Person | null> {
        if (typeof name !== 'string' || !name.trim() || name.length > 60) return null;
        const user: any = await this.authRepository.getByUsername(name.trim().toLowerCase());
        return user && user.oid && !user.virtual ? { oid: String(user.oid), username: user.username } : null;
    }

    private async note(c: PrivateChatDoc, text: string, tell: string[]): Promise<void> {
        const at = Date.now();
        await this.messageRepository.add({ chat: c.id!, by: '', name: '', text, at });
        await this.chatRepository.bump(c.id!, text, at, []);
        for (const oid of tell) wake('user:' + oid);
    }

    /** Messages waiting for you across all your chats. */
    async unread(oid: string): Promise<number> {
        return (await this.chatRepository.of(oid)).reduce((n, c) => n + ((c.unread || {})[oid] || 0), 0);
    }

    async list(me: Person): Promise<ApiResponse<PrivateChatView[]>> {
        const [chats] = await Promise.all([this.chatRepository.of(me.oid), this.playerService.ready()]);
        return new ApiResponse(true, chats.map((c) => this.view(c, me)));
    }

    /** Starts a chat with these people. One other person and no name: opens the chat you already have. */
    async create(me: Person, names: unknown, title: unknown): Promise<ApiResponse<PrivateChatView>> {
        const wanted = Array.isArray(names) ? [...new Set(names.filter((n): n is string => typeof n === 'string').map((n) => n.trim().toLowerCase()).filter(Boolean))] : [];
        if (!wanted.length) return new ApiResponse(false, null, 'Add at least one person.');
        if (wanted.length >= PRIVATE_CHAT_MAX_PEOPLE) return new ApiResponse(false, null, `A chat can have up to ${PRIVATE_CHAT_MAX_PEOPLE} people.`);
        const people: Person[] = [];
        for (const n of wanted) {
            const p = await this.person(n);
            if (!p) return new ApiResponse(false, null, `There's no player called ${n.slice(0, 60)}.`);
            if (p.oid !== me.oid && !people.some((q) => q.oid === p.oid)) people.push(p);
        }
        if (!people.length) return new ApiResponse(false, null, 'Add someone other than yourself.');
        const name = this.chatService.tidy(title).slice(0, PRIVATE_CHAT_TITLE_MAX);
        const [mine] = await Promise.all([this.chatRepository.of(me.oid), this.playerService.ready()]);
        if (people.length === 1 && !name) {
            const same = mine.find((c) => !c.title && c.members.length === 2 && c.members.includes(people[0].oid));
            if (same) return new ApiResponse(true, this.view(same, me));
        }
        // Someone who walked out of their chat with you isn't dragged into a new one, unless you're friends.
        for (const p of people) {
            if (mine.some((c) => (c.left || []).includes(p.oid)) && !(await this.friends(me.oid, p.oid))) return new ApiResponse(false, null, `${p.username} left a chat with you. You can add them once you're friends.`);
        }
        if (mine.length >= MAX_CHATS) return new ApiResponse(false, null, 'You have a lot of chats. Leave one first.');
        const now = Date.now();
        const lately = (started.get(me.oid) || []).filter((t) => now - t < 3600000);
        if (lately.length >= NEW_CHATS_PER_HOUR) return new ApiResponse(false, null, "That's a lot of new chats. Try again in a while.");
        started.set(me.oid, [...lately, now]);
        if (started.size > 5000) started.clear();
        const all = [{ oid: me.oid, username: me.username }, ...people];
        const doc: PrivateChatDoc = { title: name, owner: me.oid, members: all.map((p) => p.oid), names: all.map((p) => p.username), left: [], unread: {}, lastAt: now, last: '', createdAt: now };
        const id = await this.chatRepository.add(doc);
        const c = { ...doc, id };
        await this.note(c, `${this.playerService.nameOf(me.oid, me.username)} started the chat`, people.map((p) => p.oid));
        return new ApiResponse(true, this.view(c, me));
    }

    private async friends(a: string, b: string): Promise<boolean> {
        const link = await this.friendRepository.between(a, b);
        return !!link && !!link.accepted;
    }

    /** The newest messages (or the ones before `before`). Opening the newest marks the chat read. */
    async thread(me: Person, id: unknown, before: number): Promise<ApiResponse<PrivateThread>> {
        const c = await this.chatFor(me, id);
        if (!c) return new ApiResponse(false, null, "You're not in that chat any more.");
        // Marked read before looking: a message landing in between stays unread rather than being missed.
        if (!before) await this.chatRepository.read(c.id!, me.oid);
        const [docs] = await Promise.all([this.messageRepository.page(c.id!, before, PAGE + 1), this.playerService.ready()]);
        const more = docs.length > PAGE;
        return new ApiResponse(true, { chat: { ...this.view(c, me), unread: 0 }, messages: (more ? docs.slice(1) : docs).map((m) => this.messageView(m, me)), more });
    }

    async send(me: Person, id: unknown, raw: unknown): Promise<ApiResponse<PrivateMessage>> {
        const c = await this.chatFor(me, id);
        if (!c) return new ApiResponse(false, null, "You're not in that chat any more.");
        const checked = await this.chatService.check(raw, 'user:' + me.oid, true);
        if (!checked.text) return new ApiResponse(false, null, checked.problem);
        const doc: PrivateMessageDoc = { chat: c.id!, by: me.oid, name: me.username, text: checked.text, at: Date.now() };
        const saved = await this.messageRepository.add(doc);
        const others = c.members.filter((o) => o !== me.oid);
        await this.chatRepository.bump(c.id!, `${this.playerService.nameOf(me.oid, me.username)}: ${doc.text}`.slice(0, PREVIEW), doc.at, others);
        for (const oid of others) wake('user:' + oid);
        if (++posts % 100 === 0) this.messageRepository.removeOlderThan(Date.now() - KEEP_DAYS * 86400000).catch(() => undefined);
        return new ApiResponse(true, this.messageView({ ...doc, id: saved }, me));
    }

    /** Anyone in the chat can add someone. */
    async add(me: Person, id: unknown, name: unknown): Promise<ApiResponse<boolean>> {
        const c = await this.chatFor(me, id);
        if (!c) return new ApiResponse(false, false, "You're not in that chat any more.");
        const them = await this.person(name);
        if (!them) return new ApiResponse(false, false, 'No player with that username.');
        if (c.members.includes(them.oid)) return new ApiResponse(false, false, `${them.username} is already here.`);
        if ((c.left || []).includes(them.oid) && !(await this.friends(me.oid, them.oid))) return new ApiResponse(false, false, `${them.username} left this chat. Only a friend can add them back.`);
        if (!(await this.chatRepository.join(c.id!, them.oid, them.username, PRIVATE_CHAT_MAX_PEOPLE))) return new ApiResponse(false, false, `A chat can have up to ${PRIVATE_CHAT_MAX_PEOPLE} people.`);
        await this.playerService.ready();
        await this.note(c, `${this.playerService.nameOf(me.oid, me.username)} added ${this.playerService.nameOf(them.oid, them.username)}`, [...c.members, them.oid]);
        return new ApiResponse(true, true);
    }

    /** Leaves a chat, or (whoever started it) takes someone else out. */
    async part(me: Person, id: unknown, name?: unknown): Promise<ApiResponse<boolean>> {
        const c = await this.chatFor(me, id);
        if (!c) return new ApiResponse(true, true);
        let who: Person = me;
        if (name !== undefined && name !== null) {
            if (c.owner !== me.oid) return new ApiResponse(false, false, 'Only the person who started the chat can take someone out.');
            const at = c.names.indexOf(String(name).trim().toLowerCase());
            if (at < 0) return new ApiResponse(true, true);
            who = { oid: c.members[at], username: c.names[at] };
        }
        const mine = who.oid === me.oid;
        // Pull the exact name stored for them (it's what sits beside their id).
        await this.chatRepository.part(c.id!, who.oid, c.names[c.members.indexOf(who.oid)], mine);
        const rest = c.members.filter((o) => o !== who.oid);
        if (!rest.length) {
            await this.messageRepository.removeChat(c.id!);
            await this.chatRepository.remove(c.id!);
            return new ApiResponse(true, true);
        }
        if (c.owner === who.oid) await this.chatRepository.set(c.id!, { owner: rest[0] });
        const whoName = this.playerService.nameOf(who.oid, who.username);
        await this.note(c, mine ? `${whoName} left` : `${this.playerService.nameOf(me.oid, me.username)} removed ${whoName}`, [...rest, who.oid]);
        return new ApiResponse(true, true);
    }

    /** Deletes one of your own messages for everyone. */
    async remove(me: Person, id: unknown): Promise<ApiResponse<boolean>> {
        const m = typeof id === 'string' && /^[a-f0-9]{24}$/.test(id) ? await this.messageRepository.get(id) : null;
        const c = m && await this.chatFor(me, m.chat);
        if (!m || !c) return new ApiResponse(true, true);
        if (m.by !== me.oid) return new ApiResponse(false, false, 'You can only delete your own messages.');
        await this.messageRepository.remove(m.id!);
        // The list shows the newest message: don't leave a deleted one there.
        if (m.at === c.lastAt) await this.chatRepository.set(c.id!, { last: 'Message deleted' });
        for (const oid of c.members) if (oid !== me.oid) wake('user:' + oid);
        return new ApiResponse(true, true);
    }

    /** Sends a message from the chat to the admins (nobody outside the chat can see it otherwise). */
    async report(me: Person, id: unknown): Promise<ApiResponse<boolean>> {
        const m = typeof id === 'string' && /^[a-f0-9]{24}$/.test(id) ? await this.messageRepository.get(id) : null;
        const c = m && await this.chatFor(me, m.chat);
        if (!m || !c || !m.by) return new ApiResponse(false, false, 'That message is gone.');
        const r = await this.feedbackService.send(`Reported private message from ${m.name}: "${m.text}"`, 'Private chat', { username: me.username, posterKey: 'user:' + me.oid });
        return r.success ? new ApiResponse(true, true, 'Thanks. The message was sent to the admins.') : r;
    }
}
