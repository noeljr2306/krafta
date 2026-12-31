"use client";

import { createApiClient, type ApiClient } from "@krafta/api-client";
import { unwrapApiResult } from "./errors";

export function createBrowserApiClient(): ApiClient {
  return createApiClient({
    baseUrl: `${window.location.origin}/api/proxy`,
    fetch: (request) =>
      fetch(request, {
        credentials: "same-origin",
        cache: "no-store",
      }),
  });
}

export async function browserApiRequest<T>(
  request: (api: ApiClient) => Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  return unwrapApiResult(await request(createBrowserApiClient()));
}
