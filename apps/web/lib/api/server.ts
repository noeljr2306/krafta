import { createApiClient, type ApiClient } from "@krafta/api-client";
import { cookies } from "next/headers";

import { ACCESS_COOKIE } from "./auth-cookies";
import { unwrapApiResult } from "./errors";

function getApiUrl(): string {
  const apiUrl = process.env.API_URL;
  if (!apiUrl) {
    throw new Error("API_URL must be configured for server-side API requests");
  }
  return apiUrl;
}

export function createServerApiClient(accessToken?: string, additionalHeaders?: Headers): ApiClient {
  const headers = new Headers(additionalHeaders);
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);

  return createApiClient({
    baseUrl: getApiUrl(),
    headers,
    fetch: (request) => fetch(request, { cache: "no-store" }),
  });
}

export const getServerApiClient = createServerApiClient;

export async function serverApiRequest<T>(
  request: (api: ApiClient) => Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  const accessToken = (await cookies()).get(ACCESS_COOKIE)?.value;
  return unwrapApiResult(await request(createServerApiClient(accessToken)));
}
