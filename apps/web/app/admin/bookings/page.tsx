import type { BookingPage, BookingStatus } from "@krafta/api-client";

import { AdminShell } from "@/components/admin/admin-shell";
import { AdminPagination } from "@/components/admin/admin-pagination";
import { getServerApiClient } from "@/lib/api/server";
import { requireSession } from "@/lib/api/session";
import { unwrapApiResult } from "@/lib/api/errors";
import { formatDateTime, formatNaira } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";

const STATUSES: BookingStatus[] = [
  "PENDING",
  "ACCEPTED",
  "CASH_PENDING",
  "PAID",
  "DISPUTED",
  "REJECTED",
  "COMPLETED",
  "CANCELLED",
];

export default async function AdminBookingsPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string; status?: string; overdue?: string }>;
}) {
  const [query, session] = await Promise.all([searchParams, requireSession()]);
  const status = STATUSES.find((candidate) => candidate === query.status);
  const overdue = query.overdue === "true";
  const page = unwrapApiResult<BookingPage>(
    await getServerApiClient(session.accessToken).GET("/v1/admin/bookings", {
      params: {
        query: {
          limit: 50,
          cursor: query.cursor,
          status,
          overdue: overdue || undefined,
        },
      },
    }),
  );
  const nextHref = `/admin/bookings?status=${status ?? ""}&overdue=${overdue ? "true" : ""}`;

  return (
    <AdminShell>
      <header className="mb-6">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-ink-muted">Platform activity</p>
        <h1 className="mt-1 font-display text-3xl font-bold">Bookings</h1>
      </header>
      <form className="mb-6 flex flex-wrap items-end gap-3 border border-ink bg-paper p-4" method="get">
        <label className="space-y-1 text-sm font-semibold">
          Status
          <select name="status" defaultValue={status ?? ""} className="block min-h-11 border border-ink/30 bg-white px-3 text-base">
            <option value="">All statuses</option>
            {STATUSES.map((value) => <option value={value} key={value}>{value.replaceAll("_", " ")}</option>)}
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
          <input type="checkbox" name="overdue" value="true" defaultChecked={overdue} />
          Overdue escrow only
        </label>
        <button className="min-h-11 border-2 border-ink bg-ink px-4 text-sm font-bold text-paper" type="submit">Apply filters</button>
      </form>
      <div className="grid gap-3">
        {page.items.map((booking) => (
          <Card key={booking.id} className="flex flex-wrap items-start justify-between gap-4 p-4">
            <div className="min-w-[14rem] flex-1">
              <p className="font-bold">{booking.customer.name ?? "Customer"} <span className="font-normal text-ink-muted">→</span> {booking.technician.name ?? "Professional"}</p>
              <p className="mt-1 text-sm text-ink-muted">{booking.description}</p>
              <p className="mt-2 text-xs text-ink-muted">Requested {formatDateTime(booking.requestedAt)} · {formatNaira(booking.priceQuoted)}</p>
            </div>
            <Badge status={booking.status} />
          </Card>
        ))}
        {page.items.length === 0 && <EmptyState title="No bookings match" description="Change or clear the filters to see other bookings." />}
      </div>
      <AdminPagination href={nextHref} cursor={page.nextCursor} />
    </AdminShell>
  );
}
