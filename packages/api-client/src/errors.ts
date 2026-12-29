/** Codes listed in docs/backend/api-contract.md. */
export type ApiErrorCode =
  | "VALIDATION_FAILED"
  | "UNAUTHENTICATED"
  | "INVALID_CREDENTIALS"
  | "SESSION_REVOKED"
  | "FORBIDDEN"
  | "ACCOUNT_DEACTIVATED"
  | "NOT_FOUND"
  | "EMAIL_TAKEN"
  | "INVALID_TRANSITION"
  | "ALREADY_REVIEWED"
  | "TECHNICIAN_UNAVAILABLE"
  | "PROFILE_INCOMPLETE"
  | "FUNDS_HELD"
  | "RATE_LIMITED"
  | "PAYMENT_PROVIDER_ERROR";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ApiErrorCode | (string & {}),
    message: string,
    public readonly details: Record<string, unknown> = {},
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }

  get isUnauthorized() {
    return this.status === 401;
  }

  get isValidation() {
    return this.code === "VALIDATION_FAILED";
  }

  /**
   * Field-level validation messages, keyed by field name.
   *
   * PROPOSED shape, to be confirmed in the API contract:
   *   { "error": { "code": "VALIDATION_FAILED", "details": { "fields": { "email": ["Enter a valid email"] } } } }
   * This getter is the only place that knows the shape.
   */
  get fieldErrors(): Record<string, string[]> {
    const fields = this.details["fields"];
    if (typeof fields !== "object" || fields === null) return {};
    const result: Record<string, string[]> = {};
    for (const [name, value] of Object.entries(fields)) {
      const messages = (Array.isArray(value) ? value : [value]).filter(
        (m): m is string => typeof m === "string" && m.length > 0,
      );
      if (messages.length > 0) result[name] = messages;
    }
    return result;
  }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;

export const hasErrorCode = (e: unknown, code: ApiErrorCode): boolean =>
  isApiError(e) && e.code === code;

/** Turns a failed response into an ApiError, even if the body is not the API's JSON. */
export async function toApiError(res: Response): Promise<ApiError> {
  let envelope: unknown = null;
  try {
    envelope = await res.json();
  } catch {
    // Not JSON (a proxy page, a crash). Fall through to the generic error.
  }
  const error =
    typeof envelope === "object" && envelope !== null && "error" in envelope
      ? (envelope as { error: unknown }).error
      : null;

  if (typeof error === "object" && error !== null) {
    const e = error as Record<string, unknown>;
    return new ApiError(
      res.status,
      typeof e.code === "string" ? e.code : "UNKNOWN",
      typeof e.message === "string"
        ? e.message
        : res.statusText || "Request failed",
      typeof e.details === "object" && e.details !== null
        ? (e.details as Record<string, unknown>)
        : {},
      typeof e.requestId === "string" ? e.requestId : undefined,
    );
  }
  return new ApiError(
    res.status,
    "UNKNOWN",
    res.statusText || "Request failed",
  );
}
