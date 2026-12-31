import { NextRequest, NextResponse } from "next/server";

import {
  ACCESS_COOKIE,
  clearSessionCookies,
  REFRESH_COOKIE,
} from "@/lib/api/auth-cookies";
import { createServerApiClient } from "@/lib/api/server";
import { signedClientIpHeaders } from "@/lib/api/client-ip";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== request.nextUrl.origin) {
    return NextResponse.json({ error: "Cross-origin request refused" }, { status: 403 });
  }
  const accessToken = request.cookies.get(ACCESS_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;

  if (accessToken || refreshToken) {
    const api = createServerApiClient(accessToken, signedClientIpHeaders(request.headers));
    const result = await api.POST("/v1/auth/logout", {
      body: refreshToken ? { refreshToken } : {},
    });
    if (result.error && result.response.status !== 401) {
      throw new Error(`Unable to revoke session (HTTP ${result.response.status})`);
    }
  }

  const response = NextResponse.redirect(new URL("/", request.url), { status: 303 });
  clearSessionCookies(response);
  return response;
}
