import { NextRequest, NextResponse } from "next/server";

import { createServerApiClient } from "@/lib/api/server";
import { authFailure, authSuccess, hasSameOrigin } from "@/lib/api/auth-route";
import { signedClientIpHeaders } from "@/lib/api/client-ip";
import { unwrapApiResult } from "@/lib/api/errors";
import type { AuthResponse } from "@krafta/api-client";

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin request refused" }, { status: 403 });
  }

  const body: unknown = await request.json();
  if (!isCredentials(body)) {
    return NextResponse.json(
      { error: { code: "VALIDATION_FAILED", message: "Email and password are required" } },
      { status: 400 },
    );
  }

  try {
    const result = await createServerApiClient(undefined, signedClientIpHeaders(request.headers))
      .POST("/v1/auth/login", { body });
    const tokens = unwrapApiResult<AuthResponse>(result);
    return authSuccess(tokens);
  } catch (error) {
    return authFailure(error);
  }
}

function isCredentials(value: unknown): value is { email: string; password: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "email" in value &&
    typeof value.email === "string" &&
    "password" in value &&
    typeof value.password === "string"
  );
}
