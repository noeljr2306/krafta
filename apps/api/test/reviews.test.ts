import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";

import type { Prisma } from "@prisma/client";
import request, { type Response } from "supertest";

import type { BookingResponse } from "../src/bookings/bookings.dto.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import type { PublicReview } from "../src/reviews/reviews.dto.js";
import { type SignedIn, signUp } from "./support/accounts.js";
import { raceFor } from "./support/race.js";
import { createTestApp, type TestApp } from "./support/test-app.js";
import { createTestDatabase } from "./support/test-database.js";

describe("reviews", () => {
  let databaseUrl: string;
  let test: TestApp;
  let prisma: PrismaService;
  let customer: SignedIn;
  let other: SignedIn;
  let pro: SignedIn;
  let technicianId: string;

  before(async () => {
    databaseUrl = await createTestDatabase("reviews");
    test = await createTestApp(databaseUrl);
    prisma = test.app.get(PrismaService);
    [customer, other, pro] = await Promise.all([
      signUp(test, "customer@private.example"),
      signUp(test, "other@private.example"),
      signUp(test, "pro@private.example", "PROFESSIONAL"),
    ]);
    await prisma.user.update({
      where: { id: customer.userId },
      data: { name: " Ada  Secretsurname", phone: "+2348000000001" },
    });
    const technician = await prisma.technician.update({
      where: { userId: pro.userId },
      data: { applicationStatus: "APPROVED", title: "Plumber" },
    });
    technicianId = technician.id;
  });
  after(() => test.app.close());
  afterEach(async () => {
    await prisma.review.deleteMany();
    await prisma.booking.deleteMany();
    await prisma.technician.update({ where: { id: technicianId }, data: { averageRating: 0, reviewCount: 0 } });
  });

  const add = async (data: Partial<Prisma.BookingUncheckedCreateInput> = {}): Promise<string> => {
    const people = { customerId: customer.userId, technicianId };
    const booking = await prisma.booking.create({
      data: { ...people, description: "Leak", address: "1 Secret Street", status: "COMPLETED", ...data },
    });
    return booking.id;
  };
  const review = async (id: string, body: object = { rating: 5, comment: "Good" }, by = customer): Promise<Response> =>
    request(test.app.getHttpServer())
      .post(`/v1/bookings/${id}/review`)
      .auth(by.accessToken, { type: "bearer" })
      .send(body);
  const list = async (query = "", id = technicianId): Promise<Response> =>
    request(test.app.getHttpServer()).get(`/v1/technicians/${id}/reviews${query}`);
  const rating = async () => {
    const { averageRating, reviewCount } = await prisma.technician.findUniqueOrThrow({ where: { id: technicianId } });
    return [averageRating, reviewCount];
  };
  function assertError(res: Response, status: number, code: string): void {
    assert.equal(res.status, status, res.text);
    assert.equal(res.body.error.code, code);
  }

  it("saves the review, updates the rating, and shows both on the booking and the profile", async () => {
    const id = await add();
    const res = await review(id, { rating: 4, comment: " On time \n and tidy " });
    assert.equal(res.status, 200, res.text);
    const booking = res.body as BookingResponse;
    assert.deepEqual([booking.review?.rating, booking.review?.comment], [4, "On time \n and tidy"]);
    assert.deepEqual([booking.status, booking.allowedActions], ["COMPLETED", []]);
    assert.deepEqual(await rating(), [4, 1]);

    await review(await add({ customerId: other.userId }), { rating: 5, comment: "Great" }, other);
    assert.deepEqual(await rating(), [4.5, 2]);
    const profile = await request(test.app.getHttpServer()).get(`/v1/technicians/${technicianId}`);
    assert.deepEqual([profile.body.averageRating, profile.body.reviewCount], [4.5, 2]);
  });

  it("refuses ratings of 0, 6 and 4.5, and other invalid input", async () => {
    const id = await add();
    const bad = [0, 6, 4.5, -1, "5", null, undefined].map((value) => ({ rating: value, comment: "x" }));
    for (const body of bad) {
      const res = await review(id, body);
      assertError(res, 400, "VALIDATION_FAILED");
      assert.deepEqual(Object.keys(res.body.error.details.fields as object), ["rating"]);
    }
    for (const body of [
      { rating: 5 }, { rating: 5, comment: "  " }, { rating: 5, comment: "x".repeat(1001) },
      { rating: 5, comment: "x", technicianId: "y" }, { rating: 5, comment: "x", customerId: other.userId },
    ]) {
      assertError(await review(id, body), 400, "VALIDATION_FAILED");
    }
    assert.deepEqual(await rating(), [0, 0]);
    assert.equal(await prisma.review.count(), 0);
  });

  it("allows only the booking's customer, and only when it is completed", async () => {
    const id = await add();
    assertError(await review(id, undefined, other), 404, "NOT_FOUND");
    assertError(await review("unknown"), 404, "NOT_FOUND");
    assertError(await review(id, undefined, pro), 403, "FORBIDDEN");
    const signedOut = await request(test.app.getHttpServer()).post(`/v1/bookings/${id}/review`).send({});
    assertError(signedOut, 401, "UNAUTHENTICATED");
    for (const status of ["PENDING", "PAID", "CASH_PENDING", "DISPUTED", "CANCELLED"] as const) {
      assertError(await review(await add({ status })), 409, "INVALID_TRANSITION");
    }
    assert.equal(await prisma.review.count(), 0);
  });

  it("refuses a second review and keeps the first", async () => {
    const id = await add();
    await review(id, { rating: 2, comment: "Late" });
    assertError(await review(id, { rating: 5, comment: "Changed my mind" }), 409, "ALREADY_REVIEWED");
    assert.deepEqual(await rating(), [2, 1]);
    assert.equal((await prisma.review.findUniqueOrThrow({ where: { bookingId: id } })).comment, "Late");
  });

  it("counts every one of several simultaneous reviews", async () => {
    const ratings = [1, 2, 5, 5];
    const ids = await Promise.all(ratings.map(() => add()));
    const send = ratings.map((value, i) => () => review(ids[i] ?? "", { rating: value, comment: "x" }));
    const responses = await raceFor(databaseUrl, "Technician", technicianId, ...send);
    assert.deepEqual(responses.map(({ status }) => status), [200, 200, 200, 200]);
    assert.deepEqual(await rating(), [3.25, 4]);
  });

  it("saves one of two simultaneous reviews of the same booking", async () => {
    const id = await add();
    const send = (value: number) => () => review(id, { rating: value, comment: "x" });
    const responses = await raceFor(databaseUrl, "Technician", technicianId, send(1), send(5));
    const saved = responses.findIndex(({ status }) => status === 200);
    const refused = responses[1 - saved];
    assert.ok(saved >= 0 && refused);
    assertError(refused, 409, "ALREADY_REVIEWED");
    assert.deepEqual(await rating(), [saved === 0 ? 1 : 5, 1]);
  });

  it("saves no review when the rating cannot be updated", async () => {
    const id = await add();
    await prisma.$executeRaw`ALTER TABLE "Technician" ADD CONSTRAINT refuse_count CHECK ("reviewCount" = 0) NOT VALID`;
    try {
      assertError(await review(id), 500, "INTERNAL_ERROR");
    } finally {
      await prisma.$executeRaw`ALTER TABLE "Technician" DROP CONSTRAINT refuse_count`;
    }
    assert.equal(await prisma.review.count(), 0);
  });

  it("lists reviews publicly, newest first, with first names only", async () => {
    const at = (day: number) => new Date(Date.UTC(2026, 0, day));
    const row = async (comment: string, createdAt: Date) =>
      prisma.review.create({
        data: { bookingId: await add(), customerId: customer.userId, technicianId, rating: 5, comment, createdAt },
      });
    await row("first", at(1));
    // The same time, so only the ID separates them.
    const tied = [await row("a", at(2)), await row("b", at(2))].sort((x, y) => (x.id < y.id ? 1 : -1));
    const expected = [...tied.map(({ comment }) => comment), "first"];

    const res = await list();
    assert.equal(res.status, 200, res.text);
    const items = res.body.items as PublicReview[];
    assert.deepEqual(items.map(({ comment }) => comment), expected);
    assert.deepEqual(Object.keys(items[0] ?? {}).sort(), ["comment", "createdAt", "customerName", "id", "rating"]);
    assert.equal(items[0]?.customerName, "Ada");
    assert.doesNotMatch(res.text, /Secret|private\.example|234800/);

    const seen: string[] = [];
    let cursor: string | null = "";
    while (cursor !== null) {
      const page: Response = await list(`?limit=1&cursor=${cursor}`);
      seen.push(...(page.body.items as PublicReview[]).map(({ comment }) => comment));
      cursor = page.body.nextCursor as string | null;
    }
    assert.deepEqual(seen, expected);
    assertError(await list("?cursor=nonsense"), 400, "VALIDATION_FAILED");
  });

  it("hides the reviews of a hidden profile", async () => {
    await review(await add());
    for (const id of ["unknown", "a%00b"]) assertError(await list("", id), 404, "NOT_FOUND");
    const where = { id: technicianId };
    await prisma.technician.update({ where, data: { applicationStatus: "PENDING" } });
    assertError(await list(), 404, "NOT_FOUND");
    await prisma.technician.update({ where, data: { applicationStatus: "APPROVED" } });
    assert.equal((await list()).body.items.length, 1);
  });
});
