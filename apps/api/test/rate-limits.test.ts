import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import type { Response } from "supertest";

import { LOGIN_FAILURE_ALERT, RATE_LIMITS, RateLimiter } from "../src/auth/rate-limiter.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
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

  it("limits failed logins by email and address, without locking the user out elsewhere", async () => {
    const { limit, windowMs } = RATE_LIMITS.loginEmailIp;
    await signUp(test, "target@example.com");
    const attacker = "192.0.2.10";
    const attempts = Array.from({ length: limit + 2 }, () =>
      postAuth(test, "login", { email: "target@example.com", password: "wrong password" }, attacker),
    );
    // Sent together, so this also checks that parallel attempts cannot slip past the limit.
    const statuses = (await Promise.all(attempts)).map(({ status }) => status);
    assert.equal(statuses.filter((status) => status === 401).length, limit);
    assert.equal(statuses.filter((status) => status === 429).length, 2);

    const login = { email: "TARGET@example.com", password: PASSWORD };
    assertLimited(await postAuth(test, "login", login, attacker), windowMs);
    assert.equal((await postAuth(test, "login", login)).status, 200);
  });

  it("warns about failures from many addresses, but still lets the user in", async () => {
    const email = "spread@example.com";
    const { userId } = await signUp(test, email);
    for (let i = 0; i < LOGIN_FAILURE_ALERT.threshold - 1; i++) limiter.loginFailed(email);
    const warnings = () => test.logs.filter(({ msg }) => msg === "Many failed logins for one email");
    assert.equal(warnings().length, 0);
    for (let i = 0; i < 2; i++) {
      assert.equal((await postAuth(test, "login", { email, password: "wrong password" })).status, 401);
    }
    assert.deepEqual(warnings().map((entry) => entry.userId), [userId]);
    assert.ok(!JSON.stringify(test.logs).includes(email));
    assert.equal((await postAuth(test, "login", { email, password: PASSWORD })).status, 200);
  });

  it("does not count logins that failed because of the database", async () => {
    const body = { email: "outage@example.com", password: PASSWORD };
    await signUp(test, body.email);
    const ip = "192.0.2.12";
    // Prisma's client cannot be mocked with mock.method, because it creates its methods on demand.
    const prisma = test.app.get(PrismaService);
    const original = prisma.$queryRaw.bind(prisma);
    prisma.$queryRaw = (() => Promise.reject(new Error("down"))) as typeof original;
    for (let i = 0; i < RATE_LIMITS.loginEmailIp.limit; i++) {
      assert.equal((await postAuth(test, "login", body, ip)).status, 500);
    }
    prisma.$queryRaw = original;
    assert.equal((await postAuth(test, "login", body, ip)).status, 200);
  });

  it("does not count successful logins", async () => {
    await signUp(test, "regular@example.com");
    const ip = "192.0.2.11";
    for (let i = 0; i < RATE_LIMITS.loginEmailIp.limit - 1; i++) {
      limiter.hit("loginEmailIp", `regular@example.com ${ip}`);
    }
    for (let i = 0; i < 3; i++) {
      const res = await postAuth(test, "login", { email: "regular@example.com", password: PASSWORD }, ip);
      assert.equal(res.status, 200);
    }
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
      for (let i = 0; i < limit - 1; i++) limiter.hitIp(name, ip);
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

  it("counts an IPv6 /64 as one client", () => {
    for (let i = 0; i < RATE_LIMITS.signupIp.limit; i++) limiter.hitIp("signupIp", `2001:db8::${i}`);
    assert.throws(() => limiter.hitIp("signupIp", "2001:db8::ffff"), { code: "RATE_LIMITED" });
    limiter.hitIp("signupIp", "2001:db8:0:1::1");
  });
});
