import Link from "next/link";
import type { BookingResponse, BookingStatus } from "@krafta/api-client";

import { formatDateTime, formatNaira } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { BookingActionPanel } from "./booking-action-panel";
import { ReleaseCountdown } from "./release-countdown";

const NEXT_STEP: Record<BookingStatus, string> = {
  PENDING: "Your professional has the request and can accept or decline it.",
  ACCEPTED: "Choose escrow or cash to confirm how you will pay.",
  CASH_PENDING: "Both sides confirm the cash payment to complete the booking.",
  PAID: "The professional completes the work; then you can release funds or raise a dispute.",
  DISPUTED: "An admin will review the dispute and record a resolution.",
  REJECTED: "This professional could not take the request. You can choose someone else.",
  COMPLETED: "The booking is complete. You can leave a review if you have not already.",
  CANCELLED: "This booking is closed and no further action is available.",
};

export function BookingCard({
  booking,
  side,
}: {
  booking: BookingResponse;
  side: "customer" | "professional";
}) {
  const person =
    side === "customer" ? booking.technician.name ?? "Professional" : booking.customer.name ?? "Customer";

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Badge status={booking.status} />
          <h3 className="mt-3 font-display text-lg font-bold">{person}</h3>
          <p className="mt-0.5 text-sm text-ink-muted">{booking.technician.title}</p>
        </div>
        <p className="text-right text-sm font-bold">{formatNaira(booking.priceQuoted)}</p>
      </div>

      <p className="text-sm leading-6">{booking.description}</p>
      <dl className="grid gap-3 border-y border-ink/15 py-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Requested</dt>
          <dd className="mt-1">{formatDateTime(booking.requestedAt)}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Scheduled</dt>
          <dd className="mt-1">{formatDateTime(booking.scheduledFor)}</dd>
        </div>
      </dl>
      <p className="text-sm leading-6 text-ink-muted">{NEXT_STEP[booking.status]}</p>
      {booking.status === "PAID" && booking.workDoneAt && booking.escrowDeadline && (
        <div className="space-y-1 border-l-2 border-sky bg-sky/10 px-3 py-2">
          <ReleaseCountdown deadline={booking.escrowDeadline} />
          <p className="text-xs text-ink-muted">The release window starts after the professional marks the work done.</p>
        </div>
      )}
      {(booking.status === "ACCEPTED" || booking.status === "CASH_PENDING" || booking.status === "PAID") && (
        <p className="border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-950">
          Payments are currently simulated. No real money moves through Krafta.
        </p>
      )}
      {booking.disputeReason && (
        <p className="border-l-2 border-red-500 bg-red-50 px-3 py-2 text-sm">
          Dispute: {booking.disputeReason}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/${side}/bookings/${booking.id}`}
          className="min-h-11 inline-flex items-center font-semibold underline underline-offset-4"
        >
          View booking
        </Link>
        <BookingActionPanel booking={booking} />
      </div>
    </Card>
  );
}
