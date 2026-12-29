import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { BookingStatus, type Prisma } from "@prisma/client";
import request, { type Response } from "supertest";

import type { BookingResponse } from "../src/bookings/bookings.dto.js";
import { BookingsService } from "../src/bookings/bookings.service.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { type SignedIn, signUp } from "./support/accounts.js";
import { race } from "./support/race.js";
import { createTestApp, type TestApp } from "./support/test-app.js";
import { createTestDatabase } from "./support/test-database.js";

const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(Date.now() + days * DAY);
const PRICE = 15_000;

type Caller = "customer" | "pro" | "admin" | "otherCustomer" | "otherPro";
const ACTIONS = ["accept", "reject", "pay", "work-done", "release", "confirm-cash", "dispute", "resolve", "cancel", "review"] as const;
type Action = (typeof ACTIONS)[number];

describe("bookings", () => {
  let databaseUrl: string;
  let test: TestApp;
  let prisma: PrismaService;
  let users: Record<Caller, SignedIn>;
  let technicianId: string;
  let otherTechnicianId: string;

  before(async () => {
    databaseUrl = await createTestDatabase("bookings");
    test = await createTestApp(databaseUrl);
    prisma = test.app.get(PrismaService);
    const [customer, pro, admin, otherCustomer, otherPro] = await Promise.all([
      signUp(test, "customer@private.example"),
      signUp(test, "pro@private.example", "PROFESSIONAL"),
      signUp(test, "admin@private.example", "ADMIN"),
      signUp(test, "other-customer@private.example"),
      signUp(test, "other-pro@private.example", "PROFESSIONAL"),
    ]);
    users = { customer, pro, admin, otherCustomer, otherPro };
    await prisma.user.update({ where: { id: customer.userId }, data: { phone: "+2348000000001" } });
    await prisma.user.update({ where: { id: pro.userId }, data: { phone: "+2348000000002" } });
    const approve = async ({ userId }: SignedIn) =>
      (await prisma.technician.update({ where: { userId }, data: { applicationStatus: "APPROVED", title: "Plumber" } })).id;
    technicianId = await approve(pro);
    otherTechnicianId = await approve(otherPro);
  });
  after(() => test.app.close());

  const get = async (caller: Caller, path = ""): Promise<Response> =>
    request(test.app.getHttpServer()).get(`/v1/bookings${path}`).auth(users[caller].accessToken, { type: "bearer" });
  const post = async (caller: Caller, path: string, body?: object): Promise<Response> =>
    request(test.app.getHttpServer())
      .post(`/v1/bookings${path}`)
      .auth(users[caller].accessToken, { type: "bearer" })
      .send(body);
  const bodyFor = (action: Action) => {
    if (action === "accept") return { priceQuoted: PRICE, scheduledFor: inDays(2).toISOString() };
    if (action === "dispute") return { reason: "Not finished" };
    if (action === "resolve") return { resolution: "RELEASE", note: "Photos show the work" };
    if (action === "review") return { rating: 5, comment: "Tidy work" };
    return action === "pay" ? { method: "ESCROW" } : undefined;
  };
  const act = async (caller: Caller, id: string, action: Action): Promise<Response> =>
    request(test.app.getHttpServer())
      .post(`/v1/${action === "resolve" ? "admin/" : ""}bookings/${id}/${action}`)
      .auth(users[caller].accessToken, { type: "bearer" })
      .send(bodyFor(action));

  const add = (data: Partial<Prisma.BookingUncheckedCreateInput> = {}) =>
    prisma.booking.create({
      data: { customerId: users.customer.userId, technicianId, description: "Leak", address: "1 Test Street", ...data },
    });
  const find = (id: string) => prisma.booking.findUniqueOrThrow({ where: { id } });

  function assertError(res: Response, status: number, code: string): void {
    assert.equal(res.status, status, res.text);
    assert.equal(res.body.error.code, code);
  }
  function assertInvalid(res: Response, field: string): void {
    assertError(res, 400, "VALIDATION_FAILED");
    assert.deepEqual(Object.keys(res.body.error.details.fields as object), [field]);
  }

  describe("creating", () => {
    const valid = () => ({ technicianId, description: "Fix the sink", address: "1 Test Street" });

    it("creates a pending booking for the caller", async () => {
      const scheduledFor = inDays(3).toISOString();
      const res = await post("customer", "", { ...valid(), scheduledFor });
      assert.equal(res.status, 201, res.text);
      const booking = res.body as BookingResponse;
      assert.equal(booking.status, "PENDING");
      assert.equal(booking.scheduledFor, scheduledFor);
      assert.equal(booking.customer.id, users.customer.userId);
      assert.equal(booking.technician.id, technicianId);
      assert.equal(booking.priceQuoted, null);
      assert.equal(booking.paymentMethod, null);
      assert.deepEqual(booking.allowedActions, ["cancel"]);
    });

    it("refuses professionals and admins", async () => {
      // `pro` would be booking themselves.
      for (const caller of ["pro", "otherPro", "admin"] as const) {
        assertError(await post(caller, "", valid()), 403, "FORBIDDEN");
      }
    });

    it("refuses a caller without a token, and a deactivated one", async () => {
      assertError(await request(test.app.getHttpServer()).post("/v1/bookings").send(valid()), 401, "UNAUTHENTICATED");
      const { userId: id } = users.otherCustomer;
      await prisma.user.update({ where: { id }, data: { deactivatedAt: new Date() } });
      try {
        assertError(await post("otherCustomer", "", valid()), 403, "ACCOUNT_DEACTIVATED");
      } finally {
        await prisma.user.update({ where: { id }, data: { deactivatedAt: null } });
      }
    });

    it("refuses a professional who is not approved, not active or unknown", async () => {
      const book = () => post("customer", "", { ...valid(), technicianId: otherTechnicianId });
      const technician = { where: { id: otherTechnicianId } };
      for (const applicationStatus of ["DRAFT", "PENDING", "REJECTED"] as const) {
        await prisma.technician.update({ ...technician, data: { applicationStatus, isVerified: true } });
        assertError(await book(), 409, "TECHNICIAN_UNAVAILABLE");
      }
      await prisma.technician.update({
        ...technician,
        data: { applicationStatus: "APPROVED", user: { update: { deactivatedAt: new Date() } } },
      });
      assertError(await book(), 409, "TECHNICIAN_UNAVAILABLE");
      await prisma.technician.update({ ...technician, data: { user: { update: { deactivatedAt: null } } } });
      assert.equal((await book()).status, 201);

      assertError(await post("customer", "", { ...valid(), technicianId: "unknown" }), 409, "TECHNICIAN_UNAVAILABLE");
    });

    it("refuses invalid fields", async () => {
      assertInvalid(await post("customer", "", { ...valid(), description: "  " }), "description");
      assertInvalid(await post("customer", "", { ...valid(), address: undefined }), "address");
      for (const field of ["customerId", "status", "priceQuoted", "escrowStatus"]) {
        assertInvalid(await post("customer", "", { ...valid(), [field]: "x" }), field);
      }
      const year = new Date().getUTCFullYear() + 1;
      for (const scheduledFor of [
        inDays(-1).toISOString(), "tomorrow", null, 4_000_000_000_000, `${year}-02-30T10:00:00Z`, `${year}-03-01T10:00:00`,
      ]) {
        assertInvalid(await post("customer", "", { ...valid(), scheduledFor }), "scheduledFor");
      }
    });
  });

  describe("transitions", () => {
    /** Written out here, so that a mistake in the state machine is caught. */
    const ALLOWED: Record<BookingStatus, Partial<Record<Caller, Partial<Record<Action, BookingStatus>>>>> = {
      PENDING: { customer: { cancel: "CANCELLED" }, pro: { accept: "ACCEPTED", reject: "REJECTED" } },
      ACCEPTED: { customer: { pay: "PAID", cancel: "CANCELLED" } },
      // The first confirmation leaves the status as it is.
      CASH_PENDING: {
        customer: { "confirm-cash": "CASH_PENDING", cancel: "CANCELLED" },
        pro: { "confirm-cash": "CASH_PENDING" },
      },
      PAID: { customer: { release: "COMPLETED", dispute: "DISPUTED" }, pro: { "work-done": "PAID" } },
      DISPUTED: { admin: { resolve: "COMPLETED" } },
      REJECTED: {},
      COMPLETED: { customer: { review: "COMPLETED" } },
      CANCELLED: {},
    };
    const ROLE_FOR: Record<Action, Caller[]> = {
      accept: ["pro", "otherPro"],
      reject: ["pro", "otherPro"],
      cancel: ["customer", "otherCustomer"],
      pay: ["customer", "otherCustomer"],
      release: ["customer", "otherCustomer"],
      dispute: ["customer", "otherCustomer"],
      review: ["customer", "otherCustomer"],
      resolve: ["admin"],
      "work-done": ["pro", "otherPro"],
      "confirm-cash": ["customer", "otherCustomer", "pro", "otherPro"],
    };
    /** A price, and the ledger entry that a paid booking has. */
    const addPriced = async (status: BookingStatus) => {
      const booking = await add({ status, priceQuoted: status === "PENDING" ? null : PRICE });
      if (status === "PAID" || status === "DISPUTED") {
        await prisma.ledgerEntry.create({
          data: { bookingId: booking.id, type: "HOLD", amount: PRICE, provider: "simulated", reference: "test" },
        });
      }
      return booking;
    };
    const CALLERS: Caller[] = ["customer", "pro", "admin", "otherCustomer", "otherPro"];

    for (const status of Object.values(BookingStatus)) {
      it(`allows only the listed actions on ${status}`, async () => {
        for (const caller of CALLERS) {
          const targets = ALLOWED[status][caller] ?? {};
          const seen = await get(caller, `/${(await addPriced(status)).id}`);
          if (caller.startsWith("other")) {
            assertError(seen, 404, "NOT_FOUND");
          } else {
            assert.deepEqual((seen.body as BookingResponse).allowedActions, Object.keys(targets), `${caller} sees`);
          }

          for (const action of ACTIONS) {
            const label = `${caller} ${action}`;
            const booking = await addPriced(status);
            const res = await act(caller, booking.id, action);
            const target = targets[action];
            if (target) {
              assert.equal(res.status, 200, `${label}: ${res.text}`);
              assert.equal((res.body as BookingResponse).status, target, label);
              assert.equal((await find(booking.id)).status, target, label);
              continue;
            }
            if (!ROLE_FOR[action].includes(caller)) assertError(res, 403, "FORBIDDEN");
            else if (caller.startsWith("other")) assertError(res, 404, "NOT_FOUND");
            else assertError(res, 409, "INVALID_TRANSITION");
            assert.deepEqual(await find(booking.id), booking, `${label} changed the booking`);
          }
        }
      });
    }

    it("lets the system release PAID bookings only, and only once they are due", async () => {
      const past = new Date(Date.now() - 1000);
      for (const status of Object.values(BookingStatus)) {
        const { id } = await addPriced(status);
        const booking = await prisma.booking.update({ where: { id }, data: { workDoneAt: past, escrowDeadline: past } });
        await test.app.get(BookingsService).releaseDue();
        if (status === "PAID") assert.equal((await find(id)).status, "COMPLETED");
        else assert.deepEqual(await find(id), booking, `the system changed ${status}`);
      }
      // The old app set a deadline when the customer paid.
      for (const data of [{ escrowDeadline: past }, { workDoneAt: past, escrowDeadline: inDays(1) }, { workDoneAt: past }]) {
        const { id } = await addPriced("PAID");
        const booking = await prisma.booking.update({ where: { id }, data });
        await test.app.get(BookingsService).releaseDue();
        assert.deepEqual(await find(id), booking);
      }
    });

    it("refuses to cancel once either side has confirmed cash", async () => {
      for (const side of [{ cashConfirmedByPro: true }, { cashConfirmedByCustomer: true }]) {
        const { id } = await add({ status: "CASH_PENDING", ...side });
        const { allowedActions } = (await get("customer", `/${id}`)).body as BookingResponse;
        assert.ok(!allowedActions.includes("cancel"));
        assertError(await act("customer", id, "cancel"), 409, "INVALID_TRANSITION");
        assert.equal((await find(id)).status, "CASH_PENDING");
      }
    });

    it("refuses to accept without a valid price", async () => {
      const { id } = await add({ scheduledFor: inDays(1) });
      for (const priceQuoted of [undefined, null, 0, -5, 10.5, "15000", 10_000_001]) {
        assertInvalid(await post("pro", `/${id}/accept`, { priceQuoted }), "priceQuoted");
      }
      assertInvalid(await post("pro", `/${id}/accept`), "priceQuoted");
      assert.equal((await find(id)).status, "PENDING");
    });

    it("needs a future date to accept, from either side", async () => {
      for (const scheduledFor of [undefined, inDays(-1)]) {
        const { id } = await add({ scheduledFor });
        assertInvalid(await post("pro", `/${id}/accept`, { priceQuoted: PRICE }), "scheduledFor");
        const past = { priceQuoted: PRICE, scheduledFor: inDays(-1).toISOString() };
        assertInvalid(await post("pro", `/${id}/accept`, past), "scheduledFor");
        assert.equal((await find(id)).status, "PENDING");
      }

      const theirs = inDays(4);
      const kept = await add({ scheduledFor: theirs });
      const res = await post("pro", `/${kept.id}/accept`, { priceQuoted: PRICE });
      assert.equal(res.body.scheduledFor, theirs.toISOString());
      assert.equal(res.body.priceQuoted, PRICE);

      const changed = await add({ scheduledFor: theirs });
      const mine = inDays(6).toISOString();
      const moved = await post("pro", `/${changed.id}/accept`, { priceQuoted: PRICE, scheduledFor: mine });
      assert.equal(moved.body.scheduledFor, mine);
    });

    it("records who cancelled, when and why", async () => {
      const { id } = await add();
      const res = await post("customer", `/${id}/cancel`, { reason: " Found someone else " });
      assert.equal(res.body.cancelReason, "Found someone else");
      const booking = await find(id);
      assert.equal(booking.cancelledById, users.customer.userId);
      assert.ok(booking.cancelledAt && Date.now() - booking.cancelledAt.getTime() < 60_000);
      assertInvalid(await post("customer", `/${(await add()).id}/cancel`, { reason: "x".repeat(501) }), "reason");
    });

    it("lets one of a simultaneous accept and cancel win", async () => {
      for (const order of [["accept", "cancel"], ["cancel", "accept"]] as const) {
        const { id } = await add();
        const send = (action: Action) => () => act(action === "cancel" ? "customer" : "pro", id, action);
        const responses = await race(databaseUrl, id, send(order[0]), send(order[1]));
        const winner = responses.findIndex(({ status }) => status === 200);
        const loser = responses[1 - winner];
        assert.ok(winner >= 0 && loser);
        assertError(loser, 409, "INVALID_TRANSITION");

        const booking = await find(id);
        const accepted = order[winner] === "accept";
        assert.equal(booking.status, accepted ? "ACCEPTED" : "CANCELLED");
        assert.equal(booking.priceQuoted, accepted ? PRICE : null);
        assert.equal(booking.cancelledAt === null, accepted);
      }
    });

    it("lets one of two simultaneous accepts win", async () => {
      const { id } = await add();
      const accept = () => act("pro", id, "accept");
      const responses = await race(databaseUrl, id, accept, accept);
      assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
    });
  });

  describe("reading", () => {
    it("shows a booking to its participants and admins only", async () => {
      const { id } = await add();
      for (const caller of ["customer", "pro", "admin"] as const) {
        assert.equal((await get(caller, `/${id}`)).body.id, id);
      }
      for (const caller of ["otherCustomer", "otherPro"] as const) {
        assertError(await get(caller, `/${id}`), 404, "NOT_FOUND");
      }
      assertError(await get("admin", "/unknown"), 404, "NOT_FOUND");
      assertError(await get("admin", "/%00"), 404, "NOT_FOUND");
    });

    it("shares phone numbers only while a booking is accepted or later, and never emails", async () => {
      const hidden: BookingStatus[] = ["PENDING", "REJECTED", "CANCELLED"];
      for (const status of Object.values(BookingStatus)) {
        const { id } = await add({ status });
        for (const caller of ["customer", "pro"] as const) {
          const res = await get(caller, `/${id}`);
          const { customer, technician } = res.body as BookingResponse;
          const expected = hidden.includes(status) ? [null, null] : ["+2348000000001", "+2348000000002"];
          assert.deepEqual([customer.phone, technician.phone], expected, status);
          assert.ok(!res.text.includes("private.example"));
        }
      }
    });
  });

  describe("listing", () => {
    let ids: string[];

    before(async () => {
      await prisma.review.deleteMany();
      await prisma.ledgerEntry.deleteMany();
      await prisma.booking.deleteMany();
      const at = (hour: number) => new Date(Date.UTC(2026, 0, 1, hour));
      const rows = [
        await add({ requestedAt: at(1), status: "COMPLETED" }),
        await add({ requestedAt: at(2), status: "ACCEPTED" }),
        await add({ requestedAt: at(3) }),
        // The same time, so only the ID separates them.
        await add({ requestedAt: at(3) }),
      ];
      ids = rows
        .sort((a, b) => b.requestedAt.getTime() - a.requestedAt.getTime() || (a.id < b.id ? 1 : -1))
        .map(({ id }) => id);
      await add({ customerId: users.otherCustomer.userId, technicianId: otherTechnicianId });
    });

    const list = async (caller: Caller, query = "") => {
      const res = await get(caller, query);
      assert.equal(res.status, 200, res.text);
      return (res.body as { items: BookingResponse[] }).items;
    };

    it("lists only the caller's bookings, newest first, with their actions", async () => {
      assert.deepEqual((await list("customer")).map(({ id }) => id), ids);
      const leads = await list("pro");
      assert.deepEqual(leads.map(({ id }) => id), ids);
      assert.deepEqual(leads[0]?.allowedActions, ["accept", "reject"]);
      assert.equal((await list("otherCustomer")).length, 1);
      assert.equal((await list("otherPro")).length, 1);
      assertError(await get("admin"), 403, "FORBIDDEN");
    });

    it("filters by one or more statuses", async () => {
      assert.equal((await list("customer", "?status=PENDING")).length, 2);
      assert.equal((await list("pro", "?status=PENDING,ACCEPTED")).length, 3);
      assert.equal((await list("pro", "?status=PAID")).length, 0);
      assert.equal((await list("pro", "?status=")).length, 4);
      assertInvalid(await get("customer", "?status=PENDING,NOPE"), "status");
    });

    // Cash and disputed bookings were missing from both dashboards in the old app.
    it("shows both sides a booking in every status", async () => {
      const added = await Promise.all(Object.values(BookingStatus).map((status) => add({ status })));
      try {
        for (const caller of ["customer", "pro"] as const) {
          const listed = new Map((await list(caller)).map(({ id, status }) => [id, status]));
          for (const { id, status } of added) {
            assert.equal(listed.get(id), status, `${caller}: ${status}`);
            assert.ok((await list(caller, `?status=${status}`)).some((booking) => booking.id === id), `${caller}: ${status}`);
          }
        }
      } finally {
        await prisma.booking.deleteMany({ where: { id: { in: added.map(({ id }) => id) } } });
      }
    });

    it("pages through every booking once", async () => {
      const seen: string[] = [];
      let cursor: string | null = "";
      while (cursor !== null) {
        const res: Response = await get("customer", `?limit=1&cursor=${cursor}`);
        seen.push(...(res.body.items as BookingResponse[]).map(({ id }) => id));
        cursor = res.body.nextCursor as string | null;
      }
      assert.deepEqual(seen, ids);
      assertInvalid(await get("customer", "?cursor=nonsense"), "cursor");
    });
  });
});
