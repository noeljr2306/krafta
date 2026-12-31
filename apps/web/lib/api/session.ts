import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { AccountResponse } from "@krafta/api-client";

import { ACCESS_COOKIE } from "./auth-cookies";
import { ApiRequestError, unwrapApiResult } from "./errors";
import { createServerApiClient } from "./server";

export interface WebSession {
  accessToken: string;
  user: AccountResponse;
}

export async function getSession(): Promise<WebSession | null> {
  const accessToken = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!accessToken) return null;

  const result = await createServerApiClient(accessToken).GET("/v1/auth/me");
  try {
    return { accessToken, user: unwrapApiResult<AccountResponse>(result) };
  } catch (error) {
    if (
      error instanceof ApiRequestError &&
      (error.code === "UNAUTHENTICATED" || error.code === "SESSION_REVOKED")
    ) {
      return null;
    }
    throw error;
  }
}

export async function requireSession(): Promise<WebSession> {
  const session = await getSession();
  if (!session) redirect("/auth/login");
  return session;
}
