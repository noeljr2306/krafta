# Data model and booking rules

Schema: `apps/api/prisma/schema.prisma`, changed only through migrations. Columns and tables are not dropped until phase 4 of the [migration plan](../migration-plan.md).

## Schema changes

| Model | Change |
|---|---|
| `User` | Add `deactivatedAt`. Store emails in lowercase; check for clashes before migrating |
| `Technician` | `applicationStatus` becomes an enum: `DRAFT`, `PENDING`, `APPROVED`, `REJECTED`. Add `rejectionReason`, `rejectedAt`, `submittedAt`, `idDocumentKey`, `idDocumentUploadedAt` |
| `Technician` | `skills` and `categories` become text arrays, in the new columns `skillList` and `categoryList`. `idDocument` and `isVerified` are dropped later |
| `Booking` | Add `workDoneAt`, `cancelledAt`, `cancelledById`, `cancelReason`. `paymentMethod` becomes null until the customer chooses |
| `Booking` | `escrowStatus` becomes an enum: `NONE`, `HELD`, `DISPUTED`, `RELEASED`, `REFUNDED` |
| `RefreshSession` (new) | `userId`, `tokenHash`, `previousTokenHash`, `rotatedAt`, `expiresAt`, `revokedAt`, `device` |
| `LedgerEntry` (new) | `bookingId`, `type` (`HOLD`, `RELEASE`, `REFUND`), `amount`, `provider`, `reference`, `createdAt` |
| `AuditLog` (new) | `actorId`, `action`, `targetType`, `targetId`, `details`, `createdAt`. Actions so far: `data.converted`, `technician.approved`, `technician.rejected`, `technician.id_document_viewed`, `technician.id_document_moved`, `technician.id_document_deleted`, `booking.dispute_resolved`, `user.deactivated`, `user.reactivated` |
| `Account`, `Session`, `VerificationToken` | Drop in phase 4 |

Indexes: `Booking(customerId, status)`, `Booking(technicianId, status)`, `Booking(status, escrowDeadline)`, `Technician(applicationStatus, city)`.

### Converting existing data
Run by `npm run db:convert`; see [live-database.md](live-database.md) for when to apply each step.

- `isVerified = true` becomes `APPROVED`, even if `applicationStatus` is `PENDING`, as in the old seed data. If it is `REJECTED`, the row is listed for manual review: the old app never writes that, so the API must have rejected them.
- `APPROVED` profiles that are not verified become `PENDING` and are listed for manual review. The old app never writes that, and approval would make them public.
- `PENDING` profiles with a blank bio or city become `DRAFT`, so their owners can finish them. Blank `REJECTED` ones keep that decision and are listed for manual review.
- Emails become lowercase. Accounts that would clash are listed and left unchanged.
- `ESCROW` was the default payment method, so it is cleared on bookings that were never paid.
- `PAID` and `DISPUTED` bookings get a `HOLD` entry. Released bookings get `HOLD` and `RELEASE`; refunded ones get `HOLD` and `REFUND`. These entries have the provider `legacy`.
- `PAID` bookings with escrow `NONE` become `HELD`.
- Listed for manual review, with no ledger entries: rows without a price, `COMPLETED` escrow bookings with escrow `NONE`, released or refunded bookings with no `escrowDeadline` or `HOLD` entry (the old app sets it on every payment, but could settle an unpaid booking), and rows whose status and escrow contradict each other.
- Also listed: settled bookings whose `HOLD` is with a real provider but have no `RELEASE` or `REFUND`. The old app settled them, so the provider may still hold the money.
- Existing `PAID` bookings have no `workDoneAt`, so they are not auto-released until the professional marks the work done.

## Booking state machine

Statuses are unchanged from the current schema. Anything not listed is refused with `INVALID_TRANSITION`. In code, the whole table is `apps/api/src/bookings/state-machine.ts`, and only `BookingsService` changes a status.

| From | To | Who | Conditions and effects |
|---|---|---|---|
| - | `PENDING` | Customer | Professional is `APPROVED` and active |
| `PENDING` | `ACCEPTED` | Professional | Price above 0 and a future date are both required |
| `PENDING` | `REJECTED` | Professional | |
| `PENDING`, `ACCEPTED` | `CANCELLED` | Customer | |
| `ACCEPTED` | `PAID` | Customer | Price above 0, and both accounts active. Provider hold succeeds. Ledger `HOLD`, escrow `HELD` |
| `ACCEPTED` | `CASH_PENDING` | Customer | Price above 0, and both accounts active |
| `CASH_PENDING` | `CANCELLED` | Customer | Neither side has confirmed cash |
| `CASH_PENDING` | `COMPLETED` | Both | On the second confirmation. No ledger entry |
| `PAID` | `COMPLETED` | Customer | Allowed at any time. Ledger `RELEASE`, escrow `RELEASED` |
| `PAID` | `COMPLETED` | System | `workDoneAt` set and `escrowDeadline` passed. Same effects |
| `PAID` | `DISPUTED` | Customer | Reason required. Escrow `DISPUTED`; stops auto-release |
| `DISPUTED` | `COMPLETED` | Admin | Ledger `RELEASE`, escrow `RELEASED` |
| `DISPUTED` | `CANCELLED` | Admin | Ledger `REFUND`, escrow `REFUNDED` |

**Work done:** on a `PAID` booking the professional can mark the work done once. This sets `workDoneAt` and `escrowDeadline` to 48 hours after `workDoneAt`, or after `scheduledFor` if that is later, so the money is never released automatically before the visit. The status stays `PAID`.

`REJECTED`, `COMPLETED` and `CANCELLED` are final.

### Concurrency
- Change status with a conditional update (`WHERE id = ? AND status = ?`). If no row changes, return `INVALID_TRANSITION`.
- Write the status and ledger entry in one transaction. The provider is called inside it; see [architecture.md](../architecture.md#payments).
- A release or refund uses the amount and provider of the `HOLD`. If that provider is `legacy`, only the ledger entry is written, because no provider holds the money.
- A partial unique index allows one `HOLD` per booking, and one `RELEASE` or `REFUND`. It is the last guard against paying twice.
- Cash confirmations lock the booking row, so two simultaneous confirmations still complete it.
- Paying locks both users' rows, and so does deactivating one of them. Whichever is second sees the first, so a deactivated user never has money held.
- A review locks the professional's row, then recalculates `averageRating` and `reviewCount` from all their reviews in the same transaction. The unique `bookingId` stops a second review.

### Auto-release
A job in the API runs every 5 minutes when `AUTO_RELEASE_ENABLED=true`. It is off by default. Several API instances can run it at once: the conditional update lets only one release each booking. A booking that fails is logged and tried again on the next run.

Turn it on only after the switch to the API (phase 3), and after `npm run ledger:check` reports no problems.

### Checking the ledger
`npm run ledger:check` lists every booking whose ledger, escrow status and status do not agree, and fails if there are any. It only reads. A database on another machine needs `-- --confirm-host <host>`.

| Escrow status | Booking status | Ledger |
|---|---|---|
| `NONE` | Not `PAID` or `DISPUTED`. `COMPLETED` only for cash | Nothing |
| `HELD` | `PAID` | `HOLD` |
| `DISPUTED` | `DISPUTED` | `HOLD` |
| `RELEASED` | `COMPLETED` | `HOLD` and `RELEASE`, same amount, provider and reference |
| `REFUNDED` | `CANCELLED` | `HOLD` and `REFUND`, the same |

### Open question
If a professional never marks the work done and the customer does nothing, the money stays held. For now, admins see `PAID` bookings more than 7 days past their scheduled date with `GET /admin/bookings?overdue=true`. An automatic rule can follow.
