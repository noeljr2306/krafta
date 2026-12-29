import { HttpException } from "@nestjs/common";

/** Every error code the API returns, with its HTTP status. Listed in docs/backend/api-contract.md. */
export const ERROR_STATUS = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  SESSION_REVOKED: 401,
  FORBIDDEN: 403,
  ACCOUNT_DEACTIVATED: 403,
  NOT_FOUND: 404,
  EMAIL_TAKEN: 409,
  INVALID_TRANSITION: 409,
  ALREADY_REVIEWED: 409,
  TECHNICIAN_UNAVAILABLE: 409,
  PROFILE_INCOMPLETE: 409,
  FUNDS_HELD: 409,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  PAYMENT_PROVIDER_ERROR: 502,
  SERVICE_UNAVAILABLE: 503,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

/** Throw this from services. The code decides the HTTP status. */
export class ApiException extends HttpException {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message, ERROR_STATUS[code]);
  }
}
