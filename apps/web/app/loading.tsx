import { Skeleton } from "@/components/ui/states";

export default function Loading() {
  return (
    <main className="min-h-[60svh] bg-concrete px-4 py-10" aria-label="Loading page">
      <div className="mx-auto max-w-6xl space-y-4">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    </main>
  );
}
