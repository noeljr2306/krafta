# Krafta API

NestJS API that holds the business rules. Design: [architecture](../../docs/architecture.md), [endpoints and errors](../../docs/backend/api-contract.md), [deploying](../../docs/backend/deploy.md).

## Run it

Needs Node.js 20.19+, 22.12+ or 24+ and Docker. From the repository root:

```bash
npm install
npm run services:up                       # local Postgres and S3-compatible store
cp apps/api/.env.example apps/api/.env
npm run db:migrate                        # create the tables
npm run db:seed                           # demo data; deletes everything first
npm run dev:api
```

- API: http://localhost:4000/v1/health
- Swagger UI: http://localhost:4000/docs, raw OpenAPI document: `/docs-json`

If a variable is missing or invalid, the API prints its name and stops. Without `NODE_ENV` it runs as production; `dev:api` sets `development`.

## Local services

| Service | Address | Credentials |
|---|---|---|
| Postgres 16 | `localhost:5434`, database `krafta` | `krafta` / `krafta` |
| S3 (SeaweedFS) | `http://localhost:9100`, private bucket `krafta-files` | `krafta` / `krafta-local-secret` |

Set `KRAFTA_DB_PORT` or `KRAFTA_S3_PORT` to use other ports. `npm run services:down` stops both and keeps their data.

## Scripts

Run from the root with `-w api`, for example `npm test -w api`.

| Script | Does |
|---|---|
| `dev` | Compiles, starts, and restarts on changes |
| `build` / `start` | Compiles to `dist/` / runs it |
| `lint`, `typecheck` | Static checks |
| `test` | Unit and end-to-end tests. Needs `services:up` |
| `db:migrate` | Applies migrations that have not run yet |
| `prisma:migrate` | Creates and applies a migration after a schema change. Local only |
| `admin:create` | Creates an admin user. See below |
| `db:seed` | Replaces all data with demo data. Local only |
| `db:convert` | Converts old data to the new columns. A dry run unless `--apply` is given |
| `ledger:check` | Lists bookings whose ledger does not match their escrow status. Only reads |
| `ids:move` | Moves base64 IDs to the bucket. A dry run unless `--apply` is given. See [id-documents.md](../../docs/backend/id-documents.md) |
| `openapi:export` | Writes `apps/api/openapi.json` (not committed). Needs no database |

After changing a route or DTO, run `npm run client:generate` from the root and commit [`packages/api-client`](../../packages/api-client/README.md). CI (`.github/workflows/ci.yml`) fails when it is out of date.

## Create an admin

```bash
npm run admin:create -- --email you@example.com --name "Your Name"
```

It asks for the password without showing it, and refuses an email that already exists. It uses `DATABASE_URL`; a database on another machine also needs `--confirm-host <host>`.

## Tests

End-to-end tests start the real app. Each test file that needs data calls `createTestDatabase("<name>")`, which replaces the database `krafta_test_<name>` on the local Postgres. Set `TEST_DATABASE_URL` to use another server; anything not on this machine is refused.

Every response in these tests is compared with the OpenAPI document. Status 599 (`CONTRACT_MISMATCH`) means the route's DTO or `@ApiErrors()` is wrong. `test/access.test.ts` lists who may call each route, and fails for a route that is missing.

Files go to the bucket `krafta-test` in the local store, which the tests create. `TEST_S3_ENDPOINT` changes the address, also only to this machine.

`npm run container:check`, from the root, builds the production image and runs it with production settings in a throwaway database and file store. It needs `services:up` and Linux. It runs the [journeys](../../packages/api-client/README.md#try-it), then checks the ledger, a clean stop and a restored backup.

## Conventions

- Settings: add the variable to `src/config/env.ts` and `.env.example`, then inject `Env`.
- Errors: throw `ApiException` with a code from `src/errors/api-exception.ts`. Unexpected errors reach the client only as `INTERNAL_ERROR`.
- Error tracking: log at `error` with the cause in `err`, and it also goes to Sentry. Only the fields listed in `src/logging/error-reporting.ts` are sent with it. An `ApiException` is not sent, so log its cause where you throw it.
- Documentation: give a controller `@ApiDefaultResponse({ type: ErrorResponse })`, and each route its response type and `@ApiErrors()` with the codes it can return. Read headers with `@RequestHeader()`, because `@Headers()` makes them required in the client.
- Access: every route needs an access token. Use `@Public()` to open one, `@Roles("ADMIN")` to limit it, and `@RequireActive()` where a deactivated user must be stopped at once, such as payments. Admin routes always check this. `@CurrentUser()` gives the caller.
- Rate limits: `src/auth/rate-limiter.ts`. Behind a reverse proxy, set `TRUST_PROXY` to the number of proxies, or every client shares one address.
- Request bodies: a DTO class with `class-validator`. Unknown fields are rejected. Use `@Text()` for text and `@MayBeOmitted()` for optional fields that must not be null, both in `src/validation/text.ts`.
- Lists: extend `PageQueryDto` and use the helpers in `src/pagination`: `newest-first.ts` for lists ordered by `createdAt`, otherwise `cursor.ts`.
- Public technician data: only through `DirectoryService`, which decides who is visible and which columns are read.
- Bookings: only `BookingsService` changes a status, using the table in `src/bookings/state-machine.ts`. `allowedActions` comes from the same file.
- Reviews: only `ReviewsService` writes a review, and the rating and count on a profile.
- Admin writes: add an audit row in the same transaction. `test/admin.test.ts` fails for an admin route that is not in its list.
- Payments: only `PaymentsService` calls the provider and writes the ledger, inside the transaction that changes the booking. Change the booking first, then move the money. Set `SIMULATED_PAYMENT_FAILURES=hold` to see a payment fail.
- Scheduled jobs: `AutoReleaseJob` and `IdRetentionJob`, each off unless its variable in `.env` is `true`. They must stay safe when several instances run them at once.
- Notifications: `NotificationsService`, called after the transaction commits, never inside it. In `BookingsService`, give the transition an `event`. Who is told and the wording are in `src/notifications/messages.ts`. Without `RESEND_API_KEY` and `EMAIL_FROM`, messages are only logged; production does not start without them.
- ID documents: only through `ObjectStore`. Never return a key or log a signed URL, and write an audit row before giving out a link.
- Logs: JSON (readable in development) with the request ID, which is also in the `X-Request-Id` response header. Headers, bodies and query strings are not logged, and common secret fields are redacted. Do not put secrets in log messages.

## Database

`prisma/schema.prisma` is the only schema, and the web app generates its client from it too. Never use `prisma db push`: change the schema, run `npm run prisma:migrate`, and read the generated SQL. Prisma replaces a column by dropping it, which loses its data.

Demo accounts use the password `krafta-demo`, for example `admin@krafta.local`, `ada@krafta.local` (customer) and `maria@krafta.local` (professional). The seed refuses production and databases on other machines. Overriding that needs both `ALLOW_DESTRUCTIVE_SEED=true` and `SEED_PASSWORD`.

Existing databases made with `db push`, including the live one: see [live-database.md](../../docs/backend/live-database.md).
