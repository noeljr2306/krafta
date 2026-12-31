import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { Body, Controller, Get, Logger, Post } from "@nestjs/common";
import { Type } from "class-transformer";
import { IsInt, IsString, ValidateNested } from "class-validator";
import request from "supertest";

import { Public } from "../src/auth/decorators.js";
import { ApiException } from "../src/errors/api-exception.js";
import { createTestApp, type TestApp } from "./support/test-app.js";

class AddressDto {
  @IsString()
  city!: string;
}

class ProbeDto {
  @IsInt()
  amount!: number;

  @ValidateNested()
  @Type(() => AddressDto)
  address!: AddressDto;
}

@Public()
@Controller("probe")
class ProbeController {
  private readonly logger = new Logger(ProbeController.name);

  @Post()
  create(@Body() body: ProbeDto) {
    return { isDto: body instanceof ProbeDto };
  }

  @Get("conflict")
  conflict() {
    throw new ApiException("INVALID_TRANSITION", "Booking is not pending", {
      from: "PAID",
    });
  }

  @Get("crash")
  crash() {
    throw new Error("internal detail");
  }

  @Get("log")
  log() {
    this.logger.log(
      { password: "hunter2", user: { refreshToken: "hunter2" } },
      "probe",
    );
  }
}

const VALID = { amount: 5000, address: { city: "Lagos" } };

// These requests never query the database, so none is created.
describe("HTTP conventions", () => {
  let test: TestApp;
  before(async () => {
    test = await createTestApp("postgresql://localhost:1/unused", [
      ProbeController,
    ]);
  });
  after(() => test.app.close());
  const api = () => request(test.app.getHttpServer());

  it("returns the shared error format for an unknown route", async () => {
    for (const path of ["/v1/nope", "/nope"]) {
      const res = await api().get(path).expect(404);
      assert.deepEqual(res.body, {
        error: {
          code: "NOT_FOUND",
          message: `Cannot GET ${path}`,
          details: {},
          requestId: res.headers["x-request-id"],
        },
      });
      assert.ok(res.body.error.requestId);
    }
  });

  it("accepts a valid body as its DTO", async () => {
    const res = await api().post("/v1/probe").send(VALID).expect(201);
    assert.deepEqual(res.body, { isDto: true });
  });

  it("rejects unknown fields, including nested ones", async () => {
    const body = {
      ...VALID,
      role: "ADMIN",
      address: { city: "Lagos", extra: 1 },
    };
    const res = await api().post("/v1/probe").send(body).expect(400);
    assert.equal(res.body.error.code, "VALIDATION_FAILED");
    assert.deepEqual(res.body.error.details.fields, {
      role: ["property role should not exist"],
      "address.extra": ["property extra should not exist"],
    });
  });

  it("lists invalid fields", async () => {
    const res = await api()
      .post("/v1/probe")
      .send({ amount: "5000", address: {} })
      .expect(400);
    assert.deepEqual(Object.keys(res.body.error.details.fields).sort(), [
      "address.city",
      "amount",
    ]);
  });

  it("handles malformed and oversized bodies", async () => {
    const malformed = await api()
      .post("/v1/probe")
      .type("json")
      .send("{")
      .expect(400);
    assert.equal(malformed.body.error.code, "VALIDATION_FAILED");
    assert.equal(
      malformed.body.error.requestId,
      malformed.headers["x-request-id"],
    );
    assert.ok(
      test.logs.some(
        (entry) => entry.requestId === malformed.headers["x-request-id"],
      ),
    );

    const oversized = await api()
      .post("/v1/probe")
      .send({ text: "x".repeat(200_000) })
      .expect(413);
    assert.equal(oversized.body.error.code, "PAYLOAD_TOO_LARGE");
  });

  it("returns the code and details of an ApiException", async () => {
    const res = await api().get("/v1/probe/conflict").expect(409);
    assert.equal(res.body.error.code, "INVALID_TRANSITION");
    assert.deepEqual(res.body.error.details, { from: "PAID" });
  });

  it("hides unexpected errors from the client but logs them", async () => {
    const res = await api().get("/v1/probe/crash").expect(500);
    assert.equal(res.body.error.code, "INTERNAL_ERROR");
    assert.doesNotMatch(res.text, /internal detail/);
    assert.match(JSON.stringify(test.logs), /internal detail/);
  });

  it("keeps a safe request ID and replaces an unsafe one", async () => {
    const kept = await api().get("/v1/nope").set("X-Request-Id", "abc-123");
    assert.equal(kept.body.error.requestId, "abc-123");
    const replaced = await api().get("/v1/nope").set("X-Request-Id", "a b{}");
    assert.match(replaced.body.error.requestId, /^[0-9a-f-]{36}$/);
  });

  it("logs the request ID and never logs secrets", async () => {
    await api()
      .get("/v1/probe/log?token=hunter2")
      .set("X-Request-Id", "log-check")
      .set("Authorization", "Bearer hunter2")
      .set("Cookie", "session=hunter2")
      .expect(200);

    const entries = test.logs.filter(
      (entry) => (entry.req as { id?: string } | undefined)?.id === "log-check",
    );
    assert.deepEqual(entries.map((entry) => entry.msg).sort(), [
      "probe",
      "request completed",
    ]);
    assert.doesNotMatch(JSON.stringify(test.logs), /hunter2/);
  });

  it("serves Swagger UI and the OpenAPI document", async () => {
    await api()
      .get("/docs")
      .redirects(1)
      .expect(200)
      .expect("Content-Type", /html/);
    const res = await api().get("/docs-json").expect(200);
    assert.ok(res.body.paths["/v1/health"].get);
    assert.ok(res.body.components.schemas.ErrorResponse);
  });

  it("hides the documentation in production unless it is turned on", async () => {
    const production = {
      ...{
        NODE_ENV: "production",
        ALLOW_SIMULATED_PAYMENTS: "true",
        WEB_IP_SIGNING_SECRET: "w".repeat(32),
      },
      ...{
        S3_SECRET_ACCESS_KEY: "not-the-example",
        RESEND_API_KEY: "unused",
        EMAIL_FROM: "unused@example.com",
      },
    };
    for (const [settings, status] of [
      [{}, 404],
      [{ API_DOCS_ENABLED: "true" }, 200],
    ] as const) {
      const { app } = await createTestApp(
        "postgresql://localhost:1/unused",
        [],
        { ...production, ...settings },
      );
      try {
        for (const path of ["/docs-json", "/docs/"]) {
          assert.equal(
            (await request(app.getHttpServer()).get(path)).status,
            status,
            path,
          );
        }
      } finally {
        await app.close();
      }
    }
  });
});
