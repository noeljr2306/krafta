import { Injectable } from "@nestjs/common";
import { BookingStatus, type Prisma } from "@prisma/client";

import { afterCursor, NEWEST_FIRST, toPage } from "../pagination/newest-first.js";
import { DEFAULT_LIMIT } from "../pagination/page-query.dto.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { toOwnProfile } from "../technicians/profiles.service.js";
import type {
  AdminListTechniciansDto,
  AdminListUsersDto,
  AdminStats,
  AdminTechnicianPage,
  AdminUserPage,
} from "./admin.dto.js";

/** Everything an admin sees about a user. Never the password hash. */
export const ADMIN_USER = {
  ...{ id: true, name: true, email: true, role: true, image: true, phone: true },
  ...{ createdAt: true, deactivatedAt: true },
} satisfies Prisma.UserSelect;

/** What admins read, except for bookings, which are in BookingsService. */
@Injectable()
export class AdminListsService {
  constructor(private readonly prisma: PrismaService) {}

  async stats(): Promise<AdminStats> {
    const [users, technicians, bookings, openDisputes] = await this.prisma.$transaction([
      this.prisma.user.count({ where: { deactivatedAt: null } }),
      this.prisma.technician.count({ where: { user: { deactivatedAt: null } } }),
      this.prisma.booking.count(),
      this.prisma.booking.count({ where: { status: BookingStatus.DISPUTED } }),
    ]);
    return { users, technicians, bookings, openDisputes };
  }

  async technicians(query: AdminListTechniciansDto): Promise<AdminTechnicianPage> {
    const { status, cursor, limit = DEFAULT_LIMIT } = query;
    const rows = await this.prisma.technician.findMany({
      where: { AND: [{ applicationStatus: status }, afterCursor(cursor)] },
      omit: { idDocument: true },
      include: { user: { select: { name: true, image: true, email: true, phone: true, deactivatedAt: true } } },
      orderBy: NEWEST_FIRST,
      take: limit + 1,
    });
    return toPage(rows, limit, (row) => {
      const { email, phone, deactivatedAt } = row.user;
      return { ...toOwnProfile(row), userId: row.userId, email, phone, createdAt: row.createdAt, deactivatedAt };
    });
  }

  async users({ q, role, cursor, limit = DEFAULT_LIMIT }: AdminListUsersDto): Promise<AdminUserPage> {
    const words = (q?.split(/\s+/) ?? []).map((word): Prisma.UserWhereInput => {
      // Prisma uses ILIKE here and does not escape its wildcards. Emails often have an underscore.
      const text = { contains: word.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" } as const;
      return { OR: [{ name: text }, { email: text }] };
    });
    const rows = await this.prisma.user.findMany({
      where: { AND: [{ role }, ...words, afterCursor(cursor)] },
      select: ADMIN_USER,
      orderBy: NEWEST_FIRST,
      take: limit + 1,
    });
    return toPage(rows, limit, (row) => row);
  }
}
