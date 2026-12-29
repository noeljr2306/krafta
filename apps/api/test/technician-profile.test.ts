import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import type { Prisma } from "@prisma/client";
import request, { type Response } from "supertest";

import { PrismaService } from "../src/prisma/prisma.service.js";
import { type SignedIn, signUp } from "./support/accounts.js";
import { createTestApp, type TestApp } from "./support/test-app.js";
import { createTestDatabase } from "./support/test-database.js";

const PROFILE = {
  title: "Plumber",
  bio: "Leaks and blockages.\nFast response.",
  skills: ["Leak detection", "Pipe replacement"],
  categories: ["Plumbing"],
  city: "Lagos",
  area: "Yaba",
  baseRate: 12_000,
  hourlyRate: 7_000,
};

describe("own account and professional profile", () => {
  let test: TestApp;
  let prisma: PrismaService;
  before(async () => {
    test = await createTestApp(await createTestDatabase("technician_profile"));
    prisma = test.app.get(PrismaService);
  });
  after(() => test.app.close());

  let count = 0;
  const newPro = () => signUp(test, `pro${++count}@example.com`, "PROFESSIONAL");

  async function send(user: SignedIn, method: "get" | "patch" | "post", path: string, body?: object): Promise<Response> {
    const req = request(test.app.getHttpServer())[method](`/v1/${path}`).auth(user.accessToken, { type: "bearer" });
    return body === undefined ? req : req.send(body);
  }
  const patchProfile = (user: SignedIn, body?: object) => send(user, "patch", "technicians/me", body);
  const submit = (user: SignedIn) => send(user, "post", "technicians/me/submit");
  const setProfile = (user: SignedIn, data: Prisma.TechnicianUpdateInput) =>
    prisma.technician.update({ where: { userId: user.userId }, data });

  /** Every field in `cases` must be refused, for each of its values. */
  async function assertRefused(user: SignedIn, path: string, cases: Record<string, unknown[]>): Promise<void> {
    for (const [field, values] of Object.entries(cases)) {
      for (const value of values) {
        const res = await send(user, "patch", path, { [field]: value });
        assert.equal(res.status, 400, `${field}: ${JSON.stringify(value)} gave ${res.text}`);
        assert.deepEqual(Object.keys(res.body.error.details.fields), [field]);
      }
    }
  }

  it("changes the name and phone, and nothing else", async () => {
    const user = await signUp(test, "customer@example.com");
    const res = await send(user, "patch", "users/me", { name: " Ada Obi ", phone: "+234 800 000 0001" });
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body, {
      id: user.userId,
      name: "Ada Obi",
      email: "customer@example.com",
      role: "CUSTOMER",
      image: null,
      phone: "+234 800 000 0001",
    });

    assert.equal((await send(user, "patch", "users/me", { phone: null })).body.phone, null);
    assert.equal((await send(user, "patch", "users/me", {})).body.name, "Ada Obi");
    await assertRefused(user, "users/me", {
      name: ["  ", null, 5, "a\u0000b", "a\ud800b", "x".repeat(101)],
      phone: ["", "call me", "123", "+2348000000000000", 8000000000],
      role: ["ADMIN"],
      email: ["other@example.com"],
      deactivatedAt: [null],
    });
  });

  it("lets a professional complete a blank draft in steps", async () => {
    const pro = await newPro();
    const blank = await send(pro, "get", "technicians/me");
    assert.equal(blank.body.status, "DRAFT");
    assert.deepEqual(blank.body.missingFields, ["title", "bio", "categories", "city", "area", "idDocument"]);

    const { title, ...rest } = PROFILE;
    const first = await patchProfile(pro, { title: ` ${title} ` });
    assert.equal(first.status, 200, first.text);
    assert.deepEqual(first.body.missingFields, ["bio", "categories", "city", "area", "idDocument"]);

    const { id, ...profile } = (await patchProfile(pro, rest)).body as { id: string };
    assert.ok(id);
    assert.deepEqual(profile, {
      ...PROFILE,
      name: "Test User",
      image: null,
      averageRating: 0,
      reviewCount: 0,
      isVerified: false,
      status: "DRAFT",
      rejectionReason: null,
      submittedAt: null,
      missingFields: ["idDocument"],
    });
    assert.deepEqual((await send(pro, "get", "technicians/me")).body, { id, ...profile });
  });

  it("keeps fields that are not sent, and clears rates with null", async () => {
    const pro = await newPro();
    await patchProfile(pro, PROFILE);
    const res = await patchProfile(pro, { baseRate: 0, hourlyRate: null, skills: [" Wiring ", "wiring", "Tiling"] });
    assert.deepEqual([res.body.baseRate, res.body.hourlyRate, res.body.bio], [0, null, PROFILE.bio]);
    assert.deepEqual(res.body.skills, ["Wiring", "Tiling"]);
    for (const body of [{}, undefined]) {
      const same = await patchProfile(pro, body);
      assert.equal(same.status, 200, same.text);
      assert.equal(same.body.title, PROFILE.title);
    }
  });

  it("refuses invalid, blank and protected fields", async () => {
    const pro = await newPro();
    await assertRefused(pro, "technicians/me", {
      title: ["", " ", null, "a\nb", "x".repeat(101)],
      bio: [null, "a\u0000b", "a\ud800b", "x".repeat(2001)],
      city: ["", null],
      area: ["", null],
      skills: [null, "Wiring", [""], [5], ["a\u0000"], ["x".repeat(51)], Array.from({ length: 31 }, (_, i) => `s${i}`)],
      categories: [null, [], "Plumbing", ["Banking"], [null]],
      baseRate: [-1, 1.5, "5000", 10_000_001],
      hourlyRate: [-1, 1.5, "5000", 10_000_001],
      applicationStatus: ["APPROVED"],
      status: ["APPROVED"],
      isVerified: [true],
      averageRating: [5],
      userId: ["someone-else"],
      idDocumentKey: ["key"],
    });
    const profile = await prisma.technician.findUniqueOrThrow({ where: { userId: pro.userId } });
    assert.equal(profile.applicationStatus, "DRAFT");
  });

  it("refuses to submit without an ID document, or with other fields missing", async () => {
    const pro = await newPro();
    const empty = await submit(pro);
    assert.equal(empty.status, 409);
    assert.equal(empty.body.error.code, "PROFILE_INCOMPLETE");
    assert.equal(empty.body.error.details.missingFields.length, 6);

    await patchProfile(pro, PROFILE);
    const res = await submit(pro);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, "PROFILE_INCOMPLETE");
    assert.deepEqual(res.body.error.details, { missingFields: ["idDocument"] });
    assert.equal((await send(pro, "get", "technicians/me")).body.status, "DRAFT");
  });

  it("submits a complete draft or rejected profile once", async () => {
    const pro = await newPro();
    await patchProfile(pro, PROFILE);
    // The upload has its own tests.
    await setProfile(pro, { idDocumentKey: "test-key" });

    const results = await Promise.all([submit(pro), submit(pro)]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
    const refused = results.find(({ status }) => status === 409);
    assert.equal(refused?.body.error.code, "INVALID_TRANSITION");

    await setProfile(pro, { applicationStatus: "REJECTED", rejectionReason: "Unreadable ID" });
    assert.equal((await send(pro, "get", "technicians/me")).body.rejectionReason, "Unreadable ID");
    const again = await submit(pro);
    assert.equal(again.status, 200, again.text);
    assert.deepEqual([again.body.status, again.body.rejectionReason], ["PENDING", null]);
    assert.ok(again.body.submittedAt);
    assert.doesNotMatch(again.text, /test-key/);

    await setProfile(pro, { applicationStatus: "APPROVED" });
    assert.equal((await submit(pro)).body.error.code, "INVALID_TRANSITION");
    const edited = await patchProfile(pro, { title: "Senior Plumber" });
    assert.deepEqual([edited.body.status, edited.body.isVerified], ["APPROVED", true]);
  });

  it("gives an older professional without a profile a blank one", async () => {
    const pro = await newPro();
    await prisma.technician.delete({ where: { userId: pro.userId } });
    const results = await Promise.all([send(pro, "get", "technicians/me"), send(pro, "get", "technicians/me")]);
    assert.deepEqual(results.map(({ status }) => status), [200, 200]);
    assert.equal(results[0].body.id, results[1].body.id);
    assert.equal(results[0].body.status, "DRAFT");
  });

  it("counts only the professional's own completed jobs", async () => {
    const [pro, other, customer] = [await newPro(), await newPro(), await signUp(test, "buyer@example.com")];
    const none = await send(pro, "get", "technicians/me/stats");
    assert.deepEqual(none.body, { totalEarnings: 0, completedJobs: 0, averageRating: 0, reviewCount: 0 });

    const { id: mine } = await setProfile(pro, { averageRating: 4.5, reviewCount: 2 });
    const { id: theirs } = await setProfile(other, {});
    const booking = (technicianId: string, status: Prisma.BookingCreateManyInput["status"], priceQuoted: number) => ({
      ...{ technicianId, status, priceQuoted },
      ...{ customerId: customer.userId, description: "Job", address: "Lagos" },
    });
    await prisma.booking.createMany({
      data: [
        booking(mine, "COMPLETED", 22_000),
        booking(mine, "COMPLETED", 6_000),
        booking(mine, "PAID", 100),
        booking(mine, "CANCELLED", 100),
        booking(theirs, "COMPLETED", 100),
      ],
    });
    const res = await send(pro, "get", "technicians/me/stats");
    assert.deepEqual(res.body, { totalEarnings: 28_000, completedJobs: 2, averageRating: 4.5, reviewCount: 2 });
  });

  it("is only for active professionals", async () => {
    const [customer, pro] = [await signUp(test, "notpro@example.com"), await newPro()];
    await prisma.user.update({ where: { id: pro.userId }, data: { deactivatedAt: new Date() } });
    const routes = [
      ["get", "technicians/me"],
      ["patch", "technicians/me"],
      ["post", "technicians/me/submit"],
      ["get", "technicians/me/stats"],
    ] as const;
    for (const [method, path] of routes) {
      const anonymous = await request(test.app.getHttpServer())[method](`/v1/${path}`);
      assert.equal(anonymous.body.error.code, "UNAUTHENTICATED", path);
      assert.equal((await send(customer, method, path)).body.error.code, "FORBIDDEN", path);
      assert.equal((await send(pro, method, path)).body.error.code, "ACCOUNT_DEACTIVATED", path);
    }
    assert.equal((await send(pro, "patch", "users/me", { name: "X" })).body.error.code, "ACCOUNT_DEACTIVATED");
  });
});
