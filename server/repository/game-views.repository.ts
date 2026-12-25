import { Bootstrap, Injectable } from '../config/bootstrap';
import { BaseRepository } from './base.repository';
import { GameViewCount } from '../../model/game-data.model';

// One document per game path: { path, views } — the all-player play count
// the hub uses to size tiles.
@Injectable()
@Bootstrap()
export class GameViewsRepository extends BaseRepository {
    constructor() {
        super('game_views');
    }

    increment(path: string, by: number): Promise<void> {
        return this.context.increment({ path }, 'views', by);
    }

    getAll(): Promise<GameViewCount[]> {
        return this.context.find({}, { path: 1, views: 1 });
    }
}
