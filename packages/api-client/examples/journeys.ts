/**
 * Takes bookings from signup to the end in every way they can finish: escrow, cash and dispute. It uses only the
 * API, through the generated client. It needs a running local API and an admin account, and leaves its data there.
 * `npm run container:check` runs it against the production container. See the README.
 */
import assert from "node:assert/strict";

import { type BookingResponse, createApiClient, type ErrorResponse } from "@krafta/api-client";

const baseUrl = process.env.API_URL ?? "http://localhost:4000";
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseUrl).hostname)) {
  throw new Error("This creates accounts and bookings, so it only runs against a local API");
}
const { ADMIN_EMAIL = "admin@krafta.local", ADMIN_PASSWORD = "krafta-demo" } = process.env;
const PASSWORD = "a long demo password";
const PRICE = 15_000;
const run = Date.now().toString(36);

const api = createApiClient({ baseUrl });

/** Returns the data, or stops with the API's error code. */
function unwrap<T>({ data, error }: { data?: T; error?: ErrorResponse }): T {
  if (error) throw new Error(`${error.error.code}: ${error.error.message} (request ${error.error.requestId})`);
  assert.ok(data !== undefined, "The API sent an empty answer");
  return data;
}
const bearer = ({ accessToken }: { accessToken: string }) => ({ headers: { Authorization: `Bearer ${accessToken}` } });
const signUp = async (role: "CUSTOMER" | "PROFESSIONAL", name: string) =>
  bearer(unwrap(await api.POST("/v1/auth/signup", {
    body: { email: `${role.toLowerCase()}-${run}@example.com`, password: PASSWORD, name, role },
  })));

const admin = bearer(unwrap(await api.POST("/v1/auth/login", { body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } })));
const customer = await signUp("CUSTOMER", "Ada Test");
const pro = await signUp("PROFESSIONAL", "Musa Test");
const technicianId = await becomeApproved();
console.log("✔ onboarding: a new professional is verified and appears in search");

async function becomeApproved(): Promise<string> {
  const city = `Lagos ${run}`;
  const search = async () => unwrap(await api.GET("/v1/technicians", { params: { query: { city } } })).items;
  unwrap(await api.PATCH("/v1/technicians/me", {
    ...pro,
    body: { title: "Electrician", bio: "Ten years of wiring", categories: ["Electrical"], city, area: "Yaba" },
  }));

  const document = "%PDF-1.7\nNot a real ID";
  const form = new FormData();
  form.append("file", new Blob([document]), "id.pdf");
  const uploaded = await fetch(`${baseUrl}/v1/technicians/me/id-document`, { method: "POST", ...pro, body: form });
  assert.equal(uploaded.status, 200, await uploaded.text());

  const profile = unwrap(await api.POST("/v1/technicians/me/submit", pro));
  assert.equal(profile.status, "PENDING");
  assert.equal((await search()).length, 0, "not public before approval");

  const path = { id: profile.id };
  const link = unwrap(await api.GET("/v1/admin/technicians/{id}/id-document", { ...admin, params: { path } }));
  assert.equal(await (await fetch(link.url)).text(), document);
  unwrap(await api.POST("/v1/admin/technicians/{id}/approve", { ...admin, params: { path } }));
  assert.deepEqual((await search()).map(({ id }) => id), [profile.id]);
  return profile.id;
}

/** Checks where a booking and its money are. */
function expect(booking: BookingResponse, status: BookingResponse["status"], escrow: BookingResponse["escrowStatus"]): void {
  assert.deepEqual([booking.status, booking.escrowStatus], [status, escrow]);
}

async function accepted(): Promise<{ params: { path: { id: string } } }> {
  const booking = unwrap(await api.POST("/v1/bookings", {
    ...customer,
    body: { technicianId, description: "The kitchen socket sparks", address: "1 Example Street, Lagos" },
  }));
  expect(booking, "PENDING", "NONE");
  const params = { path: { id: booking.id } };
  const scheduledFor = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const body = { priceQuoted: PRICE, scheduledFor };
  expect(unwrap(await api.POST("/v1/bookings/{id}/accept", { ...pro, params, body })), "ACCEPTED", "NONE");
  return { params };
}
const pay = async (booking: Awaited<ReturnType<typeof accepted>>, method: "ESCROW" | "CASH") =>
  unwrap(await api.POST("/v1/bookings/{id}/pay", { ...customer, ...booking, body: { method } }));

async function escrow(): Promise<void> {
  const booking = await accepted();
  expect(await pay(booking, "ESCROW"), "PAID", "HELD");
  const done = unwrap(await api.POST("/v1/bookings/{id}/work-done", { ...pro, ...booking }));
  assert.ok(done.escrowDeadline, "the release countdown has started");
  const released = unwrap(await api.POST("/v1/bookings/{id}/release", { ...customer, ...booking }));
  expect(released, "COMPLETED", "RELEASED");
  assert.deepEqual(released.allowedActions, ["review"]);
  const body = { rating: 5, comment: "Tidy work" };
  const reviewed = unwrap(await api.POST("/v1/bookings/{id}/review", { ...customer, ...booking, body }));
  assert.equal(reviewed.review?.rating, 5);
  const profile = unwrap(await api.GET("/v1/technicians/{id}", { params: { path: { id: technicianId } } }));
  assert.deepEqual([profile.averageRating, profile.reviewCount], [5, 1]);
}

async function cash(): Promise<void> {
  const booking = await accepted();
  expect(await pay(booking, "CASH"), "CASH_PENDING", "NONE");
  expect(unwrap(await api.POST("/v1/bookings/{id}/confirm-cash", { ...pro, ...booking })), "CASH_PENDING", "NONE");
  expect(unwrap(await api.POST("/v1/bookings/{id}/confirm-cash", { ...customer, ...booking })), "COMPLETED", "NONE");
}

async function dispute(resolution: "RELEASE" | "REFUND"): Promise<void> {
  const booking = await accepted();
  await pay(booking, "ESCROW");
  const reason = { reason: "The socket still sparks" };
  const disputed = unwrap(await api.POST("/v1/bookings/{id}/dispute", { ...customer, ...booking, body: reason }));
  expect(disputed, "DISPUTED", "DISPUTED");
  const blocked = await api.POST("/v1/bookings/{id}/release", { ...customer, ...booking });
  assert.equal(blocked.error?.error.code, "INVALID_TRANSITION", "the money is frozen");

  const query = { status: "DISPUTED" };
  const queue = unwrap(await api.GET("/v1/admin/bookings", { ...admin, params: { query } })).items;
  assert.ok(queue.some(({ id }) => id === booking.params.path.id));
  const body = { resolution, note: "Decided from the photos" };
  const resolved = unwrap(await api.POST("/v1/admin/bookings/{id}/resolve", { ...admin, ...booking, body }));
  if (resolution === "REFUND") expect(resolved, "CANCELLED", "REFUNDED");
  else expect(resolved, "COMPLETED", "RELEASED");
}

await escrow();
console.log("✔ escrow: paid, done, released and reviewed");
await cash();
console.log("✔ cash: confirmed by both sides");
await dispute("REFUND");
await dispute("RELEASE");
console.log("✔ dispute: resolved by a refund, and by a release");

const stats = unwrap(await api.GET("/v1/technicians/me/stats", pro));
assert.deepEqual([stats.completedJobs, stats.totalEarnings], [3, 3 * PRICE]);
console.log("✔ the professional's earnings match");
