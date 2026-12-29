import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import type { Role } from "@prisma/client";
import request from "supertest";

import { createOpenApiDocument } from "../src/openapi.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { type SignedIn, signUp } from "./support/accounts.js";
import { createTestApp, type TestApp } from "./support/test-app.js";
import { createTestDatabase } from "./support/test-database.js";

const ROLES = ["CUSTOMER", "PROFESSIONAL", "ADMIN"] as const satisfies Role[];
const CUSTOMER: Role[] = ["CUSTOMER"];
const PRO: Role[] = ["PROFESSIONAL"];
const ADMIN: Role[] = ["ADMIN"];

/** Every route and who may call it, as in docs/backend/api-contract.md. Written out, so that a mistake is caught. */
const ACCESS: Record<string, "PUBLIC" | readonly Role[]> = {
  "GET /health": "PUBLIC",
  "POST /auth/signup": "PUBLIC",
  "POST /auth/login": "PUBLIC",
  "POST /auth/refresh": "PUBLIC",
  "POST /auth/logout": "PUBLIC",
  "GET /auth/me": ROLES,
  "PATCH /users/me": ROLES,
  "GET /technicians": "PUBLIC",
  "GET /technicians/{id}": "PUBLIC",
  "GET /technicians/{id}/reviews": "PUBLIC",
  "GET /technicians/me": PRO,
  "PATCH /technicians/me": PRO,
  "POST /technicians/me/id-document": PRO,
  "POST /technicians/me/submit": PRO,
  "GET /technicians/me/stats": PRO,
  "POST /bookings": CUSTOMER,
  "GET /bookings": ["CUSTOMER", "PROFESSIONAL"],
  "GET /bookings/{id}": ROLES,
  "POST /bookings/{id}/accept": PRO,
  "POST /bookings/{id}/reject": PRO,
  "POST /bookings/{id}/cancel": CUSTOMER,
  "POST /bookings/{id}/pay": CUSTOMER,
  "POST /bookings/{id}/work-done": PRO,
  "POST /bookings/{id}/release": CUSTOMER,
  "POST /bookings/{id}/confirm-cash": ["CUSTOMER", "PROFESSIONAL"],
  "POST /bookings/{id}/dispute": CUSTOMER,
  "POST /bookings/{id}/review": CUSTOMER,
  "GET /admin/stats": ADMIN,
  "GET /admin/technicians": ADMIN,
  "GET /admin/technicians/{id}/id-document": ADMIN,
  "POST /admin/technicians/{id}/approve": ADMIN,
  "POST /admin/technicians/{id}/reject": ADMIN,
  "GET /admin/bookings": ADMIN,
  "POST /admin/bookings/{id}/resolve": ADMIN,
  "GET /admin/users": ADMIN,
  "POST /admin/users/{id}/deactivate": ADMIN,
  "POST /admin/users/{id}/reactivate": ADMIN,
};

describe("access to every route", () => {
  let test: TestApp;
  const active = {} as Record<Role, SignedIn>;
  const deactivated = {} as Record<Role, SignedIn>;
  const deleted = {} as Record<Role, SignedIn>;

  before(async () => {
    test = await createTestApp(await createTestDatabase("access"));
    for (const role of ROLES) {
      active[role] = await signUp(test, `active-${role}@example.com`, role);
      deactivated[role] = await signUp(test, `deactivated-${role}@example.com`, role);
      deleted[role] = await signUp(test, `deleted-${role}@example.com`, role);
    }
    const prisma = test.app.get(PrismaService);
    const ids = (users: Record<Role, SignedIn>) => ({ in: Object.values(users).map(({ userId }) => userId) });
    await prisma.user.updateMany({ where: { id: ids(deactivated) }, data: { deactivatedAt: new Date() } });
    await prisma.technician.deleteMany({ where: { userId: ids(deleted) } });
    await prisma.user.deleteMany({ where: { id: ids(deleted) } });
  });
  after(() => test.app.close());

  /** Sends no body and an unknown ID, so a caller who is let in gets another error at most. */
  async function call(route: string, user?: SignedIn): Promise<string> {
    const [method = "", path = ""] = route.split(" ");
    const url = `/v1${path.replace("{id}", "unknown")}`;
    const req = request(test.app.getHttpServer())[method.toLowerCase() as "get" | "post" | "patch"](url);
    const res = await (user ? req.auth(user.accessToken, { type: "bearer" }) : req);
    assert.ok(res.status < 500, `${route}: ${res.text}`);
    return res.status < 400 ? "OK" : (res.body.error.code as string);
  }
  const REFUSED = ["UNAUTHENTICATED", "FORBIDDEN", "ACCOUNT_DEACTIVATED"];

  it("lists every route", () => {
    const { paths } = createOpenApiDocument(test.app);
    const routes = Object.entries(paths).flatMap(([path, item]) =>
      Object.keys(item).map((method) => `${method.toUpperCase()} ${path.replace("/v1", "")}`),
    );
    assert.deepEqual(routes.sort(), Object.keys(ACCESS).sort(), "add new routes to ACCESS");
  });

  for (const [route, access] of Object.entries(ACCESS)) {
    if (access === "PUBLIC") {
      it(`${route} is public`, async () => {
        // Logging out is public, but needs one of the two tokens.
        if (route === "POST /auth/logout") assert.equal(await call(route, active.CUSTOMER), "OK");
        else assert.ok(!REFUSED.includes(await call(route)));
      });
      continue;
    }
    it(`${route} is for ${access.join(", ")}`, async () => {
      assert.equal(await call(route), "UNAUTHENTICATED");
      for (const role of ROLES) {
        const code = await call(route, active[role]);
        if (access.includes(role)) assert.ok(!REFUSED.includes(code), `${role}: ${code}`);
        else assert.equal(code, "FORBIDDEN", role);
        // Whatever their role, before the access token expires.
        assert.equal(await call(route, deactivated[role]), "ACCOUNT_DEACTIVATED", role);
        assert.equal(await call(route, deleted[role]), "UNAUTHENTICATED", role);
      }
    });
  }
});
