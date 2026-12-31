import { getServerApiClient } from "@/lib/api/server";
import { requireSession } from "@/lib/api/session";
import { unwrapApiResult } from "@/lib/api/errors";
import type { BookingPage } from "@krafta/api-client";
import { LoadMoreBookings } from "@/components/booking/load-more-bookings";

export default async function CustomerDashboardPage() {
  const session = await requireSession();
  const result = await getServerApiClient(session.accessToken).GET("/v1/bookings", {
    params: { query: { limit: 100 } },
  });
  const bookings = unwrapApiResult<BookingPage>(result);

  return (
    <main className="min-h-[calc(100svh-5rem)] bg-concrete px-4 py-8 text-ink sm:py-12">
      <div className="mx-auto max-w-6xl">
        <header className="mb-8 flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-ink-muted">
              Customer workspace
            </p>
            <h1 className="mt-1 font-display text-3xl font-bold sm:text-4xl">
              {session.user.name ? `Hello, ${session.user.name.split(" ")[0]}` : "Your bookings"}
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-ink-muted">
              Follow each request and see the next step. Booking actions come from the API’s current permissions.
            </p>
          </div>
        </header>
        <LoadMoreBookings
          initialItems={bookings.items}
          initialCursor={bookings.nextCursor}
          side="customer"
        />
      </div>
    </main>
  );
}
