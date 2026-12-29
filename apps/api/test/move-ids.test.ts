import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { PrismaClient } from "@prisma/client";

import { moveIds } from "../src/files/move-ids.js";
import { ObjectStore } from "../src/files/object-store.js";
import { createTestDatabase } from "./support/test-database.js";
import { createTestBucket, deleteTestFiles, JPEG, PDF, PNG, TEST_STORAGE } from "./support/test-storage.js";

const SCRIPT = fileURLToPath(new URL("../src/move-ids.js", import.meta.url));
const dataUrl = (file: Buffer, type = "image/jpeg") => `data:${type};base64,${file.toString("base64")}`;

describe("ids:move", () => {
  let databaseUrl: string;
  let prisma: PrismaClient;
  let store: ObjectStore;
  before(async () => {
    [databaseUrl] = await Promise.all([createTestDatabase("move_ids"), createTestBucket()]);
    prisma = new PrismaClient({ datasourceUrl: databaseUrl });
    store = new ObjectStore(TEST_STORAGE);
  });
  beforeEach(async () => {
    await deleteTestFiles(prisma, store);
    await prisma.auditLog.deleteMany();
    await prisma.technician.deleteMany();
    await prisma.user.deleteMany();
  });
  after(async () => {
    await deleteTestFiles(prisma, store);
    store.close();
    await prisma.$disconnect();
  });

  async function addTechnician(id: string, idDocument: string | null, idDocumentKey?: string): Promise<void> {
    const profile = { title: "", bio: "", skills: "", categories: "", city: "", area: "" };
    await prisma.user.create({ data: { technician: { create: { ...profile, id, idDocument, idDocumentKey } } } });
  }
  const row = (id: string) => prisma.technician.findUniqueOrThrow({ where: { id } });
  /** The real store with one method replaced. */
  const storeWith = (changes: Partial<Pick<ObjectStore, "put" | "get" | "delete">>) => ({
    put: store.put.bind(store),
    get: store.get.bind(store),
    delete: store.delete.bind(store),
    ...changes,
  });

  it("saves and uploads nothing in a dry run", async () => {
    await addTechnician("a", dataUrl(JPEG));
    await addTechnician("b", "not an image");
    const never = () => Promise.reject(new Error("The store was used"));
    const report = await moveIds(prisma, { put: never, get: never, delete: never }, { apply: false });
    assert.deepEqual(report, {
      found: 2,
      moved: 1,
      exceptions: ["Technician b: not valid base64"],
      failures: [],
    });
    const { idDocument, idDocumentKey } = await row("a");
    assert.deepEqual([idDocument, idDocumentKey], [dataUrl(JPEG), null]);
  });

  it("moves valid IDs, lists the others, and changes nothing the second time", async () => {
    const large = Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024, 7)]);
    await addTechnician("a", dataUrl(JPEG));
    await addTechnician("b", PDF.toString("base64"));
    // The declared type is wrong, and it is over the upload limit.
    await addTechnician("c", dataUrl(large, "text/plain"));
    await addTechnician("d", dataUrl(Buffer.from("plain text!!"), "image/png"));
    await addTechnician("e", null);
    await addTechnician("f", dataUrl(JPEG), "other/key.jpg");

    const report = await moveIds(prisma, store, { apply: true });
    assert.deepEqual(report, {
      found: 5,
      moved: 3,
      exceptions: [
        "Technician d: not a JPEG, PNG or PDF",
        "Technician f: already has a file in the bucket, base64 ID left unchanged",
      ],
      failures: [],
    });
    for (const [id, file, extension] of [["a", JPEG, "jpg"], ["b", PDF, "pdf"], ["c", large, "png"]] as const) {
      const { idDocument, idDocumentKey } = await row(id);
      assert.equal(idDocument, null);
      assert.ok(idDocumentKey);
      assert.ok(idDocumentKey.endsWith(`.${extension}`));
      assert.ok((await store.get(idDocumentKey)).equals(file));
    }
    for (const id of ["d", "f"]) assert.ok((await row(id)).idDocument);
    assert.equal(await prisma.auditLog.count({ where: { action: "technician.id_document_moved" } }), 3);

    const before = await prisma.technician.findMany({ orderBy: { id: "asc" } });
    const again = await moveIds(prisma, store, { apply: true });
    assert.deepEqual([again.found, again.moved, again.exceptions.length], [2, 0, 2]);
    assert.deepEqual(await prisma.technician.findMany({ orderBy: { id: "asc" } }), before);
  });

  it("keeps the column when the stored file differs", async () => {
    await addTechnician("a", dataUrl(JPEG));
    const report = await moveIds(prisma, storeWith({ get: () => Promise.resolve(JPEG.subarray(1)) }), { apply: true });
    assert.deepEqual([report.moved, report.exceptions.length], [0, 1]);
    const { idDocument, idDocumentKey } = await row("a");
    assert.deepEqual([idDocument, idDocumentKey], [dataUrl(JPEG), null]);
    assert.equal((await moveIds(prisma, store, { apply: true })).moved, 1);
  });

  it("continues after an interruption, reusing the same key", async () => {
    await addTechnician("a", dataUrl(JPEG));
    await addTechnician("b", dataUrl(PNG));
    const keys: string[] = [];
    const put = async (...args: Parameters<ObjectStore["put"]>) => {
      keys.push(args[0]);
      await store.put(...args);
    };
    // Uploaded, but stopped before the row was changed.
    const get = (key: string) => (key.endsWith(".jpg") ? Promise.reject(new Error("lost")) : store.get(key));
    const first = await moveIds(prisma, storeWith({ put, get }), { apply: true });
    assert.deepEqual([first.moved, first.failures], [1, [`Technician a: Error, may have left a copy at ${keys[0]}`]]);
    assert.equal((await row("a")).idDocument, dataUrl(JPEG));

    const second = await moveIds(prisma, storeWith({ put }), { apply: true });
    assert.deepEqual([second.found, second.moved, second.failures], [1, 1, []]);
    assert.equal(keys.length, 3);
    assert.equal(keys[2], keys[0]);
    assert.equal((await row("a")).idDocumentKey, keys[0]);
  });

  it("does not overwrite an ID uploaded meanwhile, and removes its own copy", async () => {
    await addTechnician("a", dataUrl(JPEG));
    let key = "";
    const put = async (...args: Parameters<ObjectStore["put"]>) => {
      key = args[0];
      await store.put(...args);
      await prisma.technician.update({ where: { id: "a" }, data: { idDocument: null, idDocumentKey: "new.png" } });
    };
    const report = await moveIds(prisma, storeWith({ put }), { apply: true });
    assert.deepEqual([report.moved, report.exceptions.length], [0, 1]);
    assert.equal((await row("a")).idDocumentKey, "new.png");
    await assert.rejects(store.get(key), { name: "NoSuchKey" });
  });

  it("can run twice at the same time", async () => {
    for (const id of ["a", "b", "c", "d"]) await addTechnician(id, dataUrl(PDF));
    const reports = await Promise.all([1, 2].map(() => moveIds(prisma, store, { apply: true })));
    assert.equal(reports.reduce((sum, { moved }) => sum + moved, 0), 4);
    for (const id of ["a", "b", "c", "d"]) {
      const { idDocument, idDocumentKey } = await row(id);
      assert.equal(idDocument, null);
      assert.ok((await store.get(idDocumentKey ?? "")).equals(PDF));
    }
    assert.equal(await prisma.auditLog.count(), 4);
  });

  describe("command", () => {
    async function run(args: string[], env: Record<string, string> = {}): Promise<{ status: number; output: string }> {
      return new Promise((resolve) => {
        const options = {
          // Another working directory, so that a developer's .env is not read.
          cwd: tmpdir(),
          env: { PATH: process.env.PATH, DATABASE_URL: databaseUrl, ...TEST_STORAGE, ...env },
        };
        const child = execFile(process.execPath, [SCRIPT, ...args], options, (_error, stdout, stderr) =>
          resolve({ status: child.exitCode ?? -1, output: stdout + stderr }),
        );
      });
    }

    it("only saves with --apply, and never prints a document", async () => {
      await addTechnician("a", dataUrl(JPEG));
      await addTechnician("b", "c2VjcmV0IHRleHQh");
      const dry = await run([]);
      assert.equal(dry.status, 0, dry.output);
      assert.match(dry.output, /Dry run, nothing saved[^]*Would move: 1/);
      assert.ok((await row("a")).idDocument);

      const applied = await run(["--apply"]);
      assert.equal(applied.status, 0, applied.output);
      assert.match(applied.output, /Applied[^]*Moved: 1[^]*Technician b/);
      assert.doesNotMatch(applied.output, /c2VjcmV0|secret/);
      assert.equal((await row("a")).idDocument, null);
    });

    it("fails when the store cannot be reached, and leaves the row", async () => {
      await addTechnician("a", dataUrl(JPEG));
      const { status, output } = await run(["--apply"], { S3_ENDPOINT: "http://localhost:1" });
      assert.equal(status, 1, output);
      assert.match(output, /Failed, run again to retry: 1/);
      assert.equal((await row("a")).idDocument, dataUrl(JPEG));
    });

    it("needs each remote host confirmed, and the store settings", async () => {
      const remote = {
        DATABASE_URL: "postgresql://u:hunter2@db.example.invalid/krafta",
        S3_ENDPOINT: "https://files.example.invalid",
      };
      const [both, one, missing] = await Promise.all([
        run(["--apply"], remote),
        run(["--apply", "--confirm-host", "db.example.invalid"], remote),
        run([], { S3_BUCKET: "" }),
      ]);
      assert.deepEqual([both.status, one.status, missing.status], [1, 1, 1]);
      assert.match(both.output, /db\.example\.invalid, files\.example\.invalid.*--confirm-host/);
      assert.match(one.output, /this machine: files\.example\.invalid/);
      assert.match(missing.output, /S3_BUCKET is required/);
      for (const { output } of [both, one, missing]) assert.doesNotMatch(output, /hunter2|local-secret/);
    });
  });
});
