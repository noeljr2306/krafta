# Known issues in the current app

Do not copy this behaviour into the API. **Fixed by** refers to the [backend](backend/deliverables.md) (B) and [frontend](frontend/deliverables.md) (F) deliverables. Paths are relative to `apps/web`.

## Security

| # | Issue | Where | Fixed by |
|---|---|---|---|
| S1 | **Anyone can register as `ADMIN`.** Signup trusts the caller's `role`. | `app/actions/auth.ts` | Fixed; B3 |
| S2 | Government IDs are stored as base64 text in the database, with no file type or size checks. | `app/actions/auth.ts:54` | B5 |
| S3 | The liveness check is a 2-second timer that always passes. | `components/auth/signup-form.tsx:76` | F6 removes it |
| S4 | Environment-variable admin login returns an ID with no user row. | `lib/auth.ts:35` | B3; F2 removes it from web |
| S5 | No rate limit on login or signup. | `lib/auth.ts:23` | B3; web until F2 |
| S6 | Any signed-in user can create bookings, including a professional booking themselves. | `app/actions/booking.ts:20` | B6 |

S1 is fixed in the current app (`fix/signup-validation`). B3 must keep the same rule.

## Broken flows

| # | Issue | Where | Fixed by |
|---|---|---|---|
| F-1 | Professionals cannot complete their profile. Signup creates a blank row, so the setup form never shows, and the action rejects existing profiles. | `app/actions/auth.ts:43`, `app/professional/page.tsx:27`, `app/actions/professional.ts:40` | B4, F6 |
| F-2 | Cash bookings vanish from both dashboards, and `CashConfirmButton` is never rendered, so they cannot be completed. | `app/customer/page.tsx:31`, `app/professional/page.tsx:52` | B6, F5, F6 |
| F-3 | Disputed bookings vanish for both parties. | same lines as F-2 | F5, F6 |
| F-4 | The professional's "Mark as Completed" always fails, because it calls the customer-only release. | `components/booking/booking-actions.tsx:75` | B6, F6 |
| F-5 | The promised 48h auto-release does not exist. | `components/booking/payment-button.tsx:150` | B7 |
| F-6 | The escrow deadline starts at payment, so it can pass before the job happens. | `app/actions/booking.ts:140` | B6, B7 |
| F-7 | Unverified professionals are listed and bookable, although they are told they are hidden. | `app/customer/technicians/page.tsx:13`, `app/actions/booking.ts:24` | B4, B6 |
| F-8 | A professional can accept without a price, which leaves the customer unable to pay. | `app/actions/booking.ts:73` | B6 |
| F-9 | Customers cannot cancel a booking. | no action exists | B6, F5 |
| F-10 | Deleting a user with bookings, reviews or a profile fails on foreign keys. | `app/actions/admin.ts:51` | B9 |
| F-11 | A dispute can be "resolved" on a booking that is not disputed. | `app/actions/admin.ts:71` | B6 |

## Data and concurrency

| # | Issue | Where | Fixed by |
|---|---|---|---|
| D1 | Status is checked, then updated separately, so two requests can both succeed. | all of `app/actions/booking.ts` | B6 |
| D2 | Review creation and rating update are not in one transaction. | `app/actions/review.ts:57` | B8 |
| D3 | Ratings are not checked to be whole numbers. | `app/actions/review.ts:30` | B8 |
| D4 | Skills and categories are comma-separated text. | `prisma/schema.prisma` | New columns added; filled by the phase 2 conversion |

## Proof in the API

Tests in `apps/api/test` that fail if the behaviour comes back:

| Issue | Test file |
|---|---|
| S1 | `auth` |
| S2 | `id-documents`, `move-ids` |
| S4 | `create-admin` |
| S5 | `rate-limits` |
| S6, F-3, F-7, F-8, F-9 | `bookings` |
| F-1 | `technician-profile` |
| F-2, F-4, F-6 | `bookings`, `payments` |
| F-5, F-11 | `disputes` |
| F-7 (listing) | `technician-search` |
| F-10 | `admin` |
| D1 | `bookings`, `payments`, `disputes` |
| D2, D3 | `reviews` |
| D4 | `migrations` |
| O1, O3 | `repository` |
| O2 | `seed-guard` |

S3 exists only in the web app, which keeps it until F6. S4 and S5 also remain in the web app's own login until F2.

## Operations

| # | Issue | Where | Fixed by |
|---|---|---|---|
| O1 | Every build runs `prisma db push`, changing the schema without migrations. | `package.json` | Fixed |
| O2 | Seeding deletes all data, with no protection against running on production. | `prisma/seed.ts` | Fixed |
| O3 | `prisma/dev.db` is committed, although the app uses Postgres. | `prisma/dev.db` | Removed; still in git history |
| O4 | No tests for the web app. The API has them, and CI runs on every push. | - | F9 |
| O5 | `dotenv` is used by the seed but is not a declared dependency. | `prisma/seed.ts` | Fixed |

The seed and its guard are now in `apps/api/prisma`. `dev.db` held names, emails and password hashes from test signups, and git history still has them.
