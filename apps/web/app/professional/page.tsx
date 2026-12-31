import type { BookingPage, OwnProfile, TechnicianStats } from "@krafta/api-client";

import { getServerApiClient } from "@/lib/api/server";
import { requireSession } from "@/lib/api/session";
import { unwrapApiResult } from "@/lib/api/errors";
import { formatNaira } from "@/lib/format";
import { ProfileSetupForm } from "@/components/professional/profile-setup-form";
import { LoadMoreBookings } from "@/components/booking/load-more-bookings";
import { Card } from "@/components/ui/card";

export default async function ProfessionalDashboardPage() {
  const session = await requireSession();
  const api = getServerApiClient(session.accessToken);
  const [profileResult, statsResult, bookingsResult] = await Promise.all([
    api.GET("/v1/technicians/me"),
    api.GET("/v1/technicians/me/stats"),
    api.GET("/v1/bookings", { params: { query: { limit: 100 } } }),
  ]);
  const profile = unwrapApiResult<OwnProfile>(profileResult);
  const stats = unwrapApiResult<TechnicianStats>(statsResult);
  const bookings = unwrapApiResult<BookingPage>(bookingsResult);

  return (
    <main className="min-h-[calc(100svh-5rem)] bg-concrete px-4 py-8 text-ink sm:py-12">
      <div className="mx-auto max-w-6xl">
        <header className="mb-7">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-ink-muted">Professional workspace</p>
          <h1 className="mt-1 font-display text-3xl font-bold sm:text-4xl">Your work, in one place</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-muted">
            Manage your profile, verification, incoming requests, and active jobs.
          </p>
        </header>

        <section aria-label="Professional performance" className="mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Metric label="Total earnings" value={formatNaira(stats.totalEarnings)} />
          <Metric label="Completed jobs" value={String(stats.completedJobs)} />
          <Metric label="Average rating" value={`${stats.averageRating.toFixed(1)} / 5`} />
          <Metric label="Reviews" value={String(stats.reviewCount)} />
        </section>

        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <ProfileSetupForm profile={profile} />
          <section>
            <h2 className="mb-4 font-display text-2xl font-bold">Leads and jobs</h2>
            <LoadMoreBookings
              initialItems={bookings.items}
              initialCursor={bookings.nextCursor}
              side="professional"
            />
          </section>
        </div>
      </div>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">{label}</p>
      <p className="mt-1 font-display text-2xl font-bold">{value}</p>
    </Card>
  );
}
