# Overview

Krafta connects customers with local technicians (plumbers, electricians, cleaners and others). It is centred on Lagos and priced in naira.

## Roles

| Role | Can do today |
|---|---|
| Customer | Browse technicians, request a booking, choose escrow or cash, release funds, raise a dispute, leave a review |
| Professional | Sign up with a government ID, accept or reject leads, see schedule and earnings |
| Admin | Approve or reject professionals, resolve disputes, delete users, view stats |

Several of these are broken in practice. See [known-issues.md](known-issues.md).

## Booking flow today

1. Customer sends a request with a description, address and optional date: `PENDING`.
2. Professional accepts with a price and date (`ACCEPTED`) or declines (`REJECTED`).
3. Customer pays:
   - **Escrow:** `PAID`. The customer then releases the funds (`COMPLETED`) or disputes (`DISPUTED`), and an admin settles the dispute as `COMPLETED` or `CANCELLED`.
   - **Cash:** `CASH_PENDING`. Both sides confirm, then `COMPLETED`.
4. Customer reviews the completed booking.

No real money moves. "Paying" only updates the booking row. The target flow is in [backend/data-model.md](backend/data-model.md).

## Glossary

- **Technician / professional:** the same person. `Technician` is the profile row; `PROFESSIONAL` is the user role.
- **Lead:** a `PENDING` booking, seen by the professional.
- **Escrow:** money held by the platform until release. Currently simulated.
- **Verification:** an admin's review of a professional's government ID.

## Current code map

Paths are relative to `apps/web`.

| Path | Purpose |
|---|---|
| `app/page.tsx`, `components/landing/` | Landing page |
| `app/auth/`, `components/auth/` | Login and signup |
| `app/customer/` | Customer dashboard, technician list and profile |
| `app/professional/page.tsx` | Professional dashboard |
| `app/admin/page.tsx` | Admin dashboard |
| `app/actions/` | All writes: `auth`, `booking`, `review`, `professional`, `admin` |
| `app/api/technicians/route.ts` | Public JSON list, not used by the UI |
| `app/api/cron/keep-alive/route.ts` | Daily database ping from Vercel cron |
| `lib/auth.ts`, `proxy.ts` | next-auth config and role-based route protection |
| `lib/prisma.ts` | Prisma client. `lib/db.ts` is a duplicate |
| `apps/api/prisma/` | Schema, migrations and seed. Web generates its Prisma client from this schema |
