import { createApiClient } from "@krafta/api-client";

// The browser never sees a token; the proxy attaches it server-side.
export const browserApi = createApiClient({ baseUrl: "/api/proxy" });
