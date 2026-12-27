import { BaseController, Get, Post, Request, Response, AllowAnonymous, NoAuth } from './base.controller';

import { Bootstrap, Injectable } from '../config/bootstrap';

import { AuthService } from '../service/auth.service';
import { S3Service } from '../service/s3.service';
import { UserProfileService } from '../service/user-profile.service';
import { GameDataService } from '../service/game-data.service';
import { ChatService, ChatViewer } from '../service/chat.service';
import { PrivateChatService } from '../service/private-chat.service';
import { SaveService } from '../service/save.service';
import { LeaderboardService } from '../service/leaderboard.service';
import { SocialService, Me } from '../service/social.service';
import { FeedbackService } from '../service/feedback.service';
import { PlayerService } from '../service/player.service';
import { LevelService, LevelViewer } from '../service/level.service';

import { ApiResponse } from '../../model/shared.model';
import { UserAuth } from '../../model/auth.model';
import { AuthId } from '../../model/id.model';
import { Config } from '../config/config';

@Injectable()
@Bootstrap()
@AllowAnonymous()
export class APIController extends BaseController {
	constructor(private authService: AuthService, private userProfileService: UserProfileService, private s3Service: S3Service, private gameDataService: GameDataService, private chatService: ChatService, private privateChatService: PrivateChatService, private saveService: SaveService, private leaderboardService: LeaderboardService, private socialService: SocialService, private feedbackService: FeedbackService, private playerService: PlayerService, private levelService: LevelService) {
		super();
	}

	async init(_req: Request) {

	}

	@NoAuth()
	@Post('auth/create')
	async authenticateOrCreate(req: Request, res: Response) {
		await this.completeAuthentication(req, res, req.body.username, req.body.password, true, false);
	}

	private async completeAuthentication(req: Request, res: Response, username: string, password: string, create: boolean, bypassPassword: boolean) {
		const data = await this.authService.authenticate(username, password, create, bypassPassword);
		if (data.success) {
			req.session.user = data.data;
			await this.init(req);
			req.session.start(data.data);
		}

		res.send(data);
	}

	@NoAuth()
	@Post('auth/update')
	async updateAuth(req: Request, res: Response) {
		const data = await this.authService.updateAuth(req.body.username, req.body.password, req.body.newPassword);
		res.send(data);
	}

	@NoAuth()
	@Post('auth')
	async authenticate(req: Request, res: Response) {
		let data: ApiResponse<UserAuth>;

		if (req.session.user && req.session.user.token) {
			data = await this.authService.authenticate(req.session.user.username, null, false, true);
		}
		else if (String(req.get('Authorization') || '').replace(/^Bearer\s*/i, '').trim()) {
			// A token was sent but isn't valid (signed with old keys, damaged):
			// a clear 401 so the site knows to sign out, unlike a server hiccup.
			return this.unauthorizedAccess(res);
		}
		else if (req.body) {
			data = await this.authService.authenticate(req.body.username, req.body.password);
		}

		if (!data) {
			return this.sendError(res, 'authentication failed');
		}

		if (data.success) {
			req.session.start(data.data);
		}

		res.send(data);
	}

	@NoAuth()
	@Post('auth/code/request')
	async requestLoginCode(req: Request, res: Response) {
		const { username } = req.body;
		if (!username) {
			return this.sendError(res, 'username is required');
		}
		const data = await this.authService.requestLoginCode(username);
		res.send(data);
	}

	@NoAuth()
	@Post('auth/code/verify')
	async verifyLoginCode(req: Request, res: Response) {
		const { username, code } = req.body;
		if (!username || !code) {
			return this.sendError(res, 'username and code are required');
		}
		const data = await this.authService.verifyLoginCode(username, code);
		if (data.success) {
			req.session.start(data.data);
		}
		res.send(data);
	}

	@NoAuth()
	@Post('auth/password/reset')
	async requestPasswordReset(req: Request, res: Response) {
		const { username } = req.body;
		if (!username) {
			return this.sendError(res, 'username is required');
		}
		const data = await this.authService.requestPasswordReset(username);
		res.send(data);
	}

	@NoAuth()
	@Post('auth/password/reset/confirm')
	async resetPassword(req: Request, res: Response) {
		const { username, code, newPassword } = req.body;
		if (!username || !code || !newPassword) {
			return this.sendError(res, 'username, code, and newPassword are required');
		}
		const data = await this.authService.resetPassword(username, code, newPassword);
		res.send(data);
	}

	@Get('user/profile')
	async getProfile(req: Request, res: Response) {
		const data = await this.userProfileService.getProfile(AuthId(req.session.user.oid));
		res.send(data);
	}

	@Post('user/profile')
	async updateProfile(req: Request, res: Response) {
		const { firstName, lastName } = req.body;
		if (!firstName || !lastName) {
			return this.sendError(res, 'firstName and lastName are required');
		}
		const data = await this.userProfileService.updateProfile(AuthId(req.session.user.oid), firstName, lastName);
		res.send(data);
	}

	@Post('auth/invite')
	async invite(req: Request, res: Response) {
		const { username } = req.body;
		if (!username) {
			return this.sendError(res, 'username is required');
		}
		const data = await this.authService.invite(username, req.session.user.oid);
		res.send(data);
	}

	@NoAuth()
	@Post('auth/invite/redeem')
	async redeemInvite(req: Request, res: Response) {
		const { code } = req.body;
		if (!code) {
			return this.sendError(res, 'code is required');
		}
		const data = await this.authService.redeemInviteCode(code);
		if (data.success) {
			req.session.user = data.data;
			await this.init(req);
			req.session.start(data.data);
		}
		res.send(data);
	}

	@Get('upload/info')
	async getUploadInfo(req: Request, res: Response) {
		const result = await this.s3Service.getUploadInfo(Config.S3_BUCKET.CONTEXT, 'documents', req.query.filename, req.query.fileType, req.query.isPublic === 'true');
		this.sendSuccess(res, result);
	}

	// All-player play counts for hub tile sizing. Anonymous: anyone playing
	// counts, signed in or not.
	@NoAuth()
	@Get('games/views')
	async getGameViews(_req: Request, res: Response) {
		res.send(await this.gameDataService.getViewCounts());
	}

	@NoAuth()
	@Post('games/views')
	async recordGameViews(req: Request, res: Response) {
		res.send(await this.gameDataService.recordViews(req.body && req.body.counts));
	}

	@Get('game-data')
	async getGameData(req: Request, res: Response) {
		const data = await this.gameDataService.getGameData(AuthId(req.session.user.oid));
		res.send(data);
	}

	@Post('game-data')
	async saveGameData(req: Request, res: Response) {
		const { highScores, recentGames, progress } = req.body;
		const data = await this.gameDataService.saveGameData(AuthId(req.session.user.oid), highScores, recentGames, progress);
		res.send(data);
	}

	// Account saves, item by item (see model/save.model.ts).
	@Get('saves')
	async getSaves(req: Request, res: Response) {
		res.send(await this.saveService.get(AuthId(req.session.user.oid)));
	}

	@Post('saves')
	async mergeSaves(req: Request, res: Response) {
		res.send(await this.saveService.merge(AuthId(req.session.user.oid), req.body && req.body.changes));
	}

	// Leaderboards: anyone can look; signed-in players' bests go on them.
	@NoAuth()
	@Get('leaderboards')
	async getBoards(_req: Request, res: Response) {
		res.send(await this.leaderboardService.boards());
	}

	@NoAuth()
	@Get('leaderboard')
	async getBoard(req: Request, res: Response) {
		const user = this.signedInUser(req);
		res.send(await this.leaderboardService.view(String(req.query.board || ''), user ? String(user.oid) : undefined));
	}

	@Post('leaderboard')
	async submitScores(req: Request, res: Response) {
		const me = this.me(req);
		await this.playerService.ready();
		res.send(await this.leaderboardService.submit(me.oid, this.playerService.nameOf(me.oid, me.username), req.body && req.body.scores));
	}

	// Friends and online games.
	@Get('social/pulse')
	async socialPulse(req: Request, res: Response) {
		res.send(await this.socialService.pulse(this.me(req), req.query.since === undefined ? -1 : Number(req.query.since) || 0));
	}

	@Get('friends')
	async getFriends(req: Request, res: Response) {
		res.send(await this.socialService.friends(this.me(req)));
	}

	@Post('friends/request')
	async requestFriend(req: Request, res: Response) {
		res.send(await this.socialService.request(this.me(req), req.body && req.body.name));
	}

	@Post('friends/accept')
	async acceptFriend(req: Request, res: Response) {
		res.send(await this.socialService.accept(this.me(req), req.body && req.body.name));
	}

	@Post('friends/remove')
	async removeFriend(req: Request, res: Response) {
		res.send(await this.socialService.remove(this.me(req), req.body && req.body.name));
	}

	@Post('rooms/invite')
	async inviteToGame(req: Request, res: Response) {
		const b = req.body || {};
		res.send(await this.socialService.invite(this.me(req), b.name, b.game, b.setup));
	}

	@Post('rooms/answer')
	async answerInvite(req: Request, res: Response) {
		const b = req.body || {};
		res.send(await this.socialService.answer(this.me(req), b.id, !!b.join));
	}

	@Get('rooms/room')
	async getRoom(req: Request, res: Response) {
		res.send(await this.socialService.room(this.me(req), req.query.id, Number(req.query.from) || 0, req.query.wait === '1', String(req.query.st || '')));
	}

	@Post('rooms/move')
	async roomMove(req: Request, res: Response) {
		const b = req.body || {};
		res.send(await this.socialService.move(this.me(req), b.id, b.at, b.move, !!b.over));
	}

	@Post('rooms/leave')
	async leaveRoom(req: Request, res: Response) {
		res.send(await this.socialService.leave(this.me(req), req.body && req.body.id));
	}

	// The chat room. Anyone can read and post; the name comes from the
	// server's own session (your username, or Anonymous), never the browser.
	@NoAuth()
	@Get('chat/messages')
	async getChatMessages(req: Request, res: Response) {
		res.send(await this.chatService.getMessages(Number(req.query.after) || 0, this.chatViewer(req)));
	}

	@NoAuth()
	@Post('chat/messages')
	async postChatMessage(req: Request, res: Response) {
		await this.playerService.ready();
		res.send(await this.chatService.post(req.body && req.body.text, this.chatViewer(req)));
	}

	@NoAuth()
	@Post('chat/delete')
	async deleteChatMessage(req: Request, res: Response) {
		res.send(await this.chatService.remove(req.body && req.body.id, this.chatViewer(req)));
	}

	@NoAuth()
	@Post('chat/report')
	async reportChatMessage(req: Request, res: Response) {
		res.send(await this.chatService.report(req.body && req.body.id, this.chatViewer(req)));
	}

	@Post('chat/mute')
	async muteChatPoster(req: Request, res: Response) {
		res.send(await this.chatService.mute(req.body && req.body.id, req.body && req.body.hours, this.chatViewer(req)));
	}

	// Private chats. All need an account (no @NoAuth), and the service only
	// lets the people in a chat see it.
	@Get('private/chats')
	async privateChats(req: Request, res: Response) {
		res.send(await this.privateChatService.list(this.me(req)));
	}

	@Post('private/create')
	async createPrivateChat(req: Request, res: Response) {
		res.send(await this.privateChatService.create(this.me(req), req.body && req.body.names, req.body && req.body.title));
	}

	@Get('private/thread')
	async privateThread(req: Request, res: Response) {
		res.send(await this.privateChatService.thread(this.me(req), req.query.id, Number(req.query.before) || 0));
	}

	@Post('private/send')
	async sendPrivateMessage(req: Request, res: Response) {
		res.send(await this.privateChatService.send(this.me(req), req.body && req.body.id, req.body && req.body.text));
	}

	@Post('private/add')
	async addToPrivateChat(req: Request, res: Response) {
		res.send(await this.privateChatService.add(this.me(req), req.body && req.body.id, req.body && req.body.name));
	}

	@Post('private/leave')
	async leavePrivateChat(req: Request, res: Response) {
		res.send(await this.privateChatService.part(this.me(req), req.body && req.body.id, req.body && req.body.name));
	}

	@Post('private/delete')
	async deletePrivateMessage(req: Request, res: Response) {
		res.send(await this.privateChatService.remove(this.me(req), req.body && req.body.id));
	}

	@Post('private/report')
	async reportPrivateMessage(req: Request, res: Response) {
		res.send(await this.privateChatService.report(this.me(req), req.body && req.body.id));
	}

	// Profiles: your own (to edit), anyone's card, and finding players by name.
	@Get('profile/me')
	async getMyProfile(req: Request, res: Response) {
		const me = this.me(req);
		res.send(await this.playerService.mine(me.oid, me.username));
	}

	@Post('profile/me')
	async updateMyProfile(req: Request, res: Response) {
		const me = this.me(req);
		res.send(await this.playerService.update(me.oid, me.username, req.body || {}));
	}

	@NoAuth()
	@Get('profile')
	async getProfileCard(req: Request, res: Response) {
		const user = this.signedInUser(req);
		res.send(await this.playerService.card(req.query.u, user ? String(user.oid) : null));
	}

	@Get('players/search')
	async searchPlayers(req: Request, res: Response) {
		res.send(await this.playerService.search(req.query.q, this.me(req).oid));
	}

	// Feedback: anyone can send it; only admins (ADMIN_USERNAMES) can read it.
	@NoAuth()
	@Post('feedback')
	async sendFeedback(req: Request, res: Response) {
		res.send(await this.feedbackService.send(req.body && req.body.text, req.body && req.body.page, this.chatViewer(req)));
	}

	@NoAuth()
	@Get('feedback')
	async getFeedback(req: Request, res: Response) {
		res.send(await this.feedbackService.inbox(this.chatViewer(req)));
	}

	@Post('feedback/mark')
	async markFeedback(req: Request, res: Response) {
		res.send(await this.feedbackService.mark(req.body && req.body.id, req.body && req.body.done, this.chatViewer(req)));
	}

	@Post('feedback/delete')
	async deleteFeedback(req: Request, res: Response) {
		res.send(await this.feedbackService.remove(req.body && req.body.id, this.chatViewer(req)));
	}

	// Levels players built and made public. Anyone can look and play; sharing,
	// liking and reporting need an account.
	@NoAuth()
	@Get('levels')
	async getLevels(req: Request, res: Response) {
		res.send(await this.levelService.list(req.query.game, req.query.sort, req.query.page, this.levelViewer(req)));
	}

	@NoAuth()
	@Get('levels/one')
	async getLevel(req: Request, res: Response) {
		res.send(await this.levelService.one(req.query.id, this.levelViewer(req)));
	}

	@Get('levels/mine')
	async getMyLevels(req: Request, res: Response) {
		res.send(await this.levelService.mine(req.query.game, this.levelViewer(req)));
	}

	@Post('levels/publish')
	async publishLevel(req: Request, res: Response) {
		res.send(await this.levelService.publish(req.body, this.levelViewer(req)));
	}

	@Post('levels/unpublish')
	async unpublishLevel(req: Request, res: Response) {
		res.send(await this.levelService.unpublish(req.body && req.body.id, this.levelViewer(req)));
	}

	@NoAuth()
	@Post('levels/played')
	async playedLevel(req: Request, res: Response) {
		res.send(await this.levelService.play(req.body && req.body.id, this.levelViewer(req)));
	}

	@Post('levels/like')
	async likeLevel(req: Request, res: Response) {
		res.send(await this.levelService.like(req.body && req.body.id, req.body && req.body.on, this.levelViewer(req)));
	}

	@Post('levels/report')
	async reportLevel(req: Request, res: Response) {
		res.send(await this.levelService.report(req.body && req.body.id, this.levelViewer(req)));
	}

	private levelViewer(req: Request): LevelViewer {
		const user = this.signedInUser(req);
		return { ...this.chatViewer(req), oid: user ? String(user.oid) : null };
	}

	private signedInUser(req: Request): any {
		return req.session.user && req.session.user.token ? req.session.user : null;
	}

	private me(req: Request): Me {
		return { oid: String(req.session.user.oid), username: req.session.user.username };
	}

	private chatViewer(req: Request): ChatViewer {
		const user = this.signedInUser(req);
		const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
		return { username: user ? user.username : null, display: user ? this.playerService.nameOf(String(user.oid), user.username) : undefined, posterKey: user ? 'user:' + user.oid : 'ip:' + (forwarded || req.socket.remoteAddress || '') };
	}
}
