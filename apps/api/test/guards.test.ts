import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { Controller, Get } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import request from "supertest";

import { CurrentUser, type CurrentUserData, Public, RequireActive, Roles } from "../src/auth/decorators.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { type SignedIn, signUp } from "./support/accounts.js";
import { createTestApp, TEST_JWT_SECRET, type TestApp } from "./support/test-app.js";
import { createTestDatabase } from "./support/test-database.js";

@Controller("guarded")
class GuardedController {
  @Get("default")
  default(@CurrentUser() user: CurrentUserData) {
    return user;
  }

  @Get("public")
  @Public()
  public() {
    return {};
  }

  @Get("pro")
  @Roles("PROFESSIONAL")
  pro() {
    return {};
  }

  @Get("active")
  @RequireActive()
  active() {
    return {};
  }
}

@Public()
@Controller("mixed")
class MixedController {
  @Get("open")
  open() {
    return {};
  }

  @Get("pro")
  @Roles("PROFESSIONAL")
  pro() {
    return {};
  }

  @Get("active")
  @RequireActive()
  active() {
    return {};
  }
}

@Roles("ADMIN")
@Controller("guarded-admin")
class AdminController {
  @Get()
  get() {
    return {};
  }
}

describe("guards", () => {
  let test: TestApp;
  let prisma: PrismaService;
  let customer: SignedIn;
  let pro: SignedIn;
  let admin: SignedIn;
  before(async () => {
    test = await createTestApp(await createTestDatabase("guards"), [GuardedController, MixedController, AdminController]);
    prisma = test.app.get(PrismaService);
    [customer, pro, admin] = await Promise.all([
      signUp(test, "customer@example.com"),
      signUp(test, "pro@example.com", "PROFESSIONAL"),
      signUp(test, "admin@example.com", "ADMIN"),
    ]);
  });
  after(() => test.app.close());

  async function get(path: string, token?: string): Promise<string> {
    const req = request(test.app.getHttpServer()).get(`/v1/${path}`);
    const res = await (token ? req.auth(token, { type: "bearer" }) : req);
    return res.status === 200 ? "OK" : (res.body.error.code as string);
  }

  it("needs a token unless the route is public", async () => {
    assert.equal(await get("guarded/default"), "UNAUTHENTICATED");
    assert.equal(await get("guarded/default", customer.accessToken), "OK");
    assert.equal(await get("guarded/public"), "OK");
    assert.equal(await get("health"), "OK");
    assert.equal(await get("auth/me"), "UNAUTHENTICATED");
  });

  it("refuses expired, foreign and unsigned tokens, and refresh tokens", async () => {
    const claims = { sub: customer.userId, role: "ADMIN", sid: "x" };
    const jwt = new JwtService();
    const secret = TEST_JWT_SECRET;
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const tokens = [
      jwt.sign(claims, { secret, expiresIn: -1 }),
      jwt.sign(claims, { secret: `${secret}x`, expiresIn: 60 }),
      jwt.sign(claims, { secret, algorithm: "HS512", expiresIn: 60 }),
      `${encode({ alg: "none", typ: "JWT" })}.${encode(claims)}.`,
      customer.refreshToken,
    ];
    for (const token of tokens) assert.equal(await get("guarded/default", token), "UNAUTHENTICATED");
  });

  it("enforces roles set on a method or a controller", async () => {
    const results = [];
    for (const path of ["guarded/pro", "guarded-admin"]) {
      for (const user of [customer, pro, admin]) results.push(await get(path, user.accessToken));
    }
    assert.deepEqual(results, ["FORBIDDEN", "OK", "FORBIDDEN", "FORBIDDEN", "FORBIDDEN", "OK"]);
  });

  it("keeps a restricted method closed on a public controller", async () => {
    assert.equal(await get("mixed/open"), "OK");
    assert.equal(await get("mixed/pro"), "UNAUTHENTICATED");
    assert.equal(await get("mixed/pro", customer.accessToken), "FORBIDDEN");
    assert.equal(await get("mixed/pro", pro.accessToken), "OK");
    assert.equal(await get("mixed/active"), "UNAUTHENTICATED");
  });

  it("stops a demoted admin at once", async () => {
    const demoted = await signUp(test, "demoted@example.com", "ADMIN");
    await prisma.user.update({ where: { id: demoted.userId }, data: { role: "CUSTOMER" } });
    assert.equal(await get("guarded-admin", demoted.accessToken), "FORBIDDEN");
  });

  it("stops a deactivated user at once on admin and RequireActive routes", async () => {
    const [user, boss] = [await signUp(test, "a@example.com"), await signUp(test, "b@example.com", "ADMIN")];
    await prisma.user.updateMany({
      where: { id: { in: [user.userId, boss.userId] } },
      data: { deactivatedAt: new Date() },
    });
    assert.equal(await get("guarded/active", user.accessToken), "ACCOUNT_DEACTIVATED");
    assert.equal(await get("guarded-admin", boss.accessToken), "ACCOUNT_DEACTIVATED");
    // Accepted elsewhere until the access token expires.
    assert.equal(await get("guarded/default", user.accessToken), "OK");
  });
});
