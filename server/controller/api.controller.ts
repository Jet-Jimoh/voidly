import { BaseController, Get, Post, Request, Response, AllowAnonymous, NoAuth } from './base.controller';

import { Bootstrap, Injectable } from '../config/bootstrap';

import { AuthService } from '../service/auth.service';
import { S3Service } from '../service/s3.service';
import { UserProfileService } from '../service/user-profile.service';
import { GameDataService } from '../service/game-data.service';
import { ChatService } from '../service/chat.service';

import { ApiResponse } from '../../model/shared.model';
import { UserAuth } from '../../model/auth.model';
import { AuthId } from '../../model/id.model';
import { Config } from '../config/config';

@Injectable()
@Bootstrap()
@AllowAnonymous()
export class APIController extends BaseController {
	constructor(private authService: AuthService, private userProfileService: UserProfileService, private s3Service: S3Service, private gameDataService: GameDataService, private chatService: ChatService) {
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

	// The chat room. Anyone can read and post; the name comes from the
	// server's own session (your username, or Anonymous), never the browser.
	@NoAuth()
	@Get('chat/messages')
	async getChatMessages(req: Request, res: Response) {
		res.send(await this.chatService.getMessages(Number(req.query.after) || 0));
	}

	@NoAuth()
	@Post('chat/messages')
	async postChatMessage(req: Request, res: Response) {
		const user = req.session.user && req.session.user.token ? req.session.user : null;
		const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
		const posterKey = user ? 'user:' + user.oid : 'ip:' + (forwarded || req.socket.remoteAddress || '');
		res.send(await this.chatService.post(req.body && req.body.text, user ? user.username : null, posterKey));
	}
}
