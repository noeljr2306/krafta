import type { AdminUserPage, Role } from "@krafta/api-client";

import { AdminShell } from "@/components/admin/admin-shell";
import { AdminPagination } from "@/components/admin/admin-pagination";
import { UserStatusAction } from "@/components/admin/user-status-action";
import { Table } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/states";
import { formatDate } from "@/lib/format";
import { getServerApiClient } from "@/lib/api/server";
import { requireSession } from "@/lib/api/session";
import { unwrapApiResult } from "@/lib/api/errors";

const ROLES: Role[] = ["CUSTOMER", "PROFESSIONAL", "ADMIN"];

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string; q?: string; role?: string }>;
}) {
  const [query, session] = await Promise.all([searchParams, requireSession()]);
  const role = ROLES.find((candidate) => candidate === query.role);
  const q = query.q?.trim() || undefined;
  const page = unwrapApiResult<AdminUserPage>(
    await getServerApiClient(session.accessToken).GET("/v1/admin/users", {
      params: { query: { limit: 50, cursor: query.cursor, q, role } },
    }),
  );
  const href = `/admin/users?q=${encodeURIComponent(q ?? "")}&role=${role ?? ""}`;

  return (
    <AdminShell>
      <header className="mb-6">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-ink-muted">Account access</p>
        <h1 className="mt-1 font-display text-3xl font-bold">Users</h1>
      </header>
      <form method="get" className="mb-6 flex flex-wrap items-end gap-3 border border-ink bg-paper p-4">
        <label className="min-w-56 flex-1 space-y-1 text-sm font-semibold">
          Search name or email
          <input name="q" defaultValue={q ?? ""} className="block min-h-11 w-full border border-ink/30 bg-white px-3 text-base" />
        </label>
        <label className="space-y-1 text-sm font-semibold">
          Role
          <select name="role" defaultValue={role ?? ""} className="block min-h-11 border border-ink/30 bg-white px-3 text-base">
            <option value="">All roles</option>
            {ROLES.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <button className="min-h-11 border-2 border-ink bg-ink px-4 text-sm font-bold text-paper" type="submit">Search</button>
      </form>

      {page.items.length === 0 ? (
        <EmptyState title="No matching accounts" description="Try another search or clear the role filter." />
      ) : (
        <Table>
          <thead className="bg-ink text-paper">
            <tr>
              <th className="px-3 py-3 font-semibold">Account</th>
              <th className="px-3 py-3 font-semibold">Role</th>
              <th className="px-3 py-3 font-semibold">Created</th>
              <th className="px-3 py-3 font-semibold">Status</th>
              <th className="px-3 py-3 font-semibold"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {page.items.map((user) => (
              <tr key={user.id} className="border-t border-ink/15 odd:bg-white/70">
                <td className="px-3 py-3">
                  <p className="font-semibold">{user.name ?? "Unnamed"}</p>
                  <p className="text-xs text-ink-muted">{user.email ?? "No email"}</p>
                </td>
                <td className="px-3 py-3">{user.role}</td>
                <td className="px-3 py-3">{formatDate(user.createdAt)}</td>
                <td className="px-3 py-3">{user.deactivatedAt ? "Deactivated" : "Active"}</td>
                <td className="px-3 py-3"><UserStatusAction id={user.id} deactivated={user.deactivatedAt !== null} /></td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <AdminPagination href={href} cursor={page.nextCursor} />
    </AdminShell>
  );
}
