import "server-only";
import { cookies } from "next/headers";
import { createApiClient } from "@krafta/api-client";

// Cookie name is a placeholder until F2 / architecture.md settles it
export const ACCESS_COOKIE = "krafta_at";

export function serverApi() {
  return createApiClient({
    baseUrl: process.env.API_URL!,
    getToken: async () => (await cookies()).get(ACCESS_COOKIE)?.value,
  });
}
