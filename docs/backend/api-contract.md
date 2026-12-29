# API contract (v1)

Base path `/v1`. The generated OpenAPI document is the source of truth for exact fields. Clients use [`packages/api-client`](../../packages/api-client/README.md), which is generated from it.

## Conventions

- JSON with camelCase fields, UTC ISO 8601 dates, and amounts in whole naira.
- Lists take `?limit=` (default 20, maximum 100) and `?cursor=`, and return `{ "items": [], "nextCursor": null }`.
- Access levels: **Public**, **User** (any signed-in user), **Customer**, **Pro**, **Admin**.
- Someone else's booking returns 404, so IDs cannot be probed.

### Errors

```json
{ "error": { "code": "INVALID_TRANSITION", "message": "Booking is not pending", "details": {}, "requestId": "..." } }
```

| HTTP | Codes |
|---|---|
| 400 | `VALIDATION_FAILED` |
| 401 | `UNAUTHENTICATED`, `INVALID_CREDENTIALS`, `SESSION_REVOKED` |
| 403 | `FORBIDDEN`, `ACCOUNT_DEACTIVATED` |
| 404 | `NOT_FOUND` |
| 409 | `EMAIL_TAKEN`, `INVALID_TRANSITION`, `ALREADY_REVIEWED`, `TECHNICIAN_UNAVAILABLE`, `PROFILE_INCOMPLETE`, `FUNDS_HELD` |
| 413 | `PAYLOAD_TOO_LARGE` |
| 429 | `RATE_LIMITED` |
| 500 | `INTERNAL_ERROR` |
| 502 | `PAYMENT_PROVIDER_ERROR` |
| 503 | `SERVICE_UNAVAILABLE` |

The OpenAPI document lists the codes of each route. Any route can also return `INTERNAL_ERROR`, and `VALIDATION_FAILED` or `PAYLOAD_TOO_LARGE` for a body it cannot read.

For `VALIDATION_FAILED`, `details.fields` maps each invalid field to its messages, for example `{ "address.city": ["city must be a string"] }`.

`requestId` is also sent as the `X-Request-Id` response header. A client may send its own (letters, digits, `_` and `-`, up to 64 characters).

## Auth

| Method and path | Access | Notes |
|---|---|---|
| `POST /auth/signup` | Public | `{ email, password, name, role }`. Role is `CUSTOMER` or `PROFESSIONAL` only. A professional also gets a `DRAFT` profile. Returns tokens and user |
| `POST /auth/login` | Public | `{ email, password }` returns `{ accessToken, refreshToken, expiresIn, user }` |
| `POST /auth/refresh` | Public | `{ refreshToken }` returns a new pair |
| `POST /auth/logout` | Public | `{ refreshToken? }`, an access token, or both. Revokes their session. The refresh token works after the access token has expired |
| `GET /auth/me` | User | `{ id, name, email, role, image, phone }` |
| `PATCH /users/me` | User | `{ name?, phone? }`. A null `phone` removes it |

New passwords need at least 8 characters and at most 72 bytes. Existing 6-character passwords still work. New emails are stored in lower case.

Refresh errors: `SESSION_REVOKED` (ended, expired, or an old token was reused) and `UNAUTHENTICATED` (not a token issued by the API) both mean signing in again. `ACCOUNT_DEACTIVATED` means that signing in will not work either. Parallel refreshes with one token return the same new refresh token for 30 seconds.

| Rate limit | Allowed |
|---|---|
| Login | Per 15 minutes: 10 failures per email and IP, and 100 attempts per IP. 100 failures for one email log a warning but never block it, so nobody can lock a user out |
| Signup | 20 per hour per IP |
| Refresh | 30 per minute per session, and 300 per minute per IP |

`RATE_LIMITED` has `details.retryAfterSeconds` and a `Retry-After` header.

## Technicians

| Method and path | Access | Notes |
|---|---|---|
| `GET /technicians` | Public | Approved and active only. Filters: `q`, `category`, `city`, `area`, `minRating`. `sort`: `rating` (default) or `newest` |
| `GET /technicians/:id` | Public | Approved and active only, otherwise 404 |
| `GET /technicians/:id/reviews` | Public | Newest first: `{ id, rating, comment, customerName, createdAt }`, with the first name only. 404 for a hidden profile |
| `GET /technicians/me` | Pro | The public shape plus `status`, `rejectionReason`, `submittedAt` and `missingFields` |
| `PATCH /technicians/me` | Pro | `{ title?, bio?, skills?, categories?, city?, area?, baseRate?, hourlyRate? }` |
| `POST /technicians/me/id-document` | Pro | Multipart upload in the field `file`: JPEG, PNG or PDF, up to 5 MB. Returns the same as `GET /technicians/me` |
| `POST /technicians/me/submit` | Pro | `DRAFT` or `REJECTED` to `PENDING`. Needs a complete profile and ID |
| `GET /technicians/me/stats` | Pro | `{ totalEarnings, completedJobs, averageRating, reviewCount }` |

Public shape:

```json
{ "id": "", "name": "", "image": null, "title": "", "bio": "", "skills": [], "categories": [], "city": "", "area": "",
  "baseRate": 0, "hourlyRate": 0, "averageRating": 0, "reviewCount": 0, "isVerified": true }
```

`name`, `image`, `baseRate` and `hourlyRate` can be null.

**Search:** every word of `q` must appear in the name, title, bio, skills, categories, city or area. `category`, `city` and `area` match the whole value. All ignore case. A blank parameter counts as not given. A cursor only works with the sort it came from.

**Profile editing:**
- Allowed in every status, and does not change it. An approved profile stays public.
- Text fields and `categories` can be left out but not blanked, so a complete profile stays complete. A null rate removes it.
- `categories` come from a fixed list, `Category` in the OpenAPI document.

**ID document:**
- Can be uploaded or replaced only in `DRAFT` or `REJECTED`, otherwise `INVALID_TRANSITION`. The file an admin has looked at is therefore the one they approve.
- The type is decided by the content, not the name. Another type gives `VALIDATION_FAILED`, a larger file `PAYLOAD_TOO_LARGE`.
- Replacing it deletes the old file. The professional cannot download it again.

**Submitting** needs `name`, `title`, `bio`, `categories`, `city`, `area` and `idDocument`. Skills and rates are optional. `PROFILE_INCOMPLETE` lists what is missing in `details.missingFields`, and any other status gives `INVALID_TRANSITION`.

`totalEarnings` adds the agreed prices of `COMPLETED` bookings, including cash.

## Bookings

Transition rules are in [data-model.md](data-model.md). Every action returns the updated booking.

| Method and path | Access | Notes |
|---|---|---|
| `POST /bookings` | Customer | `{ technicianId, description, address, scheduledFor? }` |
| `GET /bookings` | Customer, Pro | Own bookings, newest first. `?status=PENDING,ACCEPTED` |
| `GET /bookings/:id` | Customer, Pro, Admin | Participants and admins |
| `POST /bookings/:id/accept` | Pro | `{ priceQuoted, scheduledFor }`. The date may be omitted if the customer set a future one |
| `POST /bookings/:id/reject` | Pro | |
| `POST /bookings/:id/cancel` | Customer | `{ reason? }` |
| `POST /bookings/:id/pay` | Customer | `{ method: "ESCROW" \| "CASH" }`. Escrow gives `PAID`, cash gives `CASH_PENDING` |
| `POST /bookings/:id/work-done` | Pro | Once. Sets `escrowDeadline` to 48h from now, or from `scheduledFor` if that is later |
| `POST /bookings/:id/release` | Customer | Pays out the amount held |
| `POST /bookings/:id/confirm-cash` | Customer, Pro | Records the caller's side, once. The second side completes the booking |
| `POST /bookings/:id/dispute` | Customer | `PAID` only. `{ reason }`, up to 1,000 characters, shown to the professional. Stops the auto-release |
| `POST /bookings/:id/review` | Customer | `COMPLETED` only, once. `{ rating, comment }`: a whole number from 1 to 5, and up to 1,000 characters, both public |

A booking includes `allowedActions` for the caller, for example `["pay", "cancel"]`. Clients show buttons from this list and do not repeat the rules. The possible values are `accept`, `reject`, `pay`, `work-done`, `release`, `confirm-cash`, `dispute`, `resolve`, `cancel` and `review`. `resolve` is only for admins, on the admin route below.

**Creating:** `TECHNICIAN_UNAVAILABLE` means the professional is not approved, not active or does not exist.

**Accepting:** the price is a whole number from 1 to 10,000,000. Without a future date from either side, the answer is `VALIDATION_FAILED` for `scheduledFor`.

**Paying:** a booking that the old app accepted without a price cannot be paid, only cancelled. `PAYMENT_PROVIDER_ERROR` means the booking has not changed, and trying again never charges twice. A release is refused with `INVALID_TRANSITION` if the ledger has no `HOLD` for the booking.

If the professional has been deactivated, both methods answer `TECHNICIAN_UNAVAILABLE` and `pay` is not in `allowedActions`. The customer can still cancel.

**Reviewing:** a second review gives `ALREADY_REVIEWED`, and a booking that is not completed `INVALID_TRANSITION`. A booking includes its `review` as `{ rating, comment, createdAt }`, or null. Reviews cannot be changed.

**Dates** sent to the API must be in the future and include a time zone, such as `Z` or `+01:00`.

**Contact details:** the professional sees the address from the first request, because they need it to set a price. Phone numbers are null while a booking is `PENDING`, `REJECTED` or `CANCELLED`, for admins too. Emails are never included.

## Admin

| Method and path | Access | Notes |
|---|---|---|
| `GET /admin/stats` | Admin | `{ users, technicians, bookings, openDisputes }`. Deactivated accounts are not counted |
| `GET /admin/technicians` | Admin | Every professional, newest first. `?status=PENDING` is the verification queue. The shape of `GET /technicians/me` plus `userId`, `email`, `phone`, `createdAt` and `deactivatedAt` |
| `GET /admin/technicians/:id/id-document` | Admin | `{ url, contentType, expiresAt }`. The URL is signed and valid for 5 minutes. Each one issued is recorded in the audit log |
| `POST /admin/technicians/:id/approve` | Admin | `PENDING` only. Needs a complete profile and ID, otherwise `PROFILE_INCOMPLETE` |
| `POST /admin/technicians/:id/reject` | Admin | `PENDING` only. `{ reason }`, up to 500 characters, shown to the professional |
| `GET /admin/bookings` | Admin | Every booking, newest first. `?status=` as above. `?overdue=true`: still `PAID` more than 7 days after the scheduled date, or after the request if there is none. `?priced=true`: only those with a price |
| `POST /admin/bookings/:id/resolve` | Admin | `DISPUTED` only. `{ resolution: "RELEASE" \| "REFUND", note }`. Returns the booking |
| `GET /admin/users` | Admin | Newest first, deactivated ones included. `?role=`, and `?q=`: every word must appear in the name or email. `{ id, name, email, role, image, phone, createdAt, deactivatedAt }` |
| `POST /admin/users/:id/deactivate` | Admin | Returns the user. Not yourself (`FORBIDDEN`). Refused with `FUNDS_HELD` while the user has money in escrow |
| `POST /admin/users/:id/reactivate` | Admin | Returns the user, who must sign in again |

Approving and rejecting return `{ id, status, rejectionReason }` and are recorded in the audit log. To remove a professional who is already approved, deactivate their account.

**Resolving:** `RELEASE` pays the professional and gives `COMPLETED`. `REFUND` pays the customer back and gives `CANCELLED`. The note is required, up to 1,000 characters, and kept in the audit log only: neither side sees it. `PAYMENT_PROVIDER_ERROR` means nothing changed and the dispute is still open.

**Deactivating:** ends every session and hides a professional's profile and reviews. Nothing is deleted: bookings, reviews and ratings stay. `FUNDS_HELD` counts `PAID` and `DISPUTED` bookings on either side, in `details.bookings`. Bookings without held money stay open. An account that is already in the wanted state gives `INVALID_TRANSITION`. Both actions are recorded in the audit log.

## Health

`GET /health` (Public) checks the database. It returns `{ "status": "ok" }`, or 503 `SERVICE_UNAVAILABLE` when the database cannot be reached.

## Documentation

`GET /docs` (Swagger UI) and `GET /docs-json` are outside `/v1` and have no access check, so production answers 404 unless `API_DOCS_ENABLED=true`.

## Mapping from the current app

| Today | Replaced by |
|---|---|
| `signup` | `POST /auth/signup`, then `POST /technicians/me/id-document` |
| next-auth sign-in, session, sign-out | `/auth/login`, `/auth/me`, `/auth/logout` |
| `createProfessionalProfile` | `PATCH /technicians/me`, `POST /technicians/me/submit` |
| `createBooking` | `POST /bookings` |
| `acceptBooking`, `rejectBooking` | `/bookings/:id/accept`, `/bookings/:id/reject` |
| `payWithEscrow`, `payWithCash`, `payBooking` | `/bookings/:id/pay` |
| `confirmCashReceived`, `confirmCashPaid` | `/bookings/:id/confirm-cash` |
| `releaseFunds` | `/bookings/:id/release` |
| `completeBooking` (professional's button) | `/bookings/:id/work-done` |
| `raiseDispute` | `/bookings/:id/dispute` |
| `submitReview` | `/bookings/:id/review` |
| `verifyTechnician` | `/admin/technicians/:id/approve`, `/admin/technicians/:id/reject` |
| `resolveDispute` | `/admin/bookings/:id/resolve` |
| `deleteUser` | `/admin/users/:id/deactivate` |
| Customer dashboard queries | `GET /bookings` |
| Technician list and profile queries, `GET /api/technicians` | `GET /technicians`, `GET /technicians/:id`, `GET /technicians/:id/reviews` |
| Professional dashboard queries | `GET /technicians/me`, `GET /technicians/me/stats`, `GET /bookings` |
| Admin dashboard queries | `/admin/stats`, `/admin/technicians`, `/admin/bookings`, `/admin/users` |
| `GET /api/cron/keep-alive` | Not needed: the auto-release job queries the database regularly |
