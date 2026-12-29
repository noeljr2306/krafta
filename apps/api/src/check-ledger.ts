import "dotenv/config";

import { parseArgs } from "node:util";

import { PrismaClient } from "@prisma/client";

import { checkLedger } from "./database/check-ledger.js";
import { databaseHosts, isLocalHost } from "./database/hosts.js";

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { "confirm-host": { type: "string" } } });
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const remote = databaseHosts(url).filter((host) => !isLocalHost(host));
  if (remote.some((host) => host !== values["confirm-host"])) {
    throw new Error(`The database is on ${remote.join(", ")}. To use it, add --confirm-host <host>.`);
  }

  const prisma = new PrismaClient({ datasourceUrl: url, errorFormat: "minimal" });
  try {
    const { checked, problems } = await checkLedger(prisma);
    console.log(`Bookings checked: ${checked}`);
    console.log(`Problems: ${problems.length}`);
    for (const problem of problems) console.log(`  - ${problem}`);
    if (problems.length > 0) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
