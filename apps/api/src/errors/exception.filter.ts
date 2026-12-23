import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from "@nestjs/common";
import type { Request, Response } from "express";

import { pathOnly } from "../logging/logger-options.js";
import { ApiException, ERROR_STATUS, type ErrorCode } from "./api-exception.js";
import type { ErrorResponse } from "./error-response.dto.js";

const CODE_BY_STATUS: Record<number, ErrorCode> = {
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  413: "PAYLOAD_TOO_LARGE",
  429: "RATE_LIMITED",
  503: "SERVICE_UNAVAILABLE",
};

/** Turns anything thrown into the shared error format. */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const requestId = req.id as string; // set by assignRequestId
    const error = toApiException(exception);
    const status = error.getStatus();

    const context = { requestId, method: req.method, path: pathOnly(req.originalUrl), status };
    if (status >= 500) {
      this.logger.error({ ...context, err: exception }, "Request failed");
    } else if (!("log" in req)) {
      // Rejected before the request logger ran, for example a malformed body.
      this.logger.warn(context, "Request rejected");
    }

    if (res.headersSent) {
      res.end();
      return;
    }
    sendError(res, error, requestId);
  }
}

/**
 * Handles paths outside /v1. Nest's own 404 only covers the global prefix.
 * It must be registered after every route.
 */
export function unknownPath(req: Request, res: Response): void {
  const path = pathOnly(req.originalUrl);
  const requestId = req.id as string;
  new Logger(unknownPath.name).warn({ requestId, method: req.method, path, status: 404 }, "Request rejected");
  sendError(res, new ApiException("NOT_FOUND", `Cannot ${req.method} ${path}`), requestId);
}

function sendError(res: Response, error: ApiException, requestId: string): void {
  const body: ErrorResponse = {
    error: { code: error.code, message: error.message, details: error.details, requestId },
  };
  const { retryAfterSeconds } = error.details;
  if (typeof retryAfterSeconds === "number") res.setHeader("Retry-After", retryAfterSeconds);
  res.status(error.getStatus()).json(body);
}

function toApiException(exception: unknown): ApiException {
  if (exception instanceof ApiException) return exception;

  const status = statusOf(exception);
  if (status >= 400 && status < 500) {
    const code = CODE_BY_STATUS[status] ?? "VALIDATION_FAILED";
    return new ApiException(code, exception instanceof Error ? exception.message : "Request rejected");
  }
  // Messages of unexpected errors can reveal internals, so they are only logged.
  const code = CODE_BY_STATUS[status] ?? "INTERNAL_ERROR";
  return new ApiException(code, ERROR_STATUS[code] === 503 ? "Service unavailable" : "Something went wrong");
}

function statusOf(exception: unknown): number {
  if (exception instanceof HttpException) return exception.getStatus();
  // Express body parser errors carry a status but are not HttpExceptions.
  if (exception instanceof Error && "expose" in exception && exception.expose === true && "status" in exception) {
    return Number(exception.status);
  }
  return 500;
}
