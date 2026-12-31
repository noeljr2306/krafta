import Link from "next/link";
import { redirect } from "next/navigation";
import type { AdminStats } from "@krafta/api-client";

import { Card } from "@/components/ui/card";
import { AdminShell } from "@/components/admin/admin-shell";
import { getServerApiClient } from "@/lib/api/server";
import { requireSession } from "@/lib/api/session";
import { unwrapApiResult } from "@/lib/api/errors";

export default async function AdminDashboardPage() {
  const session = await requireSession();
  if (session.user.role !== "ADMIN") redirect("/");
  const stats = unwrapApiResult<AdminStats>(
    await getServerApiClient(session.accessToken).GET("/v1/admin/stats"),
  );

  return (
    <AdminShell>
      <header className="mb-7">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-ink-muted">Platform administration</p>
        <h1 className="mt-1 font-display text-3xl font-bold sm:text-4xl">Overview</h1>
      </header>
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Platform totals">
        <Metric label="Active users" value={stats.users} />
        <Metric label="Professionals" value={stats.technicians} />
        <Metric label="Bookings" value={stats.bookings} />
        <Metric label="Open disputes" value={stats.openDisputes} />
      </section>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <QuickLink href="/admin/verification" title="Review professional applications" detail="Check submitted profiles and securely view identity documents." />
        <QuickLink href="/admin/disputes" title="Resolve open disputes" detail={`${stats.openDisputes} booking${stats.openDisputes === 1 ? "" : "s"} need review.`} />
        <QuickLink href="/admin/bookings" title="Browse bookings" detail="Search status and overdue escrow bookings." />
        <QuickLink href="/admin/users" title="Manage accounts" detail="Find users and deactivate or reactivate accounts." />
      </div>
    </AdminShell>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <Card>
      <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">{label}</p>
      <p className="mt-2 font-display text-3xl font-bold">{value.toLocaleString()}</p>
    </Card>
  );
}

function QuickLink({ href, title, detail }: { href: string; title: string; detail: string }) {
  return (
    <Link href={href} className="block border border-ink bg-paper p-5 shadow-[4px_4px_0_#0f2740] transition-transform hover:-translate-y-0.5">
      <h2 className="font-display text-lg font-bold">{title}</h2>
      <p className="mt-1 text-sm leading-6 text-ink-muted">{detail}</p>
    </Link>
  );
}
