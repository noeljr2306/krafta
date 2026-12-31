# KRAFTA

A full-stack demo application that connects customers with verified local service providers (electricians, plumbers, cleaners, etc.). This README covers the current web app. The new API has [its own README](apps/api/README.md), and so does its [typed client](packages/api-client/README.md). The planned split into a NestJS API and a Next.js web app is described in [docs/](docs/migration-plan.md).

---

## 🚀 Quick overview

- Framework: **Next.js 16** (App Router, TypeScript)
- UI: **Tailwind CSS v4**
- Auth: **next-auth** (Credentials provider)
- ORM: **Prisma** with **PostgreSQL**
- DB seed + demo data included (see `apps/api/prisma/seed.ts`)

---

##  Features

- Email/password sign-up and sign-in (Credentials provider)
- Role-based users: **CUSTOMER**, **PROFESSIONAL**, **ADMIN**
- Customer: browse technicians, create bookings, submit reviews
- Technician: accept/reject bookings, view jobs
- Admin: view users, verify technicians, basic platform insights
- Protected routes via `apps/web/proxy.ts`

---

## Local development (Windows / macOS / Linux) ✅

### Prerequisites

- Node.js 20.9+
- A PostgreSQL database
- npm 7 or later (the repo uses npm workspaces)

### Install & run

The app is in `apps/web`. Run every command below from the repository root.

1. Clone and install:

```bash
git clone <repository-url>
cd krafta
npm install
```

2. Create `apps/web/.env` (a `.env` in the repository root is not read):

- `API_URL`: API origin, e.g. `http://localhost:4000`
- `WEB_IP_SIGNING_SECRET`: same random value (at least 32 characters) as `WEB_IP_SIGNING_SECRET` in `apps/api/.env`
- `krafta_DATABASE_URL`: PostgreSQL connection string
- `NEXTAUTH_SECRET`: a long random string
- `NEXTAUTH_URL`: e.g. `http://localhost:3000`
- `DEFAULT_ADMIN_EMAIL` / `DEFAULT_ADMIN_PASS`: optional admin login
- `CRON_SECRET`: protects `/api/cron/keep-alive`

3. Create the tables and seed the DB (**seeding deletes all existing data**):

```bash
cp apps/api/.env.example apps/api/.env   # local Postgres from docker-compose.yml
npm run services:up
npm run db:migrate
npm run db:seed
```

These commands use `DATABASE_URL` in `apps/api/.env`. Point `krafta_DATABASE_URL` in `apps/web/.env` at the same database.

4. Start dev server:

```bash
npm run dev
```

Open http://localhost:3000

---

## Notes about the database and seeding 🔧

- The project uses **PostgreSQL** (see `apps/api/prisma/schema.prisma`). The schema changes only through migrations, applied with `npm run db:migrate`.
- `npm run build` does not change the database, but it reads it, so apply the migrations first. For the deployed database, see `docs/backend/live-database.md`.
- The seed script (`apps/api/prisma/seed.ts`) replaces all data with demo users, technicians, bookings and reviews. Every demo account, such as `admin@krafta.local`, uses the password `krafta-demo`.
- The seed refuses to run in production or when the database is not on this machine. To override this, set `ALLOW_DESTRUCTIVE_SEED=true` and a private `SEED_PASSWORD` for that one command. Do not put them in `.env`.
- If `DEFAULT_ADMIN_EMAIL` and `DEFAULT_ADMIN_PASS` are set, they work as an admin login in the web app (see `apps/web/lib/auth.ts`). This is temporary: create a real admin with `npm run admin:create -- --email <email> --name <name>`.

---

## Authentication details

- Uses `@next-auth/prisma-adapter` + `next-auth`.
- Credentials provider uses `bcryptjs` to compare passwords for users that have a `hashedPassword` value.

---

## Useful scripts

- `npm run dev` — start dev server
- `npm run build` — generates the Prisma client, then builds the web app
- `npm start` — run production server
- `npm run lint` — run ESLint in every workspace
- `npm run typecheck` — run the TypeScript compiler without output in every workspace
- `npm test` — run all tests. They need `npm run services:up`
- `npm run dev:api` — start the API
- `npm run container:check` — build the API's production container and test it. Deploying: `docs/backend/deploy.md`
- `npm run services:up` / `services:down` — start or stop the API's local Postgres and file store
- `npm run prisma:generate` — generate Prisma client
- `npm run db:migrate` — apply migrations that have not run yet
- `npm run prisma:migrate` — create a migration after changing the schema
- `npm run db:convert` — convert old data to the new columns (a dry run by default)
- `npm run prisma:studio` — opens Prisma Studio
- `npm run db:seed` — replace all data with demo data

---

## Project structure (short)

- `apps/web/` — the Next.js app, an npm workspace named `web`
  - `app/` — Next.js App Router pages and server actions
  - `components/` — UI components grouped by feature
  - `lib/` — app utilities (auth, Prisma client)
  - `public/` — static assets
- `apps/api/` — the NestJS API, a workspace named `api`
  - `prisma/` — the schema, migrations and seed
- `docker-compose.yml` — local services for the API
- `docs/` — product, architecture and build plan

---

## Development tips 💡

- Use `npm run prisma:studio` to inspect and edit data in the DB during development.
- If you change the Prisma schema, run `npm run prisma:migrate`.
- When testing credentials sign-in, use the signup UI or a seeded account.

---

## License

MIT
