import Link from "next/link";

export function AdminPagination({
  href,
  cursor,
}: {
  href: string;
  cursor: string | null;
}) {
  if (!cursor) return null;
  const separator = href.includes("?") ? "&" : "?";
  return (
    <Link
      href={`${href}${separator}cursor=${encodeURIComponent(cursor)}`}
      className="mt-5 inline-flex min-h-11 items-center border-2 border-ink bg-paper px-4 text-sm font-bold hover:bg-white"
    >
      Next page
    </Link>
  );
}
