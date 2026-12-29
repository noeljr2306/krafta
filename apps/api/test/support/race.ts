import assert from "node:assert/strict";

import { PrismaClient } from "@prisma/client";
import type { Response } from "supertest";

/** Sends both requests at once: holds the booking's row until both have read it and wait to change it. */
export async function race(
  databaseUrl: string,
  bookingId: string,
  first: () => Promise<Response>,
  second: () => Promise<Response>,
): Promise<Response[]> {
  const other = new PrismaClient({ datasourceUrl: databaseUrl });
  try {
    let responses: Promise<Response[]> | undefined;
    await other.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${bookingId} FOR UPDATE`;
      responses = Promise.all([first(), second()]);
      for (const deadline = Date.now() + 8_000; ; ) {
        // Postgres otherwise keeps showing the connections that existed at the first look.
        await tx.$executeRaw`SELECT pg_stat_clear_snapshot()`;
        const [row] = await tx.$queryRaw<{ waiting: number }[]>`
          SELECT count(*)::int AS waiting FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`;
        if (row?.waiting === 2) break;
        assert.ok(Date.now() < deadline, "both requests should be waiting for the row");
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }, { timeout: 10_000 });
    assert.ok(responses);
    return await responses;
  } finally {
    await other.$disconnect();
  }
}
