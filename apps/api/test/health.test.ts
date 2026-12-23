import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import request from "supertest";

import { PrismaService } from "../src/prisma/prisma.service.js";
import { createTestApp, type TestApp } from "./support/test-app.js";
import { createTestDatabase } from "./support/test-database.js";

describe("GET /v1/health with a database", () => {
  let test: TestApp;
  before(async () => {
    test = await createTestApp(await createTestDatabase("health"));
  });
  after(() => test.app.close());

  it("reports ok", async () => {
    const res = await request(test.app.getHttpServer()).get("/v1/health").expect(200);
    assert.deepEqual(res.body, { status: "ok" });
  });

  it("runs against a database that has the schema", async () => {
    assert.equal(await test.app.get(PrismaService).user.count(), 0);
  });
});

describe("GET /v1/health without a database", () => {
  let test: TestApp;
  before(async () => {
    test = await createTestApp("postgresql://krafta:hunter2@localhost:1/krafta");
  });
  after(() => test.app.close());

  it("still starts, and reports the database as unavailable", async () => {
    const res = await request(test.app.getHttpServer()).get("/v1/health").expect(503);
    assert.equal(res.body.error.code, "SERVICE_UNAVAILABLE");
    assert.doesNotMatch(JSON.stringify([res.body, test.logs]), /hunter2/);
  });
});
