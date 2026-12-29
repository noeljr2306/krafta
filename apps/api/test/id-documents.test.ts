import assert from "node:assert/strict";
import { after, before, describe, it, mock } from "node:test";

import { PrismaClient } from "@prisma/client";
import request, { type Response } from "supertest";

import { ObjectStore } from "../src/files/object-store.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { type SignedIn, signUp } from "./support/accounts.js";
import { createTestApp, type TestApp } from "./support/test-app.js";
import { createTestDatabase } from "./support/test-database.js";
import { createTestBucket, deleteTestFiles, JPEG, PDF, PNG, TEST_STORAGE } from "./support/test-storage.js";

const UPLOAD = "technicians/me/id-document";
const MAX_BYTES = 5 * 1024 * 1024;

describe("ID documents", () => {
  let databaseUrl: string;
  let test: TestApp;
  let prisma: PrismaService;
  let store: ObjectStore;
  let admin: SignedIn;
  let customer: SignedIn;
  before(async () => {
    [databaseUrl] = await Promise.all([createTestDatabase("id_documents"), createTestBucket()]);
    test = await createTestApp(databaseUrl);
    prisma = test.app.get(PrismaService);
    store = test.app.get(ObjectStore);
    [admin, customer] = await Promise.all([
      signUp(test, "admin@example.com", "ADMIN"),
      signUp(test, "customer@example.com"),
    ]);
  });
  after(async () => {
    await deleteTestFiles(prisma, store);
    await test.app.close();
  });

  let count = 0;
  const newPro = () => signUp(test, `pro${++count}@example.com`, "PROFESSIONAL");

  async function send(user: SignedIn, method: "get" | "patch" | "post", path: string, body?: object): Promise<Response> {
    return request(test.app.getHttpServer())[method](`/v1/${path}`).auth(user.accessToken, { type: "bearer" }).send(body);
  }
  async function upload(user: SignedIn, file: Buffer, filename = "id.jpg", contentType = "image/jpeg"): Promise<Response> {
    return request(test.app.getHttpServer())
      .post(`/v1/${UPLOAD}`)
      .auth(user.accessToken, { type: "bearer" })
      .attach("file", file, { filename, contentType });
  }
  const row = (user: SignedIn) => prisma.technician.findUniqueOrThrow({ where: { userId: user.userId } });
  const auditOf = (targetId: string) =>
    prisma.auditLog.findMany({ where: { targetId }, orderBy: { createdAt: "asc" } });

  async function keyOf(user: SignedIn): Promise<string> {
    const { idDocumentKey } = await row(user);
    assert.ok(idDocumentKey);
    return idDocumentKey;
  }
  /** A profile waiting for review. Returns its technician ID. */
  async function pending(user: SignedIn): Promise<string> {
    const profile = { title: "Plumber", bio: "Leaks", categories: ["Plumbing"], city: "Lagos", area: "Yaba" };
    assert.equal((await send(user, "patch", "technicians/me", profile)).status, 200);
    assert.equal((await upload(user, JPEG)).status, 200);
    const res = await send(user, "post", "technicians/me/submit");
    assert.equal(res.body.status, "PENDING", res.text);
    return res.body.id as string;
  }

  it("goes from DRAFT to APPROVED, and opens the file only through the signed URL", async () => {
    const pro = await newPro();
    assert.equal((await send(pro, "get", "technicians/me")).body.status, "DRAFT");
    const id = await pending(pro);
    assert.equal((await send(customer, "get", `technicians/${id}`)).status, 404);

    const link = await send(admin, "get", `admin/technicians/${id}/id-document`);
    assert.equal(link.status, 200, link.text);
    assert.equal(link.headers["cache-control"], "no-store");
    const file = await fetch(link.body.url as string);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get("content-type"), "image/jpeg");
    assert.match(file.headers.get("cache-control") ?? "", /no-store/);
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), JPEG);

    const approved = await send(admin, "post", `admin/technicians/${id}/approve`);
    assert.equal(approved.status, 200, approved.text);
    assert.deepEqual(approved.body, { id, status: "APPROVED", rejectionReason: null });

    const shown = await send(customer, "get", `technicians/${id}`);
    assert.equal(shown.status, 200);
    const own = await send(pro, "get", "technicians/me");
    for (const { text } of [shown, own]) assert.doesNotMatch(text, /id-documents|idDocumentKey/);

    const audit = await auditOf(id);
    assert.deepEqual(
      audit.map(({ action, actorId }) => [action, actorId]),
      [["technician.id_document_viewed", admin.userId], ["technician.approved", admin.userId]],
    );
    assert.doesNotMatch(JSON.stringify([audit, test.logs]), /X-Amz-Signature/);
  });

  it("refuses the file without a signature, with a changed one, and after it expires", async () => {
    const pro = await newPro();
    await upload(pro, JPEG);
    const key = await keyOf(pro);
    const plain = `${TEST_STORAGE.S3_ENDPOINT}/${TEST_STORAGE.S3_BUCKET}/${key}`;
    const { id } = await row(pro);
    const { url, expiresAt } = (await send(admin, "get", `admin/technicians/${id}/id-document`)).body as {
      url: string;
      expiresAt: string;
    };
    assert.equal(new URL(url).searchParams.get("X-Amz-Expires"), "300");
    const seconds = (Date.parse(expiresAt) - Date.now()) / 1000;
    assert.ok(seconds > 280 && seconds <= 300);

    const changed = new URL(url);
    changed.searchParams.set("X-Amz-Expires", "604800");
    const short = await store.signedUrl(key, "image/jpeg", 1);
    assert.equal((await fetch(short)).status, 200);
    await new Promise((resolve) => setTimeout(resolve, 2500));
    for (const refused of [plain, changed.href, short]) {
      const res = await fetch(refused);
      await res.arrayBuffer();
      assert.equal(res.status, 403, refused);
    }
  });

  it("records every link, and does nothing that cannot be recorded", async () => {
    const pro = await newPro();
    const id = await pending(pro);
    const path = `admin/technicians/${id}/id-document`;
    await send(admin, "get", path);
    assert.equal((await send(admin, "get", path)).body.contentType, "image/jpeg");
    assert.equal((await auditOf(id)).length, 2);

    await prisma.$executeRaw`ALTER TABLE "AuditLog" ADD CONSTRAINT refuse_all CHECK (false) NOT VALID`;
    try {
      const res = await send(admin, "get", path);
      assert.equal(res.status, 500);
      assert.doesNotMatch(res.text, /X-Amz/);
      assert.equal((await send(admin, "post", `admin/technicians/${id}/approve`)).status, 500);
    } finally {
      await prisma.$executeRaw`ALTER TABLE "AuditLog" DROP CONSTRAINT refuse_all`;
    }
    assert.equal((await row(pro)).applicationStatus, "PENDING");
  });

  it("accepts files by content and refuses renamed ones", async () => {
    const pro = await newPro();
    const refused = [
      Buffer.from("MZ this is a program"),
      Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
      Buffer.from("GIF89a"),
      Buffer.from([0xff, 0xd8]),
      Buffer.alloc(0),
    ];
    for (const file of refused) {
      const res = await upload(pro, file);
      assert.equal(res.status, 400, res.text);
      assert.deepEqual(res.body.error.details.fields, { file: ["file must be a JPEG, PNG or PDF"] });
    }
    assert.equal((await row(pro)).idDocumentKey, null);

    for (const [file, extension] of [[JPEG, "jpg"], [PNG, "png"], [PDF, "pdf"]] as const) {
      // A wrong name and type do not matter either.
      const res = await upload(pro, file, "../../x.exe", "application/octet-stream");
      assert.equal(res.status, 200, res.text);
      assert.ok(!(res.body.missingFields as string[]).includes("idDocument"));
      assert.match(await keyOf(pro), new RegExp(`^id-documents/[0-9a-f-]{36}\\.${extension}$`));
    }
  });

  it("accepts 5 MB and refuses more", async () => {
    const pro = await newPro();
    const sized = (bytes: number) => Buffer.concat([JPEG, Buffer.alloc(bytes - JPEG.length)]);
    assert.equal((await upload(pro, sized(MAX_BYTES))).status, 200);
    const key = await keyOf(pro);
    const res = await upload(pro, sized(MAX_BYTES + 1));
    assert.equal(res.status, 413, res.text);
    assert.equal(res.body.error.code, "PAYLOAD_TOO_LARGE");
    assert.equal(await keyOf(pro), key);
  });

  it("refuses a missing file, another field name, extra fields and two files", async () => {
    const pro = await newPro();
    const post = () => request(test.app.getHttpServer()).post(`/v1/${UPLOAD}`).auth(pro.accessToken, { type: "bearer" });
    const responses = [
      await post(),
      await post().send({ file: "x" }),
      await post().attach("other", JPEG, "id.jpg"),
      await post().field("technicianId", "someone-else").attach("file", JPEG, "id.jpg"),
      await post().attach("file", JPEG, "a.jpg").attach("file", JPEG, "b.jpg"),
    ];
    for (const res of responses) {
      assert.equal(res.status, 400, res.text);
      assert.equal(res.body.error.code, "VALIDATION_FAILED");
    }
    assert.equal((await row(pro)).idDocumentKey, null);
  });

  it("deletes the old file and the old app's copy when replaced, also with parallel uploads", async () => {
    const pro = await newPro();
    await prisma.technician.update({ where: { userId: pro.userId }, data: { idDocument: "old" } });
    const put = mock.method(store, "put");
    try {
      await upload(pro, JPEG);
      const results = await Promise.all([PNG, PDF, JPEG].map((file) => upload(pro, file)));
      assert.deepEqual(results.map(({ status }) => status), [200, 200, 200]);
      const kept = await keyOf(pro);
      const keys = put.mock.calls.map(({ arguments: [key] }) => key);
      assert.equal(keys.length, 4);
      for (const key of keys) {
        if (key === kept) assert.ok((await store.get(key)).length > 0);
        else await assert.rejects(store.get(key), { name: "NoSuchKey" });
      }
    } finally {
      put.mock.restore();
    }
    assert.equal((await row(pro)).idDocument, null);
  });

  it("cannot be replaced while under review or once approved, but can after a rejection", async () => {
    const pro = await newPro();
    const id = await pending(pro);
    const key = await keyOf(pro);
    assert.equal((await upload(pro, PNG)).body.error.code, "INVALID_TRANSITION");

    const rejected = await send(admin, "post", `admin/technicians/${id}/reject`, { reason: " Blurred photo " });
    assert.equal(rejected.status, 200, rejected.text);
    assert.deepEqual(rejected.body, { id, status: "REJECTED", rejectionReason: "Blurred photo" });
    assert.equal((await send(pro, "get", "technicians/me")).body.rejectionReason, "Blurred photo");
    const [entry] = await auditOf(id);
    assert.deepEqual([entry?.action, entry?.details], ["technician.rejected", { reason: "Blurred photo" }]);

    assert.equal((await upload(pro, PNG)).status, 200);
    await assert.rejects(store.get(key), { name: "NoSuchKey" });
    assert.equal((await send(pro, "post", "technicians/me/submit")).body.status, "PENDING");
    assert.equal((await send(admin, "post", `admin/technicians/${id}/approve`)).status, 200);
    assert.equal((await upload(pro, PNG)).body.error.code, "INVALID_TRANSITION");
  });

  it("discards an upload when the profile is submitted meanwhile", async () => {
    const pro = await newPro();
    await upload(pro, JPEG);
    const key = await keyOf(pro);
    const original = store.put.bind(store);
    let late = "";
    const put = mock.method(store, "put", async (...args: Parameters<ObjectStore["put"]>) => {
      late = args[0];
      await original(...args);
      await prisma.technician.update({ where: { userId: pro.userId }, data: { applicationStatus: "PENDING" } });
    });
    try {
      assert.equal((await upload(pro, PNG)).body.error.code, "INVALID_TRANSITION");
    } finally {
      put.mock.restore();
    }
    assert.equal(await keyOf(pro), key);
    await assert.rejects(store.get(late), { name: "NoSuchKey" });
  });

  it("keeps the old file when the store is down, and answers 503", async () => {
    const pro = await newPro();
    await upload(pro, JPEG);
    const key = await keyOf(pro);
    const put = mock.method(store, "put", () => Promise.reject(new Error("secret-host refused")));
    try {
      const res = await upload(pro, PNG);
      assert.equal(res.status, 503);
      assert.equal(res.body.error.code, "SERVICE_UNAVAILABLE");
      assert.doesNotMatch(res.text, /secret-host/);
    } finally {
      put.mock.restore();
    }
    assert.equal(await keyOf(pro), key);
    assert.deepEqual(await store.get(key), JPEG);
  });

  it("removes an upload that the store saved without answering", async () => {
    const pro = await newPro();
    const original = store.put.bind(store);
    let lost = "";
    const put = mock.method(store, "put", async (...args: Parameters<ObjectStore["put"]>) => {
      lost = args[0];
      await original(...args);
      throw new Error("timed out");
    });
    try {
      assert.equal((await upload(pro, JPEG)).status, 503);
    } finally {
      put.mock.restore();
    }
    assert.equal((await row(pro)).idDocumentKey, null);
    await assert.rejects(store.get(lost), { name: "NoSuchKey" });
  });

  it("refuses to submit when the ID is deleted meanwhile", async () => {
    const pro = await newPro();
    const profile = { title: "Plumber", bio: "Leaks", categories: ["Plumbing"], city: "Lagos", area: "Yaba" };
    await send(pro, "patch", "technicians/me", profile);
    await upload(pro, JPEG);
    const { id } = await row(pro);
    const other = new PrismaClient({ datasourceUrl: databaseUrl });
    try {
      let submitting: Promise<Response> | undefined;
      // As the retention job does: the row is locked, and submitting waits for it after reading the old values.
      await other.$transaction(async (tx) => {
        await tx.technician.update({ where: { id }, data: { idDocumentKey: null, idDocumentUploadedAt: null } });
        submitting = send(pro, "post", "technicians/me/submit");
        for (const deadline = Date.now() + 4_000; ; ) {
          await tx.$executeRaw`SELECT pg_stat_clear_snapshot()`;
          const [waiting] = await tx.$queryRaw<{ count: number }[]>`
            SELECT count(*)::int AS count FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`;
          if (waiting?.count === 1) break;
          assert.ok(Date.now() < deadline, "submitting should be waiting for the row");
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      });
      const res = await submitting;
      assert.equal(res?.body.error?.code, "PROFILE_INCOMPLETE", res?.text);
      assert.deepEqual(res.body.error.details, { missingFields: ["idDocument"] });
    } finally {
      await other.$disconnect();
    }
    assert.equal((await row(pro)).applicationStatus, "DRAFT");
  });

  it("decides a pending profile once", async () => {
    const pro = await newPro();
    const { id: draft } = await row(pro);
    const approve = (id: string) => send(admin, "post", `admin/technicians/${id}/approve`);
    const reject = (id: string) => send(admin, "post", `admin/technicians/${id}/reject`, { reason: "No" });
    for (const decide of [approve, reject]) assert.equal((await decide(draft)).body.error.code, "INVALID_TRANSITION");

    const id = await pending(pro);
    const results = await Promise.all([approve(id), reject(id), approve(id), reject(id)]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409, 409, 409]);
    const audit = await auditOf(id);
    assert.equal(audit.length, 1);
    const { applicationStatus } = await row(pro);
    assert.equal(audit[0]?.action, `technician.${applicationStatus.toLowerCase()}`);
  });

  it("refuses to approve an incomplete profile, and needs a reason to reject", async () => {
    const pro = await newPro();
    const { id } = await prisma.technician.update({
      where: { userId: pro.userId },
      data: { applicationStatus: "PENDING", title: "Plumber", bio: "x", city: "Lagos", area: "Yaba", categoryList: ["Plumbing"] },
    });
    const res = await send(admin, "post", `admin/technicians/${id}/approve`);
    assert.equal(res.body.error.code, "PROFILE_INCOMPLETE");
    assert.deepEqual(res.body.error.details, { missingFields: ["idDocument"] });
    for (const reason of [undefined, "", "  ", null, 5, "x".repeat(501)]) {
      const refused = await send(admin, "post", `admin/technicians/${id}/reject`, { reason });
      assert.equal(refused.status, 400, refused.text);
    }
    assert.equal((await row(pro)).applicationStatus, "PENDING");
    assert.equal((await auditOf(id)).length, 0);
  });

  it("answers 404 for an unknown professional or a missing document", async () => {
    const { id } = await row(await newPro());
    assert.equal((await send(admin, "get", `admin/technicians/${id}/id-document`)).status, 404);
    for (const unknown of ["nobody", "a%00b"]) {
      assert.equal((await send(admin, "get", `admin/technicians/${unknown}/id-document`)).status, 404);
      assert.equal((await send(admin, "post", `admin/technicians/${unknown}/approve`)).status, 404);
    }
  });

  it("refuses every other user", async () => {
    const [owner, other] = [await newPro(), await newPro()];
    const id = await pending(owner);
    const key = await keyOf(owner);
    const adminRoutes = [
      ["get", `admin/technicians/${id}/id-document`],
      ["post", `admin/technicians/${id}/approve`],
      ["post", `admin/technicians/${id}/reject`],
    ] as const;
    for (const [method, path] of adminRoutes) {
      assert.equal((await request(test.app.getHttpServer())[method](`/v1/${path}`)).status, 401);
      for (const user of [owner, other, customer]) {
        assert.equal((await send(user, method, path, { reason: "x" })).body.error.code, "FORBIDDEN", path);
      }
    }
    assert.equal((await request(test.app.getHttpServer()).post(`/v1/${UPLOAD}`)).status, 401);
    for (const user of [customer, admin]) assert.equal((await send(user, "post", UPLOAD)).status, 403);
    // Another professional's upload only ever reaches their own profile.
    assert.equal((await upload(other, PNG)).status, 200);
    assert.equal(await keyOf(owner), key);
    assert.equal((await row(owner)).applicationStatus, "PENDING");
    assert.equal((await auditOf(id)).length, 0);
  });
});
