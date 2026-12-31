import Link from "next/link";

export function EmptyState({
  title,
  description,
  href,
  action,
}: {
  title: string;
  description: string;
  href?: string;
  action?: string;
}) {
  return (
    <div className="border border-dashed border-ink/35 bg-white/60 p-7 text-center">
      <h2 className="font-display text-lg font-bold">{title}</h2>
      <p className="mt-1 text-sm leading-6 text-ink-muted">{description}</p>
      {href && action && (
        <Link href={href} className="mt-4 inline-flex min-h-11 items-center border-2 border-ink bg-ink px-4 text-sm font-bold text-paper">
          {action}
        </Link>
      )}
    </div>
  );
}

export function ErrorState({ message }: { message: string }) {
  return (
    <div role="alert" className="border border-red-300 bg-red-50 p-5 text-sm text-red-900">
      {message}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse bg-ink/10 ${className}`} />;
}
