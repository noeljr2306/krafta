"use client";

import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface ControlProps {
  id: string;
  "aria-invalid": boolean;
  "aria-describedby": string | undefined;
}

interface FormFieldProps {
  label: string;
  error?: string;
  hint?: string;
  className?: string;
  /** Receives the id and aria props to spread onto the input. */
  children: (control: ControlProps) => ReactNode;
}

/**
 * Label, control, hint and error message wired together for screen readers.
 *
 *   <FormField label="Email" error={errors.email?.message}>
 *     {(control) => <Input type="email" {...control} {...register("email")} />}
 *   </FormField>
 */
export function FormField({
  label,
  error,
  hint,
  className,
  children,
}: FormFieldProps) {
  const uid = useId();
  const id = `${uid}-field`;
  const messageId = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium text-slate-900">
        {label}
      </label>
      {children({
        id,
        "aria-invalid": Boolean(error),
        "aria-describedby": messageId,
      })}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** For errors that belong to the whole form, not one field. */
export function FormRootError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
    >
      {message}
    </p>
  );
}
