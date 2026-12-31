import { AdminNav } from "./admin-nav";

export function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-[calc(100svh-5rem)] bg-concrete px-4 py-8 text-ink sm:py-12">
      <div className="mx-auto max-w-7xl">
        <AdminNav />
        {children}
      </div>
    </main>
  );
}
