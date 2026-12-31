"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { z } from "zod";
import type { Category, OwnProfile } from "@krafta/api-client";

import { createBrowserApiClient } from "@/lib/api/browser";
import { ApiRequestError, unwrapApiResult } from "@/lib/api/errors";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";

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

const profileSchema = z.object({
  title: z.string().trim().min(2, "Add your professional title").max(100),
  bio: z.string().trim().min(10, "Tell customers a little about your experience").max(2000),
  skills: z.string().max(1000),
  categories: z.array(z.enum(CATEGORIES)).min(1, "Choose at least one service category"),
  city: z.string().trim().min(2, "Enter your city").max(100),
  area: z.string().trim().min(2, "Enter your area").max(100),
  baseRate: z.string(),
  hourlyRate: z.string(),
});

type ProfileValues = z.infer<typeof profileSchema>;

export function ProfileSetupForm({ profile }: { profile: OwnProfile }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      title: profile.title,
      bio: profile.bio,
      skills: profile.skills.join(", "),
      categories: profile.categories as Category[],
      city: profile.city,
      area: profile.area,
      baseRate: profile.baseRate?.toString() ?? "",
      hourlyRate: profile.hourlyRate?.toString() ?? "",
    },
  });
  const selectedCategories = watch("categories");
  const canUploadId = profile.status === "DRAFT" || profile.status === "REJECTED";

  async function save(values: ProfileValues) {
    setBusy(true);
    setFormError(null);
    try {
      const api = createBrowserApiClient();
      const result = await api.PATCH("/v1/technicians/me", {
        body: {
          title: values.title,
          bio: values.bio,
          skills: values.skills.split(",").map((skill) => skill.trim()).filter(Boolean),
          categories: values.categories,
          city: values.city,
          area: values.area,
          baseRate: values.baseRate === "" ? null : Number(values.baseRate),
          hourlyRate: values.hourlyRate === "" ? null : Number(values.hourlyRate),
        },
      });
      unwrapApiResult(result);
      toast.success("Profile saved");
      router.refresh();
    } catch (error) {
      setFormError(error instanceof ApiRequestError ? error.message : "Could not save your profile.");
      if (!(error instanceof ApiRequestError)) console.error("Profile update failed", error);
    } finally {
      setBusy(false);
    }
  }

  async function uploadId() {
    if (!file) {
      setFileError("Choose a JPEG, PNG, or PDF file first.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFileError("The file must be 5 MB or smaller.");
      return;
    }

    setBusy(true);
    setFileError(null);
    try {
      const form = new FormData();
      form.set("file", file);
      const response = await fetch("/api/proxy/v1/technicians/me/id-document", {
        method: "POST",
        body: form,
        credentials: "same-origin",
      });
      if (!response.ok) {
        const result: unknown = await response.json();
        throw readApiError(response.status, result);
      }
      setFile(null);
      toast.success("ID document uploaded securely");
      router.refresh();
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "Could not upload the document.");
    } finally {
      setBusy(false);
    }
  }

  async function submitForReview() {
    setBusy(true);
    setFormError(null);
    try {
      unwrapApiResult(await createBrowserApiClient().POST("/v1/technicians/me/submit"));
      toast.success("Profile submitted for verification");
      router.refresh();
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === "PROFILE_INCOMPLETE") {
        setFormError(`Complete these items before submitting: ${stringList(error.details.missingFields)}`);
      } else {
        setFormError(error instanceof Error ? error.message : "Could not submit your profile.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <Card>
        <div className="mb-5">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-ink-muted">Professional profile</p>
          <h2 className="mt-1 font-display text-2xl font-bold">Tell customers about your work</h2>
        </div>
        <form className="space-y-4" onSubmit={handleSubmit(save)}>
          <Field label="Professional title" id="profile-title" error={errors.title?.message}>
            <Input id="profile-title" {...register("title")} />
          </Field>
          <Field label="About your experience" id="profile-bio" error={errors.bio?.message}>
            <Textarea id="profile-bio" rows={4} {...register("bio")} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="City" id="profile-city" error={errors.city?.message}>
              <Input id="profile-city" {...register("city")} />
            </Field>
            <Field label="Area or neighborhood" id="profile-area" error={errors.area?.message}>
              <Input id="profile-area" {...register("area")} />
            </Field>
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">Service categories</legend>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((category) => {
                const checked = selectedCategories.includes(category);
                return (
                  <label key={category} className={`cursor-pointer border px-3 py-2 text-sm font-medium ${checked ? "border-ink bg-ink text-paper" : "border-ink/25 bg-white"}`}>
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={checked}
                      onChange={() => setValue(
                        "categories",
                        checked
                          ? selectedCategories.filter((item) => item !== category)
                          : [...selectedCategories, category],
                        { shouldValidate: true },
                      )}
                    />
                    {category}
                  </label>
                );
              })}
            </div>
            {errors.categories && <p className="mt-1 text-sm text-red-800">{errors.categories.message}</p>}
          </fieldset>
          <Field label="Skills (comma separated)" id="profile-skills">
            <Input id="profile-skills" {...register("skills")} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Visit fee (₦)" id="profile-base-rate">
              <Input id="profile-base-rate" type="number" min="0" step="1" {...register("baseRate")} />
            </Field>
            <Field label="Hourly rate (₦)" id="profile-hourly-rate">
              <Input id="profile-hourly-rate" type="number" min="0" step="1" {...register("hourlyRate")} />
            </Field>
          </div>
          {formError && <p className="text-sm text-red-800" role="alert">{formError}</p>}
          <Button type="submit" disabled={busy}>Save profile</Button>
        </form>
      </Card>

      <Card>
        <h2 className="font-display text-xl font-bold">Verification</h2>
        <p className="mt-2 text-sm leading-6 text-ink-muted">
          We review your profile and ID before showing it to customers.
        </p>
        {profile.status === "REJECTED" && profile.rejectionReason && (
          <p className="mt-4 border-l-2 border-red-500 bg-red-50 px-3 py-2 text-sm text-red-900">
            Rejected: {profile.rejectionReason}
          </p>
        )}
        {canUploadId && (
          <div className="mt-4 space-y-3">
            <label htmlFor="id-document" className="block text-sm font-semibold">Government ID (JPEG, PNG, or PDF; up to 5 MB)</label>
            <Input
              id="id-document"
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
            {fileError && <p role="alert" className="text-sm text-red-800">{fileError}</p>}
            <Button type="button" variant="outline" disabled={busy || !file} onClick={uploadId}>
              Upload ID securely
            </Button>
          </div>
        )}
        <ul className="mt-4 space-y-1 text-sm">
          {profile.missingFields.map((field) => (
            <li key={field} className="text-ink-muted">Still needed: {field}</li>
          ))}
          {profile.missingFields.length === 0 && profile.status === "PENDING" && (
            <li className="text-ink-muted">Your application is being reviewed.</li>
          )}
          {profile.status === "APPROVED" && (
            <li className="font-semibold text-emerald-800">Approved — your profile can be shown to customers.</li>
          )}
        </ul>
        {(profile.status === "DRAFT" || profile.status === "REJECTED") && (
          <Button type="button" className="mt-5" disabled={busy || profile.missingFields.length > 0} onClick={submitForReview}>
            Submit for verification
          </Button>
        )}
      </Card>
    </div>
  );
}

function Field({
  label,
  id,
  error,
  children,
}: {
  label: string;
  id: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-semibold">{label}</label>
      {children}
      {error && <p className="text-sm text-red-800" role="alert">{error}</p>}
    </div>
  );
}

function readApiError(status: number, value: unknown): Error {
  if (
    typeof value === "object" &&
    value !== null &&
    "error" in value &&
    typeof value.error === "object" &&
    value.error !== null &&
    "message" in value.error &&
    typeof value.error.message === "string"
  ) {
    return new Error(value.error.message);
  }
  return new Error(`ID upload failed (HTTP ${status})`);
}

function stringList(value: unknown): string {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").join(", ") : "required profile fields";
}
