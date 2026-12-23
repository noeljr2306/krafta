import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";

import request from "supertest";

import { GRACE_MS } from "../src/auth/sessions.service.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { postAuth, type SignedIn, signUp } from "./support/accounts.js";
import { createTestApp, type TestApp } from "./support/test-app.js";
import { createTestDatabase } from "./support/test-database.js";

describe("refresh and logout", () => {
  let test: TestApp;
  let prisma: PrismaService;
  let user: SignedIn;
  let users = 0;
  before(async () => {
    test = await createTestApp(await createTestDatabase("refresh"));
    prisma = test.app.get(PrismaService);
  });
  beforeEach(async () => {
    users += 1;
    user = await signUp(test, `user${users}@example.com`);
  });
  after(() => test.app.close());

  const refresh = (refreshToken: string) => postAuth(test, "refresh", { refreshToken });
  const session = () => prisma.refreshSession.findFirstOrThrow({ where: { userId: user.userId } });
  const updateSession = (data: { rotatedAt?: Date; expiresAt?: Date }) =>
    prisma.refreshSession.updateMany({ where: { userId: user.userId }, data });
  /** Refreshes and returns the new refresh token. */
  async function rotate(token: string): Promise<string> {
    const res = await refresh(token);
    assert.equal(res.status, 200, res.text);
    return res.body.refreshToken as string;
  }
  async function assertRevoked(token: string): Promise<void> {
    const res = await refresh(token);
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, "SESSION_REVOKED");
    assert.ok((await session()).revokedAt);
  }

  it("replaces the token, extends the session and stores only hashes", async () => {
    await updateSession({ expiresAt: new Date(Date.now() + 60_000) });
    const res = await refresh(user.refreshToken);
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body).sort(), ["accessToken", "expiresIn", "refreshToken"]);
    assert.notEqual(res.body.refreshToken, user.refreshToken);

    const stored = await session();
    const days = (stored.expiresAt.getTime() - Date.now()) / 86_400_000;
    assert.ok(days > 29.9 && days <= 30);
    assert.ok(!JSON.stringify(stored).includes(res.body.refreshToken));

    await request(test.app.getHttpServer())
      .get("/v1/auth/me")
      .auth(res.body.accessToken as string, { type: "bearer" })
      .expect(200);
    await rotate(res.body.refreshToken);
  });

  it("accepts the previous token inside the grace window, with the same new token", async () => {
    const next = await rotate(user.refreshToken);
    await updateSession({ rotatedAt: new Date(Date.now() - GRACE_MS + 5_000) });
    assert.equal(await rotate(user.refreshToken), next);
    await rotate(next);
  });

  it("revokes the session when the previous token is used after the grace window", async () => {
    const next = await rotate(user.refreshToken);
    await updateSession({ rotatedAt: new Date(Date.now() - GRACE_MS - 1_000) });
    await assertRevoked(user.refreshToken);
    await assertRevoked(next);
  });

  it("revokes the session when a token from several refreshes ago is used", async () => {
    const latest = await rotate(await rotate(await rotate(user.refreshToken)));
    await assertRevoked(user.refreshToken);
    await assertRevoked(latest);
  });

  it("gives parallel refreshes the same working token", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => refresh(user.refreshToken)));
    assert.deepEqual([...new Set(results.map(({ status }) => status))], [200]);
    const tokens = [...new Set(results.map(({ body }) => body.refreshToken as string))];
    assert.equal(tokens.length, 1);
    assert.equal((await session()).revokedAt, null);
    await rotate(tokens[0] as string);
  });

  it("refuses made-up tokens without touching the session", async () => {
    const { id } = await session();
    const [, secret, signature] = user.refreshToken.split(".");
    for (const token of ["nope", `${id}.guess.guess`, `${id}.${secret}x.${signature}`, `${user.refreshToken}.x`]) {
      const res = await refresh(token);
      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, "UNAUTHENTICATED");
    }
    assert.equal((await session()).revokedAt, null);
    await rotate(user.refreshToken);
  });

  it("refuses an expired session", async () => {
    await updateSession({ expiresAt: new Date(Date.now() - 1000) });
    const res = await refresh(user.refreshToken);
    assert.equal(res.body.error.code, "SESSION_REVOKED");
  });

  it("refuses a deactivated user and revokes the session", async () => {
    await prisma.user.update({ where: { id: user.userId }, data: { deactivatedAt: new Date() } });
    const res = await refresh(user.refreshToken);
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, "ACCOUNT_DEACTIVATED");
    assert.ok((await session()).revokedAt);
  });

  it("logs out the current session only", async () => {
    const other = await postAuth(test, "login", { email: `user${users}@example.com`, password: "correct horse" });
    await request(test.app.getHttpServer())
      .post("/v1/auth/logout")
      .auth(user.accessToken, { type: "bearer" })
      .expect(204);
    assert.equal((await refresh(user.refreshToken)).body.error.code, "SESSION_REVOKED");
    await rotate(other.body.refreshToken);
  });

  it("logs out with only a refresh token, for when the access token has expired", async () => {
    assert.equal((await postAuth(test, "logout", { refreshToken: user.refreshToken })).status, 204);
    await assertRevoked(user.refreshToken);
    // Again, because a client may retry.
    assert.equal((await postAuth(test, "logout", { refreshToken: user.refreshToken })).status, 204);
  });

  it("refuses logout without a valid token", async () => {
    for (const body of [{}, { refreshToken: `${(await session()).id}.guess.guess` }]) {
      assert.equal((await postAuth(test, "logout", body)).body.error.code, "UNAUTHENTICATED");
    }
    await request(test.app.getHttpServer()).post("/v1/auth/logout").expect(401);
    assert.equal((await session()).revokedAt, null);
  });
});
