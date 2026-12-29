# Frontend build sessions

Eleven work sessions, W1 to W11, that move the web app onto the API. F1 (the move and the API client) is covered by the [backend sessions](../backend/sessions.md).

Building can overlap with the backend. W1, W2 and W5 can start now; each of the others waits for the backend sessions listed in the overview. Going live cannot overlap: only W1 may be released before backend session 13.

Tasks and criteria are in [deliverables.md](deliverables.md). Issue numbers are from [../known-issues.md](../known-issues.md).

## How to run them

- Use a fresh session for each one, with the API and web app running locally on seeded data.
- **Merging to `main` deploys the live site.** Sessions in a release group must go live together, so merge them into that group's branch, then merge the group into `main` once.
- Work on your own branch, created from `backend`. The `backend` branch itself is for backend sessions.
- **Until backend session 12 adds `packages/api-client`**, generate types from the OpenAPI document and keep all API calls in one folder, so they are easy to replace. Create the document with `npm run openapi:export`, again after each backend session. Where it differs from `docs/backend/api-contract.md`, the document is right.
- Call the API from the Next.js server, not from the browser: it does not allow cross-origin requests.
- If a session gets too long, stop at a passing build, commit, and continue in a new one with: "Continue session WN; check the unticked boxes."
- Add this to every prompt:

> Read only the docs this session names. Use only `packages/api-client` for data and `allowedActions` for booking buttons; do not repeat business rules in web. Keep the current look unless told otherwise. If the API lacks something, stop and tell me instead of working around it. Before finishing, run lint, type check, tests and a production build, check the changed pages in a browser at phone and desktop widths, tick only the boxes whose criteria pass, and list anything left undone.

## Overview

| # | Session | Deliverable | Fixes users will see | Release group | Needs backend session |
|---|---|---|---|---|---|
| W1 | Shared UI | F3 | - | Ship alone | - |
| W2 | Login and sessions | F2 | - | Identity | 4 (done) |
| W3 | Professional onboarding | F6 (part) | F-1, S3 | Identity | 6 |
| W4 | Admin verification | F7 (part) | - | Identity | 6, 10 |
| W5 | Public pages | F4 | F-7 | Identity | 5 (done); reviews need 10 |
| W6 | Customer bookings | F5 (part) | F-3, F-9 | Bookings | 7 |
| W7 | Customer payments and reviews | F5 (rest) | F-2, F-5 | Bookings | 8, 9, 10 |
| W8 | Professional jobs | F6 (rest) | F-2, F-3, F-4, F-8 | Bookings | 8 |
| W9 | Admin, disputes first | F7 (rest) | F-10, F-11 | Bookings | 9, 10 |
| W10 | Remove the old backend | F8 | - | Ship alone | 13 |
| W11 | Quality | F9 | O4 | Ship alone | 13 |

## Session W1: Shared UI (F3)

> Read F3 in `docs/frontend/deliverables.md`. Set up shadcn/ui in `apps/web`, using the current sky and slate palette. Fix the Poppins font variables. Build the form pattern, the loading, empty, error and not-found states, the booking status badge, and naira and date formatting. Replace every `alert()` and `confirm()` in the existing pages with a dialog or toast. Do not change where data comes from.

**Done when:** existing pages behave as before, all eight booking statuses have a badge, and a form can show an API field error.

## Session W2: Login and sessions (F2)

> Read F2 in `docs/frontend/deliverables.md`, the authentication section of `docs/architecture.md`, and the auth section of `docs/backend/api-contract.md`. Replace next-auth with cookies set by Next.js route handlers, refresh and redirects in `proxy.ts`, and the `/api/proxy/*` handler. Move login, signup and the navigation bar over. Add the temporary `getSession()` helper so the remaining server actions keep working.

**Tests must cover:** an expired access token, several requests during a refresh, a revoked session, a write from another origin refused, the proxy refusing any target other than the API, and a login redirect that cannot leave the site.

## Session W3: Professional onboarding (F6, part)

> Read F6 in `docs/frontend/deliverables.md` and the technicians section of `docs/backend/api-contract.md`. Build onboarding: profile, ID upload, submit, and pages for pending, rejected with a reason, and approved. Build profile editing. Move the ID step out of signup and remove the fake liveness check. Switch the profile panel and status banner on the professional dashboard to the API.

**Done when:** a new professional can stop halfway, return, finish, be rejected and submit again.

## Session W4: Admin verification (F7, part)

> Read F7 in `docs/frontend/deliverables.md` and the admin section of `docs/backend/api-contract.md`. Build the admin layout and the verification page: queue, ID viewer with signed URLs, approve, and reject with a reason. Remove the old verification queue from the current admin page.

**Done when:** a professional from W3 can be approved here, PDFs and images both open, and an expired ID link can be reopened.

## Session W5: Public pages (F4)

> Read F4 in `docs/frontend/deliverables.md` and the technicians section of `docs/backend/api-contract.md`. Build `/technicians` with filters kept in the URL, and `/technicians/[id]` with reviews (leave them out until backend session 10). Redirect the old customer URLs. Add metadata, link previews, a sitemap and real categories on the landing page. Booking still uses the existing server action until W6. When signed out, it asks for login and then returns to the same profile.

**Done when:** both pages show their content with JavaScript turned off, and an unapproved professional's URL returns 404.

### Release: Identity (W2 to W5)
Needs backend session 13.

1. Back up the database and rehearse on a copy.
2. Deploy the API, run the ID script in dry-run mode, then for real.
3. Merge the group. Everyone has to sign in again.
4. Check on the live site: login for each role, one signup, one approval, public search.

## Session W6: Customer bookings (F5, part)

> Read F5 in `docs/frontend/deliverables.md`, the bookings section of `docs/backend/api-contract.md`, and the state machine in `docs/backend/data-model.md`. Build the booking form, the customer dashboard grouped by status, the booking detail page, and cancel. Show all eight statuses, each with a short line saying what happens next. If an action fails because the booking changed, reload it and explain.

**Done when:** every seeded status appears for the customer, and cancel works only where the API allows it.

## Session W7: Customer payments and reviews (F5, rest)

> Read F5 in `docs/frontend/deliverables.md` and the bookings section of `docs/backend/api-contract.md`. Move the escrow and cash dialogs to the API. Build release, cash confirmation, dispute, the 48h countdown and reviews. Correct the wording: the countdown starts when the professional marks the work done, not at payment. Payments are simulated, so ask me how the pages should say so.

**Tests must cover:** a payment failure, a double click on pay, one side having confirmed cash, and a dispute raised during the countdown.

## Session W8: Professional jobs (F6, rest)

> Read F6 in `docs/frontend/deliverables.md` and the bookings section of `docs/backend/api-contract.md`. Build leads with required price and date, reject, the schedule, work done, cash received, and earnings from the stats endpoint. Show cash and disputed jobs. Remove the old "Mark as Completed" button.

**Done when:** two browsers, one per role, can finish an escrow job and a cash job without database edits.

## Session W9: Admin, disputes first (F7, rest)

> Read F7 in `docs/frontend/deliverables.md` and the admin section of `docs/backend/api-contract.md`. Build disputes first, with release or refund and a note, because they must ship with this release. Then build the overview, bookings with the overdue escrow filter, and users with deactivate and reactivate. Add confirmation steps for money and account actions. Separately, prepare a small change for the live app that pauses all booking and payment actions with a clear message, for use during the release.

**Done when:** a dispute from W7 can be settled both ways, `FUNDS_HELD` is explained clearly, and no page uses the old admin actions.

### Release: Bookings (W6 to W9)
Needs backend session 13.

1. Back up the database and rehearse on a copy.
2. Deploy the pause change from W9 to the old app, so nothing changes during the backfill.
3. Run the ledger backfill in dry-run mode, review the exceptions, then run it for real.
4. Merge the group and run the ledger check.
5. Check on the live site: one escrow, one cash and one disputed booking, using test accounts.
6. Turn on the auto-release job last.

## Session W10: Remove the old backend (F8)

> Read F8 in `docs/frontend/deliverables.md` and phase 4 of `docs/migration-plan.md`. First list anything still using server actions, Prisma, next-auth or the temporary session helper, and show me. Then remove it all, along with unused components, packages and the Vercel cron. List the environment variables I should delete from hosting. Prepare, but do not run, the API migration that drops the old columns and next-auth tables; it ships one release later.

**Done when:** `apps/web` builds with no database variable, and a search finds no Prisma, bcrypt or next-auth.

## Session W11: Quality (F9)

> Read F9 in `docs/frontend/deliverables.md`. Write the four Playwright journeys against a real local API and seeded database. Run accessibility checks on every page and fix critical findings. Check phone, tablet and desktop widths. Add it all to CI, running independent journeys in parallel. Then compare the app with `docs/known-issues.md` and report anything still open.

**Done when:** CI passes on a clean clone, F1 to F9 are fully ticked, and every known issue is closed or listed with a reason.
