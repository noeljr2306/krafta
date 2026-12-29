# Krafta API client

Typed client for the [API](../../apps/api/README.md), for the web app and later the mobile app. `src/schema.ts` is generated from the API's OpenAPI document: never edit it.

```ts
import { createApiClient } from "@krafta/api-client";

const api = createApiClient({ baseUrl: "http://localhost:4000" });
const { data, error } = await api.GET("/v1/technicians/{id}", { params: { path: { id } } });
if (error) console.log(error.error.code); // such as "NOT_FOUND"
```

- `baseUrl` has no `/v1`; the paths include it.
- A call returns `data` or `error`. It throws only when the API cannot be reached.
- For signed-in routes, send `headers: { Authorization: "Bearer <access token>" }`. The client does not store or refresh tokens.
- Types such as `BookingResponse`, `ErrorCode` and `BookingAction` are exported by name.
- The package is TypeScript source with no build step. In Next.js, add it to `transpilePackages`.

## After changing the API

From the repository root:

```bash
npm run client:generate
```

Commit the changed `src/schema.ts` with the API change. CI runs `npm run client:check`, which fails when it is out of date.

## Try it

`examples/create-booking.ts` logs in and requests a booking. It needs a running API with the demo data, and adds one booking to it.

```bash
npm run example -w @krafta/api-client
```

Set `API_URL`, `CUSTOMER_EMAIL` and `CUSTOMER_PASSWORD` to use another local API or account.
