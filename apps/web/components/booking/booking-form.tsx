"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { usePathname, useRouter } from "next/navigation";
import { z } from "zod";

import { browserApiRequest } from "@/lib/api/browser";
import { ApiRequestError } from "@/lib/api/errors";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";

const bookingSchema = z.object({
  description: z.string().trim().min(10, "Describe the work in at least 10 characters").max(2000),
  address: z.string().trim().min(5, "Enter the service address").max(500),
  scheduledFor: z.string().optional(),
});

type BookingValues = z.infer<typeof bookingSchema>;

export function BookingForm({ technicianId }: { technicianId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<BookingValues>({ resolver: zodResolver(bookingSchema) });

  async function submit(values: BookingValues) {
    setFormError(null);
    try {
      await browserApiRequest((api) =>
        api.POST("/v1/bookings", {
          body: {
            technicianId,
            description: values.description,
            address: values.address,
            ...(values.scheduledFor
              ? { scheduledFor: new Date(values.scheduledFor).toISOString() }
              : {}),
          },
        }),
      );
      router.push("/customer?booking=success");
      router.refresh();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        if (error.code === "UNAUTHENTICATED" || error.code === "SESSION_REVOKED") {
          router.push(`/auth/login?next=${encodeURIComponent(pathname)}`);
          return;
        }
        const fields = error.details["fields"];
        if (typeof fields === "object" && fields !== null) {
          for (const key of ["description", "address"] as const) {
            const messages = (fields as Record<string, unknown>)[key];
            if (Array.isArray(messages) && typeof messages[0] === "string") {
              setError(key, { message: messages[0] });
            }
          }
        }
        setFormError(error.message);
        return;
      }
      setFormError("Could not send your request. Please try again.");
      console.error("Booking request failed", error);
    }
  }

  return (
    <form
      onSubmit={handleSubmit(submit)}
      className="space-y-5 border border-ink bg-paper p-5 text-ink shadow-[4px_4px_0_#0f2740] sm:p-6"
    >
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-ink-muted">New request</p>
        <h2 className="mt-1 font-display text-xl font-bold">Tell us what you need</h2>
        <p className="mt-1 text-sm leading-6 text-ink-muted">
          The professional will review your request and respond with a price and time.
        </p>
      </header>

      <div className="space-y-1.5">
        <label htmlFor="booking-description" className="text-sm font-semibold">Describe the work</label>
        <Textarea
          id="booking-description"
          rows={4}
          placeholder="What needs to be done?"
          aria-invalid={Boolean(errors.description)}
          aria-describedby={errors.description ? "booking-description-error" : undefined}
          {...register("description")}
        />
        {errors.description && (
          <p id="booking-description-error" className="text-sm text-red-800" role="alert">
            {errors.description.message}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <label htmlFor="booking-address" className="text-sm font-semibold">Service address</label>
        <Input
          id="booking-address"
          autoComplete="street-address"
          aria-invalid={Boolean(errors.address)}
          aria-describedby={errors.address ? "booking-address-error" : undefined}
          {...register("address")}
        />
        {errors.address && (
          <p id="booking-address-error" className="text-sm text-red-800" role="alert">
            {errors.address.message}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <label htmlFor="booking-scheduled-for" className="text-sm font-semibold">
          Preferred date and time <span className="font-normal text-ink-muted">(optional)</span>
        </label>
        <Input id="booking-scheduled-for" type="datetime-local" {...register("scheduledFor")} />
        <p className="text-xs text-ink-muted">Your professional can confirm or suggest another time.</p>
      </div>

      {formError && <p className="text-sm text-red-800" role="alert">{formError}</p>}
      <Button type="submit" disabled={isSubmitting} className="w-full">
        {isSubmitting ? "Sending request…" : "Send booking request"}
      </Button>
    </form>
  );
}
