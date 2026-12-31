import type { AdminTechnicianPage } from "@krafta/api-client";

import { AdminShell } from "@/components/admin/admin-shell";
import { getServerApiClient } from "@/lib/api/server";
import { requireSession } from "@/lib/api/session";
import { unwrapApiResult } from "@/lib/api/errors";
import { AdminPagination } from "@/components/admin/admin-pagination";
import { VerificationActions } from "@/components/admin/verification-actions";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";

export default async function AdminVerificationPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string }>;
}) {
  const [{ cursor }, session] = await Promise.all([searchParams, requireSession()]);
  const result = await getServerApiClient(session.accessToken).GET("/v1/admin/technicians", {
    params: { query: { status: "PENDING", limit: 50, cursor } },
  });
  const page = unwrapApiResult<AdminTechnicianPage>(result);

  return (
    <AdminShell>
      <header className="mb-6">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-ink-muted">Professional applications</p>
        <h1 className="mt-1 font-display text-3xl font-bold">Verification queue</h1>
      </header>
      <div className="grid gap-4">
        {page.items.map((tech) => (
          <Card key={tech.id}>
            <div className="flex flex-wrap items-start justify-between gap-5">
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-xl font-bold">{tech.name ?? "Unnamed applicant"}</h2>
                <p className="mt-1 text-sm text-ink-muted">{tech.email ?? "No email"} · {tech.title}</p>
                <p className="mt-3 text-sm leading-6">{tech.bio || "Profile bio not provided."}</p>
                <p className="mt-2 text-sm text-ink-muted">{tech.city}{tech.area ? ` · ${tech.area}` : ""}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {tech.categories.map((category) => <span key={category} className="border border-ink/20 bg-white px-2 py-1 text-xs">{category}</span>)}
                </div>
                {tech.missingFields.length > 0 && (
                  <p className="mt-3 text-sm text-amber-900">Missing: {tech.missingFields.join(", ")}</p>
                )}
              </div>
              <VerificationActions technician={tech} />
            </div>
          </Card>
        ))}
        {page.items.length === 0 && (
          <EmptyState title="Queue is clear" description="There are no pending professional applications." />
        )}
      </div>
      <AdminPagination href="/admin/verification" cursor={page.nextCursor} />
    </AdminShell>
  );
}
