import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-[60svh] place-items-center bg-concrete px-4 py-10 text-ink">
      <section className="w-full max-w-xl border border-ink bg-paper p-6 text-center shadow-[6px_6px_0_#0f2740]">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-ink-muted">404</p>
        <h1 className="mt-2 font-display text-2xl font-bold">We couldn’t find that page</h1>
        <p className="mt-2 text-sm leading-6 text-ink-muted">It may have moved or is no longer available.</p>
        <Link href="/" className="mt-5 inline-flex min-h-11 items-center border-2 border-ink bg-ink px-4 text-sm font-bold text-paper">Back to home</Link>
      </section>
    </main>
  );
}
