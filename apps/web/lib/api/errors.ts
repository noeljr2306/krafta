import type { ErrorCode, ErrorResponse } from "@krafta/api-client";

const ERROR_CODES = [
  "VALIDATION_FAILED",
  "UNAUTHENTICATED",
  "INVALID_CREDENTIALS",
  "SESSION_REVOKED",
  "FORBIDDEN",
  "ACCOUNT_DEACTIVATED",
  "NOT_FOUND",
  "EMAIL_TAKEN",
  "INVALID_TRANSITION",
  "ALREADY_REVIEWED",
  "TECHNICIAN_UNAVAILABLE",
  "PROFILE_INCOMPLETE",
  "FUNDS_HELD",
  "PAYLOAD_TOO_LARGE",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
  "PAYMENT_PROVIDER_ERROR",
  "SERVICE_UNAVAILABLE",
] satisfies ErrorCode[];

const knownErrorCodes = new Set<string>(ERROR_CODES);

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details: ErrorResponse["error"]["details"],
    readonly requestId: string,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

export function unwrapApiResult<T>(result: {
  data?: T;
  error?: unknown;
  response: Response;
}): T {
  if (result.error !== undefined) {
    const payload = result.error;
    if (isErrorResponse(payload)) {
      throw new ApiRequestError(
        result.response.status,
        payload.error.code,
        payload.error.message,
        payload.error.details,
        payload.error.requestId,
      );
    }

    throw new Error(
      `API returned an invalid error response (HTTP ${result.response.status})`,
    );
  }

  if (result.data === undefined) {
    throw new Error(
      `API returned no response data (HTTP ${result.response.status})`,
    );
  }

  return result.data;
}

function isErrorResponse(value: unknown): value is ErrorResponse {
  if (typeof value !== "object" || value === null || !("error" in value)) {
    return false;
  }

  const error = value.error;
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    knownErrorCodes.has(error.code) &&
    "message" in error &&
    typeof error.message === "string" &&
    "details" in error &&
    typeof error.details === "object" &&
    error.details !== null &&
    "requestId" in error &&
    typeof error.requestId === "string"
  );
}
