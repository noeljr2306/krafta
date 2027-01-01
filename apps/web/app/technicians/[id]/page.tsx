import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import type { PublicTechnician, ReviewPage } from "@krafta/api-client";
import { ApiRequestError, unwrapApiResult } from "@/lib/api/errors";
import { createServerApiClient } from "@/lib/api/server";
import { BookingForm } from "@/components/booking/booking-form";

type PageProps = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  try {
    const result = await createServerApiClient().GET("/v1/technicians/{id}", { params: { path: { id } } });
    const technician = unwrapApiResult<PublicTechnician>(result);
    return {
      title: `${technician.name ?? technician.title} | Krafta`,
      description: technician.bio,
      openGraph: {
        title: `${technician.name ?? technician.title} - ${technician.title}`,
        description: technician.bio,
        type: "profile",
      },
    };
  } catch {
    return { title: "Professional not found | Krafta" };
  }
}

export default async function TechnicianProfilePage({ params }: PageProps) {
  const { id } = await params;
  const api = createServerApiClient();

  let technician: PublicTechnician;
  let reviews: ReviewPage;
  try {
    technician = unwrapApiResult<PublicTechnician>(
      await api.GET("/v1/technicians/{id}", { params: { path: { id } } }),
    );
    reviews = unwrapApiResult<ReviewPage>(
      await api.GET("/v1/technicians/{id}/reviews", {
        params: { path: { id }, query: { limit: 5 } },
      }),
    );
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === "NOT_FOUND") notFound();
    throw error;
  }

  return (
    <main className="mx-auto min-h-[70vh] max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <Link href="/technicians" className="text-sm font-bold text-slate-600 hover:text-sky-700">← Back to professionals</Link>
      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-3xl font-bold text-slate-950">{technician.name ?? "Professional"}</h1>
                <p className="mt-1 text-lg font-semibold text-sky-700">{technician.title}</p>
              </div>
              {technician.isVerified && <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">Verified professional</span>}
            </div>
            <p className="mt-6 leading-7 text-slate-600">{technician.bio}</p>
            <dl className="mt-6 grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl bg-slate-50 p-4">
                <dt className="text-xs font-bold uppercase tracking-wider text-slate-500">Location</dt>
                <dd className="mt-1 font-semibold text-slate-900">{technician.city}{technician.area ? `, ${technician.area}` : ""}</dd>
              </div>
              <div className="rounded-xl bg-sky-50 p-4">
                <dt className="text-xs font-bold uppercase tracking-wider text-sky-700">Starting at</dt>
                <dd className="mt-1 font-bold text-slate-950">{technician.baseRate == null ? "Discuss with professional" : `₦${technician.baseRate.toLocaleString()}`}</dd>
              </div>
            </dl>
            <div className="mt-6">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900">Skills</h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {technician.skills.map((skill) => <span key={skill} className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-700">{skill}</span>)}
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-slate-950">Recent reviews</h2>
              <p className="font-bold text-slate-700">{technician.averageRating.toFixed(1)} / 5 ({technician.reviewCount})</p>
            </div>
            {reviews.items.length === 0 ? (
              <p className="mt-5 text-sm text-slate-500">No reviews yet.</p>
            ) : (
              <div className="mt-5 divide-y divide-slate-100">
                {reviews.items.map((review) => (
                  <article key={review.id} className="py-5 first:pt-0">
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-bold text-slate-900">{review.customerName ?? "Customer"}</p>
                      <p className="text-sm font-bold text-amber-700">{review.rating}/5</p>
                    </div>
                    {review.comment && <p className="mt-2 text-sm leading-6 text-slate-600">{review.comment}</p>}
                    <time className="mt-2 block text-xs text-slate-400" dateTime={review.createdAt}>{new Date(review.createdAt).toLocaleDateString()}</time>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
        <aside className="lg:sticky lg:top-28 lg:self-start">
          <BookingForm technicianId={technician.id} />
        </aside>
      </div>
    </main>
  );
}
