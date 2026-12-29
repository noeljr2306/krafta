import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, describe, it, mock } from "node:test";

import type { Prisma } from "@prisma/client";

import { ObjectStore } from "../src/files/object-store.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { IdRetentionJob } from "../src/technicians/id-retention.job.js";
import { createTestApp, type TestApp } from "./support/test-app.js";
import { createTestDatabase } from "./support/test-database.js";
import { createTestBucket, deleteTestFiles, JPEG } from "./support/test-storage.js";

const DAY = 24 * 60 * 60 * 1000;
const ago = (days: number) => new Date(Date.now() - days * DAY);

describe("ID document retention", () => {
  let test: TestApp;
  let off: TestApp;
  let prisma: PrismaService;
  let store: ObjectStore;
  let job: IdRetentionJob;
  before(async () => {
    const [url] = await Promise.all([createTestDatabase("id_retention"), createTestBucket()]);
    [test, off] = await Promise.all([createTestApp(url, [], { ID_RETENTION_ENABLED: "true" }), createTestApp(url)]);
    prisma = test.app.get(PrismaService);
    store = test.app.get(ObjectStore);
    job = test.app.get(IdRetentionJob);
  });
  afterEach(async () => {
    mock.restoreAll();
    await deleteTestFiles(prisma, store);
    await prisma.technician.deleteMany();
  });
  after(() => Promise.all([test.app.close(), off.app.close()]));

  /** A profile with a real file in the bucket. */
  async function add(data: Partial<Prisma.TechnicianUncheckedCreateInput>, deactivatedAt?: Date) {
    const idDocumentKey = `id-documents/${randomUUID()}.jpg`;
    await store.put(idDocumentKey, JPEG, "image/jpeg");
    const blank = { title: "", bio: "", skills: "", categories: "", city: "", area: "" };
    const { id: userId } = await prisma.user.create({ data: { role: "PROFESSIONAL", deactivatedAt } });
    const { id } = await prisma.technician.create({ data: { ...blank, userId, idDocumentKey, ...data } });
    return { id, key: idDocumentKey };
  }
  const row = (id: string) => prisma.technician.findUniqueOrThrow({ where: { id } });
  const gone = (key: string) => assert.rejects(store.get(key), { name: "NoSuchKey" });
  const expired = { applicationStatus: "DRAFT", idDocumentUploadedAt: ago(91) } as const;

  it("deletes what the rule names, and keeps the rest", async () => {
    const old = { idDocumentUploadedAt: ago(500) };
    const remove = {
      never_submitted: await add(expired),
      rejected: await add({ applicationStatus: "REJECTED", ...old, rejectedAt: ago(91) }),
      rejected_by_old_app: await add({ applicationStatus: "REJECTED", idDocumentUploadedAt: ago(91), idDocument: "old copy" }),
      account_deactivated: await add({ applicationStatus: "APPROVED", ...old }, ago(367)),
    };
    const keep = [
      await add({ applicationStatus: "DRAFT", idDocumentUploadedAt: ago(89) }),
      await add({ applicationStatus: "DRAFT" }),
      await add({ applicationStatus: "REJECTED", ...old, rejectedAt: ago(89) }),
      // Uploaded again after the rejection, but not submitted yet.
      await add({ applicationStatus: "REJECTED", idDocumentUploadedAt: ago(1), rejectedAt: ago(200) }),
      await add({ applicationStatus: "PENDING", ...old }),
      await add({ applicationStatus: "APPROVED", ...old }),
      await add({ applicationStatus: "APPROVED", ...old }, ago(360)),
    ];

    await off.app.get(IdRetentionJob).run();
    for (const { key } of Object.values(remove)) assert.ok(await store.get(key));

    await job.run();
    for (const [reason, { id, key }] of Object.entries(remove)) {
      await gone(key);
      const { idDocumentKey, idDocumentUploadedAt, idDocument } = await row(id);
      assert.deepEqual([idDocumentKey, idDocumentUploadedAt, idDocument], [null, null, null]);
      const audit = await prisma.auditLog.findMany({ where: { targetId: id } });
      assert.deepEqual(
        audit.map(({ actorId, action, details }) => [actorId, action, details]),
        [[null, "technician.id_document_deleted", { reason: reason.replace("_by_old_app", "") }]],
      );
    }
    for (const { id, key } of keep) {
      assert.equal((await row(id)).idDocumentKey, key);
      assert.ok(await store.get(key));
    }
    assert.deepEqual(await job.deleteExpired(), { deleted: 0, failed: 0 });
  });

  it("changes nothing when the store fails, carries on, and tries again", async () => {
    const [broken, working] = [await add(expired), await add(expired)];
    const original = store.delete.bind(store);
    const failing = mock.method(store, "delete", (key: string) =>
      key === broken.key ? Promise.reject(new Error("down")) : original(key),
    );
    assert.deepEqual(await job.deleteExpired(), { deleted: 1, failed: 1 });
    assert.equal((await row(broken.id)).idDocumentKey, broken.key);
    assert.equal(await prisma.auditLog.count({ where: { targetId: broken.id } }), 0);
    await gone(working.key);
    failing.mock.restore();
    assert.deepEqual(await job.deleteExpired(), { deleted: 1, failed: 0 });
    await gone(broken.key);
  });

  it("deletes once when two copies run together", async () => {
    const { id, key } = await add(expired);
    const results = await Promise.all([job.deleteExpired(), off.app.get(IdRetentionJob).deleteExpired()]);
    assert.equal(results.reduce((sum, { deleted }) => sum + deleted, 0), 1);
    assert.equal(results.reduce((sum, { failed }) => sum + failed, 0), 0);
    assert.equal(await prisma.auditLog.count({ where: { targetId: id } }), 1);
    await gone(key);
  });

  it("leaves a profile that was submitted after the job found it", async () => {
    const first = await add({ ...expired, id: "a" });
    const submitted = await add({ ...expired, id: "b" });
    const original = store.delete.bind(store);
    // Both were found. The second is submitted while the first is being deleted.
    const deletions = mock.method(store, "delete", async (key: string) => {
      await prisma.technician.update({ where: { id: submitted.id }, data: { applicationStatus: "PENDING" } });
      await original(key);
    });
    assert.deepEqual(await job.deleteExpired(), { deleted: 1, failed: 0 });
    assert.deepEqual(deletions.mock.calls.map(({ arguments: [key] }) => key), [first.key]);
    assert.equal((await row(submitted.id)).idDocumentKey, submitted.key);
    assert.ok(await store.get(submitted.key));
  });
});
