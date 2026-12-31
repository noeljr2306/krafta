import { NextRequest, NextResponse } from "next/server";
import type { TokensResponse } from "@krafta/api-client";
import { signedClientIpHeaders } from "@/lib/api/client-ip";

import {
  ACCESS_COOKIE,
  ACCESS_EXPIRES_COOKIE,
  REFRESH_COOKIE,
  ROLE_COOKIE,
} from "@/lib/api/auth-cookies";

const REFRESH_BEFORE_EXPIRY_MS = 60_000;

const ROLE_HOME = {
  CUSTOMER: "/customer",
  PROFESSIONAL: "/professional",
  ADMIN: "/admin",
} as const;

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isApiProxy = pathname.startsWith("/api/proxy/");
  const isLegacyTechnicianPage =
    pathname === "/customer/technicians" ||
    pathname.startsWith("/customer/technicians/");
  const requiredRole = pathname.startsWith("/admin")
    ? "ADMIN"
    : pathname.startsWith("/professional")
      ? "PROFESSIONAL"
      : pathname.startsWith("/customer") && !isLegacyTechnicianPage
        ? "CUSTOMER"
        : null;

  const accessToken = request.cookies.get(ACCESS_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  const expiry = Number(request.cookies.get(ACCESS_EXPIRES_COOKIE)?.value ?? 0);
  const needsRefresh =
    Boolean(refreshToken) &&
    (!accessToken || !Number.isFinite(expiry) || expiry < Date.now() + REFRESH_BEFORE_EXPIRY_MS);

  let response = NextResponse.next({ request });
  let role = request.cookies.get(ROLE_COOKIE)?.value;
  let refreshed = false;

  if (needsRefresh) {
    try {
      const signedIp = signedClientIpHeaders(request.headers);
      const refreshResponse = await fetch(new URL("/v1/auth/refresh", getApiUrl()), {
        method: "POST",
        headers: { "content-type": "application/json", ...Object.fromEntries(signedIp) },
        body: JSON.stringify({ refreshToken }),
        cache: "no-store",
      });

      if (refreshResponse.ok) {
        const tokens = (await refreshResponse.json()) as TokensResponse;
        const expiresAt = String(Date.now() + tokens.expiresIn * 1000);
        request.cookies.set(ACCESS_COOKIE, tokens.accessToken);
        request.cookies.set(REFRESH_COOKIE, tokens.refreshToken);
        request.cookies.set(ACCESS_EXPIRES_COOKIE, expiresAt);
        response = NextResponse.next({ request });
        setCookie(response, ACCESS_COOKIE, tokens.accessToken, tokens.expiresIn);
        setCookie(response, REFRESH_COOKIE, tokens.refreshToken, 30 * 24 * 60 * 60);
        setCookie(response, ACCESS_EXPIRES_COOKIE, expiresAt, tokens.expiresIn);
        refreshed = true;
      } else if (refreshResponse.status === 401 || refreshResponse.status === 403) {
        role = undefined;
        response = NextResponse.next({ request });
        clearCookies(response);
      } else {
        return NextResponse.json(
          { error: "Authentication service is temporarily unavailable" },
          { status: 503 },
        );
      }
    } catch (error) {
      console.error("Session refresh request failed", error);
      return NextResponse.json(
        { error: "Authentication service is temporarily unavailable" },
        { status: 503 },
      );
    }
  }

  if (isApiProxy) return response;
  if (isLegacyTechnicianPage) return response;

  if (!requiredRole) return response;

  if (!request.cookies.get(ACCESS_COOKIE)?.value && !refreshed) {
    const login = loginRedirect(request, pathname, search);
    clearCookies(login);
    return login;
  }

  if (role !== requiredRole) {
    if (!role || !(role in ROLE_HOME)) {
      return loginRedirect(request, pathname, search);
    }
    return NextResponse.redirect(new URL(ROLE_HOME[role as keyof typeof ROLE_HOME], request.url));
  }

  return response;
}

function loginRedirect(request: NextRequest, pathname: string, search: string): NextResponse {
  const login = new URL("/auth/login", request.url);
  login.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(login);
}

function getApiUrl(): string {
  const value = process.env.API_URL;
  if (!value) throw new Error("API_URL must be configured for session refresh");
  return new URL(value).toString().replace(/\/+$/, "") + "/";
}

function setCookie(
  response: NextResponse,
  name: string,
  value: string,
  maxAge: number,
): void {
  response.cookies.set(name, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge,
  });
}

function clearCookies(response: NextResponse): void {
  for (const name of [ACCESS_COOKIE, REFRESH_COOKIE, ACCESS_EXPIRES_COOKIE, ROLE_COOKIE]) {
    response.cookies.set(name, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
  }
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/professional/:path*",
    "/customer/:path*",
    "/auth/login",
    "/auth/signup",
    "/api/proxy/:path*",
  ],
};


