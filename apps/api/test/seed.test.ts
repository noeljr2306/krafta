import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { ApplicationStatus, BookingStatus, PrismaClient } from "@prisma/client";

import { seedDatabase } from "../prisma/seed-data.js";
import { convertData, STEPS } from "../src/database/convert.js";
import { createTestDatabase } from "./support/test-database.js";

describe("seed", () => {
  let prisma: PrismaClient;
  before(async () => {
    prisma = new PrismaClient({ datasourceUrl: await createTestDatabase("seed") });
    await seedDatabase(prisma, "hash");
    // Again, because it must be able to replace its own data.
    await seedDatabase(prisma, "hash");
  });
  after(() => prisma.$disconnect());

  it("covers every booking and application status", async () => {
    const bookings = await prisma.booking.findMany({ distinct: ["status"], select: { status: true } });
    assert.deepEqual(bookings.map(({ status }) => status).sort(), Object.values(BookingStatus).sort());
    const technicians = await prisma.technician.findMany({ distinct: ["applicationStatus"] });
    assert.deepEqual(
      technicians.map(({ applicationStatus }) => applicationStatus).sort(),
      Object.values(ApplicationStatus).sort(),
    );
  });

  it("keeps ratings in step with the reviews", async () => {
    const technicians = await prisma.technician.findMany({ include: { reviews: true } });
    for (const { reviews, reviewCount, averageRating } of technicians) {
      assert.equal(reviewCount, reviews.length);
      const total = reviews.reduce((sum, { rating }) => sum + rating, 0);
      assert.equal(averageRating, reviews.length ? total / reviews.length : 0);
    }
  });

  it("is already in the new format, so conversion finds nothing to do", async () => {
    const { changes, exceptions } = await convertData(prisma, STEPS, { apply: false });
    assert.deepEqual({ changes, exceptions }, { changes: {}, exceptions: [] });
  });
});
