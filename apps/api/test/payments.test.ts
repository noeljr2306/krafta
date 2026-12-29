import assert from "node:assert/strict";
import { after, afterEach, before, describe, it, mock } from "node:test";

import { type Booking, type Prisma, PrismaClient } from "@prisma/client";
import request, { type Response } from "supertest";

import type { BookingResponse } from "../src/bookings/bookings.dto.js";
import { Env } from "../src/config/env.js";
import { type Message, Notifier } from "../src/notifications/notifier.js";
import { PaymentProvider } from "../src/payments/payment-provider.js";
import { SimulatedPaymentProvider } from "../src/payments/simulated-provider.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { type SignedIn, signUp } from "./support/accounts.js";
import { race } from "./support/race.js";
import { createTestApp, type TestApp } from "./support/test-app.js";
import { createTestDatabase } from "./support/test-database.js";

const HOUR = 60 * 60 * 1000;
const PRICE = 15_000;

describe("payments", () => {
  let databaseUrl: string;
  let test: TestApp;
  let prisma: PrismaService;
  let provider: PaymentProvider;
  let customer: SignedIn;
  let pro: SignedIn;
  let technicianId: string;

  before(async () => {
    databaseUrl = await createTestDatabase("payments");
    test = await createTestApp(databaseUrl);
    prisma = test.app.get(PrismaService);
    provider = test.app.get(PaymentProvider);
    customer = await signUp(test, "customer@private.example");
    pro = await signUp(test, "pro@private.example", "PROFESSIONAL");
    technicianId = (await prisma.technician.findUniqueOrThrow({ where: { userId: pro.userId } })).id;
  });
  after(() => test.app.close());
  afterEach(() => mock.restoreAll());

  const post = async (caller: SignedIn, id: string, action: string, body?: object): Promise<Response> =>
    request(test.app.getHttpServer())
      .post(`/v1/bookings/${id}/${action}`)
      .auth(caller.accessToken, { type: "bearer" })
      .send(body);
  const payEscrow = (id: string) => post(customer, id, "pay", { method: "ESCROW" });
  const release = (id: string) => post(customer, id, "release");

  const add = (data: Partial<Prisma.BookingUncheckedCreateInput>) =>
    prisma.booking.create({
      data: {
        ...{ customerId: customer.userId, technicianId, description: "Leak", address: "1 Test Street" },
        ...{ priceQuoted: PRICE, status: "ACCEPTED" },
        ...data,
      },
    });
  const addPaid = async (): Promise<Booking> => {
    const { id } = await add({});
    assert.equal((await payEscrow(id)).status, 200);
    return find(id);
  };
  const find = (id: string) => prisma.booking.findUniqueOrThrow({ where: { id } });
  const ledger = async (bookingId: string) =>
    (await prisma.ledgerEntry.findMany({ where: { bookingId }, orderBy: { createdAt: "asc" } })).map(
      ({ type, amount, provider: name, reference }) => ({ type, amount, provider: name, reference }),
    );

  function assertError(res: Response | undefined, status: number, code: string): void {
    assert.equal(res?.status, status, res?.text);
    assert.equal(res.body.error.code, code);
  }

  it("holds the price, then releases the amount held", async () => {
    const { id } = await add({});
    const entry = { amount: PRICE, provider: "simulated", reference: `sim_hold:${id}` };

    const paid = (await payEscrow(id)).body as BookingResponse;
    assert.deepEqual([paid.status, paid.paymentMethod, paid.escrowStatus], ["PAID", "ESCROW", "HELD"]);
    assert.equal(paid.escrowDeadline, null, "paying must not start the countdown");
    assert.deepEqual(paid.allowedActions, ["release", "dispute"]);
    assert.deepEqual(await ledger(id), [{ type: "HOLD", ...entry }]);

    await prisma.booking.update({ where: { id }, data: { priceQuoted: PRICE * 2 } });
    const calls = mock.method(provider, "release").mock;
    const done = (await release(id)).body as BookingResponse;
    assert.deepEqual([done.status, done.escrowStatus], ["COMPLETED", "RELEASED"]);
    assert.ok(done.completedAt);
    assert.deepEqual(await ledger(id), [{ type: "HOLD", ...entry }, { type: "RELEASE", ...entry }]);
    assert.deepEqual(calls.calls[0]?.arguments, [
      { idempotencyKey: `release:${id}`, reference: entry.reference, amount: PRICE },
    ]);
  });

  it("refuses an unknown method, and a booking without a price", async () => {
    const { id } = await add({});
    for (const body of [undefined, { method: "CARD" }, { method: "ESCROW", amount: 1 }]) {
      assertError(await post(customer, id, "pay", body), 400, "VALIDATION_FAILED");
    }
    for (const priceQuoted of [null, 0]) {
      const unpriced = await add({ priceQuoted });
      for (const method of ["ESCROW", "CASH"]) {
        assertError(await post(customer, unpriced.id, "pay", { method }), 409, "INVALID_TRANSITION");
      }
      const res = await request(test.app.getHttpServer())
        .get(`/v1/bookings/${unpriced.id}`)
        .auth(customer.accessToken, { type: "bearer" });
      assert.deepEqual((res.body as BookingResponse).allowedActions, ["cancel"]);
      assert.deepEqual(await find(unpriced.id), unpriced);
    }
  });

  describe("when the provider fails", () => {
    it("leaves the booking and the ledger unchanged, and can be tried again", async () => {
      const fail = () => Promise.reject(new Error("secret provider detail"));
      const accepted = await add({});
      const hold = mock.method(provider, "hold", fail);
      const res = await payEscrow(accepted.id);
      assertError(res, 502, "PAYMENT_PROVIDER_ERROR");
      assert.ok(!res.text.includes("secret"));
      assert.deepEqual(await find(accepted.id), accepted);
      assert.deepEqual(await ledger(accepted.id), []);
      hold.mock.restore();
      assert.equal((await payEscrow(accepted.id)).status, 200);

      const paid = await find(accepted.id);
      const pay = mock.method(provider, "release", fail);
      assertError(await release(paid.id), 502, "PAYMENT_PROVIDER_ERROR");
      assert.deepEqual(await find(paid.id), paid);
      assert.equal((await ledger(paid.id)).length, 1);
      pay.mock.restore();
      assert.equal((await release(paid.id)).status, 200);
    });

    it("gives up when the provider does not answer, and changes nothing", async () => {
      const accepted = await add({});
      const paid = await addPaid();
      const never = () => new Promise<never>(() => {});
      mock.method(provider, "hold", never);
      mock.method(provider, "release", never);
      // Shortens the real limit of 10 seconds, and nothing else.
      const original = globalThis.setTimeout;
      const limits: number[] = [];
      mock.method(globalThis, "setTimeout", ((run: () => void, ms?: number) => {
        if (ms !== 10_000) return original(run, ms);
        limits.push(ms);
        return original(run, 50);
      }) as typeof setTimeout);

      assertError(await payEscrow(accepted.id), 502, "PAYMENT_PROVIDER_ERROR");
      assertError(await release(paid.id), 502, "PAYMENT_PROVIDER_ERROR");
      assert.equal(limits.length, 2);
      assert.deepEqual([await find(accepted.id), await find(paid.id)], [accepted, paid]);
      assert.deepEqual([(await ledger(accepted.id)).length, (await ledger(paid.id)).length], [0, 1]);

      mock.restoreAll();
      assert.equal((await payEscrow(accepted.id)).status, 200);
      assert.equal((await release(paid.id)).status, 200);
    });

    it("refuses to release money that another provider holds", async () => {
      const calls = mock.method(provider, "release").mock;
      for (const hold of [{ provider: "other", reference: "x" }, { provider: "simulated", reference: null }]) {
        const { id } = await add({ status: "PAID", escrowStatus: "HELD", paymentMethod: "ESCROW" });
        await prisma.ledgerEntry.create({ data: { bookingId: id, type: "HOLD", amount: PRICE, ...hold } });
        const before = await find(id);
        assertError(await release(id), 502, "PAYMENT_PROVIDER_ERROR");
        assert.deepEqual(await find(id), before);
        assert.equal((await ledger(id)).length, 1);
      }
      assert.equal(calls.callCount(), 0);
    });

    it("can be simulated for each operation", async () => {
      const env = Object.assign(new Env(), { SIMULATED_PAYMENT_FAILURES: ["hold", "refund"] });
      const simulated = new SimulatedPaymentProvider(env);
      await assert.rejects(simulated.hold({ idempotencyKey: "a", bookingId: "b", amount: 1 }), /Simulated hold/);
      await assert.rejects(simulated.refund(), /Simulated refund/);
      await simulated.release();
    });
  });

  describe("when our database fails after the provider succeeded", () => {
    /** Runs the real operation, then cuts the connection that is waiting to commit. */
    function cutConnectionAfter(operation: "hold" | "release") {
      const original = provider[operation].bind(provider) as (input: unknown) => Promise<unknown>;
      return mock.method(provider, operation, async (input: unknown) => {
        const result = await original(input);
        const other = new PrismaClient({ datasourceUrl: databaseUrl });
        const cut = await other.$executeRaw`
          SELECT pg_terminate_backend(pid) FROM pg_stat_activity
          WHERE datname = current_database() AND state = 'idle in transaction'`;
        await other.$disconnect();
        assert.equal(cut, 1);
        return result;
      });
    }

    for (const operation of ["hold", "release"] as const) {
      it(`undoes the booking change, logs it, and repeats the ${operation} with the same key`, async () => {
        const booking = operation === "hold" ? await add({}) : await addPaid();
        const entries = await ledger(booking.id);
        const send = () => (operation === "hold" ? payEscrow(booking.id) : release(booking.id));

        const broken = cutConnectionAfter(operation);
        assertError(await send(), 500, "INTERNAL_ERROR");
        const [first] = broken.mock.calls.map((call) => call.arguments[0]);
        assert.deepEqual(await find(booking.id), booking);
        assert.deepEqual(await ledger(booking.id), entries);
        const log = test.logs.find((line) => line.bookingId === booking.id && "moved" in line);
        assert.deepEqual(log?.moved, [{ operation, reference: `sim_hold:${booking.id}` }]);
        broken.mock.restore();

        const working = mock.method(provider, operation);
        assert.equal((await send()).status, 200);
        assert.deepEqual(working.mock.calls[0]?.arguments[0], first);
        assert.equal((await ledger(booking.id)).length, entries.length + 1);
      });
    }
  });

  describe("at the same time", () => {
    it("releases once", async () => {
      const { id } = await addPaid();
      const calls = mock.method(provider, "release").mock;
      const responses = await race(databaseUrl, id, () => release(id), () => release(id));
      assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
      assert.equal(calls.callCount(), 1);
      assert.deepEqual((await ledger(id)).map(({ type }) => type), ["HOLD", "RELEASE"]);
      assertError(await release(id), 409, "INVALID_TRANSITION");
    });

    it("holds nothing when a cancellation wins, and pays once", async () => {
      const calls = mock.method(provider, "hold").mock;
      const { id } = await add({});
      const responses = await race(databaseUrl, id, () => payEscrow(id), () => post(customer, id, "cancel"));
      assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
      const paid = (await find(id)).status === "PAID";
      assert.equal(calls.callCount(), paid ? 1 : 0);
      assert.equal((await ledger(id)).length, paid ? 1 : 0);

      const twice = await add({});
      const both = await race(databaseUrl, twice.id, () => payEscrow(twice.id), () => payEscrow(twice.id));
      assert.deepEqual(both.map(({ status }) => status).sort(), [200, 409]);
      assert.equal((await ledger(twice.id)).length, 1);
    });

    it("completes when both sides confirm cash", async () => {
      const { id } = await add({ status: "CASH_PENDING", paymentMethod: "CASH" });
      const confirm = (caller: SignedIn) => () => post(caller, id, "confirm-cash");
      const responses = await race(databaseUrl, id, confirm(customer), confirm(pro));
      assert.deepEqual(responses.map(({ status }) => status), [200, 200]);
      const booking = await find(id);
      assert.equal(booking.status, "COMPLETED");
      assert.ok(booking.completedAt && booking.cashConfirmedByPro && booking.cashConfirmedByCustomer);
    });
  });

  it("stops a second payout in the ledger, before calling the provider", async () => {
    const { id } = await addPaid();
    await prisma.ledgerEntry.create({ data: { bookingId: id, type: "REFUND", amount: PRICE, provider: "simulated" } });
    const calls = mock.method(provider, "release").mock;
    assertError(await release(id), 500, "INTERNAL_ERROR");
    assert.equal(calls.callCount(), 0);
    assert.equal((await find(id)).status, "PAID");
  });

  it("completes a cash booking after both confirmations, without a ledger entry", async () => {
    const { id } = await add({});
    const chosen = (await post(customer, id, "pay", { method: "CASH" })).body as BookingResponse;
    assert.deepEqual([chosen.status, chosen.paymentMethod, chosen.escrowStatus], ["CASH_PENDING", "CASH", "NONE"]);
    assert.deepEqual(chosen.allowedActions, ["confirm-cash", "cancel"]);

    const first = (await post(pro, id, "confirm-cash")).body as BookingResponse;
    assert.deepEqual([first.status, first.cashConfirmedByPro, first.cashConfirmedByCustomer], ["CASH_PENDING", true, false]);
    assert.equal(first.completedAt, null);
    assert.deepEqual(first.allowedActions, []);
    assertError(await post(pro, id, "confirm-cash"), 409, "INVALID_TRANSITION");

    const second = (await post(customer, id, "confirm-cash")).body as BookingResponse;
    assert.equal(second.status, "COMPLETED");
    assert.ok(second.completedAt);
    assert.deepEqual(await ledger(id), []);
  });

  it("starts the 48-hour countdown at work done, once", async () => {
    // The old app set the deadline when the booking was paid.
    const { id } = await add({ status: "PAID", escrowStatus: "HELD", escrowDeadline: new Date(Date.now() - HOUR) });
    const res = await post(pro, id, "work-done");
    assert.equal(res.body.status, "PAID");
    const { workDoneAt, escrowDeadline } = await find(id);
    assert.ok(workDoneAt && escrowDeadline && Math.abs(Date.now() - workDoneAt.getTime()) < 60_000);
    assert.equal(escrowDeadline.getTime() - workDoneAt.getTime(), 48 * HOUR);

    assertError(await post(pro, id, "work-done"), 409, "INVALID_TRANSITION");
    assert.deepEqual((await find(id)).escrowDeadline, escrowDeadline);
  });

  it("counts the 48 hours from the scheduled time when the work is marked done before it", async () => {
    const paid = { status: "PAID", escrowStatus: "HELD" } as const;
    const scheduledFor = new Date(Date.now() + 14 * 24 * HOUR);
    const early = await add({ ...paid, scheduledFor });
    assert.equal((await post(pro, early.id, "work-done")).status, 200);
    assert.equal((await find(early.id)).escrowDeadline?.getTime(), scheduledFor.getTime() + 48 * HOUR);

    const late = await add({ ...paid, scheduledFor: new Date(Date.now() - HOUR) });
    assert.equal((await post(pro, late.id, "work-done")).status, 200);
    const { workDoneAt, escrowDeadline } = await find(late.id);
    assert.equal(escrowDeadline?.getTime(), (workDoneAt?.getTime() ?? 0) + 48 * HOUR);
  });

  it("finishes a payment, and its email, that is running when the server stops", async () => {
    const stopping = await createTestApp(databaseUrl);
    await stopping.app.listen(0);
    const sent: string[] = [];
    mock.method(stopping.app.get(Notifier, { strict: false }), "send", ({ subject }: Message) => {
      sent.push(subject);
      return Promise.resolve();
    });
    const { id } = await add({});
    let finish = (): void => undefined;
    const started = new Promise<void>((start) => {
      mock.method(stopping.app.get(PaymentProvider), "hold", async () => {
        start();
        await new Promise<void>((done) => (finish = done));
        return { reference: "slow" };
      });
    });
    const paying = fetch(`${await stopping.app.getUrl()}/v1/bookings/${id}/pay`, {
      method: "POST",
      headers: { authorization: `Bearer ${customer.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ method: "ESCROW" }),
    });
    await started;
    const closing = stopping.app.close();
    // Long enough for the hooks that run before the server has finished its requests.
    await new Promise((resolve) => setTimeout(resolve, 300));
    finish();
    const res = await paying;
    assert.equal(res.status, 200, await res.text());
    await closing;
    assert.equal((await find(id)).status, "PAID");
    assert.equal((await ledger(id)).length, 1);
    // Preparing the email reads the database, so it must still be connected.
    assert.deepEqual(sent, ["Your customer has paid"]);
  });

  it("releases converted holds without the provider, and refuses when nothing was held", async () => {
    const calls = mock.method(provider, "release").mock;
    const paid = { status: "PAID", escrowStatus: "HELD", paymentMethod: "ESCROW" } as const;
    const legacy = await add(paid);
    const hold = { type: "HOLD", amount: PRICE, provider: "legacy", reference: null } as const;
    await prisma.ledgerEntry.create({ data: { ...hold, bookingId: legacy.id } });
    assert.equal((await release(legacy.id)).status, 200);
    assert.deepEqual(await ledger(legacy.id), [hold, { ...hold, type: "RELEASE" }]);

    const unrecorded = await add(paid);
    assertError(await release(unrecorded.id), 409, "INVALID_TRANSITION");
    assert.deepEqual(await find(unrecorded.id), unrecorded);
    assert.equal(calls.callCount(), 0);
  });
});
