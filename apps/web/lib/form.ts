import type { FieldValues, Path, UseFormReturn } from "react-hook-form";
import { isApiError } from "@krafta/api-client";

/**
 * Pattern for every form: React Hook Form + a Zod schema for the checks that
 * run in the browser, and this helper for the checks only the API can make
 * (email already taken, price too low, and so on).
 *
 *   const form = useForm<Values>({ resolver: zodResolver(schema) });
 *
 *   async function onSubmit(values: Values) {
 *     try {
 *       await submit(values);
 *     } catch (error) {
 *       if (!applyApiFieldErrors(form, error)) {
 *         form.setError("root", { message: formErrorMessage(error) });
 *       }
 *     }
 *   }
 *
 * Field errors render through <FormField error={...}>, and the root error
 * through <FormRootError>.
 */
export function applyApiFieldErrors<T extends FieldValues>(
  form: Pick<UseFormReturn<T>, "setError">,
  error: unknown,
): boolean {
  if (!isApiError(error)) return false;
  const entries = Object.entries(error.fieldErrors);
  if (entries.length === 0) return false;

  entries.forEach(([name, messages], index) => {
    form.setError(
      name as Path<T>,
      { type: "server", message: messages[0] },
      { shouldFocus: index === 0 },
    );
  });
  return true;
}

/** A message that is safe to show: the API's text, or a generic fallback. */
export function formErrorMessage(
  error: unknown,
  fallback = "Something went wrong. Please try again.",
): string {
  return isApiError(error) && error.message ? error.message : fallback;
}
