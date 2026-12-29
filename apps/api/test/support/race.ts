import assert from "node:assert/strict";

import { Prisma, PrismaClient } from "@prisma/client";

/** Runs everything at once: holds the booking's row until all of them have read it and wait to change it. */
export function race<T>(databaseUrl: string, bookingId: string, ...contenders: (() => Promise<T>)[]): Promise<T[]> {
  return raceFor(databaseUrl, "Booking", bookingId, ...contenders);
}

/** As above, for a row in another table that all of them must lock. */
export async function raceFor<T>(
  databaseUrl: string,
  table: "Booking" | "Technician" | "User",
  id: string,
  ...contenders: (() => Promise<T>)[]
): Promise<T[]> {
  const other = new PrismaClient({ datasourceUrl: databaseUrl });
  try {
    let responses: Promise<T[]> | undefined;
    await other.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<unknown[]>`
        SELECT id FROM ${Prisma.raw(`"${table}"`)} WHERE id = ${id} FOR UPDATE`;
      assert.equal(locked.length, 1);
      responses = Promise.all(contenders.map((run) => run()));
      for (const deadline = Date.now() + 8_000; ; ) {
        // Postgres otherwise keeps showing the connections that existed at the first look.
        await tx.$executeRaw`SELECT pg_stat_clear_snapshot()`;
        const [row] = await tx.$queryRaw<{ waiting: number }[]>`
          SELECT count(*)::int AS waiting FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`;
        if (row?.waiting === contenders.length) break;
        assert.ok(Date.now() < deadline, "every contender should be waiting for the row");
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }, { timeout: 10_000 });
    assert.ok(responses);
    return await responses;
  } finally {
    await other.$disconnect();
  }
}
