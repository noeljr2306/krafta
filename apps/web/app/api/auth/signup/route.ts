import { NextRequest, NextResponse } from "next/server";
import type { AuthResponse } from "@krafta/api-client";

import { authFailure, authSuccess, hasSameOrigin } from "@/lib/api/auth-route";
import { createServerApiClient } from "@/lib/api/server";
import { signedClientIpHeaders } from "@/lib/api/client-ip";
import { unwrapApiResult } from "@/lib/api/errors";

export async function POST(request: NextRequest) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin request refused" }, { status: 403 });
  }

  const body: unknown = await request.json();
  if (!isSignup(body)) {
    return NextResponse.json(
      { error: { code: "VALIDATION_FAILED", message: "Account details are incomplete" } },
      { status: 400 },
    );
  }

  try {
    const result = await createServerApiClient(undefined, signedClientIpHeaders(request.headers))
      .POST("/v1/auth/signup", { body });
    const tokens = unwrapApiResult<AuthResponse>(result);
    return authSuccess(tokens);
  } catch (error) {
    return authFailure(error);
  }
}

function isSignup(
  value: unknown,
): value is { email: string; password: string; name: string; role: "CUSTOMER" | "PROFESSIONAL" } {
  return (
    typeof value === "object" &&
    value !== null &&
    "email" in value &&
    typeof value.email === "string" &&
    "password" in value &&
    typeof value.password === "string" &&
    "name" in value &&
    typeof value.name === "string" &&
    "role" in value &&
    (value.role === "CUSTOMER" || value.role === "PROFESSIONAL")
  );
}
