# Krafta API

NestJS API that will hold all business rules. Design: [architecture](../../docs/architecture.md), [endpoints and errors](../../docs/backend/api-contract.md).

## Run it

Needs Node.js 20.12+ and Docker. From the repository root:

```bash
npm install
npm run services:up                       # local Postgres and S3-compatible store
cp apps/api/.env.example apps/api/.env
npm run dev:api
```

- API: http://localhost:4000/v1/health
- Swagger UI: http://localhost:4000/docs, raw OpenAPI document: `/docs-json`

If a variable is missing or invalid, the API prints its name and stops.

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
| `openapi:export` | Writes `apps/api/openapi.json` (not committed). Needs no database |

## Tests

End-to-end tests start the real app. Each test file that needs data calls `createTestDatabase("<name>")`, which replaces the database `krafta_test_<name>` on the local Postgres. Set `TEST_DATABASE_URL` to use another server; anything not on this machine is refused.

## Conventions

- Settings: add the variable to `src/config/env.ts` and `.env.example`, then inject `Env`.
- Errors: throw `ApiException` with a code from `src/errors/api-exception.ts`. Unexpected errors reach the client only as `INTERNAL_ERROR`.
- Request bodies: a DTO class with `class-validator`. Unknown fields are rejected.
- Logs: JSON (readable in development) with the request ID, which is also in the `X-Request-Id` response header. Headers, bodies and query strings are not logged, and common secret fields are redacted. Do not put secrets in log messages.

Until the schema moves here in session 3, the API uses the Prisma client generated from `apps/web/prisma/schema.prisma`.
