import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import type { Prisma } from "@prisma/client";
import request, { type Response } from "supertest";

import { PrismaService } from "../src/prisma/prisma.service.js";
import { BLANK_PROFILE } from "../src/technicians/profile.js";
import type { PublicTechnician } from "../src/technicians/technicians.dto.js";
import { createTestApp, type TestApp } from "./support/test-app.js";
import { createTestDatabase } from "./support/test-database.js";

const DAY = 24 * 60 * 60 * 1000;

describe("public technicians", () => {
  let test: TestApp;
  let prisma: PrismaService;
  const ids: Record<string, string> = {};

  async function add(
    name: string,
    profile: Partial<Prisma.TechnicianCreateWithoutUserInput>,
    user: Partial<Prisma.UserCreateInput> = {},
  ): Promise<void> {
    const { id } = await prisma.technician.create({
      data: {
        ...BLANK_PROFILE,
        applicationStatus: "APPROVED",
        ...profile,
        user: { create: { name, email: `${name}@private.example`, phone: "+2348099999999", role: "PROFESSIONAL", ...user } },
      },
    });
    ids[name] = id;
  }

  before(async () => {
    // A server in another time zone must not change paging by date.
    const url = new URL(await createTestDatabase("technician_search"));
    url.searchParams.set("options", "-c TimeZone=Africa/Lagos");
    test = await createTestApp(url.href);
    prisma = test.app.get(PrismaService);
    assert.deepEqual(await prisma.$queryRaw`SHOW TimeZone`, [{ TimeZone: "Africa/Lagos" }]);

    const at = (day: number) => new Date(Date.UTC(2026, 0, 1) + day * DAY);
    await add("Maria", {
      ...{ title: "Electrician", bio: "100% safe wiring", city: "Lagos", area: "Lekki Phase 1", createdAt: at(1) },
      ...{ skillList: ["Panel upgrades"], categoryList: ["Electrical", "Appliance Repair"] },
      ...{ averageRating: 4.7, reviewCount: 3, baseRate: 15_000, hourlyRate: 8_000 },
      ...{ idDocument: "data:image/png;base64,SECRETID", idDocumentKey: "SECRETKEY", rejectionReason: "SECRETREASON" },
    });
    await add("James", {
      ...{ title: "Plumber", city: " lagos ", area: "Yaba", categoryList: ["Plumbing"], createdAt: at(2) },
      ...{ averageRating: 4.7, reviewCount: 9 },
    });
    await add("Ngozi", { title: "Painter", city: "Abuja", area: "Wuse 2", categoryList: ["Painting"], createdAt: at(3) });
    // The same date and rating as Ngozi, so only the ID separates them.
    await add("Bola", { title: "Painter", city: "Ibadan", area: "Bodija", categoryList: ["Painting"], createdAt: at(3) });

    const hidden = { title: "Plumber", city: "Lagos", categoryList: ["Plumbing"], averageRating: 5 };
    await add("Draft", { ...hidden, applicationStatus: "DRAFT" });
    await add("Pending", { ...hidden, applicationStatus: "PENDING" });
    await add("Rejected", { ...hidden, applicationStatus: "REJECTED" });
    // The old column must not make a profile public.
    await add("OldFlag", { ...hidden, applicationStatus: "PENDING", isVerified: true });
    await add("Deactivated", hidden, { deactivatedAt: new Date() });
  });
  after(() => test.app.close());

  const get = async (path: string): Promise<Response> => request(test.app.getHttpServer()).get(`/v1/technicians${path}`);
  async function names(query: string): Promise<string[]> {
    const res = await get(`?${query}`);
    assert.equal(res.status, 200, res.text);
    return (res.body.items as PublicTechnician[]).map(({ name }) => name ?? "");
  }

  it("lists only approved, active professionals", async () => {
    assert.deepEqual((await names("")).sort(), ["Bola", "James", "Maria", "Ngozi"]);
    for (const query of ["q=plumber", "category=plumbing", "city=lagos&minRating=4.9", "q=deactivated", "sort=newest"]) {
      const found = await names(query);
      assert.ok(!found.some((name) => ["Draft", "Pending", "Rejected", "OldFlag", "Deactivated"].includes(name)), query);
    }
  });

  it("returns 404 for a hidden, unknown or malformed ID", async () => {
    const hidden = ["Draft", "Pending", "Rejected", "OldFlag", "Deactivated"].map((name) => ids[name]);
    for (const id of [...hidden, "unknown", "a%00b"]) {
      const res = await get(`/${id}`);
      assert.equal(res.status, 404, id);
      assert.equal(res.body.error.code, "NOT_FOUND");
    }
  });

  it("returns exactly the public fields", async () => {
    const expected = {
      ...{ id: ids.Maria, name: "Maria", image: null, title: "Electrician", bio: "100% safe wiring" },
      ...{ skills: ["Panel upgrades"], categories: ["Electrical", "Appliance Repair"] },
      ...{ city: "Lagos", area: "Lekki Phase 1", baseRate: 15_000, hourlyRate: 8_000 },
      ...{ averageRating: 4.7, reviewCount: 3, isVerified: true },
    };
    const [one, list] = [await get(`/${ids.Maria}`), await get("?q=maria")];
    assert.deepEqual(one.body, expected);
    assert.deepEqual(list.body, { items: [expected], nextCursor: null });
    for (const { text } of [one, await get("")]) assert.doesNotMatch(text, /private\.example|2348099|SECRET/);
  });

  it("filters, ignoring case", async () => {
    const cases: Record<string, string[]> = {
      "category=appliance%20repair": ["Maria"],
      "category=appliance": [],
      "city=LAGOS": ["James", "Maria"],
      "area=lekki%20phase%201": ["Maria"],
      "minRating=4.7": ["James", "Maria"],
      "minRating=4.8": [],
      "city=lagos&category=plumbing": ["James"],
      "q=PANEL": ["Maria"],
      "q=electrician%20%20lekki": ["Maria"],
      "q=electrician%20yaba": [],
      // Not wildcards.
      "q=100%25": ["Maria"],
      "q=%25": ["Maria"],
      "q=_": [],
      "q='": [],
      // Emails cannot be searched for.
      "q=private.example": [],
      // As an empty search form sends it.
      "q=&category=&city=&area=&minRating=&sort=&limit=&cursor=&": ["Bola", "James", "Maria", "Ngozi"],
    };
    for (const [query, expected] of Object.entries(cases)) {
      assert.deepEqual((await names(query)).sort(), expected, query);
    }
  });

  it("sorts by rating, then number of reviews, or by newest", async () => {
    assert.deepEqual((await names("")).slice(0, 2), ["James", "Maria"]);
    assert.deepEqual((await names("sort=newest")).slice(2), ["James", "Maria"]);
  });

  it("pages through every result once, in order", async () => {
    for (const sort of ["rating", "newest"]) {
      const all = await names(`sort=${sort}`);
      for (const limit of [1, 2, 3, 4]) {
        const seen: string[] = [];
        let cursor: string | null = "";
        let pages = 0;
        do {
          const res = await get(`?sort=${sort}&limit=${limit}&cursor=${cursor}`);
          assert.equal(res.status, 200, res.text);
          seen.push(...(res.body.items as PublicTechnician[]).map(({ name }) => name ?? ""));
          cursor = res.body.nextCursor as string | null;
          pages += 1;
        } while (cursor !== null && pages < 10);
        assert.deepEqual(seen, all, `${sort}, ${limit} per page`);
        assert.equal(pages, Math.ceil(all.length / limit));
      }
    }
  });

  it("refuses invalid queries", async () => {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const ratingCursor = (await get("?limit=1")).body.nextCursor as string;
    const queries = {
      limit: ["limit=0", "limit=101", "limit=1.5", "limit=x"],
      minRating: ["minRating=6", "minRating=-1", "minRating=x", "minRating=Infinity"],
      sort: ["sort=price"],
      q: ["q=a&q=b", "q=%00", `q=${"x".repeat(101)}`],
      cursor: [
        "cursor=nonsense",
        `sort=newest&cursor=${ratingCursor}`,
        `cursor=${encode(["rating", 4, 1e12, "a"])}`,
        `cursor=${encode(["rating", 4, 1, "a\u0000"])}`,
        `sort=newest&cursor=${encode(["newest", "now", "a"])}`,
      ],
      status: ["status=PENDING"],
    };
    for (const [field, values] of Object.entries(queries)) {
      for (const query of values) {
        const res = await get(`?${query}`);
        assert.equal(res.status, 400, `${query} gave ${res.text}`);
        assert.deepEqual(Object.keys(res.body.error.details.fields), [field], query);
      }
    }
  });
});
