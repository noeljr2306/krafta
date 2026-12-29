import "reflect-metadata";

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";

import { Controller, Get, Logger } from "@nestjs/common";
import * as Sentry from "@sentry/node";
import request from "supertest";

import { Public } from "../src/auth/decorators.js";
import type { Env } from "../src/config/env.js";
import { ApiException } from "../src/errors/api-exception.js";
import { startErrorReporting } from "../src/logging/error-reporting.js";
import { createTestApp, type TestApp } from "./support/test-app.js";

@Public()
@Controller("probe")
class ProbeController {
  private readonly logger = new Logger(ProbeController.name);

  @Get("crash")
  crash() {
    throw new Error("Key (email)=(ada@private.example) already exists");
  }

  @Get("refused")
  refused() {
    throw new ApiException("PAYMENT_PROVIDER_ERROR", "Not paid");
  }

  @Get("logged")
  logged() {
    this.logger.warn({ err: new Error("only a warning") }, "Careful");
    this.logger.error({ key: "id-documents/hunter2", password: "hunter2", operation: "hold" }, "Look at this");
  }
}

describe("error reporting", () => {
  let test: TestApp;
  let sent: string[];
  before(async () => {
    test = await createTestApp("postgresql://localhost:1/unused", [ProbeController]);
  });
  beforeEach(() => {
    sent = [];
  });
  after(async () => {
    await test.app.close();
    await Sentry.close();
  });

  const start = (SENTRY_DSN?: string) =>
    startErrorReporting({ SENTRY_DSN, SENTRY_ENVIRONMENT: "staging" } as Env, (options) =>
      Sentry.createTransport(options, ({ body }) => {
        sent.push(typeof body === "string" ? body : Buffer.from(body).toString());
        return Promise.resolve({ statusCode: 200 });
      }),
    );
  const get = async (path: string) => {
    const res = await request(test.app.getHttpServer())
      .get(`/v1/probe/${path}?token=hunter2`)
      .set({ Authorization: "Bearer hunter2", Cookie: "session=hunter2", "X-Request-Id": "report-check" });
    await Sentry.flush(2_000);
    return res;
  };

  // First, because Sentry stays on once it has started.
  it("is off without SENTRY_DSN", async () => {
    start();
    assert.equal(Sentry.isInitialized(), false);
    assert.equal((await get("crash")).status, 500);
    assert.deepEqual(sent, []);
  });

  it("sends an unexpected error once, with its route and request ID and nothing private", async () => {
    start("https://public@sentry.example/1");
    await get("crash");
    assert.equal(sent.length, 1, sent.join("\n"));
    const [body = ""] = sent;
    for (const part of ["already exists", "[email]", "report-check", "/v1/probe/crash", '"environment":"staging"']) {
      assert.ok(body.includes(part), `${part}: ${body}`);
    }
    assert.doesNotMatch(body, /hunter2|private\.example|server_name|ip_address|"request"|"user"/);
  });

  it("sends errors that a service logs, but only the listed fields, and no warnings", async () => {
    await get("logged");
    assert.equal(sent.length, 1, sent.join("\n"));
    assert.match(sent[0] ?? "", /Look at this/);
    assert.match(sent[0] ?? "", /"operation":"hold"/);
    assert.match(sent[0] ?? "", /report-check/);
    assert.doesNotMatch(sent[0] ?? "", /hunter2/);
  });

  it("does not repeat an error that its thrower has logged", async () => {
    assert.equal((await get("refused")).status, 502);
    assert.deepEqual(sent, []);
  });
});
