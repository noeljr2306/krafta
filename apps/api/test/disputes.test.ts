import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { after, afterEach, before, describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";

import { SchedulerRegistry } from "@nestjs/schedule";
import type { Booking, Prisma } from "@prisma/client";
import request, { type Response } from "supertest";

import { AutoReleaseJob } from "../src/bookings/auto-release.job.js";
import type { BookingResponse } from "../src/bookings/bookings.dto.js";
import { BookingsService } from "../src/bookings/bookings.service.js";
import { checkLedger } from "../src/database/check-ledger.js";
import { PaymentProvider } from "../src/payments/payment-provider.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { type SignedIn, signUp } from "./support/accounts.js";
import { race } from "./support/race.js";
import { createTestApp, type TestApp } from "./support/test-app.js";
import { createTestDatabase } from "./support/test-database.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const PRICE = 15_000;
const ago = (ms: number) => new Date(Date.now() - ms);

describe("disputes and auto-release", () => {
  let databaseUrl: string;
  /** Two copies of the API on one database. The job is on in the second only. */
  let test: TestApp;
  let second: TestApp;
  let prisma: PrismaService;
  let customer: SignedIn;
  let pro: SignedIn;
  let admin: SignedIn;
  let technicianId: string;

  before(async () => {
    databaseUrl = await createTestDatabase("disputes");
    [test, second] = await Promise.all([
      createTestApp(databaseUrl),
      createTestApp(databaseUrl, [], { AUTO_RELEASE_ENABLED: "true" }),
    ]);
    prisma = test.app.get(PrismaService);
    [customer, pro, admin] = await Promise.all([
      signUp(test, "customer@private.example"),
      signUp(test, "pro@private.example", "PROFESSIONAL"),
      signUp(test, "admin@private.example", "ADMIN"),
    ]);
    technicianId = (await prisma.technician.findUniqueOrThrow({ where: { userId: pro.userId } })).id;
  });
  after(() => Promise.all([test.app.close(), second.app.close()]));
  afterEach(async () => {
    mock.restoreAll();
    // Whatever a test did, the money must still add up.
    assert.deepEqual((await checkLedger(prisma)).problems, []);
    await prisma.ledgerEntry.deleteMany();
    await prisma.booking.deleteMany();
  });

  const send = async (caller: SignedIn, method: "get" | "post", path: string, body?: object): Promise<Response> =>
    request(test.app.getHttpServer())[method](`/v1/${path}`).auth(caller.accessToken, { type: "bearer" }).send(body);
  const dispute = (id: string) => send(customer, "post", `bookings/${id}/dispute`, { reason: "Not finished" });
  const release = (id: string) => send(customer, "post", `bookings/${id}/release`);
  const resolve = (id: string, resolution: string) =>
    send(admin, "post", `admin/bookings/${id}/resolve`, { resolution, note: "Photos checked" });

  const find = (id: string) => prisma.booking.findUniqueOrThrow({ where: { id } });
  const typesOf = async (bookingId: string) =>
    (await prisma.ledgerEntry.findMany({ where: { bookingId }, orderBy: { createdAt: "asc" } })).map(({ type }) => type);
  const auditOf = (targetId: string) => prisma.auditLog.findMany({ where: { targetId } });
  const addPaid = (data: Partial<Prisma.BookingUncheckedCreateInput> = {}): Promise<Booking> =>
    prisma.booking.create({
      data: {
        ...{ customerId: customer.userId, technicianId, description: "Leak", address: "1 Test Street" },
        ...{ priceQuoted: PRICE, status: "PAID", paymentMethod: "ESCROW", escrowStatus: "HELD" },
        ledgerEntries: { create: { type: "HOLD", amount: PRICE, provider: "simulated", reference: "ref" } },
        ...data,
      },
    });
  const addDisputed = () => addPaid({ status: "DISPUTED", escrowStatus: "DISPUTED" });
  const addDue = () => addPaid({ workDoneAt: ago(49 * HOUR), escrowDeadline: ago(HOUR) });
  /** Counts calls in both copies. */
  const spy = (operation: "release" | "refund") => {
    const mocks = [test, second].map(({ app }) => mock.method(app.get(PaymentProvider), operation).mock);
    return () => mocks.reduce((sum, { calls }) => sum + calls.length, 0);
  };

  function assertError(res: Response, status: number, code: string): void {
    assert.equal(res.status, status, res.text);
    assert.equal(res.body.error.code, code);
  }

  it("holds the money when disputed, and tells both sides why", async () => {
    const { id } = await addDue();
    for (const body of [undefined, { reason: " " }, { reason: "x".repeat(1001) }, { reason: "x", status: "PAID" }]) {
      assertError(await send(customer, "post", `bookings/${id}/dispute`, body), 400, "VALIDATION_FAILED");
    }
    const res = await dispute(id);
    assert.equal(res.status, 200, res.text);
    assert.deepEqual([res.body.status, res.body.escrowStatus, res.body.allowedActions], ["DISPUTED", "DISPUTED", []]);
    assert.equal((await send(pro, "get", `bookings/${id}`)).body.disputeReason, "Not finished");

    assertError(await release(id), 409, "INVALID_TRANSITION");
    assert.deepEqual(await second.app.get(BookingsService).releaseDue(), { released: 0, failed: 0 });
    assert.deepEqual(await typesOf(id), ["HOLD"]);
  });

  it("resolves a dispute by paying the professional or refunding the customer", async () => {
    const refunds = mock.method(test.app.get(PaymentProvider), "refund").mock;
    const releases = mock.method(test.app.get(PaymentProvider), "release").mock;

    const paid = await addDisputed();
    const released = await resolve(paid.id, "RELEASE");
    assert.equal(released.status, 200, released.text);
    assert.deepEqual([released.body.status, released.body.escrowStatus], ["COMPLETED", "RELEASED"]);
    assert.ok(released.body.completedAt);
    assert.deepEqual(await typesOf(paid.id), ["HOLD", "RELEASE"]);
    assert.deepEqual([releases.callCount(), refunds.callCount()], [1, 0]);

    // The price is not used: the amount held is what goes back.
    const back = await addDisputed();
    await prisma.booking.update({ where: { id: back.id }, data: { priceQuoted: PRICE * 2 } });
    const refunded = await resolve(back.id, "REFUND");
    assert.deepEqual([refunded.body.status, refunded.body.escrowStatus], ["CANCELLED", "REFUNDED"]);
    const { cancelledAt, cancelledById, completedAt } = await find(back.id);
    assert.ok(cancelledAt);
    assert.deepEqual([cancelledById, completedAt], [admin.userId, null]);
    assert.deepEqual(await typesOf(back.id), ["HOLD", "REFUND"]);
    assert.deepEqual(refunds.calls[0]?.arguments, [
      { idempotencyKey: `refund:${back.id}`, reference: "ref", amount: PRICE },
    ]);

    const [entry, ...others] = await auditOf(back.id);
    assert.equal(others.length, 0);
    assert.deepEqual([entry?.actorId, entry?.action], [admin.userId, "booking.dispute_resolved"]);
    assert.deepEqual(entry?.details, { resolution: "REFUND", note: "Photos checked" });
    for (const caller of [customer, pro]) {
      assert.doesNotMatch((await send(caller, "get", `bookings/${back.id}`)).text, /Photos checked/);
    }
  });

  it("refuses to resolve a booking that is not disputed, invalid input and other users", async () => {
    const paid = await addPaid();
    for (const resolution of ["RELEASE", "REFUND"]) assertError(await resolve(paid.id, resolution), 409, "INVALID_TRANSITION");
    assert.deepEqual(await find(paid.id), paid);

    const { id } = await addDisputed();
    const path = `admin/bookings/${id}/resolve`;
    for (const body of [{ resolution: "SPLIT", note: "x" }, { resolution: "REFUND" }, { resolution: "REFUND", note: " " }]) {
      assertError(await send(admin, "post", path, body), 400, "VALIDATION_FAILED");
    }
    for (const caller of [customer, pro]) {
      assertError(await send(caller, "post", path, { resolution: "REFUND", note: "x" }), 403, "FORBIDDEN");
    }
    assertError(await resolve("unknown", "REFUND"), 404, "NOT_FOUND");
    for (const booking of [paid.id, id]) assert.equal((await auditOf(booking)).length, 0);

    await resolve(id, "REFUND");
    assertError(await resolve(id, "RELEASE"), 409, "INVALID_TRANSITION");
  });

  it("changes nothing when the refund fails, and can then be tried again", async () => {
    const disputed = await addDisputed();
    const refund = mock.method(test.app.get(PaymentProvider), "refund", () => Promise.reject(new Error("down")));
    assertError(await resolve(disputed.id, "REFUND"), 502, "PAYMENT_PROVIDER_ERROR");
    assert.deepEqual(await find(disputed.id), disputed);
    assert.deepEqual(await typesOf(disputed.id), ["HOLD"]);
    assert.equal((await auditOf(disputed.id)).length, 0);
    refund.mock.restore();
    assert.equal((await resolve(disputed.id, "REFUND")).status, 200);
  });

  it("moves no money when the decision cannot be recorded", async () => {
    const { id } = await addDisputed();
    const calls = spy("refund");
    await prisma.$executeRaw`ALTER TABLE "AuditLog" ADD CONSTRAINT refuse_all CHECK (false) NOT VALID`;
    try {
      assertError(await resolve(id, "REFUND"), 500, "INTERNAL_ERROR");
    } finally {
      await prisma.$executeRaw`ALTER TABLE "AuditLog" DROP CONSTRAINT refuse_all`;
    }
    assert.equal(calls(), 0);
    assert.equal((await find(id)).status, "DISPUTED");
  });

  it("settles once when two admins decide differently at the same time", async () => {
    const { id } = await addDisputed();
    const [releases, refunds] = [spy("release"), spy("refund")];
    const responses = await race(databaseUrl, id, () => resolve(id, "RELEASE"), () => resolve(id, "REFUND"));
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409]);
    assert.equal(releases() + refunds(), 1);
    assert.equal((await auditOf(id)).length, 1);
  });

  it("schedules both jobs, without overlapping runs", () => {
    const jobs = test.app.get(SchedulerRegistry).getCronJobs();
    const seconds = (name: string) => {
      const [first, next] = jobs.get(name)?.nextDates(2) ?? [];
      return first && next ? (next.toMillis() - first.toMillis()) / 1000 : undefined;
    };
    assert.deepEqual([seconds("auto-release"), seconds("id-retention")], [5 * 60, 60 * 60]);
    for (const job of jobs.values()) assert.ok(job.isActive && job.waitForCompletion);
  });

  describe("the auto-release job", () => {
    it("releases due bookings only when it is turned on", async () => {
      const { id } = await addDue();
      await test.app.get(AutoReleaseJob).run();
      assert.equal((await find(id)).status, "PAID");
      await second.app.get(AutoReleaseJob).run();
      const { status, escrowStatus, completedAt } = await find(id);
      assert.deepEqual([status, escrowStatus], ["COMPLETED", "RELEASED"]);
      assert.ok(completedAt);
      assert.deepEqual(await typesOf(id), ["HOLD", "RELEASE"]);
    });

    it("releases once when two copies run together", async () => {
      const { id } = await addDue();
      const calls = spy("release");
      const job = ({ app }: TestApp) => () => app.get(BookingsService).releaseDue();
      const results = await race(databaseUrl, id, job(test), job(second));
      assert.deepEqual(results.map(({ released }) => released).sort(), [0, 1]);
      assert.deepEqual(results.map(({ failed }) => failed), [0, 0]);
      assert.equal(calls(), 1);
      assert.deepEqual(await typesOf(id), ["HOLD", "RELEASE"]);
    });

    it("lets one of a release, a dispute and the job win", async () => {
      // The order in which they reach the row decides the winner, so each goes first once.
      for (let first = 0; first < 3; first += 1) {
        const { id } = await addDue();
        const calls = spy("release");
        const contenders = [
          async () => (await release(id)).status === 200,
          async () => (await dispute(id)).status === 200,
          async () => (await second.app.get(BookingsService).releaseDue()).released === 1,
        ];
        const won = await race(databaseUrl, id, ...contenders.slice(first), ...contenders.slice(0, first));
        assert.equal(won.filter(Boolean).length, 1);

        const { status, escrowStatus } = await find(id);
        const disputed = status === "DISPUTED";
        assert.deepEqual([status, escrowStatus], disputed ? ["DISPUTED", "DISPUTED"] : ["COMPLETED", "RELEASED"]);
        assert.equal(calls(), disputed ? 0 : 1);
        assert.deepEqual(await typesOf(id), disputed ? ["HOLD"] : ["HOLD", "RELEASE"]);
        mock.restoreAll();
      }
    });

    it("logs a run that could not start, so that the next one still happens", async () => {
      mock.method(second.app.get(BookingsService), "releaseDue", () => Promise.reject(new Error("no database")));
      await second.app.get(AutoReleaseJob).run();
      assert.ok([...test.logs, ...second.logs].some(({ msg }) => msg === "Auto-release could not run"));
    });

    it("carries on after one booking fails, and tries that one again", async () => {
      const [broken, working] = [await addDue(), await addDue()];
      const provider = second.app.get(PaymentProvider);
      const failing = mock.method(provider, "release", ({ idempotencyKey }: { idempotencyKey: string }) =>
        idempotencyKey.endsWith(broken.id) ? Promise.reject(new Error("down")) : Promise.resolve(),
      );
      const job = second.app.get(BookingsService);
      assert.deepEqual(await job.releaseDue(), { released: 1, failed: 1 });
      assert.deepEqual(await find(broken.id), broken);
      assert.equal((await find(working.id)).status, "COMPLETED");
      // Nest shares one logger per process, so either copy can have the line.
      const logs = [...test.logs, ...second.logs];
      assert.ok(logs.some((line) => line.bookingId === broken.id && String(line.msg).startsWith("Auto-release failed")));
      failing.mock.restore();
      assert.deepEqual(await job.releaseDue(), { released: 1, failed: 0 });
    });
  });

  it("lists money held more than 7 days after the job, for admins only", async () => {
    const late = await addPaid({ scheduledFor: ago(8 * DAY) });
    const undated = await addPaid({ requestedAt: ago(9 * DAY) });
    await addPaid({ scheduledFor: ago(6 * DAY), requestedAt: ago(20 * DAY) });
    await addPaid();
    await addPaid({ scheduledFor: ago(8 * DAY), status: "DISPUTED", escrowStatus: "DISPUTED" });

    const list = async (query: string) => {
      const res = await send(admin, "get", `admin/bookings${query}`);
      assert.equal(res.status, 200, res.text);
      return (res.body.items as BookingResponse[]).map(({ id }) => id);
    };
    assert.deepEqual(await list("?overdue=true"), [late.id, undated.id]);
    for (const query of ["", "?overdue=false", "?overdue="]) assert.equal((await list(query)).length, 5);
    assert.equal((await list("?status=DISPUTED")).length, 1);
    assertError(await send(admin, "get", "admin/bookings?overdue=1"), 400, "VALIDATION_FAILED");
    assertError(await send(customer, "get", "bookings?overdue=true"), 400, "VALIDATION_FAILED");
    for (const caller of [customer, pro]) assertError(await send(caller, "get", "admin/bookings"), 403, "FORBIDDEN");
  });

  describe("the ledger check", () => {
    const entry = { amount: PRICE, provider: "simulated", reference: "ref" };

    it("reports every kind of mismatch", async () => {
      const nothing = { ledgerEntries: undefined };
      const settled = { status: "COMPLETED", escrowStatus: "RELEASED" } as const;
      const cases: [Partial<Prisma.BookingUncheckedCreateInput>, RegExp][] = [
        [nothing, /escrow HELD needs HOLD, but the ledger has nothing/],
        [settled, /RELEASED needs HOLD and RELEASE, but the ledger has HOLD$/],
        [{ status: "ACCEPTED", escrowStatus: "NONE" }, /NONE needs nothing, but the ledger has HOLD/],
        [{ ...nothing, escrowStatus: "NONE" }, /PAID with escrow NONE/],
        [{ status: "CANCELLED" }, /CANCELLED with escrow HELD/],
        [{ paymentMethod: "CASH" }, /cash booking is PAID with escrow HELD/],
        [
          { ...settled, ledgerEntries: { create: [{ type: "HOLD", ...entry }, { type: "RELEASE", ...entry, amount: 1 }] } },
          /RELEASE and HOLD differ in amount/,
        ],
      ];
      for (const [data, expected] of cases) {
        const { id } = await addPaid(data);
        const { checked, problems } = await checkLedger(prisma);
        assert.equal(checked, 1);
        assert.equal(problems.length, 1, problems.join());
        assert.match(problems[0] ?? "", expected);
        assert.ok(problems[0]?.includes(id));
        await prisma.ledgerEntry.deleteMany();
        await prisma.booking.deleteMany();
      }
    });

    it("has a command that fails on a mismatch, and confirms a remote database", async () => {
      const script = fileURLToPath(new URL("../src/check-ledger.js", import.meta.url));
      const run = (url: string): Promise<{ status: number | null; output: string }> =>
        new Promise((done) => {
          const options = { cwd: tmpdir(), env: { PATH: process.env.PATH, DATABASE_URL: url } };
          const child = execFile(process.execPath, [script], options, (_error, stdout, stderr) =>
            done({ status: child.exitCode, output: stdout + stderr }),
          );
        });
      const { id } = await addPaid();
      const good = await run(databaseUrl);
      assert.equal(good.status, 0, good.output);
      await prisma.ledgerEntry.deleteMany();
      const [bad, remote] = await Promise.all([run(databaseUrl), run("postgresql://u:hunter2@db.example.invalid/krafta")]);
      assert.equal(bad.status, 1);
      assert.match(bad.output, new RegExp(`Problems: 1[^]*${id}`));
      assert.equal(remote.status, 1);
      assert.match(remote.output, /db\.example\.invalid.*--confirm-host/);
      assert.doesNotMatch(remote.output, /hunter2/);
      await prisma.booking.deleteMany();
    });
  });
});
