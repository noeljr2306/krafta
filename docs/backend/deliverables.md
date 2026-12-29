# Backend deliverables

NestJS API in `apps/api`. Endpoints: [api-contract.md](api-contract.md). Rules: [data-model.md](data-model.md). Order: [../migration-plan.md](../migration-plan.md).

A deliverable is done when its criteria pass and its tests are included.

## B1. Foundation
- [x] Nest app in strict TypeScript, with environment variables validated at startup
- [x] Prisma module, structured logs with request IDs, no passwords or tokens in logs
- [x] Global validation that rejects unknown fields, and the shared error format
- [x] Swagger at `/docs`, OpenAPI JSON export, `GET /v1/health`
- [x] `docker compose` file for local Postgres and an S3-compatible store

**Done when:** a clean clone boots with documented commands, and a missing variable stops startup with a clear message.

## B2. Database
- [ ] Baseline migration matching the live schema, then the additive changes. Both are written and tested; tick after step 2 of [live-database.md](live-database.md) confirms the match
- [x] Data conversion scripts that are safe to run twice
- [x] Seed that refuses to run in production and covers every booking status
- [x] Remove `prisma db push` from builds and `apps/web/prisma/dev.db` from git

**Done when:** migrations and conversion run on a copy of current data, with row counts unchanged and exceptions listed.

## B3. Auth
- [x] Signup, login, refresh with rotation and grace window, logout, `me`
- [x] JWT and role guards, applied by default with public routes marked explicitly
- [x] Rate limits on login, signup and refresh
- [x] Command to create a real admin user, `npm run admin:create`. It replaces the environment-variable login, which stays in web until F2

**Done when:** signup as `ADMIN` is refused, existing passwords work, and reusing an old refresh token after the grace window revokes the session.

## B4. Users and technicians
- [x] Own account and professional profile editing
- [x] Public search with filters, sorting and pagination
- [x] Submit for verification, with a list of missing fields. The ID document it needs can be uploaded from B5

**Done when:** a new professional can complete a profile, only approved active professionals are public, and responses contain no email, phone or ID data.

## B5. ID documents
- [x] Upload to a private bucket, checking size and actual file content
- [x] Signed URLs for admins; replacing a file deletes the old one
- [x] Script to move existing base64 IDs
- [x] Written [retention rule](id-documents.md) for ID documents
- [x] Scheduled job that applies the retention rule. Off until `ID_RETENTION_ENABLED=true`

**Done when:** a file cannot be opened without a valid signed URL, and each admin view is audited.

## B6. Bookings
- [x] All transitions in the state machine, including cancel, work done and dispute resolution
- [x] Conditional updates and `allowedActions`
- [x] Filtered lists for customers and professionals

**Done when:** table-driven tests cover every status, action and role combination, and two simultaneous requests cannot both succeed.

## B7. Payments
- [x] `PaymentProvider` interface and simulated provider, including simulated failures
- [x] Append-only ledger with unique constraints
- [x] Cash confirmation from both sides
- [x] Auto-release job, every 5 minutes. Off until `AUTO_RELEASE_ENABLED=true`

**Done when:** funds are released once at most under concurrent release, dispute and job runs, and each booking's ledger matches its escrow status.

## B8. Reviews
- [x] One review per completed booking, by its customer
- [x] Rating recalculated in the same transaction

**Done when:** duplicate and simultaneous reviews leave the rating and count correct.

## B9. Admin
- [x] Stats, verification queue, dispute list, overdue escrow list, user search
- [x] Deactivate and reactivate users; deactivation is refused while money is held
- [x] Audit log for every admin write

**Done when:** a user with past bookings can be deactivated, loses access, disappears from search, and their history remains.

## B10. Notifications
- [x] `Notifier` interface with an email implementation and a console one for development
- [x] Events: new lead, accepted, rejected, paid, work done, released, disputed, resolved, verification result

**Done when:** each event sends one message, and an email failure never undoes a booking change.

## B11. Quality and delivery
- [x] Unit tests for rules, end-to-end tests against real Postgres
- [x] CI: lint, types, tests, migration check, and a check that the generated client is current
- [x] Dockerfile, [deploy guide](deploy.md), migration step before release, error tracking, and tested steps for database backups. Turning backups on is done at the database host

**Done when:** CI passes on a clean clone and the API can be deployed by following the guide.

## Later
Paystack or Flutterwave, push notifications, password reset and email verification, real liveness checks, distance search, chat, Google login, API keys for other services.

Password reset is not in the current app. It should be the first addition after v1, or earlier if real users are expected.
