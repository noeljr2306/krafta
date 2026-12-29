import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";

import type { Prisma } from "@prisma/client";
import request, { type Response } from "supertest";

import type { AdminTechnician, AdminUser } from "../src/admin/admin.dto.js";
import type { BookingResponse } from "../src/bookings/bookings.dto.js";
import { checkLedger } from "../src/database/check-ledger.js";
import { createOpenApiDocument } from "../src/openapi.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { PASSWORD, postAuth, type SignedIn, signUp } from "./support/accounts.js";
import { raceFor } from "./support/race.js";
import { createTestApp, type TestApp } from "./support/test-app.js";
import { createTestDatabase } from "./support/test-database.js";

const PRICE = 15_000;

describe("admin", () => {
  let databaseUrl: string;
  let test: TestApp;
  let prisma: PrismaService;
  let admin: SignedIn;
  let count = 0;

  before(async () => {
    databaseUrl = await createTestDatabase("admin");
    test = await createTestApp(databaseUrl);
    prisma = test.app.get(PrismaService);
  });
  after(() => test.app.close());

  const newUser = (role: "CUSTOMER" | "PROFESSIONAL" | "ADMIN" = "CUSTOMER") =>
    signUp(test, `user${++count}@private.example`, role);
  /** An approved professional, with a complete profile. */
  const newPro = async (data: Prisma.TechnicianUpdateInput = {}) => {
    const user = await newUser("PROFESSIONAL");
    const technician = await prisma.technician.update({
      where: { userId: user.userId },
      data: {
        ...{ title: "Plumber", bio: "Leaks", categoryList: ["Plumbing"], city: "Lagos", area: "Yaba" },
        ...{ applicationStatus: "APPROVED", idDocumentKey: "id-documents/SECRETKEY.jpg", idDocument: "SECRETBASE64" },
        ...data,
      },
    });
    return { ...user, technicianId: technician.id };
  };
  const send = async (caller: SignedIn, method: "get" | "post", path: string, body?: object): Promise<Response> =>
    request(test.app.getHttpServer())[method](`/v1/${path}`).auth(caller.accessToken, { type: "bearer" }).send(body);
  const deactivate = (id: string, by = admin) => send(by, "post", `admin/users/${id}/deactivate`);
  const reactivate = (id: string) => send(admin, "post", `admin/users/${id}/reactivate`);
  const auditOf = (targetId: string) =>
    prisma.auditLog.findMany({ where: { targetId }, orderBy: { createdAt: "asc" } });
  const deactivatedAt = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).deactivatedAt;
  const addBooking = (
    customer: SignedIn,
    { technicianId }: { technicianId: string },
    data: Partial<Prisma.BookingUncheckedCreateInput> = {},
  ) =>
    prisma.booking.create({
      data: { customerId: customer.userId, technicianId, description: "Leak", address: "1 Test Street", ...data },
    });
  const HELD = {
    ...{ status: "PAID", priceQuoted: PRICE, paymentMethod: "ESCROW", escrowStatus: "HELD" },
    ledgerEntries: { create: { type: "HOLD", amount: PRICE, provider: "simulated", reference: "ref" } },
  } satisfies Partial<Prisma.BookingUncheckedCreateInput>;
  const DISPUTED = { ...HELD, status: "DISPUTED", escrowStatus: "DISPUTED" } as const;

  function assertError(res: Response | undefined, status: number, code: string): void {
    assert.equal(res?.status, status, res?.text);
    assert.equal(res.body.error.code, code);
  }

  /** Starts each group with one admin and nothing else. */
  const reset = async () => {
    await prisma.review.deleteMany();
    await prisma.ledgerEntry.deleteMany();
    await prisma.booking.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.technician.deleteMany();
    await prisma.user.deleteMany();
    admin = await newUser("ADMIN");
  };

  describe("deactivating", () => {
    before(reset);
    // Whatever a test did, the money must still add up.
    afterEach(async () => assert.deepEqual((await checkLedger(prisma)).problems, []));

    it("signs out a professional with past bookings, hides them, and keeps their history", async () => {
      const [customer, pro] = await Promise.all([newUser(), newPro()]);
      const done = await addBooking(customer, pro, { status: "COMPLETED", priceQuoted: PRICE, paymentMethod: "CASH" });
      assert.equal((await send(customer, "post", `bookings/${done.id}/review`, { rating: 5, comment: "Good" })).status, 200);
      const { email } = await prisma.user.findUniqueOrThrow({ where: { id: pro.userId } });
      assert.equal((await postAuth(test, "login", { email, password: PASSWORD })).status, 200);
      assert.equal(await prisma.refreshSession.count({ where: { userId: pro.userId, revokedAt: null } }), 2);
      assert.equal((await send(customer, "get", `technicians/${pro.technicianId}`)).status, 200);

      const res = await deactivate(pro.userId);
      assert.equal(res.status, 200, res.text);
      assert.ok((res.body as AdminUser).deactivatedAt);
      assert.doesNotMatch(res.text, /hashedPassword|\$2/);

      // Loses access: at once where it matters, and no way to get a new token.
      assertError(await send(pro, "get", "bookings"), 403, "ACCOUNT_DEACTIVATED");
      assertError(await send(pro, "get", "technicians/me"), 403, "ACCOUNT_DEACTIVATED");
      assertError(await postAuth(test, "login", { email, password: PASSWORD }), 403, "ACCOUNT_DEACTIVATED");
      assertError(await postAuth(test, "refresh", { refreshToken: pro.refreshToken }), 403, "ACCOUNT_DEACTIVATED");
      assert.equal(await prisma.refreshSession.count({ where: { userId: pro.userId, revokedAt: null } }), 0);

      // Disappears from public pages.
      assertError(await send(customer, "get", `technicians/${pro.technicianId}`), 404, "NOT_FOUND");
      assertError(await send(customer, "get", `technicians/${pro.technicianId}/reviews`), 404, "NOT_FOUND");
      assert.deepEqual((await send(customer, "get", "technicians")).body.items, []);

      // The history remains.
      const kept = (await send(customer, "get", `bookings/${done.id}`)).body as BookingResponse;
      assert.deepEqual([kept.status, kept.technician.name, kept.review?.rating], ["COMPLETED", "Test User", 5]);
      assert.equal(await prisma.review.count({ where: { technicianId: pro.technicianId } }), 1);

      const back = await reactivate(pro.userId);
      assert.equal(back.status, 200, back.text);
      assert.equal((back.body as AdminUser).deactivatedAt, null);
      assert.equal((await send(customer, "get", `technicians/${pro.technicianId}`)).status, 200);
      assertError(await postAuth(test, "refresh", { refreshToken: pro.refreshToken }), 401, "SESSION_REVOKED");
      assert.equal((await postAuth(test, "login", { email, password: PASSWORD })).status, 200);
      assert.deepEqual(
        (await auditOf(pro.userId)).map(({ action, actorId, targetType }) => [action, actorId, targetType]),
        [["user.deactivated", admin.userId, "User"], ["user.reactivated", admin.userId, "User"]],
      );
    });

    it("is refused with FUNDS_HELD for either side while money is held", async () => {
      for (const data of [HELD, DISPUTED]) {
        const [customer, pro] = await Promise.all([newUser(), newPro()]);
        const booking = await addBooking(customer, pro, data);
        for (const { userId } of [customer, pro]) {
          const res = await deactivate(userId);
          assertError(res, 409, "FUNDS_HELD");
          assert.deepEqual(res.body.error.details, { bookings: 1 });
          assert.equal(await deactivatedAt(userId), null);
          assert.equal((await auditOf(userId)).length, 0);
          assert.equal(await prisma.refreshSession.count({ where: { userId, revokedAt: null } }), 1);
        }
        const settled =
          data === HELD
            ? await send(customer, "post", `bookings/${booking.id}/release`)
            : await send(admin, "post", `admin/bookings/${booking.id}/resolve`, { resolution: "REFUND", note: "x" });
        assert.equal(settled.status, 200, settled.text);
        for (const { userId } of [customer, pro]) assert.equal((await deactivate(userId)).status, 200);
      }
    });

    it("refuses an admin's own account, unknown users, repeats and other roles", async () => {
      assertError(await deactivate(admin.userId), 403, "FORBIDDEN");
      assert.equal(await deactivatedAt(admin.userId), null);
      for (const id of ["unknown", "a%00b"]) {
        assertError(await deactivate(id), 404, "NOT_FOUND");
        assertError(await reactivate(id), 404, "NOT_FOUND");
      }

      const user = await newUser();
      assertError(await reactivate(user.userId), 409, "INVALID_TRANSITION");
      await deactivate(user.userId);
      const first = await deactivatedAt(user.userId);
      assertError(await deactivate(user.userId), 409, "INVALID_TRANSITION");
      assert.deepEqual(await deactivatedAt(user.userId), first, "the retention of ID documents counts from it");
      assert.equal((await auditOf(user.userId)).length, 1);

      const [customer, pro] = await Promise.all([newUser(), newPro()]);
      for (const caller of [customer, pro]) {
        assertError(await deactivate(admin.userId, caller), 403, "FORBIDDEN");
        for (const path of ["stats", "technicians", "users", "bookings"]) {
          assertError(await send(caller, "get", `admin/${path}`), 403, "FORBIDDEN");
        }
      }
    });

    it("leaves one admin when two deactivate each other", async () => {
      const second = await newUser("ADMIN");
      const [low] = [admin.userId, second.userId].sort();
      const responses = await raceFor(
        ...[databaseUrl, "User", low ?? ""] as const,
        () => deactivate(second.userId),
        () => deactivate(admin.userId, second),
      );
      assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 403]);
      assert.equal(await prisma.user.count({ where: { role: "ADMIN", deactivatedAt: null } }), 1);
      await prisma.user.updateMany({ where: { role: "ADMIN" }, data: { deactivatedAt: null } });
    });

    it("never leaves money held for a deactivated user when they are paid at the same time", async () => {
      for (const side of ["customer", "pro"] as const) {
        for (const payFirst of [true, false]) {
          const [customer, pro] = await Promise.all([newUser(), newPro()]);
          const { id } = await addBooking(customer, pro, { status: "ACCEPTED", priceQuoted: PRICE });
          const { userId } = side === "customer" ? customer : pro;
          const pay = () => send(customer, "post", `bookings/${id}/pay`, { method: "ESCROW" });
          const block = () => deactivate(userId);
          const responses = await raceFor(databaseUrl, "User", userId, ...(payFirst ? [pay, block] : [block, pay]));
          const [paid, blocked] = payFirst ? responses : [...responses].reverse();

          const { status } = await prisma.booking.findUniqueOrThrow({ where: { id } });
          if (paid?.status === 200) {
            assertError(blocked, 409, "FUNDS_HELD");
            assert.deepEqual([status, await deactivatedAt(userId)], ["PAID", null]);
          } else {
            const [http, code] = side === "customer" ? [403, "ACCOUNT_DEACTIVATED"] as const : [409, "TECHNICIAN_UNAVAILABLE"] as const;
            assertError(paid, http, code);
            assert.equal(blocked?.status, 200, blocked?.text);
            assert.equal(status, "ACCEPTED");
          }
        }
      }
    });

    it("stops a customer from paying a deactivated professional, but lets them cancel", async () => {
      const [customer, pro] = await Promise.all([newUser(), newPro()]);
      const { id } = await addBooking(customer, pro, { status: "ACCEPTED", priceQuoted: PRICE });
      await deactivate(pro.userId);
      const seen = (await send(customer, "get", `bookings/${id}`)).body as BookingResponse;
      assert.deepEqual(seen.allowedActions, ["cancel"]);
      for (const method of ["ESCROW", "CASH"]) {
        assertError(await send(customer, "post", `bookings/${id}/pay`, { method }), 409, "TECHNICIAN_UNAVAILABLE");
      }
      assert.equal(await prisma.ledgerEntry.count({ where: { bookingId: id } }), 0);
      assert.equal((await send(customer, "post", `bookings/${id}/cancel`)).status, 200);
    });
  });

  describe("the audit log", () => {
    before(reset);

    /** Every route under /admin that writes. Each returns the ID of what it changes. */
    const WRITES: Record<string, { target: () => Promise<string>; body?: object }> = {
      "/v1/admin/bookings/{id}/resolve": {
        target: async () => (await addBooking(await newUser(), await newPro(), DISPUTED)).id,
        body: { resolution: "RELEASE", note: "x" },
      },
      "/v1/admin/technicians/{id}/approve": {
        target: async () => (await newPro({ applicationStatus: "PENDING" })).technicianId,
      },
      "/v1/admin/technicians/{id}/reject": {
        target: async () => (await newPro({ applicationStatus: "PENDING" })).technicianId,
        body: { reason: "Blurred" },
      },
      "/v1/admin/users/{id}/deactivate": { target: async () => (await newUser()).userId },
      "/v1/admin/users/{id}/reactivate": {
        target: async () => {
          const { userId } = await newUser();
          await prisma.user.update({ where: { id: userId }, data: { deactivatedAt: new Date() } });
          return userId;
        },
      },
    };

    it("covers every admin route that writes", () => {
      const { paths } = createOpenApiDocument(test.app);
      const writes = Object.entries(paths).flatMap(([path, item]) =>
        (["post", "put", "patch", "delete"] as const)
          .filter((method) => path.startsWith("/v1/admin") && item[method])
          .map((method) => (method === "post" ? path : `${method} ${path}`)),
      );
      assert.deepEqual(writes.sort(), Object.keys(WRITES).sort(), "add new admin routes to WRITES");
    });

    for (const [path, { target, body }] of Object.entries(WRITES)) {
      it(`records ${path.replace("/v1/admin/", "")} once, and refuses what it cannot record`, async () => {
        const id = await target();
        const run = () => send(admin, "post", path.replace("/v1/", "").replace("{id}", id), body);
        await prisma.$executeRaw`ALTER TABLE "AuditLog" ADD CONSTRAINT refuse_all CHECK (false) NOT VALID`;
        try {
          assertError(await run(), 500, "INTERNAL_ERROR");
        } finally {
          await prisma.$executeRaw`ALTER TABLE "AuditLog" DROP CONSTRAINT refuse_all`;
        }
        // Succeeding now also shows that the failed attempt changed nothing.
        const res = await run();
        assert.equal(res.status, 200, res.text);
        const audit = await auditOf(id);
        assert.deepEqual(audit.map(({ actorId }) => actorId), [admin.userId]);
      });
    }
  });

  describe("reading", () => {
    before(reset);

    const items = async <T>(path: string): Promise<T[]> => {
      const res = await send(admin, "get", `admin/${path}`);
      assert.equal(res.status, 200, res.text);
      return res.body.items as T[];
    };
    /** Every item, one page at a time. */
    const paged = async <T>(path: string): Promise<T[]> => {
      const all: T[] = [];
      for (let cursor: string | null = ""; cursor !== null; ) {
        const res: Response = await send(admin, "get", `admin/${path}?limit=1&cursor=${cursor}`);
        assert.equal(res.status, 200, res.text);
        all.push(...(res.body.items as T[]));
        cursor = res.body.nextCursor as string | null;
      }
      return all;
    };

    it("counts active users and professionals, bookings and open disputes", async () => {
      const [customer, pro, draft, gone] = await Promise.all([
        newUser(), newPro(), newPro({ applicationStatus: "DRAFT" }), newPro(),
      ]);
      assert.ok(draft);
      await deactivate(gone.userId);
      await addBooking(customer, pro);
      await addBooking(customer, pro, DISPUTED);
      const res = await send(admin, "get", "admin/stats");
      assert.deepEqual(res.body, { users: 4, technicians: 2, bookings: 2, openDisputes: 1 });
      assert.equal((await items("bookings?status=DISPUTED")).length, 1);
    });

    it("lists professionals by status, without the ID document", async () => {
      await reset();
      const createdAt = new Date(Date.UTC(2026, 0, 1));
      // The same date, so only the ID separates them.
      const pending = [
        await newPro({ applicationStatus: "PENDING", createdAt }),
        await newPro({ applicationStatus: "PENDING", createdAt, idDocumentKey: null }),
      ];
      await newPro();
      const queue = await items<AdminTechnician>("technicians?status=PENDING");
      const ids = pending.map(({ technicianId }) => technicianId).sort().reverse();
      assert.deepEqual(queue.map(({ id }) => id), ids);
      const missing = queue.find(({ id }) => id === pending[1]?.technicianId);
      assert.deepEqual([missing?.missingFields, missing?.userId], [["idDocument"], pending[1]?.userId]);
      assert.match(missing?.email ?? "", /@private\.example$/);
      assert.doesNotMatch(JSON.stringify(queue), /SECRET|idDocumentKey|hashedPassword/);

      const all = await items<AdminTechnician>("technicians");
      assert.equal(all.length, 3);
      assert.deepEqual(await paged("technicians"), all);
      assertError(await send(admin, "get", "admin/technicians?status=NOPE"), 400, "VALIDATION_FAILED");
    });

    it("finds users by name, email and role, taking the text literally", async () => {
      await reset();
      const add = (name: string, email: string, role: "CUSTOMER" | "PROFESSIONAL" = "CUSTOMER") =>
        prisma.user.create({ data: { name, email, role, hashedPassword: "SECRETHASH" } });
      await add("Ada Obi", "ada_obi@private.example");
      await add("Adaobi Eze", "adaxobi@private.example", "PROFESSIONAL");
      const found = async (query: string) =>
        (await items<AdminUser>(`users?${query}`)).map(({ name }) => name).sort();

      assert.deepEqual(await found("q=ADA"), ["Ada Obi", "Adaobi Eze"]);
      assert.deepEqual(await found("q=eze%20ada"), ["Adaobi Eze"]);
      assert.deepEqual(await found("q=ada_obi"), ["Ada Obi"]);
      for (const nothing of ["%25", "%5C", "nobody"]) assert.deepEqual(await found(`q=${nothing}`), []);
      assert.deepEqual(await found("role=PROFESSIONAL"), ["Adaobi Eze"]);
      assert.deepEqual(await found("q=ada&role=ADMIN"), []);
      for (const query of ["role=ROOT", "q=%00", "cursor=nonsense"]) {
        assertError(await send(admin, "get", `admin/users?${query}`), 400, "VALIDATION_FAILED");
      }

      const all = await items<AdminUser>("users?q=&role=");
      assert.equal(all.length, 3);
      assert.deepEqual(await paged("users"), all);
      assert.deepEqual(
        Object.keys(all[0] ?? {}).sort(),
        ["createdAt", "deactivatedAt", "email", "id", "image", "name", "phone", "role"],
      );
    });

    it("lists only bookings with a price when asked", async () => {
      const [customer, pro] = await Promise.all([newUser(), newPro()]);
      await addBooking(customer, pro);
      const priced = await addBooking(customer, pro, HELD);
      const ids = async (query: string) => (await items<BookingResponse>(`bookings${query}`)).map(({ id }) => id);
      assert.deepEqual(await ids("?priced=true"), [priced.id]);
      assert.deepEqual(await ids("?priced=true&status=PENDING"), []);
      assert.equal((await ids("?priced=false")).length, 2);
      assertError(await send(admin, "get", "admin/bookings?priced=1"), 400, "VALIDATION_FAILED");
      assertError(await send(customer, "get", "bookings?priced=true"), 400, "VALIDATION_FAILED");
    });
  });
});
