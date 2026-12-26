export class BaseConfig {
    static ENVIRONMENT = 'dev';
    static APP_NAME = 'voidly';

    static SERVER_NAME = 'local';
    static SERVER_PORT = 8080;
    static REMOTE_SERVER_PORT = 3000;
    static FORCE_ENABLE_CONSOLE_LOG = false;
    static LOAD_BALANCED_REQUEST = false;

    static RUN_TIME: number = null;
    static DATABASE_MAINTENANCE_MODE: boolean = false;

    static APP_API_SECRET = '';

    static MONGO_CONNECTIONS = {
        APP: { ip: '127.0.0.1:27017', db: 'voidly', user: '', password: '' },
        AUDIT: { ip: '127.0.0.1:27017', db: 'voidly', user: '', password: '' },
        LOG: { ip: '127.0.0.1:27017', db: 'voidly', user: '', password: '' },
        WAREHOUSE: { ip: '127.0.0.1:27017', db: 'voidly', user: '', password: '' },
    };

    static EMAIL = {
        tag: 'voidly',
        from: '',
        fromName: '',
        admin: ['']
    }

    static RATE_LIMIT = {
        SKIP_TOKEN: `TOKEN_LIMITER_KQGmnq8vwrKjmx9nDWpQ`,
        ATTEMPTS: 3,
        TIME_LIMIT: 10000
    };

    static APP_INDEX_PAGE = '/dist/index.html';
    static APP_URL = '';

    /*** ACCESS KEYS ***/
    static OPEN_AI_KEY = '';
    static GEMINI_API_KEY = '';
    static CLAUDE_API_KEY = '';
    
    static MANDRILL_API_KEY = '';
    static MANDRILL = {
        API_URL: 'https://mandrillapp.com/api/1.0'
    };

    static AWS_ACCESS_KEY = '';
    static AWS_ACCESS_SECRET = '';

    static AWS_LAMBDA_ACCESS_KEY = '';
    static AWS_LAMBDA_ACCESS_SECRET = '';

    static S3_BUCKET ={
        CONTEXT: ''
    }

    static SERVERLESS = false;

    /** Websites allowed to call the API from a browser (CORS). Empty = any. */
    static ALLOWED_ORIGINS: string[] = [];
    /** Usernames (lower case) that can take down chat messages and mute people. */
    static ADMIN_USERNAMES: string[] = [];
}