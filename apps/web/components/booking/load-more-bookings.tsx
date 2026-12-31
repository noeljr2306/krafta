"use client";

import { useState } from "react";
import type { BookingPage, BookingResponse } from "@krafta/api-client";

import { browserApiRequest } from "@/lib/api/browser";
import { ApiRequestError } from "@/lib/api/errors";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { BookingCard } from "./booking-card";

const STATUSES = [
  "PENDING",
  "ACCEPTED",
  "PAID",
  "CASH_PENDING",
  "DISPUTED",
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
] as const;

export function LoadMoreBookings({
  initialItems,
  initialCursor,
  side,
}: {
  initialItems: BookingResponse[];
  initialCursor: string | null;
  side: "customer" | "professional";
}) {
  const [items, setItems] = useState(initialItems);
  const [cursor, setCursor] = useState(initialCursor);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function loadMore() {
    if (!cursor) return;
    setLoading(true);
    setError(null);
    try {
      const page = await browserApiRequest<BookingPage>((api) =>
        api.GET("/v1/bookings", { params: { query: { cursor, limit: 100 } } }),
      );
      setItems((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
    } catch (reason) {
      setError(reason instanceof ApiRequestError ? reason.message : "Could not load more bookings.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {items.length === 0 && (
        <EmptyState
          title="No bookings yet"
          description="When you request a service, its progress and next steps will appear here."
          href="/customer/technicians"
          action="Find a professional"
        />
      )}
      {items.length > 0 && (
        <nav aria-label="Booking status summary" className="flex flex-wrap gap-2">
          {STATUSES.map((status) => (
            <a key={status} href={`#bookings-${status.toLowerCase()}`} className="border border-ink/25 bg-paper px-3 py-1.5 text-xs font-semibold hover:bg-white">
              {status.replaceAll("_", " ")} · {items.filter((booking) => booking.status === status).length}
            </a>
          ))}
        </nav>
      )}
      <div className="space-y-8">
        {STATUSES.map((status) => {
          const matching = items.filter((booking) => booking.status === status);
          if (matching.length === 0) return null;
          return (
            <section key={status} aria-labelledby={`bookings-${status.toLowerCase()}`}>
              <h2
                id={`bookings-${status.toLowerCase()}`}
                className="mb-3 font-display text-xl font-bold"
              >
                {status.replaceAll("_", " ")} <span className="text-sm font-normal text-ink-muted">({matching.length})</span>
              </h2>
              <div className="grid gap-4">
                {matching.map((booking) => (
                  <BookingCard key={booking.id} booking={booking} side={side} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
      {error && <p role="alert" className="mt-4 text-sm text-red-800">{error}</p>}
      {cursor && (
        <Button type="button" className="mt-5" variant="outline" disabled={loading} onClick={loadMore}>
          {loading ? "Loading…" : "Load older bookings"}
        </Button>
      )}
    </>
  );
}
