import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import bcrypt from "bcryptjs";
import request from "supertest";

import type { AccountResponse } from "../src/auth/auth.dto.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { PASSWORD, postAuth, signUp } from "./support/accounts.js";
import { createTestApp, type TestApp } from "./support/test-app.js";
import { createTestDatabase } from "./support/test-database.js";

describe("signup, login and me", () => {
  let test: TestApp;
  let prisma: PrismaService;
  before(async () => {
    test = await createTestApp(await createTestDatabase("auth"));
    prisma = test.app.get(PrismaService);
  });
  after(() => test.app.close());

  const signup = (body: object) =>
    postAuth(test, "signup", { email: "new@example.com", password: PASSWORD, name: "Ada", role: "CUSTOMER", ...body });
  const login = (email: string, password: string) => postAuth(test, "login", { email, password });

  it("signs up a customer and returns tokens and the account", async () => {
    const res = await signup({ email: " Ada@Example.com ", name: " Ada " });
    assert.equal(res.status, 201);
    assert.equal(res.headers["cache-control"], "no-store");
    const { id, ...account } = res.body.user as AccountResponse;
    assert.deepEqual(account, { name: "Ada", email: "ada@example.com", role: "CUSTOMER", image: null, phone: null });
    assert.equal(res.body.expiresIn, 900);

    const me = await request(test.app.getHttpServer())
      .get("/v1/auth/me")
      .set("Authorization", `Bearer ${res.body.accessToken}`)
      .expect(200);
    assert.deepEqual(me.body, { id, ...account });
    assert.equal(await prisma.technician.count({ where: { userId: id } }), 0);
  });

  it("gives a professional a blank draft profile", async () => {
    const { userId } = await signUp(test, "pro@example.com", "PROFESSIONAL");
    const profile = await prisma.technician.findUniqueOrThrow({ where: { userId } });
    assert.equal(profile.applicationStatus, "DRAFT");
    assert.equal(profile.isVerified, false);
    assert.equal(profile.city, "");
  });

  it("refuses signup as ADMIN, or without a role", async () => {
    for (const role of ["ADMIN", "admin", ["ADMIN"], undefined]) {
      const res = await signup({ email: "evil@example.com", role });
      assert.equal(res.status, 400);
      assert.ok(res.body.error.details.fields.role);
    }
    assert.equal(await prisma.user.count({ where: { email: "evil@example.com" } }), 0);
  });

  it("checks the password length, email and name", async () => {
    const cases = { password: ["short77", "é".repeat(37)], email: ["nope", 5], name: ["  ", "a\u0000b"] };
    for (const [field, values] of Object.entries(cases)) {
      for (const value of values) {
        const res = await signup({ [field]: value });
        assert.equal(res.status, 400, `${field}: ${String(value)}`);
        assert.deepEqual(Object.keys(res.body.error.details.fields), [field]);
      }
    }
  });

  it("refuses an email that is taken, whatever its case", async () => {
    await prisma.user.create({ data: { email: "Old@Example.com", hashedPassword: "x" } });
    const res = await signup({ email: "old@example.com" });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, "EMAIL_TAKEN");
  });

  it("creates one account when two signups race", async () => {
    const body = { email: "race@example.com", role: "PROFESSIONAL" };
    const results = await Promise.all([signup(body), signup(body)]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
    assert.equal(await prisma.user.count({ where: { email: body.email } }), 1);
  });

  it("logs in with an existing bcrypt hash and a 6-character password", async () => {
    // Made as the current web app makes them.
    const hashedPassword = await bcrypt.hash("abc123", 12);
    await prisma.user.create({ data: { email: "Legacy@Example.com", hashedPassword } });
    const res = await login("legacy@example.com", "abc123");
    assert.equal(res.status, 200);
    assert.equal(res.body.user.email, "Legacy@Example.com");
    assert.doesNotMatch(res.text, /\$2[aby]\$/);
  });

  it("logs in with an old email that signup would now refuse", async () => {
    const hashedPassword = await bcrypt.hash(PASSWORD, 4);
    await prisma.user.create({ data: { email: "ops@krafta", hashedPassword } });
    assert.equal((await login("ops@krafta", PASSWORD)).status, 200);
    assert.equal((await login("a\u0000b", PASSWORD)).status, 400);
  });

  it("does not reach an account through a letter that only Postgres lowercases to it", async () => {
    await signUp(test, "victim@example.com");
    assert.equal((await login("v\u0130ctim@example.com", PASSWORD)).status, 401);
    // An old account that really is spelled that way can still log in.
    const hashedPassword = await bcrypt.hash(PASSWORD, 4);
    const { id } = await prisma.user.create({ data: { email: "\u0130lk@example.com", hashedPassword } });
    assert.equal((await login("\u0130lk@example.com", PASSWORD)).body.user.id, id);
  });

  it("needs the exact email when two accounts differ only by case", async () => {
    const hashedPassword = await bcrypt.hash(PASSWORD, 4);
    const [first] = await Promise.all(
      ["Twin@example.com", "twin@example.com"].map((email) => prisma.user.create({ data: { email, hashedPassword } })),
    );
    assert.equal((await login("Twin@example.com", PASSWORD)).body.user.id, first?.id);
    assert.equal((await login("TWIN@example.com", PASSWORD)).status, 401);
  });

  it("gives the same answer for a wrong password, an unknown email and a user without a password", async () => {
    await signUp(test, "known@example.com");
    await prisma.user.create({ data: { email: "nopassword@example.com" } });
    // A wildcard must not match other accounts.
    for (const email of ["known@example.com", "unknown@example.com", "nopassword@example.com", "kn%@example.com"]) {
      const res = await login(email, email === "kn%@example.com" ? PASSWORD : "wrong password");
      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, "INVALID_CREDENTIALS");
      assert.equal(res.body.error.message, "Wrong email or password");
    }
  });

  it("tells a deactivated user so only when the password is right", async () => {
    const { userId, accessToken } = await signUp(test, "gone@example.com");
    await prisma.user.update({ where: { id: userId }, data: { deactivatedAt: new Date() } });
    assert.equal((await login("gone@example.com", "wrong password")).body.error.code, "INVALID_CREDENTIALS");

    const sessions = await prisma.refreshSession.count({ where: { userId } });
    const res = await login("gone@example.com", PASSWORD);
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, "ACCOUNT_DEACTIVATED");
    assert.equal(await prisma.refreshSession.count({ where: { userId } }), sessions);

    const me = await request(test.app.getHttpServer()).get("/v1/auth/me").auth(accessToken, { type: "bearer" });
    assert.equal(me.body.error.code, "ACCOUNT_DEACTIVATED");
  });

  it("never logs passwords or tokens", async () => {
    const { accessToken, refreshToken } = await signUp(test, "logs@example.com");
    const logs = JSON.stringify(test.logs);
    for (const secret of [PASSWORD, accessToken, refreshToken]) assert.ok(!logs.includes(secret));
  });
});
