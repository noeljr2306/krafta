import Link from "next/link";

const LINKS = [
  ["/admin", "Overview"],
  ["/admin/verification", "Verification"],
  ["/admin/disputes", "Disputes"],
  ["/admin/bookings", "Bookings"],
  ["/admin/users", "Users"],
] as const;

export function AdminNav() {
  return (
    <nav aria-label="Admin pages" className="mb-7 flex flex-wrap gap-2 border-b border-ink/20 pb-4">
      {LINKS.map(([href, label]) => (
        <Link key={href} href={href} className="inline-flex min-h-10 items-center border border-ink/25 bg-paper px-3 text-sm font-semibold hover:bg-white">
          {label}
        </Link>
      ))}
    </nav>
  );
}
