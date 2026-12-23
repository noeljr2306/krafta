import createClient, { type Middleware } from "openapi-fetch";
import type { paths } from "./schema";
import { toApiError } from "./errors";

export type TokenGetter = () =>
  | string
  | null
  | undefined
  | Promise<string | null | undefined>;

export function createApiClient(opts: {
  baseUrl: string;
  getToken?: TokenGetter;
}) {
  const client = createClient<paths>({ baseUrl: opts.baseUrl });

  const middleware: Middleware = {
    async onRequest({ request }) {
      const token = await opts.getToken?.();
      if (token) request.headers.set("Authorization", `Bearer ${token}`);
      return request;
    },
    async onResponse({ response }) {
      if (!response.ok) throw await toApiError(response);
    },
  };

  client.use(middleware);
  return client;
}
