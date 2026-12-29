import { Injectable } from "@nestjs/common";
import { BookingStatus, EscrowStatus, Prisma } from "@prisma/client";

import { ApiException } from "../errors/api-exception.js";
import { isId } from "../pagination/cursor.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { ADMIN_USER } from "./admin-lists.service.js";
import type { AdminUser } from "./admin.dto.js";

/** Long enough to wait for a payment that has locked the account. */
const TRANSACTION_TIMEOUT = 30_000;

/** Deactivates and reactivates accounts. Nothing is deleted, so the user's history remains. */
@Injectable()
export class UserAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async deactivate(adminId: string, userId: string): Promise<AdminUser> {
    if (adminId === userId) throw new ApiException("FORBIDDEN", "You cannot deactivate your own account");
    return this.change(adminId, userId, "user.deactivated", async (tx) => {
      // After the lock: a payment that was under way has now been saved.
      const bookings = await tx.booking.count({ where: holdsMoneyOf(userId) });
      if (bookings > 0) {
        throw new ApiException("FUNDS_HELD", "This user has money in escrow. Settle those bookings first", { bookings });
      }
      await tx.refreshSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    });
  }

  reactivate(adminId: string, userId: string): Promise<AdminUser> {
    return this.change(adminId, userId, "user.reactivated");
  }

  private async change(
    adminId: string,
    userId: string,
    action: "user.deactivated" | "user.reactivated",
    before?: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<AdminUser> {
    if (!isId(userId)) throw notFound();
    const deactivate = action === "user.deactivated";
    return this.prisma.$transaction(
      async (tx) => {
        // The admin too, so that two admins cannot deactivate each other and leave nobody.
        const accounts = await tx.$queryRaw<{ id: string; deactivatedAt: Date | null }[]>`
          SELECT id, "deactivatedAt" FROM "User" WHERE id IN (${adminId}, ${userId}) ORDER BY id FOR UPDATE`;
        if (accounts.find(({ id }) => id === adminId)?.deactivatedAt) {
          throw new ApiException("ACCOUNT_DEACTIVATED", "This account is deactivated");
        }
        const user = accounts.find(({ id }) => id === userId);
        if (!user) throw notFound();
        // Repeating it would move `deactivatedAt`, which the retention of ID documents counts from.
        if ((user.deactivatedAt !== null) === deactivate) {
          throw new ApiException("INVALID_TRANSITION", `This account is already ${deactivate ? "deactivated" : "active"}`);
        }

        await before?.(tx);
        await tx.auditLog.create({ data: { actorId: adminId, action, targetType: "User", targetId: userId } });
        return tx.user.update({
          where: { id: userId },
          data: { deactivatedAt: deactivate ? new Date() : null },
          select: ADMIN_USER,
        });
      },
      { timeout: TRANSACTION_TIMEOUT },
    );
  }
}

/** By status and by escrow, because rows from the old app can have only one of them right. */
function holdsMoneyOf(userId: string): Prisma.BookingWhereInput {
  return {
    AND: [
      { OR: [{ customerId: userId }, { technician: { userId } }] },
      {
        OR: [
          { status: { in: [BookingStatus.PAID, BookingStatus.DISPUTED] } },
          { escrowStatus: { in: [EscrowStatus.HELD, EscrowStatus.DISPUTED] } },
        ],
      },
    ],
  };
}

function notFound(): ApiException {
  return new ApiException("NOT_FOUND", "User not found");
}
