import { NextRequest, NextResponse } from "next/server";
import type { AuthResponse, ErrorResponse } from "@krafta/api-client";

import { ApiRequestError } from "./errors";
import { setSessionCookies } from "./auth-cookies";

export function hasSameOrigin(request: NextRequest): boolean {
  return request.headers.get("origin") === request.nextUrl.origin;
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
  throw error;
}
