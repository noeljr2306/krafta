import createClient, { type Client, type ClientOptions } from "openapi-fetch";

import type { paths } from "./schema";

export type * from "./schema";

export type ApiClient = Client<paths>;

/**
 * A client for every route of the Krafta API. `baseUrl` is the API's address without `/v1`.
 * A call returns `{ data }` or `{ error }`, and only throws when the API cannot be reached.
 */
export function createApiClient(options: ClientOptions & { baseUrl: string }): ApiClient {
  return createClient<paths>(options);
}
