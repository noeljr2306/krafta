# Data model and booking rules

Starting point: `apps/web/prisma/schema.prisma`. Changes are additive until phase 4 of the [migration plan](../migration-plan.md).

## Schema changes

| Model | Change |
|---|---|
| `User` | Add `deactivatedAt`. Store emails in lowercase; check for clashes before migrating |
| `Technician` | `applicationStatus` becomes an enum: `DRAFT`, `PENDING`, `APPROVED`, `REJECTED`. Add `rejectionReason`, `submittedAt`, `idDocumentKey` |
| `Technician` | `skills` and `categories` become text arrays, in new columns. `idDocument` and `isVerified` are dropped later |
| `Booking` | Add `workDoneAt`, `cancelledAt`, `cancelledById`, `cancelReason`. `paymentMethod` becomes null until the customer chooses |
| `Booking` | `escrowStatus` becomes an enum: `NONE`, `HELD`, `DISPUTED`, `RELEASED`, `REFUNDED` |
| `RefreshSession` (new) | `userId`, `tokenHash`, `previousTokenHash`, `rotatedAt`, `expiresAt`, `revokedAt`, `device` |
| `LedgerEntry` (new) | `bookingId`, `type` (`HOLD`, `RELEASE`, `REFUND`), `amount`, `provider`, `reference`, `createdAt` |
| `AuditLog` (new) | `actorId`, `action`, `targetType`, `targetId`, `details`, `createdAt` |
| `Account`, `Session`, `VerificationToken` | Drop in phase 4 |

Indexes: `Booking(customerId, status)`, `Booking(technicianId, status)`, `Booking(status, escrowDeadline)`, `Technician(applicationStatus, city)`.

### Converting existing data
- `isVerified = true` becomes `APPROVED`, whatever `applicationStatus` says. The seed data has verified professionals marked `PENDING`.
- Unverified profiles with a blank bio or city become `DRAFT`, so their owners can finish them.
- `PAID` bookings get a `HOLD` entry. Completed escrow bookings get `HOLD` and `RELEASE`; refunded ones get `HOLD` and `REFUND`. Skip rows without a price and list them for manual review.
- Existing `PAID` bookings have no `workDoneAt`, so they are not auto-released until the professional marks the work done.

## Booking state machine

Statuses are unchanged from the current schema. Anything not listed is refused with `INVALID_TRANSITION`.

| From | To | Who | Conditions and effects |
|---|---|---|---|
| - | `PENDING` | Customer | Professional is `APPROVED` and active |
| `PENDING` | `ACCEPTED` | Professional | Price above 0 and a future date are both required |
| `PENDING` | `REJECTED` | Professional | |
| `PENDING`, `ACCEPTED` | `CANCELLED` | Customer | |
| `ACCEPTED` | `PAID` | Customer | Provider hold succeeds. Ledger `HOLD`, escrow `HELD` |
| `ACCEPTED` | `CASH_PENDING` | Customer | |
| `CASH_PENDING` | `CANCELLED` | Customer | Neither side has confirmed cash |
| `CASH_PENDING` | `COMPLETED` | Both | On the second confirmation. No ledger entry |
| `PAID` | `COMPLETED` | Customer | Allowed at any time. Ledger `RELEASE`, escrow `RELEASED` |
| `PAID` | `COMPLETED` | System | `workDoneAt` set and `escrowDeadline` passed. Same effects |
| `PAID` | `DISPUTED` | Customer | Reason required. Escrow `DISPUTED`; stops auto-release |
| `DISPUTED` | `COMPLETED` | Admin | Ledger `RELEASE`, escrow `RELEASED` |
| `DISPUTED` | `CANCELLED` | Admin | Ledger `REFUND`, escrow `REFUNDED` |

**Work done:** on a `PAID` booking the professional can mark the work done once. This sets `workDoneAt` and `escrowDeadline = workDoneAt + 48h`. The status stays `PAID`.

`REJECTED`, `COMPLETED` and `CANCELLED` are final.

### Concurrency
- Change status with a conditional update (`WHERE id = ? AND status = ?`). If no row changes, return `INVALID_TRANSITION`.
- Write the status and ledger entry in one transaction.
- A partial unique index allows one `HOLD` per booking, and one `RELEASE` or `REFUND`. It is the last guard against paying twice.
- Cash confirmations lock the booking row, so two simultaneous confirmations still complete it.

### Open question
If a professional never marks the work done and the customer does nothing, the money stays held. The first version should show admins `PAID` bookings more than 7 days past their scheduled date. An automatic rule can follow.
