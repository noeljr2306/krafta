import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import type { Response } from "supertest";

import { RATE_LIMITS, RateLimiter } from "../src/auth/rate-limiter.js";
import { PASSWORD, postAuth, signUp } from "./support/accounts.js";
import { createTestApp, type TestApp } from "./support/test-app.js";
import { createTestDatabase } from "./support/test-database.js";

function assertLimited(res: Response, windowMs: number): void {
  assert.equal(res.status, 429, res.text);
  assert.equal(res.body.error.code, "RATE_LIMITED");
  const seconds = Number(res.headers["retry-after"]);
  assert.ok(seconds >= 1 && seconds <= windowMs / 1000);
}

describe("rate limits", () => {
  let test: TestApp;
  let limiter: RateLimiter;
  before(async () => {
    test = await createTestApp(await createTestDatabase("rate_limits"));
    limiter = test.app.get(RateLimiter);
  });
  after(() => test.app.close());

  it("limits login by email, from any address and in any case", async () => {
    const { limit, windowMs } = RATE_LIMITS.loginEmail;
    await signUp(test, "target@example.com");
    const attempts = Array.from({ length: limit }, () =>
      postAuth(test, "login", { email: "target@example.com", password: "wrong password" }),
    );
    for (const res of await Promise.all(attempts)) assert.equal(res.status, 401);
    assertLimited(await postAuth(test, "login", { email: "TARGET@example.com", password: PASSWORD }), windowMs);
  });

  // Earlier requests are counted directly, because sending 100 logins would hash 100 passwords.
  for (const [action, name] of [
    ["login", "loginIp"],
    ["signup", "signupIp"],
    ["refresh", "refreshIp"],
  ] as const) {
    it(`limits ${action} by address`, async () => {
      const { limit, windowMs } = RATE_LIMITS[name];
      const ip = "192.0.2.1";
      const body = {
        login: { email: "nobody@example.com", password: PASSWORD },
        signup: { email: "limited@example.com", password: PASSWORD, name: "Ada", role: "CUSTOMER" },
        refresh: { refreshToken: "nope" },
      }[action];
      for (let i = 0; i < limit - 1; i++) await limiter.hitIp(name, ip);
      assert.notEqual((await postAuth(test, action, body, ip)).status, 429);
      assertLimited(await postAuth(test, action, body, ip), windowMs);
      assert.notEqual((await postAuth(test, action, body, "192.0.2.2")).status, 429);
    });
  }

  it("limits refresh by session", async () => {
    let { refreshToken } = await signUp(test, "refresher@example.com");
    for (let i = 0; i < RATE_LIMITS.refreshSession.limit; i++) {
      const res = await postAuth(test, "refresh", { refreshToken });
      assert.equal(res.status, 200, res.text);
      refreshToken = res.body.refreshToken as string;
    }
    assertLimited(await postAuth(test, "refresh", { refreshToken }), RATE_LIMITS.refreshSession.windowMs);
  });

  it("counts an IPv6 /64 as one client", async () => {
    for (let i = 0; i < RATE_LIMITS.signupIp.limit; i++) await limiter.hitIp("signupIp", `2001:db8::${i}`);
    await assert.rejects(limiter.hitIp("signupIp", "2001:db8::ffff"), { code: "RATE_LIMITED" });
    await limiter.hitIp("signupIp", "2001:db8:0:1::1");
  });
});
