import "dotenv/config";

import { parseArgs } from "node:util";

import { PrismaClient } from "@prisma/client";

import { convertData, STEPS } from "./database/convert.js";
import { databaseHosts, isLocalHost } from "./database/hosts.js";

const USAGE = `Usage: npm run db:convert -- <${STEPS.join(" | ")}>... [--apply] [--confirm-host <host>]
Without --apply nothing is saved. --confirm-host is required for a database on another machine.`;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { apply: { type: "boolean", default: false }, "confirm-host": { type: "string" } },
  });
  const steps = STEPS.filter((step) => positionals.includes(step));
  if (steps.length === 0 || steps.length !== new Set(positionals).size) throw new Error(USAGE);

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const remote = databaseHosts(url).filter((host) => !isLocalHost(host));
  if (remote.some((host) => host !== values["confirm-host"])) {
    throw new Error(`The database is on ${remote.join(", ")}. To use it, add --confirm-host <host>.`);
  }

  const prisma = new PrismaClient({ datasourceUrl: url, errorFormat: "minimal" });
  try {
    const report = await convertData(prisma, steps, { apply: values.apply });
    console.log(`${values.apply ? "Applied" : "Dry run, nothing saved"}: ${steps.join(", ")}`);
    console.table({ before: report.before, after: report.after });
    console.log("Changes:", Object.keys(report.changes).length > 0 ? report.changes : "none");
    console.log(`Exceptions to check by hand: ${report.exceptions.length}`);
    for (const exception of report.exceptions) console.log(`  - ${exception}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
