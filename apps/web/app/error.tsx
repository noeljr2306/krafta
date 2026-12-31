"use client";

import { Button } from "@/components/ui/button";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="grid min-h-[60svh] place-items-center bg-concrete px-4 py-10 text-ink">
      <section className="w-full max-w-xl border border-ink bg-paper p-6 shadow-[6px_6px_0_#0f2740]">
        <h1 className="font-display text-2xl font-bold">This page could not load</h1>
        <p className="mt-2 text-sm leading-6 text-ink-muted">
          {error.message || "An unexpected error occurred. Please try again."}
        </p>
        <Button type="button" className="mt-5" onClick={reset}>Try again</Button>
      </section>
    </main>
  );
}
