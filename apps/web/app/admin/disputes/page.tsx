import type { BookingPage } from "@krafta/api-client";

import { AdminShell } from "@/components/admin/admin-shell";
import { DisputeResolution } from "@/components/admin/dispute-resolution";
import { AdminPagination } from "@/components/admin/admin-pagination";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { Badge } from "@/components/ui/badge";
import { formatDateTime, formatNaira } from "@/lib/format";
import { getServerApiClient } from "@/lib/api/server";
import { requireSession } from "@/lib/api/session";
import { unwrapApiResult } from "@/lib/api/errors";

export default async function AdminDisputesPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string }>;
}) {
  const [{ cursor }, session] = await Promise.all([searchParams, requireSession()]);
  const page = unwrapApiResult<BookingPage>(
    await getServerApiClient(session.accessToken).GET("/v1/admin/bookings", {
      params: { query: { status: "DISPUTED", limit: 50, cursor } },
    }),
  );

  return (
    <AdminShell>
      <header className="mb-6">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-ink-muted">Customer and professional cases</p>
        <h1 className="mt-1 font-display text-3xl font-bold">Disputes</h1>
      </header>
      <div className="grid gap-4">
        {page.items.map((booking) => (
          <Card key={booking.id} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-bold">{booking.customer.name ?? "Customer"} <span className="font-normal text-ink-muted">and</span> {booking.technician.name ?? "Professional"}</p>
                <p className="mt-1 text-sm text-ink-muted">{formatDateTime(booking.requestedAt)} · {formatNaira(booking.priceQuoted)}</p>
              </div>
              <Badge status={booking.status} />
            </div>
            <p className="text-sm leading-6">{booking.description}</p>
            <p className="border-l-2 border-red-500 bg-red-50 px-3 py-2 text-sm">
              {booking.disputeReason || "No dispute reason was provided."}
            </p>
            <DisputeResolution bookingId={booking.id} />
          </Card>
        ))}
        {page.items.length === 0 && (
          <EmptyState title="No open disputes" description="Disputed bookings will appear here for review." />
        )}
      </div>
      <AdminPagination href="/admin/disputes" cursor={page.nextCursor} />
    </AdminShell>
  );
}
