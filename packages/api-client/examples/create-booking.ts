/**
 * Logs in as a customer and requests a booking, using only the generated client. It needs a running API
 * with demo data, and adds one booking to it. See the README.
 */
import { createApiClient, type ErrorResponse } from "@krafta/api-client";

const baseUrl = process.env.API_URL ?? "http://localhost:4000";
const email = process.env.CUSTOMER_EMAIL ?? "ada@krafta.local";
const password = process.env.CUSTOMER_PASSWORD ?? "krafta-demo";

/** Returns the data, or stops with the API's error code. */
function unwrap<T>({ data, error }: { data?: T; error?: ErrorResponse }): T {
  if (error) throw new Error(`${error.error.code}: ${error.error.message} (request ${error.error.requestId})`);
  if (data === undefined) throw new Error("The API sent an empty answer");
  return data;
}

const api = createApiClient({ baseUrl });

const session = unwrap(await api.POST("/v1/auth/login", { body: { email, password } }));
console.log(`Signed in as ${session.user.name} (${session.user.role})`);
const headers = { Authorization: `Bearer ${session.accessToken}` };

const { items } = unwrap(await api.GET("/v1/technicians", { params: { query: { limit: 1, sort: "rating" } } }));
const technician = items[0];
if (!technician) throw new Error("There is no approved professional to book");

const created = unwrap(
  await api.POST("/v1/bookings", {
    headers,
    body: {
      technicianId: technician.id,
      description: "The kitchen socket sparks",
      address: "1 Example Street, Lagos",
      scheduledFor: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
    },
  }),
);

const booking = unwrap(await api.GET("/v1/bookings/{id}", { headers, params: { path: { id: created.id } } }));
if (booking.status !== "PENDING" || booking.technician.id !== technician.id) {
  throw new Error(`Unexpected booking: ${JSON.stringify(booking)}`);
}
console.log(`Requested booking ${booking.id} with ${booking.technician.name}. Next: ${booking.allowedActions.join(", ")}`);
