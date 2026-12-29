# Migration plan

The current app keeps working throughout. Each area's writes switch to the API in one step, so two sets of business rules never run at once.

**The deployed site is currently staging, not production.** Until real users exist, its downtime does not block work, and the backup, rehearsal and pause steps are optional if its data can be recreated. They become required once there is real data.

To build the whole backend before switching anything over, follow [backend/sessions.md](backend/sessions.md). The phases below then describe the switch, which [frontend/sessions.md](frontend/sessions.md) splits into sessions.

Deliverables: [backend](backend/deliverables.md) (B), [frontend](frontend/deliverables.md) (F).

## Phase 1: Foundation (F1, F3, B1, B2)
- Move the app to `apps/web` unchanged and create `apps/api`.
- Move the Prisma schema to `apps/api/prisma`. Until F8, web generates its Prisma client from that same file.
- **Remove `prisma db push` from the web build in the same change that adds migrations.** Otherwise a web deploy could alter or drop what the API created.
- Baseline the live schema with `prisma migrate resolve --applied`, after taking a backup. Exact steps: [backend/live-database.md](backend/live-database.md).

**Exit:** both apps run locally, the old app behaves as before, and migrations are the only way the schema changes.

## Phase 2: Identity (B3, B4, B5, F2, F4)
- Switch signup, login and sessions to the API. All users sign in again once.
- Keep a small `getSession()` helper in web that returns the old session shape from the new cookie, so remaining server actions still work.
- Ship the onboarding part of F6 and the verification part of F7 (with their B9 endpoints) here. New professionals start as `DRAFT` and need a way to submit; admins need the new ID viewer.
- Ship the public pages (F4) here too. The old technician pages read columns the API no longer updates.
- Apply the `technicians` and `emails` steps of the [data conversion](backend/live-database.md#when-to-apply-the-conversion).
- Copy base64 IDs to the bucket, verify them, then clear the column: `npm run ids:move`, see [id-documents.md](backend/id-documents.md).

**Exit:** a new professional can sign up, complete a profile, be approved and appear in search.

## Phase 3: Core flow (B6, B7, B8, F5, F6)
- Switch all booking, payment and review writes together, since they share the state machine.
- Include the dispute parts of B9 and F7. Leaving dispute resolution on the old action would bypass the ledger.
- Backfill the ledger for existing escrow bookings first, with the `bookings` step of the conversion.

**Exit:** escrow, cash, cancel and dispute journeys all finish through the API.

## Phase 4: Admin and cleanup (B9, B10, F7, F8)
- Switch the remaining admin actions and add notifications.
- Remove Prisma, server actions and next-auth leftovers from web.
- Drop replaced columns and next-auth tables, one release after nothing reads them.

**Exit:** `apps/web` has no database access.

## Phase 5: Hardening (B11, F9)
Tests are written with each deliverable. This phase completes coverage, CI, containers and the [deploy guide](backend/deploy.md).

## Rollback
- Schema changes add first and remove later, so the previous release can still run. The exception is the first migration in phase 1: it turns two text columns into enums, which the release before it cannot read.
- Phases 2 and 3 each switch in one web release. Redeploying the previous one restores the old path, but bookings already changed by the API must be checked against the ledger.
- Take a database backup before phases 1, 2, 3 and the column removal in phase 4.
