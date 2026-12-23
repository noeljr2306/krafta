# KRAFTA

A full-stack demo application that connects customers with verified local service providers (electricians, plumbers, cleaners, etc.). This README covers the current codebase. The planned split into a NestJS API and a Next.js web app is described in [docs/](docs/migration-plan.md).

---

## 🚀 Quick overview

- Framework: **Next.js 16** (App Router, TypeScript)
- UI: **Tailwind CSS v4**
- Auth: **next-auth** (Credentials provider)
- ORM: **Prisma** with **PostgreSQL**
- DB seed + demo data included (see `prisma/seed.ts`)

---

##  Features

- Email/password sign-up and sign-in (Credentials provider)
- Role-based users: **CUSTOMER**, **PROFESSIONAL**, **ADMIN**
- Customer: browse technicians, create bookings, submit reviews
- Technician: accept/reject bookings, view jobs
- Admin: view users, verify technicians, basic platform insights
- Protected routes via `proxy.ts`

---

## Local development (Windows / macOS / Linux) ✅

### Prerequisites

- Node.js 20.9+
- A PostgreSQL database
- npm (or yarn)

### Install & run

1. Clone and install:

```bash
git clone <repository-url>
cd krafta
npm install
```

2. Create a `.env` file in the project root:

- `krafta_DATABASE_URL`: PostgreSQL connection string
- `NEXTAUTH_SECRET`: a long random string
- `NEXTAUTH_URL`: e.g. `http://localhost:3000`
- `DEFAULT_ADMIN_EMAIL` / `DEFAULT_ADMIN_PASS`: optional admin login
- `CRON_SECRET`: protects `/api/cron/keep-alive`

3. Create the tables and seed the DB (**seeding deletes all existing data**):

```bash
npx prisma db push
npm run db:seed
```

4. Start dev server:

```bash
npm run dev
```

Open http://localhost:3000

---

## Notes about the database and seeding 🔧

- The project uses **PostgreSQL** (see `prisma/schema.prisma`). There are no migrations yet; the schema is applied with `prisma db push`.
- `npm run build` also runs `prisma db push` against the configured database.
- The seed script (`prisma/seed.ts`) replaces all data with demo users, technicians, bookings and reviews. Demo users have hashed passwords. To sign in with a password you know, use the signup page.
- The seed refuses to run in production or when the database is not on this machine. To override this, set `ALLOW_DESTRUCTIVE_SEED=true` for that one command. Do not put it in `.env`.
- If `DEFAULT_ADMIN_EMAIL` and `DEFAULT_ADMIN_PASS` are set, they work as an admin login (see `lib/auth.ts`).

---

## Authentication details

- Uses `@next-auth/prisma-adapter` + `next-auth`.
- Credentials provider uses `bcryptjs` to compare passwords for users that have a `hashedPassword` value.

---

## Useful scripts

- `npm run dev` — start dev server
- `npm run build` — applies the schema to the database, then builds
- `npm start` — run production server
- `npm run lint` — run ESLint
- `npm test` — run the seed safety tests
- `npm run prisma:generate` — generate Prisma client
- `npm run prisma:studio` — opens Prisma Studio
- `npm run db:seed` — run the seed script (`prisma db seed`)

---

## Project structure (short)

- `app/` — Next.js App Router pages and server actions
- `components/` — UI components grouped by feature
- `lib/` — app utilities (auth, Prisma client)
- `prisma/` — `schema.prisma` and `seed.ts`
- `public/` — static assets

---

## Development tips 💡

- Use `npx prisma studio` to inspect and edit data in the DB during development.
- If you change the Prisma schema, run `npx prisma db push`.
- When testing credentials sign-in, use the signup UI or set a known `hashedPassword` on a seed user.

---

## License

MIT
