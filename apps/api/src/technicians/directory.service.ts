import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { ApiException } from "../errors/api-exception.js";
import { decodeCursor, encodeCursor } from "../pagination/cursor.js";
import { DEFAULT_LIMIT } from "../pagination/page-query.dto.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { SINGLE_LINE } from "../validation/text.js";
import type { PublicTechnician, SearchTechniciansDto, Sort, TechnicianPage } from "./technicians.dto.js";

type Row = PublicTechnician & { createdAt: Date };

/** The only query for public profiles: what is visible and which columns are read is decided here. */
const SELECT_PUBLIC = Prisma.sql`
  SELECT t.id, u.name, u.image, t.title, t.bio, t."skillList" AS skills, t."categoryList" AS categories,
    t.city, t.area, t."baseRate", t."hourlyRate", t."averageRating", t."reviewCount", true AS "isVerified",
    t."createdAt"
  FROM "Technician" t JOIN "User" u ON u.id = t."userId"
  WHERE t."applicationStatus" = 'APPROVED' AND u."deactivatedAt" IS NULL`;

const SEARCHED_TEXT = Prisma.sql`lower(concat_ws(' ', u.name, t.title, t.bio, t.city, t.area,
  array_to_string(t."skillList", ' '), array_to_string(t."categoryList", ' ')))`;

/** Public search and profiles. */
@Injectable()
export class DirectoryService {
  constructor(private readonly prisma: PrismaService) {}

  async search(query: SearchTechniciansDto): Promise<TechnicianPage> {
    const { q, category, city, area, minRating, cursor } = query;
    const sort = query.sort ?? "rating";
    const limit = query.limit ?? DEFAULT_LIMIT;

    const conditions: Prisma.Sql[] = [];
    // strpos, unlike LIKE, has no wildcards to escape.
    for (const word of q?.split(/\s+/) ?? []) {
      conditions.push(Prisma.sql`strpos(${SEARCHED_TEXT}, lower(${word})) > 0`);
    }
    if (category !== undefined) {
      conditions.push(
        Prisma.sql`EXISTS (SELECT 1 FROM unnest(t."categoryList") c WHERE lower(c) = lower(${category}))`,
      );
    }
    if (city !== undefined) conditions.push(Prisma.sql`lower(trim(t.city)) = lower(${city})`);
    if (area !== undefined) conditions.push(Prisma.sql`lower(trim(t.area)) = lower(${area})`);
    if (minRating !== undefined) {
      conditions.push(Prisma.sql`t."averageRating" >= ${minRating}::double precision`);
    }
    if (cursor !== undefined) conditions.push(PAGING[sort].after(cursor));

    const rows = await this.prisma.$queryRaw<Row[]>`
      ${SELECT_PUBLIC}
      ${conditions.length > 0 ? Prisma.sql`AND ${Prisma.join(conditions, " AND ")}` : Prisma.empty}
      ORDER BY ${PAGING[sort].orderBy}
      LIMIT ${limit + 1}`;

    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map(toPublic),
      nextCursor: last && rows.length > limit ? PAGING[sort].cursorOf(last) : null,
    };
  }

  async get(id: string): Promise<PublicTechnician> {
    const rows = SINGLE_LINE.test(id) ? await this.prisma.$queryRaw<Row[]>`${SELECT_PUBLIC} AND t.id = ${id}` : [];
    if (!rows[0]) throw new ApiException("NOT_FOUND", "Technician not found");
    return toPublic(rows[0]);
  }
}

function toPublic(row: Row): PublicTechnician {
  const { id, name, image, title, bio, skills, categories, city, area } = row;
  const { baseRate, hourlyRate, averageRating, reviewCount, isVerified } = row;
  return {
    ...{ id, name, image, title, bio, skills, categories, city, area },
    ...{ baseRate, hourlyRate, averageRating, reviewCount, isVerified },
  };
}

interface Paging {
  orderBy: Prisma.Sql;
  cursorOf(row: Row): string;
  /** The condition for rows that come after the cursor. */
  after(cursor: string): Prisma.Sql;
}

/** Every order ends with the ID, so that it is the same on each request. */
const PAGING: Record<Sort, Paging> = {
  rating: {
    orderBy: Prisma.sql`t."averageRating" DESC, t."reviewCount" DESC, t.id DESC`,
    cursorOf: (row) => encodeCursor(["rating", row.averageRating, row.reviewCount, row.id]),
    after: (cursor) => {
      const [, rating, count, id] = decodeCursor(cursor, isRatingCursor);
      return Prisma.sql`(t."averageRating", t."reviewCount", t.id)
        < (${rating}::double precision, ${count}::integer, ${id})`;
    },
  },
  newest: {
    orderBy: Prisma.sql`t."createdAt" DESC, t.id DESC`,
    cursorOf: (row) => encodeCursor(["newest", row.createdAt.toISOString(), row.id]),
    after: (cursor) => {
      const [, createdAt, id] = decodeCursor(cursor, isNewestCursor);
      // The column holds UTC without a time zone. As text, the session's time zone has no effect.
      return Prisma.sql`(t."createdAt", t.id) < (${createdAt}::text::timestamp, ${id})`;
    },
  },
};

const isId = (value: unknown): value is string => typeof value === "string" && SINGLE_LINE.test(value);

function isRatingCursor(value: unknown): value is ["rating", number, number, string] {
  if (!Array.isArray(value) || value.length !== 4) return false;
  const [sort, rating, count, id] = value as unknown[];
  const isCount = Number.isInteger(count) && Math.abs(count as number) < 2 ** 31;
  return sort === "rating" && Number.isFinite(rating) && isCount && isId(id);
}

function isNewestCursor(value: unknown): value is ["newest", string, string] {
  if (!Array.isArray(value) || value.length !== 3) return false;
  const [sort, createdAt, id] = value as unknown[];
  return sort === "newest" && isIsoDate(createdAt) && isId(id);
}

function isIsoDate(value: unknown): boolean {
  if (typeof value !== "string" || !/^\d{4}-/.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === value;
}
