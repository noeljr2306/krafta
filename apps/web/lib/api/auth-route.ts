import { NextRequest, NextResponse } from "next/server";
import type { AuthResponse, ErrorResponse } from "@krafta/api-client";

import { ApiRequestError } from "./errors";
import { setSessionCookies } from "./auth-cookies";

/**
 * CSRF check: a browser always sends the page's own origin, so it must match
 * the host the request was addressed to. Comparing with the Host header (not
 * the URL Next builds) keeps localhost and 127.0.0.1 working in development.
 */
export function hasSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) return false;
  try {
    const requestOrigin = new URL(`${request.nextUrl.protocol}//${host}`).origin;
    return new URL(origin).origin === requestOrigin;
  } catch {
    return false;
  }
}

export function authSuccess(tokens: AuthResponse): NextResponse {
  const response = NextResponse.json({ user: tokens.user });
  setSessionCookies(response, tokens, tokens.user.role);
  return response;
}

export function authFailure(error: unknown): NextResponse {
  if (error instanceof ApiRequestError) {
    const body: ErrorResponse = {
      error: {
        code: error.code,
        message: error.message,
        details: error.details,
        requestId: error.requestId,
      },
    };
    return NextResponse.json(body, { status: error.status });
  }

  // The API is unreachable, or answered with something that is not Krafta's
  // error format. Log the real cause, and show the user a clear message.
  console.error("Auth request failed", error);
  const body: ErrorResponse = {
    error: {
      code: "SERVICE_UNAVAILABLE",
      message: "We couldn’t reach the service. Please try again in a moment.",
      details: {},
      requestId: "",
    },
  };
  return NextResponse.json(body, { status: 503 });
}