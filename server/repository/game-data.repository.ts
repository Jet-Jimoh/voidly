import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseRepository } from './base.repository';
import { UserGameData } from '../../model/game-data.model';
import { authid } from '../../model/id.model';

@Injectable()
@Bootstrap()
export class GameDataRepository extends BaseRepository {
    constructor() {
        super('user_game_data');
    }

    getByAuthOid(authOid: authid): Promise<UserGameData> {
        return this.context.findOne({ authOid });
    }

    save(data: UserGameData): Promise<UserGameData> {
        return this.context.update({ authOid: data.authOid }, data, null, { upsert: true });
    }
}
