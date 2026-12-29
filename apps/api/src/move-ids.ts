import "reflect-metadata";
import "dotenv/config";

import { parseArgs } from "node:util";

import { PrismaClient } from "@prisma/client";

import { parseStorageEnv } from "./config/env.js";
import { databaseHosts, isLocalHost } from "./database/hosts.js";
import { moveIds } from "./files/move-ids.js";
import { ObjectStore } from "./files/object-store.js";

const USAGE = `Usage: npm run ids:move -- [--apply] [--confirm-host <host>]...
Without --apply nothing is saved. --confirm-host is required for each database or file store on another machine.`;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      apply: { type: "boolean", default: false },
      "confirm-host": { type: "string", multiple: true, default: [] },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) return console.log(USAGE);

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const storage = parseStorageEnv(process.env);
  const hosts = [...databaseHosts(url), new URL(storage.S3_ENDPOINT).hostname];
  const unconfirmed = hosts.filter((host) => !isLocalHost(host) && !values["confirm-host"].includes(host));
  if (unconfirmed.length > 0) {
    throw new Error(`Not on this machine: ${unconfirmed.join(", ")}. To use them, add --confirm-host <host> for each.`);
  }

  const prisma = new PrismaClient({ datasourceUrl: url, errorFormat: "minimal" });
  const store = new ObjectStore(storage);
  try {
    const report = await moveIds(prisma, store, { apply: values.apply });
    console.log(values.apply ? "Applied" : "Dry run, nothing saved");
    console.log(`Base64 IDs found: ${report.found}`);
    console.log(`${values.apply ? "Moved" : "Would move"}: ${report.moved}`);
    console.log(`Exceptions to check by hand: ${report.exceptions.length}`);
    for (const exception of report.exceptions) console.log(`  - ${exception}`);
    console.log(`Failed, run again to retry: ${report.failures.length}`);
    for (const failure of report.failures) console.log(`  - ${failure}`);
    if (report.failures.length > 0) process.exitCode = 1;
  } finally {
    store.close();
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
