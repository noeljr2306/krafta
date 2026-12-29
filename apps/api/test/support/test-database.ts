import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { promisify } from "node:util";

import { PrismaClient } from "@prisma/client";

import { databaseHosts, isLocalHost } from "../../src/database/hosts.js";

/**
 * Creates an empty `krafta_test_<name>` database, applies the migrations and returns its URL.
 * One database per test file lets the files run in parallel. It is replaced on the next run.
 */
export async function createTestDatabase(name: string): Promise<string> {
  const url = await createEmptyDatabase(name);
  await runPrisma(url, "migrate", "deploy");
  return url;
}

/** As above, but without any tables. */
export async function createEmptyDatabase(name: string): Promise<string> {
  if (!/^[a-z_]+$/.test(name)) throw new Error("Use lower-case letters and underscores in the name");

  const url = new URL(process.env.TEST_DATABASE_URL ?? "postgresql://krafta:krafta@localhost:5434/krafta");
  const remote = databaseHosts(url.href).find((host) => !isLocalHost(host));
  if (remote !== undefined) throw new Error(`Tests only run against a local database, not ${remote}`);

  const database = `krafta_test_${name}`;
  const server = new PrismaClient({ datasourceUrl: url.href });
  try {
    await server.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
    await server.$executeRawUnsafe(`CREATE DATABASE "${database}"`);
  } finally {
    await server.$disconnect();
  }

  url.pathname = `/${database}`;
  return url.href;
}

/** Runs the Prisma CLI in apps/api against `databaseUrl` and returns what it printed. */
export async function runPrisma(databaseUrl: string, ...args: string[]): Promise<string> {
  const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  const { stdout } = await promisify(execFile)(process.execPath, [prismaCli, ...args], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });
  return stdout;
}
