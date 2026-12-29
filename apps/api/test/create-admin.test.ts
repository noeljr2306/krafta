import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { text } from "node:stream/consumers";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

import { createTestDatabase } from "./support/test-database.js";

const SCRIPT = fileURLToPath(new URL("../src/create-admin.js", import.meta.url));
const PASSWORD = "admin password";

describe("admin:create", () => {
  let databaseUrl: string;
  let prisma: PrismaClient;
  before(async () => {
    databaseUrl = await createTestDatabase("create_admin");
    prisma = new PrismaClient({ datasourceUrl: databaseUrl });
  });
  after(() => prisma.$disconnect());

  async function run(email: string, password = PASSWORD, url = databaseUrl) {
    // Another working directory, so that a developer's .env is not read.
    const child = spawn(process.execPath, [SCRIPT, "--email", email, "--name", "Boss"], {
      cwd: tmpdir(),
      env: { PATH: process.env.PATH, DATABASE_URL: url },
    });
    child.stdin.on("error", () => undefined); // It may stop before reading the password.
    child.stdin.end(`${password}\n`);
    const [output, [status]] = await Promise.all([
      Promise.all([text(child.stdout), text(child.stderr)]).then((parts) => parts.join("")),
      once(child, "close") as Promise<[number]>,
    ]);
    assert.ok(!output.includes(password));
    return { status, output };
  }

  it("creates an admin with a real user row", async () => {
    const { status, output } = await run("Boss@Example.com");
    assert.equal(status, 0, output);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: "boss@example.com" } });
    assert.equal(user.role, "ADMIN");
    assert.ok(await bcrypt.compare(PASSWORD, user.hashedPassword ?? ""));
  });

  it("refuses an existing email and leaves that user unchanged", async () => {
    await prisma.user.create({ data: { email: "ada@example.com", hashedPassword: "x" } });
    const { status, output } = await run("ada@example.com");
    assert.equal(status, 1);
    assert.match(output, /already registered/);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { email: "ada@example.com" } })).role, "CUSTOMER");
  });

  it("refuses a weak password, and a remote database that is not confirmed", async () => {
    const [weak, remote] = await Promise.all([
      run("weak@example.com", "short77"),
      run("x@example.com", PASSWORD, "postgresql://u:hunter2@db.example.invalid/krafta"),
    ]);
    assert.equal(weak.status, 1);
    assert.match(weak.output, /at least|longer than or equal to 8/);
    assert.equal(remote.status, 1);
    assert.match(remote.output, /db\.example\.invalid.*--confirm-host/);
    assert.doesNotMatch(remote.output, /hunter2/);
  });
});
