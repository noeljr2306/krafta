import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";

import { PrismaClient } from "@prisma/client";

import { checkLedger } from "../src/database/check-ledger.js";
import { type ConversionReport, convertData, STEPS } from "../src/database/convert.js";
import { createEmptyDatabase, createTestDatabase, runPrisma } from "./support/test-database.js";

const BASELINE = "20261223090000_baseline";
const migrationSql = (name: string) => readFile(`prisma/migrations/${name}/migration.sql`, "utf8");

async function runSql(prisma: PrismaClient, sql: string): Promise<void> {
  const statements = sql.replace(/^--.*$/gm, "").split(";");
  for (const statement of statements) if (statement.trim()) await prisma.$executeRawUnsafe(statement);
}

async function snapshot(prisma: PrismaClient): Promise<unknown> {
  return {
    users: await prisma.user.findMany({ orderBy: { id: "asc" } }),
    technicians: await prisma.technician.findMany({ orderBy: { id: "asc" } }),
    bookings: await prisma.booking.findMany({ orderBy: { id: "asc" } }),
    reviews: await prisma.review.findMany({ orderBy: { id: "asc" } }),
    ledger: await prisma.ledgerEntry.findMany({ orderBy: { id: "asc" } }),
  };
}

// Rows as the old app wrote them.
const OLD_DATA = `
INSERT INTO "User" ("id", "email", "role", "updatedAt") VALUES
  ('customer', 'Customer@Example.com', 'CUSTOMER', now()),
  ('clash1', 'Same@example.com', 'CUSTOMER', now()),
  ('clash2', 'same@example.com', 'CUSTOMER', now()),
  ('no_email', NULL, 'CUSTOMER', now()),
  ('u_verified', 'verified@example.com', 'PROFESSIONAL', now()),
  ('u_null', 'null@example.com', 'PROFESSIONAL', now()),
  ('u_blank', 'blank@example.com', 'PROFESSIONAL', now()),
  ('u_waiting', 'waiting@example.com', 'PROFESSIONAL', now()),
  ('u_rejected', 'rejected@example.com', 'PROFESSIONAL', now()),
  ('u_conflict', 'conflict@example.com', 'PROFESSIONAL', now()),
  ('u_blank_rejected', 'blank_rejected@example.com', 'PROFESSIONAL', now()),
  ('u_unverified', 'unverified@example.com', 'PROFESSIONAL', now());

INSERT INTO "Technician" ("id", "userId", "title", "bio", "skills", "categories", "city", "area", "isVerified", "applicationStatus", "updatedAt") VALUES
  ('verified', 'u_verified', 't', 'bio', 'Wiring, Repairs,,Wiring', 'Electrical', 'Lagos', 'a', true, 'PENDING', now()),
  ('null_status', 'u_null', 't', 'bio', 'x', 'y', 'Lagos', 'a', false, NULL, now()),
  ('blank', 'u_blank', 't', ' ', '', '', '', '', false, 'PENDING', now()),
  ('waiting', 'u_waiting', 't', 'bio', 'x', 'y', 'Lagos', 'a', false, 'PENDING', now()),
  ('rejected', 'u_rejected', 't', 'bio', 'x', 'y', 'Lagos', 'a', false, 'REJECTED', now()),
  ('conflict', 'u_conflict', 't', 'bio', 'x', 'y', 'Lagos', 'a', true, 'REJECTED', now()),
  ('blank_rejected', 'u_blank_rejected', 't', '', '', '', '', '', false, 'REJECTED', now()),
  ('unverified', 'u_unverified', 't', 'bio', 'x', 'y', 'Lagos', 'a', false, 'APPROVED', now());

INSERT INTO "Booking" ("id", "customerId", "technicianId", "description", "address", "status", "paymentMethod", "escrowStatus", "priceQuoted", "escrowDeadline", "completedAt", "updatedAt") VALUES
  ('pending', 'customer', 'verified', 'd', 'a', 'PENDING', 'ESCROW', 'NONE', NULL, NULL, NULL, now()),
  ('accepted', 'customer', 'verified', 'd', 'a', 'ACCEPTED', 'ESCROW', NULL, 100, NULL, NULL, now()),
  ('paid', 'customer', 'verified', 'd', 'a', 'PAID', 'ESCROW', 'HELD', 200, '2026-01-03', NULL, now()),
  ('paid_none', 'customer', 'verified', 'd', 'a', 'PAID', 'ESCROW', 'NONE', 300, NULL, NULL, now()),
  ('paid_no_price', 'customer', 'verified', 'd', 'a', 'PAID', 'ESCROW', 'HELD', NULL, NULL, NULL, now()),
  ('disputed', 'customer', 'verified', 'd', 'a', 'DISPUTED', 'ESCROW', 'DISPUTED', 400, NULL, NULL, now()),
  ('released', 'customer', 'verified', 'd', 'a', 'COMPLETED', 'ESCROW', 'RELEASED', 500, '2026-01-04', '2026-01-05', now()),
  ('refunded', 'customer', 'verified', 'd', 'a', 'CANCELLED', 'ESCROW', 'REFUNDED', 600, '2026-01-04', '2026-01-06', now()),
  ('never_paid', 'customer', 'verified', 'd', 'a', 'COMPLETED', 'ESCROW', 'RELEASED', 650, NULL, '2026-01-06', now()),
  ('completed_unknown', 'customer', 'verified', 'd', 'a', 'COMPLETED', 'ESCROW', 'NONE', 700, NULL, NULL, now()),
  ('cash_done', 'customer', 'verified', 'd', 'a', 'COMPLETED', 'CASH', 'NONE', 800, NULL, NULL, now()),
  ('cash_released', 'customer', 'verified', 'd', 'a', 'COMPLETED', 'CASH', 'RELEASED', 900, NULL, NULL, now());

INSERT INTO "Review" ("id", "bookingId", "customerId", "technicianId", "rating", "comment") VALUES
  ('review', 'released', 'customer', 'verified', 5, 'c');
`;

describe("migrating and converting an old database", () => {
  let url: string;
  let prisma: PrismaClient;
  let dryRun: ConversionReport;

  before(async () => {
    url = await createEmptyDatabase("old_schema");
    prisma = new PrismaClient({ datasourceUrl: url });
    await runSql(prisma, await migrationSql(BASELINE));
    await runSql(prisma, OLD_DATA);
    // The same two commands as for the live database.
    await runPrisma(url, "migrate", "resolve", "--applied", BASELINE);
    await runPrisma(url, "migrate", "deploy");
  });
  after(() => prisma.$disconnect());

  it("keeps the old values when columns become enums", async () => {
    const status = async (id: string) => (await prisma.technician.findUniqueOrThrow({ where: { id } })).applicationStatus;
    assert.equal(await status("rejected"), "REJECTED");
    assert.equal(await status("null_status"), "PENDING");
    const escrow = async (id: string) => (await prisma.booking.findUniqueOrThrow({ where: { id } })).escrowStatus;
    assert.equal(await escrow("released"), "RELEASED");
    assert.equal(await escrow("accepted"), "NONE");
  });

  it("changes nothing in a dry run, but reports the work", async () => {
    const before = await snapshot(prisma);
    dryRun = await convertData(prisma, STEPS, { apply: false });
    assert.ok(Object.keys(dryRun.changes).length > 0);
    assert.deepEqual(await snapshot(prisma), before);
  });

  it("does not wait for writers, or make them wait, in a dry run", async () => {
    const other = new PrismaClient({ datasourceUrl: url });
    try {
      await other.$transaction(async (tx) => {
        await tx.user.update({ where: { id: "customer" }, data: { name: "Changed" } });
        // Waiting for the lock would outlast this transaction and fail the test.
        await convertData(prisma, STEPS, { apply: false });
      });
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: "customer" } })).name, "Changed");
    } finally {
      await other.$disconnect();
    }
  });

  it("runs only the steps it is given", async () => {
    const { changes } = await convertData(prisma, ["emails"], { apply: false });
    assert.deepEqual(changes, { "emails set to lowercase": 1 });
  });

  it("converts the data, keeps every row and lists exceptions", async () => {
    const report = await convertData(prisma, STEPS, { apply: true });
    assert.deepEqual(report, dryRun);
    const { before, after, exceptions } = report;
    assert.deepEqual({ ...after, ledgerEntries: 0 }, before);
    assert.deepEqual(
      { users: after.users, technicians: after.technicians, bookings: after.bookings, reviews: after.reviews },
      { users: 12, technicians: 8, bookings: 12, reviews: 1 },
    );
    assert.deepEqual(exceptions, [
      "Technician blank_rejected: REJECTED with a blank profile, status left unchanged",
      "Technician conflict: verified but REJECTED, status left unchanged",
      "Technician unverified: APPROVED but not verified, set to PENDING",
      "Users clash1, clash2: same email apart from capitals, left unchanged",
      "Booking cash_released: cash booking is COMPLETED with escrow RELEASED",
      "Booking completed_unknown: COMPLETED as escrow, but nothing shows that money was held",
      "Booking never_paid: RELEASED, but nothing shows that it was paid",
      "Booking paid_no_price: PAID without a price",
    ]);

    const technicians = await prisma.technician.findMany({ orderBy: { id: "asc" } });
    assert.deepEqual(Object.fromEntries(technicians.map((row) => [row.id, row.applicationStatus])), {
      blank: "DRAFT",
      blank_rejected: "REJECTED",
      conflict: "REJECTED",
      null_status: "PENDING",
      rejected: "REJECTED",
      unverified: "PENDING",
      verified: "APPROVED",
      waiting: "PENDING",
    });
    assert.deepEqual(technicians.find(({ id }) => id === "verified")?.skillList, ["Wiring", "Repairs"]);

    const emails = await prisma.user.findMany({ where: { id: { in: ["customer", "clash1"] } }, orderBy: { id: "asc" } });
    assert.deepEqual(emails.map(({ email }) => email), ["Same@example.com", "customer@example.com"]);

    const bookings = new Map((await prisma.booking.findMany()).map((row) => [row.id, row]));
    assert.equal(bookings.get("pending")?.paymentMethod, null);
    assert.equal(bookings.get("accepted")?.paymentMethod, null);
    assert.equal(bookings.get("cash_done")?.paymentMethod, "CASH");
    assert.equal(bookings.get("paid_none")?.escrowStatus, "HELD");
    assert.equal(bookings.get("paid")?.workDoneAt, null);

    const ledger = await prisma.ledgerEntry.findMany({ orderBy: [{ bookingId: "asc" }, { type: "asc" }] });
    assert.deepEqual(
      ledger.map(({ bookingId, type, amount }) => [bookingId, type, amount]),
      [
        ["disputed", "HOLD", 400],
        ["paid", "HOLD", 200],
        ["paid_none", "HOLD", 300],
        ["refunded", "HOLD", 600],
        ["refunded", "REFUND", 600],
        ["released", "HOLD", 500],
        ["released", "RELEASE", 500],
      ],
    );
    // 48 hours before the old deadline, which is when the customer paid.
    assert.equal(ledger.find(({ bookingId }) => bookingId === "paid")?.createdAt.toISOString(), "2026-01-01T00:00:00.000Z");
  });

  it("changes nothing the second time", async () => {
    const before = await snapshot(prisma);
    const { changes, exceptions } = await convertData(prisma, STEPS, { apply: true });
    assert.deepEqual(changes, {});
    assert.match(exceptions[0] ?? "", /^Step technicians: skipped, already applied on 20/);
    assert.equal(exceptions.length, 6);
    assert.deepEqual(await snapshot(prisma), before);
    assert.match(await runPrisma(url, "migrate", "deploy"), /No pending migrations/);
  });

  it("leaves a booking for review when the old app settled money that a provider holds", async () => {
    const { id } = await prisma.booking.create({
      data: {
        ...{ customerId: "customer", technicianId: "verified", description: "d", address: "a", priceQuoted: 100 },
        ...{ status: "COMPLETED", escrowStatus: "RELEASED", paymentMethod: "ESCROW", escrowDeadline: new Date() },
        ledgerEntries: { create: { type: "HOLD", amount: 100, provider: "simulated", reference: "r" } },
      },
    });
    const { changes, exceptions } = await convertData(prisma, ["bookings"], { apply: true });
    assert.deepEqual(changes, {});
    assert.ok(exceptions.includes(`Booking ${id}: RELEASED, but simulated may still hold the money`));
    assert.equal(await prisma.ledgerEntry.count({ where: { bookingId: id } }), 1);
  });

  it("passes the ledger check afterwards, except for the listed exceptions", async () => {
    const { exceptions } = await convertData(prisma, ["bookings"], { apply: false });
    const { problems } = await checkLedger(prisma);
    const ids = (lines: string[]) => [...new Set(lines.map((line) => line.split(":")[0]))].sort();
    assert.deepEqual(ids(problems), ids(exceptions));
  });

  it("keeps what the API decided after the conversion", async () => {
    // Rejected by the API and submitted again, with the old columns left as they were.
    await prisma.technician.update({
      where: { id: "verified" },
      data: { applicationStatus: "PENDING", skillList: [], isVerified: true },
    });
    const before = await snapshot(prisma);
    for (const apply of [false, true]) {
      const { changes } = await convertData(prisma, ["technicians"], { apply });
      assert.deepEqual(changes, {});
    }
    assert.deepEqual(await snapshot(prisma), before);
  });
});

describe("migrations", () => {
  let url: string;
  let prisma: PrismaClient;
  before(async () => {
    url = await createTestDatabase("migrations");
    prisma = new PrismaClient({ datasourceUrl: url });
  });
  after(() => prisma.$disconnect());

  it("produce exactly the schema in schema.prisma", async () => {
    // --exit-code makes any difference a failure.
    await runPrisma(
      url, "migrate", "diff", "--exit-code",
      "--from-url", url, "--to-schema-datamodel", "prisma/schema.prisma",
    );
  });

  it("date existing ID documents from the migration, and rejections from the audit log", async () => {
    const old = await createEmptyDatabase("retention_columns");
    const client = new PrismaClient({ datasourceUrl: old });
    try {
      await runSql(client, await migrationSql(BASELINE));
      await runSql(client, await migrationSql("20261223100000_api_additions"));
      await runSql(client, `
        INSERT INTO "User" ("id", "updatedAt") VALUES ('a', now()), ('b', now()), ('c', now());
        INSERT INTO "Technician" ("id", "userId", "title", "bio", "skills", "categories", "city", "area", "applicationStatus", "idDocumentKey", "updatedAt") VALUES
          ('rejected', 'a', '', '', '', '', '', '', 'REJECTED', 'key', now()),
          ('again', 'b', '', '', '', '', '', '', 'PENDING', 'key', now()),
          ('none', 'c', '', '', '', '', '', '', 'DRAFT', NULL, now());
        INSERT INTO "AuditLog" ("id", "action", "targetType", "targetId", "createdAt") VALUES
          ('1', 'technician.rejected', 'Technician', 'rejected', '2026-01-01'),
          ('2', 'technician.rejected', 'Technician', 'rejected', '2026-02-01'),
          ('3', 'technician.rejected', 'Technician', 'again', '2026-02-01');`);
      await runSql(client, await migrationSql("20261229090000_id_document_retention"));
      const row = (id: string) => client.technician.findUniqueOrThrow({ where: { id } });
      const [rejected, again, none] = [await row("rejected"), await row("again"), await row("none")];
      assert.equal(rejected.rejectedAt?.toISOString(), "2026-02-01T00:00:00.000Z");
      assert.equal(again.rejectedAt, null);
      for (const { idDocumentUploadedAt } of [rejected, again]) {
        assert.ok(idDocumentUploadedAt && Math.abs(Date.now() - idDocumentUploadedAt.getTime()) < 60_000);
      }
      assert.equal(none.idDocumentUploadedAt, null);
    } finally {
      await client.$disconnect();
    }
  });

  it("allow one HOLD and one RELEASE or REFUND per booking", async () => {
    await prisma.user.create({ data: { id: "u", technician: { create: { id: "t", title: "", bio: "", skills: "", categories: "", city: "", area: "" } } } });
    await prisma.booking.create({ data: { id: "b", customerId: "u", technicianId: "t", description: "", address: "" } });
    const add = (type: "HOLD" | "RELEASE" | "REFUND") =>
      prisma.ledgerEntry.create({ data: { bookingId: "b", type, amount: 1, provider: "test" } });
    await add("HOLD");
    await add("RELEASE");
    for (const type of ["HOLD", "RELEASE", "REFUND"] as const) await assert.rejects(add(type), { code: "P2002" });
  });
});

describe("the conversion command", () => {
  const run = (databaseUrl: string, ...args: string[]) =>
    promisify(execFile)(process.execPath, ["dist-test/src/convert-data.js", ...args], {
      env: { ...process.env, DATABASE_URL: databaseUrl },
    });

  it("refuses a database on another machine unless its host is confirmed", async () => {
    const remote = "postgresql://user:hunter2@db.example.invalid/krafta";
    for (const args of [["emails"], ["emails", "--confirm-host", "other.example"]]) {
      await assert.rejects(run(remote, ...args), (error: Error & { stderr: string }) => {
        assert.match(error.stderr, /db\.example\.invalid.*--confirm-host/);
        assert.doesNotMatch(error.stderr, /hunter2/);
        return true;
      });
    }
  });

  it("refuses unknown or missing steps", async () => {
    for (const args of [[], ["everything"], ["emails", "everything"]]) {
      await assert.rejects(run("postgresql://localhost:1/krafta", ...args), /Usage/);
    }
  });
});
