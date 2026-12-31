# Frontend deliverables

Next.js app in `apps/web`. API: [../backend/api-contract.md](../backend/api-contract.md). Session design: [../architecture.md](../architecture.md). Order: [../migration-plan.md](../migration-plan.md).

A deliverable is done when its criteria pass and its tests are included.

## F1. Move and API client
- [x] Move the current app to `apps/web` and use npm workspaces
- [x] Set the Vercel project root directory to `apps/web`
- [x] `packages/api-client`, generated from the OpenAPI JSON
- [x] Server and browser wrappers that attach tokens and turn API errors into typed errors

**Done when:** all existing pages build and behave as before, and one command regenerates the client.

## F2. Sessions
- [x] Login, signup and logout route handlers with httpOnly cookies
- [x] Refresh and role-based redirects in `proxy.ts`
- [x] `/api/proxy/*` handler with `Origin` checks
- [x] Send the real client IP to the API, in a way it can trust. Otherwise all web users share the web server's address and its rate limits (required before cut-over)
- [ ] Remove the environment-variable admin login (S4), after creating a real admin with `npm run admin:create`
- [x] Temporary `getSession()` helper for remaining server actions; remove next-auth

**Done when:** sessions survive access-token expiry without a visible interruption, parallel requests do not log users out, and no token is readable from JavaScript.

## F3. Shared UI
- [x] shadcn/ui primitives: button, input, dialog, toast, badge, card, table, skeleton
- [x] Design tokens for the current sky and slate palette, plus the Poppins font fix (`globals.css` points at Geist variables that are never defined)
- [x] React Hook Form and Zod patterns that show API field errors
- [x] Loading, empty, error and not-found states
- [x] Shared booking status badge and naira and date formatting

**Done when:** no `alert()` or `confirm()` remains, and dashboards share the same components.

## F4. Public pages
- [ ] Landing page using real categories
- [ ] `/technicians` with search, filters and pagination, and `/technicians/[id]`
- [ ] Redirects from `/customer/technicians/*`
- [ ] Page metadata, sitemap and link previews

**Done when:** both pages work signed out and are server rendered. Booking prompts for login, then returns to the same profile.

## F5. Customer area
- [x] Booking request form, bookings grouped by status, and a booking detail page
- [x] Escrow and cash payment, cash confirmation, release, cancel and dispute
- [x] Release countdown, shown after the work is marked done
- [x] Reviews

**Done when:** every status is visible, including `CASH_PENDING` and `DISPUTED`, and buttons come from `allowedActions`.

## F6. Professional area
- [x] Onboarding: profile, ID upload, submit, status and rejection reason with resubmission
- [x] Remove the simulated liveness check
- [x] Leads (accept with required price and date), schedule, work done, cash received
- [x] Profile editing and earnings

**Done when:** a new professional can go from signup to a completed job without database edits.

## F7. Admin area
- [x] Separate pages for overview, verification, disputes, bookings and users
- [x] ID viewer using signed URLs, approve, and reject with a reason
- [x] Resolve disputes with a note, deactivate and reactivate users

**Done when:** every admin action goes through the API and lists are paginated.

## F8. Remove the old backend
- [ ] Delete `app/actions/`, `app/api/technicians`, `app/api/cron`, `lib/auth.ts`, `lib/prisma.ts`, `lib/db.ts`
- [ ] Remove Prisma, bcrypt, next-auth, database variables and the Vercel cron
- [ ] Remove the temporary session helper

**Done when:** a search finds no Prisma import in `apps/web`, and it builds without a database variable.

## F9. Quality
- [ ] Playwright journeys: customer escrow, customer cash, professional onboarding, admin dispute
- [ ] Keyboard, focus, label and contrast checks
- [ ] Layout checks at phone, tablet and desktop widths
- [ ] CI: lint, types, build and Playwright

**Done when:** all journeys pass in CI against a real API and there are no critical accessibility findings.

## Later
Expo mobile app, push notifications, in-app chat, map search, saved addresses, other languages.
