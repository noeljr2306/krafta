import { notFound } from "next/navigation";
import Link from "next/link";
import type { BookingResponse } from "@krafta/api-client";

import { getServerApiClient } from "@/lib/api/server";
import { ApiRequestError, unwrapApiResult } from "@/lib/api/errors";
import { requireSession } from "@/lib/api/session";
import { BookingCard } from "@/components/booking/booking-card";

export default async function ProfessionalBookingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await requireSession();
  const result = await getServerApiClient(session.accessToken).GET("/v1/bookings/{id}", {
    params: { path: { id } },
  });

  let booking: BookingResponse;
  try {
    booking = unwrapApiResult<BookingResponse>(result);
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === "NOT_FOUND") notFound();
    throw error;
  }

  return (
    <main className="min-h-[calc(100svh-5rem)] bg-concrete px-4 py-8 text-ink sm:py-12">
      <div className="mx-auto max-w-3xl">
        <Link href="/professional" className="mb-5 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">
          Back to professional workspace
        </Link>
        <h1 className="mb-6 font-display text-3xl font-bold">Job details</h1>
        <BookingCard booking={booking} side="professional" />
      </div>
    </main>
  );
}
