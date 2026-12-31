"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";

export function AuthLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        setError(readError(result));
        return;
      }

      const next = searchParams.get("next");
      router.replace(isSafeLocalPath(next) ? next : defaultHome(result));
      router.refresh();
    } catch {
      setError("Could not reach the service. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-md border border-ink bg-paper p-6 text-ink shadow-[8px_8px_0_#0f2740] sm:p-9">
      <form onSubmit={onSubmit} className="space-y-6">
        <header className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-ink-muted">
            Welcome back
          </p>
          <h1 className="font-display text-3xl font-bold leading-tight">
            Log in to Krafta
          </h1>
          <p className="text-sm leading-6 text-ink-muted">
            Continue to your bookings, jobs, or account.
          </p>
        </header>

        <div className="space-y-4">
          <FormField
            label="Email address"
            type="email"
            autoComplete="email"
            value={email}
            onChange={setEmail}
          />
          <FormField
            label="Password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={setPassword}
          />
        </div>

        {searchParams.get("registered") === "true" && (
          <p className="border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            Account created. Log in to continue.
          </p>
        )}
        {error && (
          <p className="border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="flex min-h-12 w-full items-center justify-center border-2 border-ink bg-ink px-5 font-bold text-paper transition-colors hover:bg-[#1d3f63] disabled:cursor-wait disabled:opacity-60"
        >
          {loading ? <Loader2 className="size-5 animate-spin" /> : "Log in"}
        </button>

        <p className="text-center text-sm text-ink-muted">
          New to Krafta?{" "}
          <Link className="font-semibold text-ink underline underline-offset-4" href="/auth/signup">
            Create an account
          </Link>
        </p>
      </form>
    </div>
  );
}

function FormField({
  label,
  value,
  onChange,
  ...props
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  autoComplete?: string;
}) {
  const id = `login-${label.toLowerCase().replaceAll(" ", "-")}`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <input
        {...props}
        id={id}
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-12 w-full border border-ink/30 bg-white px-3 text-base outline-none transition focus:border-ink focus:ring-2 focus:ring-sky-400"
      />
    </div>
  );
}

function isSafeLocalPath(value: string | null): value is string {
  return Boolean(value && value.startsWith("/") && !value.startsWith("//") && !value.includes("\\"));
}

function defaultHome(value: unknown): string {
  if (
    typeof value === "object" &&
    value !== null &&
    "user" in value &&
    typeof value.user === "object" &&
    value.user !== null &&
    "role" in value.user
  ) {
    if (value.user.role === "ADMIN") return "/admin";
    if (value.user.role === "PROFESSIONAL") return "/professional";
  }
  return "/customer";
}

function readError(value: unknown): string {
  if (
    typeof value === "object" &&
    value !== null &&
    "error" in value &&
    typeof value.error === "object" &&
    value.error !== null &&
    "message" in value.error &&
    typeof value.error.message === "string"
  ) {
    return value.error.message;
  }
  return "Could not log in. Check your details and try again.";
}
