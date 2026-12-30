# Error logging: status and usage

Branch: `feat/error-logging` (both repos). The full approved plan is below the status.

## Status

- [x] Phase 0: plan in repo, branches created. Sentry org/projects: **to do (user)**; DSNs not set yet
- [x] Phase 1: API logger core, request context (`X-Request-Id`), `AllExceptionsFilter`
- [x] Phase 2: API cleanup (causes kept, no stray `console.*`, password never serialized, unit tests)
- [x] Phase 3: FE logger, `ApiError` + axios interceptors, network layer refactor, error boundaries, `onRequestError`
- [x] Phase 4: Sentry transports + init (both apps); verified against a local fake ingest, not a real Sentry project yet
- [x] Phase 5: FE↔API linking (same `requestId` tag + same trace id); 5xx messages carry `(ref xxxxxxxx)`
- [ ] Phase 6 (optional): PostHog transport

### Follow-ups found along the way (not done)
- Jest has no `moduleNameMapper` for `src/...` imports, so 32 pre-existing spec suites fail to load (unrelated to logging).
- `UserSchema.pre('save')` re-hashes the password on **every** save, not only when it changed (`isModified('password')`).
- Order create/remove in invoice update/remove still runs outside the Mongo transaction.

## How to use

**API (Nest)**
- In services, use Nest's logger; it is routed through `AppLogger`:
  `private readonly logger = new Logger(MyService.name)` → `this.logger.warn('...')`.
- Don't catch just to log. Throw, or wrap with the cause kept:
  `throw new InternalServerErrorException('Failed to X', { cause: error })` and rethrow `HttpException`s unchanged.
- `AllExceptionsFilter` logs every failed request once: 4xx → `warn`, 5xx → `error` + Sentry. It adds `requestId` to the response.
- Request context (`requestId`, `userId`, `userRole`, route) is attached to every log line automatically.

**FE (Next)**
- `import { logger } from "@/lib/logging"` → `logger.error("msg", error, { extra })`, `logger.warn(...)`.
- Network functions don't need try/catch: failures reject with `ApiError` (`status`, `requestId`, `ref`, server message) and are logged once by the interceptor. Just `catch (e) { toast.error(e.message) }`.
- Render/server errors are logged via `src/instrumentation.ts` `onRequestError`; client errors via `error.tsx` / `global-error.tsx`.

**Adding a provider (e.g. PostHog)**: implement `LogTransport` in `transports/`, add a `case` in the transport factory
(`logging.module.ts` / `src/lib/logging/index.ts`), enable it with `LOG_TRANSPORTS` / `NEXT_PUBLIC_LOG_TRANSPORTS`.

**Env**: see `.env.example`. With no DSN set, Sentry is off and logs go to the console only.

---

# Error logging for gold-lab (API + FE), with Sentry as the first provider

## Context

Errors in both apps are currently either lost or flattened into generic messages:

- **API (`gold-lab-nest-api`)**
  - `src/common/filters/http-exception.filter.ts` only catches `HttpException`. Mongo errors (e.g. a bad ObjectId `CastError`) and other unknown errors fall through to Nest's default handler, with no consistent log.
  - Services catch errors and rethrow generic ones, dropping the cause. This is how the "Failed to create invoice" 500 hid the real "transactions need a replica set" error (`invoice.service.ts`, `balance.service.ts:190-195`, `analytic.service.ts`).
  - Stray `console.*` calls: `balance.service.ts:193`, `attendance.service.ts:36`, `salary-payment.controller.ts:27` (a debug log left in).
  - No request ID, so a frontend error can't be matched to a backend log line.
  - **Security:** the `User` schema returns `password` (the bcrypt hash) in API responses. The login response includes it, and the FE copies the whole user into the NextAuth JWT/session (`gold-lab-fe/src/auth.ts` jwt callback, `token.user = user`).
- **FE (`gold-lab-fe`, Next 16 + NextAuth v5)**
  - The 15 files in `src/network/external/*.ts` each wrap calls in `try { … } catch (e) { console.error(e); throw new Error("Failed to fetch X") }`. That loses the HTTP status and the server's message, so toasts show useless text.
  - No `instrumentation.ts`, so errors while rendering on the server go nowhere (e.g. the `getBalanceByCustomer is not a function` crash).
  - Only `src/app/admin/error.tsx` exists, and it only calls `console.error`. There is no `global-error.tsx`.
  - `src/lib/getErrorMessage.ts` (`getAxiosError`) is never used.

**Goal:**
- One small `Logger` per app. Application code depends only on it; providers plug in behind it as *transports*.
- The first transports are Console (pretty or JSON) and **Sentry**. PostHog or others can be added later as one file each.
- Every 5xx can be traced to its root cause, user (ID + role only) and request ID, on both sides.

Decisions confirmed with the user: **Sentry** first; **user ID + role only** (no email or other personal data); **full cleanup** of existing service and network code.

---

## Shared design (same contract in both repos)

Each repo gets its own copy of the core (~150 lines; no shared package yet, since the repos are separate).

```ts
type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogContext {           // filled in automatically
  requestId?: string; userId?: string; userRole?: string;
  route?: string; method?: string; module?: string;
  env: string; release?: string; runtime?: 'node' | 'browser' | 'edge';
}

interface LogEntry {
  level: LogLevel; message: string; timestamp: string;
  error?: SerializedError;       // { name, message, stack, code?, status?, cause?: SerializedError }
  context: LogContext;
  extra?: Record<string, unknown>;   // sensitive fields already removed
}

interface LogTransport {
  readonly name: string;
  minLevel?: LogLevel;
  log(entry: LogEntry): void;
  captureException?(error: unknown, entry: LogEntry): void;
  setUser?(user: { id: string; role?: string } | null): void;
  flush?(timeoutMs?: number): Promise<void>;
}

interface Logger {
  debug/info/warn(message: string, extra?: object): void;
  error(message: string, error?: unknown, extra?: object): void;
  child(context: Partial<LogContext>): Logger;   // e.g. { module: 'InvoiceService' }
  setUser(user: { id: string; role?: string } | null): void;
  flush(timeoutMs?: number): Promise<void>;
}
```

**Core rules (in `logger.ts`, so every transport follows them):**
1. **Level filtering:** `LOG_LEVEL` sets the global minimum; each transport can set its own `minLevel`.
2. **Removing sensitive fields** in `extra` and request bodies before any transport sees them. Keys matched case-insensitively: `password`, `token`, `accessToken`, `authorization`, `cookie`, `secret`, `jwt`. Replaced with `"[REDACTED]"`.
3. **`serializeError`** walks the `error.cause` chain up to 5 levels deep. It keeps `status` and `code` (Mongo codes like 11000) and handles non-`Error` values that get thrown.
4. **Fan-out:** `log` is sent to every transport. `captureException` is called only for `error` level *with* an error object, and only if the error is "reportable" (see 5).
5. **Reportable = server's fault.** HTTP status ≥ 500 or unknown errors are captured. Client errors (4xx: validation, 401/403/404/409) are logged as `warn` and *not* sent to Sentry.
6. **Transports never throw.** Each call is wrapped in try/catch. A failure falls back to `console.error` once, without recursing back into the logger.
7. **Transport list from env** (`LOG_TRANSPORTS=console,sentry`). The Sentry transport is skipped when no DSN is set, so local dev stays console-only.

---

## Phase 0: Setup (both repos)

- Copy this plan into each repo as `docs/logging-plan.md`, with the phase checklists below. It's the record that carries between sessions.
- Create branch `feat/error-logging` in each repo.
- Create a Sentry org with two projects: `gold-lab-api` (Node/Nest) and `gold-lab-fe` (Next.js). Collect the DSNs and an auth token for source map upload. *(Done by the user in the Sentry UI; not needed until Phase 4.)*

---

## Phase 1: API core logger + request context + one global filter (no vendor)

New folder **`src/common/logging/`**:
| File | Purpose |
|---|---|
| `log.types.ts` | The contract above |
| `serialize-error.ts` | Error → `SerializedError`, including the cause chain and HttpException status |
| `redact.ts` | Removes sensitive fields |
| `request-context.ts` | `AsyncLocalStorage<{ requestId, userId?, userRole?, method, route }>` with `runWithContext()` and `getContext()`. Plain Node; no new dependency |
| `app-logger.service.ts` | `AppLogger` implements Nest's `LoggerService` (`log/error/warn/debug/verbose` mapped to the levels), builds `LogEntry` with `getContext()`, fans out to transports, offers `child()`. Injectable as a singleton |
| `transports/console.transport.ts` | `LOG_FORMAT=pretty` (dev: colored one-liner + stack) or `json` (prod: one JSON line per entry) |
| `logging.module.ts` | `@Global()` module that provides `AppLogger` and builds transports from config |

**Config:** add a `logging` block to `src/config/configuration.ts`:
- `LOG_LEVEL` (default `debug` in dev, `info` in prod)
- `LOG_FORMAT`
- `LOG_TRANSPORTS` (default `console`)
- `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE` (used in Phase 4)

Add the keys to `.env` and `.env.development.local` (both gitignored; keep them in sync, per memory).

**Request context middleware** (`src/common/middlewares/request-context.middleware.ts`):
- Reads the incoming `X-Request-Id`, or generates one with `crypto.randomUUID()`.
- Sets the `X-Request-Id` response header and wraps `next()` in `runWithContext`.
- Applied in `AppModule.configure` to **all routes, before `AuthMiddleware`** (including `auth/*`).
- `AuthMiddleware` (`src/common/middlewares/auth.middleware.ts`): after `req.user = user`, write `userId` and `role` into the context.

**Replace the filter:** delete `http-exception.filter.ts` and add `src/common/filters/all-exceptions.filter.ts` with `@Catch()` (catches everything).
- **Maps errors to a status:**
  - `HttpException` → its status
  - Mongoose `CastError` → 400 "Invalid id"
  - `ValidationError` → 400 with field messages
  - Mongo `code === 11000` → 409 "Duplicate value for <field>"
  - Anything else → 500
- **Response body:** the same shape as today (`statusCode, message, error, timestamp, path`) **plus `requestId`**. For 500s the message stays generic; it never leaks internal errors to clients.
- **Logging:** 4xx → `logger.warn` (no capture). 5xx → `logger.error(message, exception, { body: redact(req.body), query })`, which triggers capture.

**Bootstrap (`src/main.ts`):**
- `NestFactory.create(AppModule, { bufferLogs: true })`, then `app.useLogger(app.get(AppLogger))`.
- `app.useGlobalFilters(new AllExceptionsFilter(app.get(AppLogger)))`.
- `app.enableCors({ exposedHeaders: ['X-Request-Id'] })` so the browser can read the header.
- `app.enableShutdownHooks()`, plus `process.on('unhandledRejection' | 'uncaughtException')` → `logger.error` then `flush`.

**Done when:**
- Hitting `GET /api/invoices/not-an-id` returns **400** (it's a 500 today), with `requestId` in both the body and the header.
- A 500 forced on purpose logs one line with the stack, cause chain, requestId, userId and role.
- Nest's own startup logs go through `AppLogger`.

---

## Phase 2: API cleanup (full)

- **Stop swallowing causes.** Pattern: `throw new InternalServerErrorException('Failed to create invoice', { cause: error })`. Remove try/catch blocks that only log and rethrow, and let the global filter handle it. Known spots:
  - `src/modules/invoice/invoice.service.ts`: the create/update catch blocks. Replace the temporary `Logger` added earlier with an injected `AppLogger.child({ module: 'InvoiceService' })`.
  - `src/modules/balance/balance.service.ts` `updateByCustomer` (~line 190): currently turns NotFound into 500. Let `NotFoundException` pass through unchanged.
  - `src/modules/analytic/analytic.service.ts`
  - Every other `catch (` under `src/modules` (8 total): check each one.
- **`console.*`:**
  - `attendance.service.ts:36` → `logger.warn`.
  - `salary-payment.controller.ts:27` (debug log) → delete.
  - `seed.ts` keeps `console` (it's a CLI script).
- **Never return the password hash.** In `src/modules/user/schema/user.schema.ts`, add `toJSON`/`toObject` transforms that delete `password` (and `__v`). That covers every response and the login payload without breaking `comparePassword`, which reads the document, not JSON. Check the login response in `src/modules/auth/auth.service.ts`: if it spreads `user.toObject()`, it gets the transform automatically.
- **Unit tests (Jest is already set up):**
  - `all-exceptions.filter.spec.ts`: status mapping for HttpException, CastError, 11000, unknown; 4xx doesn't capture, 5xx does.
  - `redact.spec.ts`
  - `app-logger.service.spec.ts`: fan-out, level filtering, a throwing transport is isolated.

**Done when:**
- `grep -rn "console\." src --exclude=seed.ts` finds nothing.
- The `npm test` suites pass.
- The login response JSON has no `password`.

---

## Phase 3: FE core logger + ApiError + error boundaries (full)

New folder **`src/lib/logging/`**:
| File | Purpose |
|---|---|
| `log.types.ts`, `serialize-error.ts`, `redact.ts` | Same as the API (copied) |
| `logger.ts` | Core logger that works in both browser and server (no Node-only imports). Detects `runtime` and holds a list of transports |
| `transports/console.transport.ts` | Browser: `console[level]` with a grouped object. Server: one line (JSON in prod) |
| `index.ts` | Exports the shared `logger` instance, configured from `NEXT_PUBLIC_LOG_LEVEL` / `NEXT_PUBLIC_LOG_TRANSPORTS` |

**ApiError + interceptors** (replaces the per-function try/catch):
- `src/lib/api-error.ts`: `class ApiError extends Error { status; code?; requestId?; path?; isClientError }`.
  - `fromAxios(err)` takes `message` from `response.data.message` (joins arrays from ValidationPipe), plus status and `requestId` from the body or `X-Request-Id` header.
  - Network errors or timeouts get `status: 0`.
- `src/lib/axios-interceptors.ts`: `attachInterceptors(instance, side)`.
  - **Request:** sets `X-Request-Id: crypto.randomUUID()`.
  - **Response error:** converts to `ApiError`, then logs once (`warn` for 4xx, `error` for 5xx or network failures; includes method, URL and requestId; skips 401s during sign-in), then rejects with the `ApiError`.
- Apply it in `src/lib/axios-client.ts` and `src/lib/axios-server.ts`. Keep the existing auth request interceptors.

**Network layer refactor (all 15 files in `src/network/external/`):** remove each `try/catch/console.error/throw new Error("Failed…")` so functions just `return (await axios.get(...)).data`. Representative files: `invoices.ts`, `balances.ts`, `customers.ts`.
- Existing callers like `catch(e) { toast.error(e.message) }` keep working, and now show the server's message.
- Delete the unused `src/lib/getErrorMessage.ts`.

**Error boundaries and server rendering errors:**
- `src/app/admin/error.tsx`: replace `console.error` with `logger.error('Admin route error', error, { digest })`. Show the `requestId` when the error is an `ApiError`.
- New `src/app/global-error.tsx` (must render its own `<html><body>`): calls `logger.error` and shows a minimal "Try again".
- New `src/instrumentation.ts`:
  - `register()` sets up the server logger.
  - `onRequestError(err, request, context)` → `logger.error('Server request error', err, { path, routePath, routeType })`. This catches RSC/render crashes like `getBalanceByCustomer`.
- `src/auth.ts`: in `authorize`, log login failures other than wrong credentials as `warn`.

**User on the logger (ID + role only):**
- Client: `src/providers/logger-user-sync.tsx` uses `useSession()` → `logger.setUser({ id, role })` or `null`. Mount it inside the existing providers.
- Server: `src/app/admin/layout.tsx` calls `logger.setUser` from `auth()` per request. Sentry scopes it per request on the server in Phase 4.
- `src/auth.ts` `jwt` callback: store only the user fields the UI needs (`_id, name, username, role, isApproved, …`). Explicitly exclude `password`, even though Phase 2 already stops the API from sending it.

**Done when:**
- A failed API call shows the backend's message in the toast, and the console shows one entry with status and requestId.
- Breaking a server component on purpose logs through `onRequestError` with the route.
- `npm run build` passes.

---

## Phase 4: Sentry transports + setup

**API:** `npm i @sentry/nestjs`
- `src/instrument.ts`: `Sentry.init({ dsn, environment, release, tracesSampleRate: 0.1 (prod) / 1.0 (dev), sendDefaultPii: false })`. Imported **first** in `src/main.ts`. Init is skipped when there's no DSN.
- `SentryModule.forRoot()` in `AppModule` imports (request isolation and tracing).
- `src/common/logging/transports/sentry.transport.ts`:
  - `captureException` → `Sentry.withScope`: tags `requestId`, `route`, `module`; `setUser({ id, role })`; `setExtras(extra)`; `Sentry.captureException(err)`.
  - `log` for `warn`/`info` → `Sentry.addBreadcrumb`, so captured errors carry the recent history.
  - `flush` → `Sentry.flush`.
- `beforeSend`: runs `redact` on `event.request.data` and headers, and drops `cookie`/`authorization`.

**FE:** `npm i @sentry/nextjs`
- `src/instrumentation-client.ts` (browser init) and `sentry.server.config.ts` / `sentry.edge.config.ts`, loaded from `instrumentation.ts` `register()` by `NEXT_RUNTIME`.
- In `instrumentation.ts`, export `onRequestError = Sentry.captureRequestError`, composed with our logger call from Phase 3.
- Wrap `next.config` with `withSentryConfig({ org, project, authToken: SENTRY_AUTH_TOKEN, widenClientFileUpload: true, hideSourceMaps: true })`. Source maps upload only when the token is set (CI/prod).
- `src/lib/logging/transports/sentry.transport.ts`: same behavior as the API version, using `@sentry/nextjs` (works on both browser and server).
- `sendDefaultPii: false`; `beforeSend` removes sensitive fields.
- Proxy (`src/proxy.ts`): leave as is. The edge config covers it.

**Env:**
- API: `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE` (git SHA in CI).
- FE: `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` (build only, never `NEXT_PUBLIC_`), `NEXT_PUBLIC_LOG_TRANSPORTS=console,sentry`.
- Document all of these in each repo's README or `.env.example`.

**Done when:**
- With DSNs set, a forced API 500 shows up in Sentry `gold-lab-api` with a readable stack, `user.id`, role, `requestId` tag and breadcrumbs.
- A forced FE render error shows up in `gold-lab-fe` with the original source lines (source maps working).
- With no DSN, both apps run console-only with no errors.

---

## Phase 5: Linking FE and API errors

- **Trace propagation:**
  - FE: `tracePropagationTargets: [process.env.NEXT_PUBLIC_API]`, so the axios calls carry `sentry-trace`/`baggage` headers.
  - API: Nest CORS `allowedHeaders` must allow `sentry-trace`, `baggage`, `x-request-id`. The default `enableCors()` reflects request headers, so verify it rather than assume.
- **Request ID:** the FE-generated `X-Request-Id` from Phase 3 is reused by the API middleware (it already prefers the incoming header). Tag both Sentry events with the same `requestId`.
- **Errors shown to users:** the toast/error UI shows a short "Ref: <first 8 chars of requestId>" for 5xx, so users can report it.

**Done when:** in Sentry, the FE error and the API error from one failed invoice create share a trace and a `requestId`, and you can move from one to the other.

---

## Phase 6 (later, optional): PostHog

- `transports/posthog.transport.ts` (`posthog-node` on the API; `posthog-js` in the browser), enabled through `LOG_TRANSPORTS`.
- No changes to any code that calls the logger. This is the test that the abstraction holds up.

---

## Critical files

**API**
- `src/main.ts`
- `src/app.module.ts`
- `src/config/configuration.ts`
- `src/common/filters/http-exception.filter.ts` → `all-exceptions.filter.ts`
- `src/common/middlewares/auth.middleware.ts`
- new `src/common/middlewares/request-context.middleware.ts`
- new `src/common/logging/**`
- new `src/instrument.ts`
- `src/modules/user/schema/user.schema.ts`
- `src/modules/{invoice,balance,analytic}/*.service.ts`

**FE**
- `src/lib/axios-client.ts`, `src/lib/axios-server.ts`
- new `src/lib/api-error.ts`, `src/lib/axios-interceptors.ts`, `src/lib/logging/**`
- `src/network/external/*.ts` (15 files)
- `src/app/admin/error.tsx`, new `src/app/global-error.tsx`
- new `src/instrumentation.ts`, `src/instrumentation-client.ts`
- `src/auth.ts`
- `src/app/admin/layout.tsx`
- `next.config.*`

## Verification (end to end)

Run the local stack (`npm run db:local` → API `npm run start:dev` on :4000 → FE `npm run dev` on :3000; logins in the memory note).

1. **API alone (curl with an admin token):**
   - `GET /api/invoices/bad-id` → 400 + `requestId`.
   - `POST /api/invoices/add` with an unknown customer → 404 (not 500), logged as `warn`.
   - Temporarily throw inside `InvoiceService.create` → 500, one `error` log with the cause chain, and a Sentry event (Phase 4+).
   - `POST /api/auth/login` → the response has no `password`.
2. **API tests:** `npm test` (the new filter, redact and logger specs).
3. **FE:**
   - Log in as admin.
   - Trigger a 4xx from a form → the toast shows the server message, and the console has one `warn`.
   - Break a server component temporarily → `onRequestError` log + Sentry event with source-mapped frames.
   - `/api/auth/session` has no `password`.
4. **Linking (Phase 5):** a failed invoice create in the UI produces a FE event and an API event in Sentry with the same `requestId` and trace.
5. **Fallback:** unset the DSNs → both apps start and log to the console only.
6. **Builds:** `npm run build` in both repos.
