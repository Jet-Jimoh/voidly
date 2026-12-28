# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project overview

Voidly is two largely independent codebases in one repo:

- **Frontend** (repo root: `src/`, `games/`, `components/`, `shared/`, `event/`, `public/`, `theme.css`) — a client-side, framework-free TypeScript PWA game arcade (Snake, Tetris, 2048, Connect Four, Pong, Wordle, Sudoku, Solitaire, etc.), built with Vite.
- **Backend** (`server/`) — an Express + MongoDB API server providing user authentication/registration, profiles, invites, AI chat proxying, and file uploads.

**The two are not currently wired together.** Nothing under `src/`, `components/`, or `shared/` calls the `/api` endpoints — the frontend persists everything (high scores, recent games, settings) to `localStorage`. Don't assume auth/session state is available in game code unless you're the one adding that integration.

`model/` and `utility/` are shared TypeScript sources imported by relative path (`../../model/...`, `../../utility/...`) from `server/`; they have no build step of their own.

## Commands

### Frontend (run from repo root)
- `npm run dev` — Vite dev server on port 4173 (opens browser, strict port).
- `npm run build` — production build (outputs to `dist/`).
- `npm run preview` — serve the production build on port 4174 (registers the real PWA service worker — deliberately a different port than `dev` so the service worker doesn't hijack dev reloads).
- Type-check only: `npx tsc --noEmit` (root `tsconfig.json`, `strict: true`, includes all `**/*.ts` under the root — this also picks up `server/`, `model/`, `utility/`, etc., though `server/` is meant to be checked against its own, looser `server/tsconfig.json`).

There is no lint or test command configured at the root (no ESLint config, no test runner wired up).

### Backend (`server/`)
`server/package.json` has no `scripts` — install and typecheck manually:
- Install deps: `cd server && npm install` (also run `npm install` in `utility/` — see `npm-install.sh`).
- Typecheck / transpile: `tsc -p server` (compiles to `../build` per `server/tsconfig.json`; `strict: false`, decorators enabled). This is the actual build step used in `deploy/core.build.sh`.
- There's no dev-server npm script; running locally means invoking `server/server.ts` directly (e.g. via `ts-node`, which is a devDependency) or running the compiled output from `tsc -p server`.
- `server/package.json` devDependencies include `@playwright/test`, but no Playwright config or spec files exist in the repo yet.
- MongoDB must be reachable at the address in `Config.MONGO_CONNECTIONS` (defaults to `127.0.0.1:27017`, db `voidly`, no auth) for the server to start meaningfully — `Server` opens `APP`, `AUDIT`, and `LOG` connections before mounting routes.

## Frontend architecture

- **Entry point**: `src/main.ts` imports every game module and its CSS (`?inline`), registers a route per game via `registerGameRoute`, and starts the router.
- **Router**: `src/router.ts` is a minimal hand-rolled History API router (`registerRoute`/`navigate`/`startRouter`) — no framework, no trailing slashes, single `render()` dispatch on `popstate`.
- **Game isolation**: `src/game-shell.ts`'s `mountGameHost` mounts each game inside its own **Shadow DOM**. Games were originally standalone pages and many reuse the same ids/classes (`#score`, `#board`, `#message`); Shadow DOM keeps them from colliding now that they all live in one SPA document. Each game module exports a `mount(shadow: ShadowRoot) => cleanup?` function (the `GameBuilder` type).
- **Adding a game**: add an entry to `src/games-list.ts` (`GAMES`, used to render the hub grid — `size: "md"|"lg"` controls the masonry tile span) *and* wire it up in `src/main.ts` via `registerGameRoute(path, css, mountFn)`. Also add the tile picture as `public/thumbs/<path>.svg` (square, `viewBox="0 0 200 200"`, nothing important in the bottom quarter: the name is drawn over it). The games list and the router registration are maintained separately and must be kept in sync manually.
- **Persistence**: everything is `localStorage`-backed and namespaced — `shared/highscore.ts` (`ai-games:` prefix), `shared/recent-games.ts`. No server round-trip.
- **Shared cross-game utilities**: `shared/` (theme, difficulty, sound, highscore, recent games), all plain functions, no framework.
- **`event/`**: an RxJS-based `EventQueue` (decorator-driven event types) exists but nothing in `src/`/`components/`/`games/` currently uses it — treat it as unused scaffolding unless you're adding a new event-driven feature.
- **PWA**: configured via `vite-plugin-pwa` in `vite.config.ts` — manifest, icons, and Workbox `navigateFallback` all point at this being a single-page, offline-capable app.

## Backend architecture (`server/`)

### Request pipeline
Two composition roots produce the same routes but target different deploy targets:
- `server/app.ts` + `server/router/router.ts` — standalone Express server, routes prefixed `/api`, serves the built frontend as static content (`initStatic` in `server/server.ts`, path `../ui/dist/browser` — note this points at a sibling `ui` directory, not this repo's own `dist/`, a leftover from the template this was based on).
- `server/monolith.app.ts` + `server/router/monolith.router.ts` — sets `Config.SERVERLESS = true`, no `/api` prefix, no static serving; this is the entry point wrapped by `serverless-http` for AWS Lambda (`deploy/lambda/lambda.handler.js`).

Both go through `server/base.app.ts` → `Server` (`server/server.ts`), which opens the Mongo connections (non-serverless only) and mounts one Express router per controller returned by `Router.init()`.

### Controllers and routing (decorator-based)
`server/controller/base.controller.ts` defines the whole routing DSL:
- `@Get(path)` / `@Post(path)` / `@Delete(path)` register a method on the controller's `ApiFactory` (`server/utility/api.factory.ts`), which `getRouter()` later turns into real Express routes. Route path becomes `/` + the decorator's path (lowercased); `'index'` maps to `/`.
- `@NoAuth()` marks a route as publicly accessible; otherwise `isAuthenticated()` requires `req.session.user.token` to be set (or dev mode hitting a non-`/api/` path).
- `@Auth(privilege, resourceIdPath?)` wraps a handler with an `AuthorizationService.isAuthorized()` check (currently a stub that just checks the user has a token — see below).
- Every request gets a `Session` attached (`initSession`) before the controller method runs; controllers are resolved per-tenant through the DI `Injector` (`Injector.get(ctor, req.session.tenantId)`).
- `server/controller/api.controller.ts` (`APIController`) is the one real API surface today: `POST /auth/create`, `POST /auth`, `POST /auth/update`, `GET|POST /user/profile`, `POST /auth/invite[/redeem]`, `GET /upload/info`.
- `server/controller/static.controller.ts` serves `index.html` for non-serverless, non-API routes.

### Dependency injection
`server/config/bootstrap.ts` wraps `injection-js`: `@Injectable() @Bootstrap()` on a class auto-registers it with a global `Injector`. `Injector.get(cls, tenantId)` lazily builds one `ReflectiveInjector` per tenant id (empty string for the default tenant) from every class ever decorated with `@Bootstrap()`. Services, repositories, and controllers all follow this pattern — look at any file in `server/service/`, `server/repository/`, or `server/controller/` for the shape (`@Injectable() @Bootstrap() export class X extends BaseService/BaseRepository/BaseController`).

### Auth & sessions
- `server/service/auth.service.ts` (`AuthService`) handles registration (`bcrypt` hash, `PasswordUtility.isPasswordSecure` — min 8 chars, upper case, digit, symbol from `utility/password.utility.ts`), login (`bcrypt.compare`), and (service methods only: their routes were removed on purpose, do not re-expose them without delivering codes privately, e.g. by email) TOTP-based one-time login codes and password resets (`speakeasy`, 5-minute expiry, stored via `LoginCodeRepository`), and invite-based signup (`InviteRepository`, 7-day expiry codes, "virtual" placeholder `UserAuth` records for invited-but-not-yet-registered users).
- `server/lib/session.ts` (`Session`) is constructed per-request from the `Authorization` header. It signs/verifies JWTs with **RS256** using the keypair in `server/config/app_secret_private.pem` / `app_secret_public.pem` (never print/log these), and separately AES-256-CTR-encrypts the JWT payload (`Crypto.encrypt`/`decrypt` in `server/lib/crypto.ts`) with `Config.APP_API_SECRET`. Tokens are valid 7 days with a 1-day refresh buffer (`start()` reissues a fresh token when the current one is close to expiring). Response headers `Authorization` and `App-Authorization` both carry the bearer token (duplicated because AWS API Gateway was observed stripping `Authorization`).
- `server/service/authorization.service.ts` (`AuthorizationService.isAuthorized`) is currently a stub — it just checks `user && user.token`, ignoring the requested `Privilege`/resource id. Treat any `@Auth(...)`-protected route as "logged in" gated, not fine-grained-permission gated, until this is implemented for real.

### Data layer (MongoDB)
- `server/database/database.ts` (`Database`) manages named connections (`APP`, `AUDIT`, `LOG`, `WAREHOUSE`, `VEILLANCE` — see `Config.MONGO_CONNECTIONS`), keyed/deduped by a hash of `db+ip` so identical connections are shared.
- `server/database/context.ts` (`DatabaseContext`) is a generic CRUD layer over a Mongo collection: `find`/`findOne`/`insert`/`update`/`append`/`pull`/`remove`/`page`/`distinct`/`sum`/`max`. It automatically:
  - Writes a snapshot of the previous document to a parallel `audit.<collection>` collection before every update/remove (`auditLog`), unless `disableAuditLogs` is set (collections literally named `audit.*` disable this to avoid auditing the audit log).
  - Scopes queries/writes by `_tid` (tenant id) when `IDatabaseContextOptions.tenantId` is set and `searchGlobalObjects` isn't.
  - Runs every query through `MongoSanitizer.blockDangerousOperators` (`server/database/mongo-sanitizer.ts`), which strips `$where` recursively as a backstop against NoSQL injection.
- `server/repository/base.repository.ts` (`BaseRepository`) wraps a `DatabaseContext` per entity; concrete repos (`auth.repository.ts`, `user-profile.repository.ts`, `invite.repository.ts`, `login-code.repository.ts`, `error-log.repository.ts`, `email-log.repository.ts`, plus `repository/ai/*`) extend it and add entity-specific queries. Usernames are consistently lower-cased before lookup/storage (`AuthRepository`).
- Mongo `_id` is exposed to callers as a string `id` field (`doc.id = doc._id.toString()`), and app-level ids also carry a separate `oid` (see `model/id.model.ts`) — don't conflate the two.

### Config & secrets
- `server/config/config.base.ts` (`BaseConfig`) defines defaults; `config.qa.ts`/`config.sprint.ts`/`config.release.ts` override per environment, selected in `server/config/config.ts` via CLI flag (`--qa`/`--sprint`/`--release`) or `ENVIRONMENT` env var.
- `server/config/secret-manager.ts` loads `server/config/secure.config.json` at startup and merges keys into `Config` (or `DeployConfig` for `DEPLOY.`-prefixed keys) — this is where real credentials (Mongo passwords, API keys) land at runtime. Don't commit real values there, and don't print its contents.
- `server/config/deploy.config.ts` holds deploy/runtime-only values (server name, injected tenant/platform id).

### AI proxying
`server/service/ai/` fronts multiple LLM providers behind one interface (`IAIService`, `AIServiceToken`): `chatgpt.service.ts`, `gemini.service.ts`, `claude.service.ts`, aggregated by `AIService.getService(model)` which picks a provider by matching `AIModel` against each service's `models` list. `AIService` also owns agent/conversation persistence via `repository/ai/*`.

### Jobs & deploy
- `server/jobs/job.runner.ts` (`JobRunner`) runs background job pipelines (`server/lib/pipeline.ts`) outside the HTTP request cycle — used by `server/jobs/deploy.app.ts` and `server/jobs/onboard.app.ts`/`onboard.job.ts`.
- `deploy/*.sh` build and ship the backend to AWS Lambda: `core.build.sh` runs `tsc -p server` then `npm install --production` into `build/`; `lambda.deploy.sh` + `deploy/lambda/serverless.*.yml` deploy per environment via the Serverless Framework. `deploy/ui.build.sh` references a sibling `ui/` project with per-environment npm scripts (`release`/`sprint`/`qa`/`demo`) that don't exist in this repo's root `package.json` — it's inherited from the template these deploy scripts came from and doesn't currently apply to this repo's frontend, which just uses `vite build`.
