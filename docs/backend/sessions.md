# Backend build sessions

Fourteen work sessions, 0 to 13, that take the API from nothing to complete. Run them in order. Each has a prompt to paste, and each ends in a working state.

Tasks and criteria are in [deliverables.md](deliverables.md). Issue numbers (S1, F-1, D1, O1) are from [../known-issues.md](../known-issues.md).

## How to run them

- Use a fresh session for each one, on its own branch, and merge before starting the next.
- If a session gets too long, stop at a passing test run, commit, and continue in a new one with: "Continue session N; check the unticked boxes."
- Add this to every prompt:

> Read only the docs this session names. Write tests with the code. Before finishing, run lint, type check and all tests, tick only the boxes whose criteria pass, update the docs if the design changed, and list anything left undone. Never run migrations, seeds or scripts against a non-local database.

## Overview

| # | Session | Deliverable | Fixes |
|---|---|---|---|
| 0 | Urgent fixes in the current app | - | S1, O2, O5 |
| 1 | Monorepo move | F1 (move only) | - |
| 2 | API foundation | B1 | - |
| 3 | Database | B2 | O1, O3, D4 |
| 4 | Auth | B3 | S1, S4, S5 |
| 5 | Users and technicians | B4 | F-1, F-7 (listing) |
| 6 | ID documents | B5 | S2 |
| 7 | Bookings: request to acceptance | B6 (part) | S6, F-7 (booking), F-8, F-9, D1 |
| 8 | Payments and completion | B6, B7 (part) | F-2, F-4, F-6 |
| 9 | Disputes and auto-release | B6, B7 (rest) | F-3, F-5, F-11 |
| 10 | Reviews and admin | B8, B9 | D2, D3, F-10 |
| 11 | Notifications | B10 | - |
| 12 | Test completion, CI, API client | B11 (part), F1 (client) | O4 |
| 13 | Deployment and final audit | B11 (rest) | - |

S3 (fake liveness check) is web-only. F-1 to F-5, F-7 and F-9 also need web changes before users see the fix; see [../frontend/deliverables.md](../frontend/deliverables.md).

## Session 0: Urgent fixes in the current app

> Read `docs/known-issues.md`. In the current Next.js app, fix S1: `signup` must accept only CUSTOMER or PROFESSIONAL and refuse anything else at runtime, not just in TypeScript. Fix O2: the seed must refuse to run in production or against a non-local database unless an explicit override variable is set. Fix O5: declare `dotenv`. Change nothing else. Also give me a read-only SQL query that lists existing ADMIN users, so I can check whether S1 was abused.

**Done when:** a direct call with `role: "ADMIN"` is refused. Deploy this one immediately.

## Session 1: Monorepo move

> Read `docs/architecture.md` and phase 1 of `docs/migration-plan.md`. Set up npm workspaces and move the current app to `apps/web` with `git mv` and no behaviour changes. Keep Prisma working from there for now. Fix the ESLint config, which currently fails to load `eslint-config-next/typescript`. Update scripts, paths, README and docs, and list the hosting settings I must change by hand, such as the Vercel root directory.

**Done when:** `apps/web` lints, type checks, builds with `next build`, and runs as before.

## Session 2: API foundation (B1)

> Read B1 in `docs/backend/deliverables.md`, `docs/architecture.md`, and the conventions, errors and health sections of `docs/backend/api-contract.md`. Build B1 in `apps/api`, including local Postgres and an S3-compatible store in Docker Compose, and an end-to-end test setup that uses real Postgres.

**Done when:** `/v1/health` and `/docs` respond, a missing variable stops startup, and an unknown route returns the shared error format.

## Session 3: Database (B2)

> Read B2 in `docs/backend/deliverables.md`, `docs/backend/data-model.md` and phase 1 of `docs/migration-plan.md`. Move the Prisma schema to `apps/api`, and have web generate its client from it. Create the baseline migration, then the additive migration, conversion scripts and new seed. Remove `prisma db push` from the web build in the same change. Remove `prisma/dev.db` from git after showing me what it contains. Write the exact steps for baselining the live database, but do not run them.

**Done when:** migrations and conversion succeed on an old-schema database with sample data, a second run changes nothing, and `apps/web` still builds.

## Session 4: Auth (B3)

> Read B3 in `docs/backend/deliverables.md`, the authentication section of `docs/architecture.md`, and the auth section of `docs/backend/api-contract.md`. Build B3. Guards apply by default, with public routes marked explicitly. Include the command that creates an admin user.

**Tests must cover:** signup as ADMIN refused, an existing bcrypt hash logging in, refresh inside and after the grace window, parallel refreshes, a deactivated user, and rate limits.

## Session 5: Users and technicians (B4)

> Read B4 in `docs/backend/deliverables.md` and the technicians section of `docs/backend/api-contract.md`. Build profile editing, public search with filters and cursor pagination, public profiles, own stats, and submit for verification. Submission needs an ID document, which arrives in session 6; until then test that it is refused with `PROFILE_INCOMPLETE`.

**Tests must cover:** a blank `DRAFT` profile being completed, unapproved and deactivated professionals hidden everywhere, and no email, phone or ID data in public responses.

## Session 6: ID documents (B5)

> Read B5 in `docs/backend/deliverables.md` and the ID document endpoints in `docs/backend/api-contract.md`. Build upload, private storage, signed URLs, the approve and reject endpoints, and the audit log they write to. Write the script that moves existing base64 IDs: it must verify each upload before clearing the column, be safe to run twice, and have a dry-run mode. Draft the retention rule for my approval.

**Tests must cover:** a renamed non-image file refused, an oversized file refused, another user refused, and the full path from `DRAFT` to `APPROVED`.

## Session 7: Bookings, request to acceptance (B6, part)

> Read B6 in `docs/backend/deliverables.md`, the state machine in `docs/backend/data-model.md`, and the bookings section of `docs/backend/api-contract.md`. Define the whole state machine in one place, then build create, list, detail, accept, reject, cancel and `allowedActions`. Leave payment actions for session 8, and do not list them in `allowedActions` yet.

**Tests must cover:** every status, action and role for these actions, a missing price refused, a professional trying to book, someone else's booking returning 404, and simultaneous accept and cancel with one winner.

## Session 8: Payments and completion (B6 and B7, part)

> Read B6 and B7 in `docs/backend/deliverables.md`, `docs/backend/data-model.md`, and the payments section of `docs/architecture.md`. Build the provider interface, simulated provider with failures, ledger with its unique indexes, and the pay, work-done, release and confirm-cash actions. Handle the provider succeeding when our database write then fails, and explain your approach.

**Tests must cover:** a provider failure leaving the booking unchanged, double release writing one ledger entry, simultaneous cash confirmations completing the booking, and the countdown starting at work done.

## Session 9: Disputes and auto-release (B6 and B7, rest)

> Read B6 and B7 in `docs/backend/deliverables.md` and `docs/backend/data-model.md`. Build dispute, admin resolution, the auto-release job with an environment setting that turns it on (off by default), and the overdue escrow list. Add a check that reports any booking whose ledger does not match its escrow status. Write the ledger backfill for existing bookings with a dry-run mode. Complete the table-driven test for every status, action and role.

**Tests must cover:** two copies of the job running together, release, dispute and the job competing for one booking, and resolving a booking that is not disputed. B6 and B7 should be fully ticked.

## Session 10: Reviews and admin (B8, B9)

> Read B8 and B9 in `docs/backend/deliverables.md` and the admin section of `docs/backend/api-contract.md`. Build reviews, then the remaining admin endpoints: stats, lists, user search, deactivate and reactivate. Check that every admin write creates an audit entry.

**Tests must cover:** simultaneous reviews, ratings of 0, 6 and 4.5 refused, deactivating a user with past bookings, `FUNDS_HELD`, and an admin deactivating themselves.

## Session 11: Notifications (B10)

> Read B10 in `docs/backend/deliverables.md`. Build the notifier, email and console implementations, and all listed events. Send only after the database transaction commits. Ask me which email provider to use before adding one.

**Tests must cover:** each event sending once, and an email failure leaving the booking change in place.

## Session 12: Test completion, CI and API client (B11 part, F1 client)

> Read B11 in `docs/backend/deliverables.md` and F1 in `docs/frontend/deliverables.md`. Find and fill gaps in test coverage, starting with money and permissions. Generate `packages/api-client` from the OpenAPI document, checking that response types and error codes are complete. Add CI for lint, types, tests, migrations and an up-to-date client.

**Done when:** CI passes on a clean clone, and a small script can log in and create a booking using only the generated client.

## Session 13: Deployment and final audit (B11, rest)

> Read `docs/backend/deliverables.md`, `docs/backend/api-contract.md`, `docs/known-issues.md` and `docs/migration-plan.md`. Add the Dockerfile, deploy guide, error tracking, and backup and restore steps. Ask me which host to use. Then audit the API: compare every endpoint with the contract, every known issue with a test that proves the fix, and every endpoint's access level. Report gaps before fixing them.

**Done when:** B1 to B11 are fully ticked, the container runs with production settings, and three scripted journeys pass using only the API: escrow, cash and dispute.

## After session 13

The backend is complete, but the live site still uses the old code. Switching over follows phases 2 to 4 of [../migration-plan.md](../migration-plan.md) using the [frontend sessions](../frontend/sessions.md). The live data scripts from sessions 3, 6 and 9 run then, after a backup.

Until each area is switched, do not connect real users to the API and the old app at the same time. Both would change the same bookings under different rules.
