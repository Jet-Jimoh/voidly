import * as express from 'express';
var cors = require('cors');
import { BaseRouter } from './router/base.router';
import { Config } from './config/config';

import { Injector } from './config/bootstrap';
import { BaseController } from './controller/base.controller';
import { AddressInfo } from 'net';
import { SecretManager } from './config/secret-manager';
import { UserHeaderKey } from '../model/user.model';
import { Database, DatabaseConnection } from './database/database';
import { signingKeyProblem } from './lib/session';

export class Server {
    private app: express.Application;
    private server: any;
    routesInitialized: boolean;
    
    constructor(private router: BaseRouter, hasStaticContent: boolean = true) {
        this.app = express();

        // Lets the host (and you) check the server is up, and whether the database is connected yet.
        const keyProblem = signingKeyProblem();
        if(keyProblem) {
            console.error('sign-in keys problem:', keyProblem);
        }
        this.app.get('/api/health', (_req, res) => {
            res.json({ ok: true, ready: !!this.routesInitialized, signIn: keyProblem || 'ok' });
        });

        if(hasStaticContent) {
            this.initStatic();
        }

        if(Config.SERVERLESS) {
            this.initRoutes();
        }
        else {
            SecretManager.init().then(()=> {
                this.initDB().then(() => {
                    this.initRoutes();
                    console.log('database connected, routes ready');
                }).catch((err) => {
                    // Without this the server sits there answering nothing; say why.
                    console.error('could not connect to the database:', err && err.message);
                });
            });

            const server = this.app.listen(Config.SERVER_PORT, () => {
                var host = (<AddressInfo>server.address()).address;
                var port = (<AddressInfo>server.address()).port;

                console.log(`${Config.APP_NAME} server listening at http://%s:%s`, host, port);
            });

            this.server = server;
        }
    }

    private async initDB() {
        await Database.openAll([DatabaseConnection.APP, DatabaseConnection.AUDIT, DatabaseConnection.LOG]);
    }

    private initRoutes() {
        if(!this.routesInitialized) {
            const origins = Config.ALLOWED_ORIGINS;
            this.app.use(cors({ origin: origins.length ? origins : true, exposedHeaders: [UserHeaderKey.Authorization, UserHeaderKey.AppAuthorization, UserHeaderKey.CacheVersionId, UserHeaderKey.RateLimiter] }));

            this.router.init().forEach((route) => {
                this.app.use(route.path, (<BaseController>Injector.get(route.controller)).getRouter(route.path));
            });

            this.routesInitialized = true;
        }
    }

    private initStatic() {
        this.app.use('/', express.static('../ui/dist/browser', { index: '_' }));
    }

    getServer() {
        return this.server;
    }

    getApp(): express.Application {
        return this.app;
    }
}