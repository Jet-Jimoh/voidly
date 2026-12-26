import { BaseConfig } from './config.base';
import { DeployConfig } from './deploy.config';
import { Config as ReleaseConfig } from './config.release';
import { Config as QAConfig } from './config.qa';
import { Config as SprintConfig } from './config.sprint';

export let Config = BaseConfig;

declare let process: any;

export function setConfig(_argv: string[]) {
    for(let i = 0, arg; arg = argv[i]; i++) {
        if(arg === '--release') {
            Config = ReleaseConfig;
        }
        else if(arg === '--qa') {
            Config = QAConfig;
        }
        else if(arg === '--sprint') {
            Config = SprintConfig;
        }
        else if(arg === '--domain' && argv[i + 1]) {
            DeployConfig.DOMAIN = argv[i + 1];
        }
        else if(arg === '--bucket' && argv[i + 1]) {
            DeployConfig.BUCKET = argv[i + 1];
        }
        else if(arg === '--log') {
            Config.FORCE_ENABLE_CONSOLE_LOG = true;
        }
    }

    if(Config.ENVIRONMENT !== 'dev') {
        Config.SERVER_PORT = Config.REMOTE_SERVER_PORT;
    }

    if(process.env.CONFIG) {
        const secret = JSON.parse(process.env.CONFIG);
        for(const key in secret) {
            Config[key] = secret[key];
        }
    }

    if(process.env.DEPLOY_CONFIG) {
        const secret = JSON.parse(process.env.DEPLOY_CONFIG);
        for(const key in secret) {
            DeployConfig[key] = secret[key];
        }
    }

    // Plain environment variables, for hosts like Render where secrets are set in
    // the dashboard instead of uploading secure.config.json and .pem files.
    const env = process.env;
    if(env.PORT) {
        Config.SERVER_PORT = Number(env.PORT);
    }
    if(env.APP_API_SECRET) {
        Config.APP_API_SECRET = env.APP_API_SECRET;
    }
    if(env.MONGO_HOST) {
        // e.g. cluster0.abcde.mongodb.net (Atlas) or 127.0.0.1:27017
        const mongo = { ip: env.MONGO_HOST, db: env.MONGO_DB || 'voidly', user: env.MONGO_USER || '', password: env.MONGO_PASSWORD || '' };
        const connections: any = {};
        for(const key in Config.MONGO_CONNECTIONS) {
            connections[key] = { ...mongo };
        }
        Config.MONGO_CONNECTIONS = <any>connections;
    }
    if(env.ALLOWED_ORIGINS) {
        Config.ALLOWED_ORIGINS = env.ALLOWED_ORIGINS.split(',').map((o: string) => o.trim().replace(/\/$/, '')).filter(Boolean);
    }
    if(env.ADMIN_USERNAMES) {
        Config.ADMIN_USERNAMES = env.ADMIN_USERNAMES.split(',').map((u: string) => u.trim().toLowerCase()).filter(Boolean);
    }
    if(env.LOG === '1') {
        Config.FORCE_ENABLE_CONSOLE_LOG = true;
    }

    if((Config.ENVIRONMENT === 'release' || Config.ENVIRONMENT === 'demo') && !Config.FORCE_ENABLE_CONSOLE_LOG) {
        // eslint-disable-next-line @typescript-eslint/no-empty-function
        console.log = () => {};
    }

    console.log('environment:', Config.ENVIRONMENT, 'injected tenant:', DeployConfig.INJECTED_TENANT_ID);
}

const argv = (<string[]>process.argv).slice(2);

if(process.env.ENVIRONMENT) {
    argv.push('--' + process.env.ENVIRONMENT); 
}

setConfig(argv);