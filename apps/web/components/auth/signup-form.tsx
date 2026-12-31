"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";

type Role = "CUSTOMER" | "PROFESSIONAL";

export function AuthSignupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>(
    searchParams.get("role")?.toUpperCase() === "PROFESSIONAL"
      ? "PROFESSIONAL"
      : "CUSTOMER",
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const response = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, email, password, role }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        setError(readError(result));
        return;
      }

      router.replace(role === "PROFESSIONAL" ? "/professional" : "/customer");
      router.refresh();
    } catch {
      setError("Could not reach the service. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-lg border border-ink bg-paper p-6 text-ink shadow-[8px_8px_0_#0f2740] sm:p-9">
      <form onSubmit={onSubmit} className="space-y-6">
        <header className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-ink-muted">
            Krafta account
          </p>
          <h1 className="font-display text-3xl font-bold leading-tight">
            Create an account
          </h1>
          <p className="text-sm leading-6 text-ink-muted">
            Choose your account type. Professionals can complete their profile
            and submit verification after signing up.
          </p>
        </header>

        <fieldset className="grid grid-cols-2 gap-3">
          <legend className="sr-only">Account type</legend>
          {(["CUSTOMER", "PROFESSIONAL"] as const).map((value) => (
            <label
              key={value}
              className={`flex min-h-12 cursor-pointer items-center justify-center border px-3 text-center text-sm font-semibold transition-colors ${
                role === value
                  ? "border-ink bg-ink text-paper"
                  : "border-ink/25 bg-white text-ink hover:bg-sky-50"
              }`}
            >
              <input
                type="radio"
                name="role"
                value={value}
                checked={role === value}
                onChange={() => setRole(value)}
                className="sr-only"
              />
              {value === "CUSTOMER" ? "I need a service" : "I offer services"}
            </label>
          ))}
        </fieldset>

        <div className="space-y-4">
          <FormField
            label="Full name"
            autoComplete="name"
            value={name}
            onChange={setName}
          />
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
            autoComplete="new-password"
            minLength={8}
            value={password}
            onChange={setPassword}
          />
        </div>

        {error && (
          <p
            className="border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800"
            role="alert"
          >
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="flex min-h-12 w-full items-center justify-center border-2 border-ink bg-ink px-5 font-bold text-paper transition-colors hover:bg-[#1d3f63] disabled:cursor-wait disabled:opacity-60"
        >
          {loading ? <Loader2 className="size-5 animate-spin" /> : "Create account"}
        </button>

        <p className="text-center text-sm text-ink-muted">
          Already registered?{" "}
          <Link className="font-semibold text-ink underline underline-offset-4" href="/auth/login">
            Log in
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
  minLength?: number;
}) {
  const id = `signup-${label.toLowerCase().replaceAll(" ", "-")}`;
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
  return "Could not create your account. Check your details and try again.";
}
