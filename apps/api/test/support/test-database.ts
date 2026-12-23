import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { promisify } from "node:util";

import { PrismaClient } from "@prisma/client";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];
const SCHEMA = resolve("../web/prisma/schema.prisma");

/**
 * Creates an empty `krafta_test_<name>` database with the current schema and returns its URL.
 * One database per test file lets the files run in parallel. It is replaced on the next run.
 */
export async function createTestDatabase(name: string): Promise<string> {
  if (!/^[a-z_]+$/.test(name)) throw new Error("Use lower-case letters and underscores in the name");

  const url = new URL(process.env.TEST_DATABASE_URL ?? "postgresql://krafta:krafta@localhost:5434/krafta");
  if (!LOCAL_HOSTS.includes(url.hostname)) {
    throw new Error(`Tests only run against a local database, not ${url.hostname}`);
  }

  const database = `krafta_test_${name}`;
  const server = new PrismaClient({ datasourceUrl: url.href });
  try {
    await server.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
    await server.$executeRawUnsafe(`CREATE DATABASE "${database}"`);
  } finally {
    await server.$disconnect();
  }

  url.pathname = `/${database}`;
  await applySchema(url.href);
  return url.href;
}

async function applySchema(url: string): Promise<void> {
  const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  await promisify(execFile)(process.execPath, [prismaCli, "db", "push", "--skip-generate", "--schema", SCHEMA], {
    env: { ...process.env, krafta_DATABASE_URL: url },
  });
}
