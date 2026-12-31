# Architecture

## Target layout

```
apps/api              NestJS: Prisma, database, all business rules
apps/web              Next.js: presentation only
packages/api-client   TypeScript client generated from the API's OpenAPI spec
apps/mobile           later: Expo, using the same client
```

```
Browser ──> apps/web (Next.js server) ──┐
Mobile app ─────────────────────────────┼──> apps/api ──> Postgres
Other services ─────────────────────────┘             └──> file bucket, email, payment provider
```

## Frontend choice: Next.js

- Public technician pages need server rendering for search engines and link previews. A Vite single-page app does not give that by default.
- The existing React and Tailwind UI carries over. Only data access changes.
- Its server keeps tokens out of browser JavaScript.

Added libraries: TanStack Query (interactive client data), React Hook Form with Zod (forms), shadcn/ui (shared primitives).

Mobile should be a separate Expo app. It can share the API client and types, not the web components.

## API modules

`auth`, `users`, `technicians`, `files`, `bookings`, `payments`, `reviews`, `admin`, `notifications`, `health`. Controllers handle HTTP only, and services hold the rules. Only `bookings` changes a booking's status; other modules call its service.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Workspaces | npm workspaces | The repo already uses npm |
| API style | REST under `/v1` with OpenAPI | Works for any client and generates the typed client |
| Validation | DTOs with `class-validator`, unknown fields rejected | The usual Nest approach, and it feeds the OpenAPI spec |
| Database | Keep Postgres and Prisma, using migrations | Preserves existing data |
| Background work | `@nestjs/schedule` with conditional updates | Safe on several instances without adding Redis |
| Payments | `PaymentProvider` interface, simulated first | A real provider is added without changing bookings |
| Logs | JSON through `nestjs-pino`, with a request ID and no headers, bodies or query strings | Requests can be traced without storing credentials |
| Email | `Notifier` interface: Resend over HTTPS, or the console in development | Repeating a request with the same key cannot send twice. No extra package |
| Files | Private S3-compatible bucket, short-lived signed URLs | IDs are sensitive and do not belong in the database |
| Money | Integer whole naira | Matches existing data. Provider adapters convert to kobo |
| Dates | UTC ISO 8601 in the API | Clients convert to local time |
| Hosting | Web on Vercel, API as a container on Render. See [deploy.md](backend/deploy.md) | The scheduled jobs need a process that stays up |
| Errors | Every `error` log entry goes to Sentry when `SENTRY_DSN` is set, without request data | A service only has to log an error. Sentry's own data collection is off |

## Authentication

The API issues the tokens. This replaces next-auth.

- **Access token:** JWT, 15 minutes, containing user ID, role and session ID.
- **Refresh token:** 30 days from its last use, stored hashed, and replaced on every use. Reusing any older one revokes the session. Tokens are signed, so a made-up one cannot.
- **Grace window:** the previous refresh token stays valid for 30 seconds. Without this, parallel page requests would look like theft and log users out. Every request in the window gets the same new token, which is derived from the old one with the server key.
- Both are signed with `JWT_SECRET`. Changing it signs everyone out.
- Existing bcrypt password hashes keep working. Login ignores the case of the email, unless two accounts differ only by case.
- Deactivating a user revokes their sessions. The remaining access token lasts at most 15 minutes, so admin and payment endpoints also check that the user is active. Logout works the same way: it revokes the session, and the access token expires on its own.
- Every API route needs a token unless marked `@Public()`.
- Rate limits are counted in memory, so each API instance counts separately and a restart resets them.

**Mobile and services:** send `Authorization: Bearer <access token>`. Mobile keeps the refresh token in secure storage.

**Web:**
1. The login form posts to a Next.js route handler, which calls the API and sets both tokens as `httpOnly`, `Secure`, `SameSite=Lax` cookies.
2. Server components read the cookie and call the API.
3. Client components call `/api/proxy/*` in Next.js, which attaches the token. The handler checks `Origin` on writes and forwards only to the API.
4. `proxy.ts` refreshes an expiring token before the page renders, because server components cannot set cookies.
5. On Vercel, the web tier signs the platform-provided `X-Forwarded-For` client address with `WEB_IP_SIGNING_SECRET`. The API accepts that address for auth rate limits only when the signature and timestamp validate. Set the same randomly generated secret (at least 32 characters) in Vercel and Render; never trust an unsigned client IP header.

Route protection in the web app is for user experience only. The API enforces access.

## Payments

```ts
abstract class PaymentProvider {
  name: string;
  hold(input: { idempotencyKey: string; bookingId: string; amount: number }): Promise<{ reference: string }>;
  release(input: { idempotencyKey: string; reference: string; amount: number }): Promise<void>;
  refund(input: { idempotencyKey: string; reference: string; amount: number }): Promise<void>;
}
```

Every movement is written to an append-only ledger. The simulated provider succeeds immediately. `SIMULATED_PAYMENT_FAILURES` makes the operations it names fail. In production the API refuses that setting, and starts with the simulated provider only when `ALLOW_SIMULATED_PAYMENTS=true`.

**Order of work:** each payment is one database transaction in `PaymentsService`.
1. Change the booking with a conditional update. This locks the row, so a competing request never reaches the provider.
2. Call the provider, for at most 10 seconds. If it fails or does not answer, everything is undone and the answer is `PAYMENT_PROVIDER_ERROR`.
3. Commit. The `RELEASE` or `REFUND` entry is written before the provider call, so the unique index stops a second payout before money moves.

**If the provider succeeds but the commit fails:** the booking is unchanged, and an error is logged with the booking ID and the provider's reference. Trying again sends the same key (`hold:<bookingId>`, `release:<bookingId>` or `refund:<bookingId>`), so the provider repeats its first result and no money moves twice.

**If a release timed out and an admin then refunds:** the provider must refuse to do both. The refund fails, and the admin has to release instead.

**Known gap:** after such a failure, or a hold that timed out, the customer can cancel or choose cash instead of trying again. The hold then stays with the provider and must be refunded by hand. The pending-payment state below closes this, and is required before real money is used.

Real providers confirm asynchronously, so adding one also needs a pending-payment state, webhooks with signature checks, idempotency keys, and professionals' bank details. Check legal requirements for holding customer money in Nigeria before going live.

## Notifications

`NotificationsService` sends plain-text email after the database transaction has committed. The request does not wait for it, and a failure is only logged, so it cannot undo or delay a booking change.

| Event | Told |
|---|---|
| New booking request | Professional |
| Accepted, rejected | Customer |
| Paid into escrow | Professional |
| Work done | Customer |
| Released, by the customer or automatically | Professional |
| Disputed | Professional and every active admin |
| Dispute resolved | Customer and professional |
| Profile approved or rejected | Professional |

- Deactivated users are not told.
- Messages leave out addresses, phone numbers, the job description, dispute reasons and the admin's note. The log names the event and user ID, never the email address.
- Each message is tried up to three times with one idempotency key. Shutting down waits for messages that are being sent.

**Known gap:** messages are not stored. One is lost if all three attempts fail or the process crashes first. A table of messages to send, written in the booking's transaction, would close this.
