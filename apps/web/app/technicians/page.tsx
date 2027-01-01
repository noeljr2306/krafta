import type { Metadata } from "next";
import Link from "next/link";

import type { Category, PublicTechnician } from "@krafta/api-client";
import { ApiRequestError, unwrapApiResult } from "@/lib/api/errors";
import { createServerApiClient } from "@/lib/api/server";

export const metadata: Metadata = {
  title: "Find verified professionals",
  description: "Search verified Krafta professionals by category, location and rating.",
};

const CATEGORIES: Category[] = [
  "Plumbing",
  "Electrical",
  "Carpentry",
  "Painting",
  "Cleaning",
  "HVAC",
  "Appliance Repair",
  "Landscaping",
  "Moving",
  "General Handyman",
];

type SearchParams = {
  q?: string;
  category?: string;
  city?: string;
  area?: string;
  minRating?: string;
  sort?: "rating" | "newest";
  cursor?: string;
};

export default async function TechniciansPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  let items: PublicTechnician[] = [];
  let nextCursor: string | null = null;

  try {
    const result = await createServerApiClient().GET("/v1/technicians", {
      params: {
        query: {
          q: params.q || undefined,
          category: params.category || undefined,
          city: params.city || undefined,
          area: params.area || undefined,
          minRating: params.minRating ? Number(params.minRating) : undefined,
          sort: params.sort === "newest" ? "newest" : "rating",
          cursor: params.cursor || undefined,
          limit: 12,
        },
      },
    });
    const page = unwrapApiResult<{ items: PublicTechnician[]; nextCursor: string | null }>(result);
    items = page.items;
    nextCursor = page.nextCursor;
  } catch (error) {
    if (!(error instanceof ApiRequestError)) throw error;
  }

  const queryHref = (overrides: Partial<SearchParams>) => {
    const next = { ...params, cursor: undefined, ...overrides };
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(next)) {
      if (typeof value === "string" && value) query.set(key, value);
    }
    return `/technicians${query.size ? `?${query.toString()}` : ""}`;
  };

  return (
    <main className="mx-auto min-h-[70vh] max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <header className="mb-8">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-sky-700">Find help</p>
        <h1 className="mt-2 text-4xl font-bold tracking-tight text-slate-950">Verified professionals</h1>
        <p className="mt-3 max-w-2xl text-slate-600">Compare approved technicians by category, location and rating.</p>
      </header>

      <form action="/technicians" method="get" className="mb-8 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-5">
        <label className="md:col-span-2">
          <span className="sr-only">Search</span>
          <input name="q" defaultValue={params.q} placeholder="Name, skill or title" className="h-11 w-full rounded-lg border border-slate-300 px-3" />
        </label>
        <label>
          <span className="sr-only">Category</span>
          <select name="category" defaultValue={params.category ?? ""} className="h-11 w-full rounded-lg border border-slate-300 px-3">
            <option value="">All categories</option>
            {CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
          </select>
        </label>
        <label>
          <span className="sr-only">City</span>
          <input name="city" defaultValue={params.city} placeholder="City" className="h-11 w-full rounded-lg border border-slate-300 px-3" />
        </label>
        <button type="submit" className="h-11 rounded-lg bg-slate-950 px-5 font-semibold text-white">Search</button>
      </form>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{items.length} {items.length === 1 ? "professional" : "professionals"}</p>
        <div className="flex gap-2 text-sm">
          <Link href={queryHref({ sort: "rating" })} className={params.sort !== "newest" ? "font-bold text-sky-700" : "text-slate-600"}>Top rated</Link>
          <span aria-hidden="true" className="text-slate-300">/</span>
          <Link href={queryHref({ sort: "newest" })} className={params.sort === "newest" ? "font-bold text-sky-700" : "text-slate-600"}>Newest</Link>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-12 text-center">
          <h2 className="text-lg font-bold text-slate-900">No professionals found</h2>
          <p className="mt-2 text-sm text-slate-600">Try another category, location or search term.</p>
        </div>
      ) : (
        <section className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {items.map((technician) => (
            <article key={technician.id} className="flex min-h-72 flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-slate-950">{technician.name ?? "Professional"}</h2>
                  <p className="mt-1 font-medium text-sky-700">{technician.title}</p>
                </div>
                {technician.isVerified && <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700">Verified</span>}
              </div>
              <p className="mt-4 line-clamp-3 text-sm leading-6 text-slate-600">{technician.bio}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {technician.categories.slice(0, 3).map((category) => (
                  <span key={category} className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">{category}</span>
                ))}
              </div>
              <div className="mt-auto flex items-end justify-between gap-3 pt-6">
                <div className="text-sm text-slate-600">
                  <p>{technician.city}{technician.area ? `, ${technician.area}` : ""}</p>
                  <p className="mt-1 font-bold text-slate-900">{technician.averageRating.toFixed(1)} ({technician.reviewCount})</p>
                </div>
                <Link href={`/technicians/${technician.id}`} className="rounded-lg bg-slate-950 px-4 py-2.5 text-sm font-bold text-white">View profile</Link>
              </div>
            </article>
          ))}
        </section>
      )}

      {nextCursor && (
        <div className="mt-8 text-center">
          <Link href={queryHref({ cursor: nextCursor })} className="inline-flex rounded-lg border border-slate-300 bg-white px-5 py-3 font-semibold text-slate-800">Next page</Link>
        </div>
      )}
    </main>
  );
}
