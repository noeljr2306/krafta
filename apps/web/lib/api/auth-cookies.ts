import type { NextResponse } from "next/server";
import type { AuthResponse, TokensResponse } from "@krafta/api-client";

export const ACCESS_COOKIE = "krafta_access";
export const REFRESH_COOKIE = "krafta_refresh";
export const ACCESS_EXPIRES_COOKIE = "krafta_access_expires";
export const ROLE_COOKIE = "krafta_role";

const SESSION_COOKIE_NAMES = [
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  ACCESS_EXPIRES_COOKIE,
  ROLE_COOKIE,
] as const;

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

export function setSessionCookies(
  response: NextResponse,
  tokens: AuthResponse | TokensResponse,
  role?: AuthResponse["user"]["role"],
): void {
  response.cookies.set(ACCESS_COOKIE, tokens.accessToken, cookieOptions(tokens.expiresIn));
  response.cookies.set(REFRESH_COOKIE, tokens.refreshToken, cookieOptions(30 * 24 * 60 * 60));
  response.cookies.set(
    ACCESS_EXPIRES_COOKIE,
    String(Date.now() + tokens.expiresIn * 1000),
    cookieOptions(tokens.expiresIn),
  );
  if (role) response.cookies.set(ROLE_COOKIE, role, cookieOptions(30 * 24 * 60 * 60));
}

export function clearSessionCookies(response: NextResponse): void {
  for (const name of SESSION_COOKIE_NAMES) {
    response.cookies.set(name, "", { ...cookieOptions(0), expires: new Date(0) });
  }
}
