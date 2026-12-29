import { Injectable, Logger } from "@nestjs/common";
import { ApplicationStatus, BookingStatus, EscrowStatus, PaymentMethod, Prisma, Role } from "@prisma/client";

import type { CurrentUserData } from "../auth/decorators.js";
import { ApiException } from "../errors/api-exception.js";
import type { BookingEvent } from "../notifications/messages.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { decodeCursor, encodeCursor, isDateCursor, isId } from "../pagination/cursor.js";
import { DEFAULT_LIMIT } from "../pagination/page-query.dto.js";
import { type Money, PaymentsService } from "../payments/payments.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  AcceptBookingDto,
  AdminListBookingsDto,
  BookingPage,
  BookingResponse,
  CreateBookingDto,
  PayBookingDto,
  ResolveBookingDto,
} from "./bookings.dto.js";
import { type Action, type Actor, allowedActions, findTransition, stillAllowed } from "./state-machine.js";

const PERSON = { select: { name: true, image: true, phone: true } } satisfies Prisma.UserDefaultArgs;
const WITH_PEOPLE = {
  customer: PERSON,
  technician: { select: { title: true, user: { select: { ...PERSON.select, deactivatedAt: true } } } },
  review: { select: { rating: true, comment: true, createdAt: true } },
} satisfies Prisma.BookingInclude;
type BookingWithPeople = Prisma.BookingGetPayload<{ include: typeof WITH_PEOPLE }>;

/** Statuses in which the two sides do not see each other's phone number. */
const PHONE_HIDDEN: BookingStatus[] = [BookingStatus.PENDING, BookingStatus.REJECTED, BookingStatus.CANCELLED];

const PAST_TENSE: Record<Action, string> = {
  accept: "accepted",
  reject: "rejected",
  cancel: "cancelled",
  pay: "paid",
  "work-done": "marked as done",
  release: "released",
  "auto-release": "released",
  dispute: "disputed",
  resolve: "resolved",
  "confirm-cash": "confirmed as paid in cash",
};

const HOURS_48 = 48 * 60 * 60 * 1000;
const DAYS_7 = 7 * 24 * 60 * 60 * 1000;

interface Effects {
  /** The other columns to set. A `status` here replaces the transition's own. */
  changes?: (booking: BookingWithPeople) => Prisma.BookingUncheckedUpdateManyInput;
  /** Runs after the update in the same transaction. If it throws, nothing changes. */
  then?: (tx: Prisma.TransactionClient, money: Money, booking: BookingWithPeople) => Promise<void>;
  /** Chooses between transitions that share an action. */
  to?: BookingStatus;
  /** Who hears about it is in `notifications/messages.ts`. Sent after the commit. */
  event?: BookingEvent;
}

/** Pays the professional and completes the booking. The customer, the job and an admin can all cause it. */
const RELEASE: Effects = {
  changes: () => ({ completedAt: new Date(), escrowStatus: EscrowStatus.RELEASED }),
  then: (_tx, money) => money.release(),
  event: "released",
};

/** The only place that changes a booking's status. */
@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(user: CurrentUserData, dto: CreateBookingDto): Promise<BookingResponse> {
    const { technicianId, description, address, scheduledFor } = dto;
    const technician = await this.prisma.technician.findFirst({
      where: { id: technicianId, applicationStatus: ApplicationStatus.APPROVED, user: { deactivatedAt: null } },
      select: { id: true },
    });
    // The same for an unknown ID, so that hidden profiles cannot be found this way.
    if (!technician) throw new ApiException("TECHNICIAN_UNAVAILABLE", "This professional cannot be booked");

    const booking = await this.prisma.booking.create({
      data: { customerId: user.id, technicianId, description, address, scheduledFor },
      include: WITH_PEOPLE,
    });
    this.notifications.booking("new-lead", booking.id);
    return toResponse(booking, user.role);
  }

  /** The caller's own bookings, or every booking for an admin. Newest first. */
  async list(user: CurrentUserData, query: AdminListBookingsDto): Promise<BookingPage> {
    const limit = query.limit ?? DEFAULT_LIMIT;
    const rows = await this.prisma.booking.findMany({
      where: {
        AND: [
          visibleTo(user),
          { status: { in: query.status } },
          query.overdue ? overdue() : {},
          query.priced ? { priceQuoted: { not: null } } : {},
          query.cursor === undefined ? {} : after(query.cursor),
        ],
      },
      include: WITH_PEOPLE,
      orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map((booking) => toResponse(booking, user.role)),
      nextCursor: last && rows.length > limit ? encodeCursor([last.requestedAt.toISOString(), last.id]) : null,
    };
  }

  async get(user: CurrentUserData, id: string): Promise<BookingResponse> {
    return toResponse(await this.load(user, id), user.role);
  }

  accept(user: CurrentUserData, id: string, dto: AcceptBookingDto): Promise<BookingResponse> {
    return this.act(user, id, "accept", {
      event: "accepted",
      changes: (booking) => {
        const scheduledFor = dto.scheduledFor ?? booking.scheduledFor;
        if (!scheduledFor || scheduledFor <= new Date()) {
          throw new ApiException("VALIDATION_FAILED", "Some fields are invalid", {
            fields: { scheduledFor: ["scheduledFor is required, because the customer did not set a future date"] },
          });
        }
        return { priceQuoted: dto.priceQuoted, scheduledFor };
      },
    });
  }

  reject(user: CurrentUserData, id: string): Promise<BookingResponse> {
    return this.act(user, id, "reject", { event: "rejected" });
  }

  cancel(user: CurrentUserData, id: string, reason?: string): Promise<BookingResponse> {
    return this.act(user, id, "cancel", {
      changes: () => ({ cancelledAt: new Date(), cancelledById: user.id, cancelReason: reason }),
    });
  }

  pay(user: CurrentUserData, id: string, { method }: PayBookingDto): Promise<BookingResponse> {
    if (method === PaymentMethod.CASH) {
      return this.act(user, id, "pay", {
        to: BookingStatus.CASH_PENDING,
        changes: () => ({ paymentMethod: PaymentMethod.CASH }),
        then: (tx, _money, booking) => lockActiveAccounts(tx, booking),
      });
    }
    return this.act(user, id, "pay", {
      to: BookingStatus.PAID,
      event: "paid",
      changes: () => ({ paymentMethod: PaymentMethod.ESCROW, escrowStatus: EscrowStatus.HELD }),
      // The price is only set on accepting, so it cannot have changed since the booking was read.
      then: async (tx, money, booking) => {
        await lockActiveAccounts(tx, booking);
        await money.hold(booking.priceQuoted ?? 0);
      },
    });
  }

  /**
   * Sets when the money can be released: 48 hours from now, or from the scheduled time if that is later, so
   * that the customer can still dispute after the visit. The status stays PAID.
   */
  workDone(user: CurrentUserData, id: string): Promise<BookingResponse> {
    return this.act(user, id, "work-done", {
      event: "work-done",
      changes: ({ scheduledFor }) => {
        const workDoneAt = new Date();
        const start = Math.max(workDoneAt.getTime(), scheduledFor?.getTime() ?? 0);
        return { workDoneAt, escrowDeadline: new Date(start + HOURS_48) };
      },
    });
  }

  release(user: CurrentUserData, id: string): Promise<BookingResponse> {
    return this.act(user, id, "release", RELEASE);
  }

  /** Stops the auto-release until an admin decides. */
  dispute(user: CurrentUserData, id: string, reason: string): Promise<BookingResponse> {
    return this.act(user, id, "dispute", {
      event: "disputed",
      changes: () => ({ disputeReason: reason, escrowStatus: EscrowStatus.DISPUTED }),
    });
  }

  resolve(admin: CurrentUserData, id: string, { resolution, note }: ResolveBookingDto): Promise<BookingResponse> {
    const refund = resolution === "REFUND";
    return this.act(admin, id, "resolve", {
      to: refund ? BookingStatus.CANCELLED : BookingStatus.COMPLETED,
      event: refund ? "resolved-refund" : "resolved-release",
      changes: refund
        ? () => ({ cancelledAt: new Date(), cancelledById: admin.id, escrowStatus: EscrowStatus.REFUNDED })
        : RELEASE.changes,
      then: async (tx, money) => {
        // Before the money moves, so that a decision that cannot be recorded pays nobody.
        await tx.auditLog.create({
          data: {
            ...{ actorId: admin.id, action: "booking.dispute_resolved", targetType: "Booking", targetId: id },
            details: { resolution, note },
          },
        });
        await (refund ? money.refund() : money.release());
      },
    });
  }

  /**
   * Releases every booking whose countdown is over. Safe to run in several copies at once: each
   * booking is checked again as it changes. One that fails is tried again on the next run.
   */
  async releaseDue(): Promise<{ released: number; failed: number }> {
    const due = await this.prisma.booking.findMany({
      where: { status: BookingStatus.PAID, workDoneAt: { not: null }, escrowDeadline: { lte: new Date() } },
      select: { id: true },
      orderBy: { escrowDeadline: "asc" },
    });
    const result = { released: 0, failed: 0 };
    for (const { id } of due) {
      try {
        const booking = await this.prisma.booking.findUniqueOrThrow({ where: { id }, include: WITH_PEOPLE });
        await this.transition("SYSTEM", booking, "auto-release", RELEASE);
        result.released += 1;
      } catch (error) {
        // Someone released or disputed it first. A missing hold also ends here, and is logged by PaymentsService.
        if (error instanceof ApiException && error.code === "INVALID_TRANSITION") continue;
        result.failed += 1;
        this.logger.error({ bookingId: id, err: error }, "Auto-release failed. The next run tries again");
      }
    }
    return result;
  }

  /** Records the caller's side. The second confirmation completes the booking. */
  confirmCash(user: CurrentUserData, id: string): Promise<BookingResponse> {
    const side = user.role === Role.PROFESSIONAL ? "cashConfirmedByPro" : "cashConfirmedByCustomer";
    return this.act(user, id, "confirm-cash", {
      changes: () => ({ [side]: true, status: BookingStatus.CASH_PENDING }),
      // The first update locked the row, so the later of two confirmations at once sees both.
      then: async (tx) => {
        await tx.booking.updateMany({
          where: { id, cashConfirmedByPro: true, cashConfirmedByCustomer: true },
          data: { status: BookingStatus.COMPLETED, completedAt: new Date() },
        });
      },
    });
  }

  /** A transition by a signed-in user, on a booking they can see. */
  private async act(user: CurrentUserData, id: string, action: Action, effects?: Effects): Promise<BookingResponse> {
    await this.transition(user.role, await this.load(user, id), action, effects);
    return this.get(user, id);
  }

  /** Makes a transition from the state machine. */
  private async transition(
    actor: Actor,
    booking: BookingWithPeople,
    action: Action,
    { changes, then, to, event }: Effects = {},
  ): Promise<void> {
    const { id } = booking;
    const transition = findTransition(action, actor, booking, to);
    if (!transition) throw notAllowed(action);
    const data = { status: transition.to, ...changes?.(booking) };

    await this.payments.transaction(id, async (tx, money) => {
      // Conditional, so that of two requests at once only one succeeds.
      const { count } = await tx.booking.updateMany({ where: stillAllowed(id, transition), data });
      if (count === 0) throw notAllowed(action);
      await then?.(tx, money, booking);
    });
    if (event) this.notifications.booking(event, id);
  }

  /** Someone else's booking is reported as missing, so that IDs cannot be probed. */
  private async load(user: CurrentUserData, id: string): Promise<BookingWithPeople> {
    const booking = isId(id)
      ? await this.prisma.booking.findFirst({ where: { AND: [{ id }, visibleTo(user)] }, include: WITH_PEOPLE })
      : null;
    if (!booking) throw new ApiException("NOT_FOUND", "Booking not found");
    return booking;
  }
}

/** Decided by role as well as ID, so that a caller's role is also their side of the booking. */
function visibleTo({ id, role }: CurrentUserData): Prisma.BookingWhereInput {
  switch (role) {
    case Role.CUSTOMER:
      return { customerId: id };
    case Role.PROFESSIONAL:
      return { technician: { userId: id } };
    case Role.ADMIN:
      return {};
  }
}

/** Money that is still held long after the job, usually because nobody marked it done. */
function overdue(): Prisma.BookingWhereInput {
  const before = { lt: new Date(Date.now() - DAYS_7) };
  return {
    status: BookingStatus.PAID,
    // The old app could accept a booking without a date.
    OR: [{ scheduledFor: before }, { scheduledFor: null, requestedAt: before }],
  };
}

/**
 * Refuses a payment when either side is deactivated. The lock makes a deactivation wait for the payment and
 * then find the money, or the payment wait for the deactivation. Without it both could succeed.
 */
async function lockActiveAccounts(tx: Prisma.TransactionClient, booking: BookingWithPeople): Promise<void> {
  const { customerId, technicianId } = booking;
  const accounts = await tx.$queryRaw<{ id: string; deactivatedAt: Date | null }[]>`
    SELECT id, "deactivatedAt" FROM "User"
    WHERE id = ${customerId} OR id = (SELECT "userId" FROM "Technician" WHERE id = ${technicianId})
    ORDER BY id FOR SHARE`;
  const deactivated = accounts.filter(({ deactivatedAt }) => deactivatedAt !== null);
  if (deactivated.some(({ id }) => id === customerId)) {
    throw new ApiException("ACCOUNT_DEACTIVATED", "This account is deactivated");
  }
  if (deactivated.length > 0) {
    throw new ApiException("TECHNICIAN_UNAVAILABLE", "This professional is no longer active, so the booking cannot be paid");
  }
}

function after(cursor: string): Prisma.BookingWhereInput {
  const [requestedAt, id] = decodeCursor(cursor, isDateCursor);
  return { OR: [{ requestedAt: { lt: requestedAt } }, { requestedAt, id: { lt: id } }] };
}

function notAllowed(action: Action): ApiException {
  return new ApiException("INVALID_TRANSITION", `This booking cannot be ${PAST_TENSE[action]} now`);
}

function toResponse(booking: BookingWithPeople, role: Role): BookingResponse {
  const { customer, technician } = booking;
  const phoneOf = ({ phone }: { phone: string | null }) => (PHONE_HIDDEN.includes(booking.status) ? null : phone);
  return {
    id: booking.id,
    status: booking.status,
    customer: { id: booking.customerId, name: customer.name, image: customer.image, phone: phoneOf(customer) },
    technician: {
      id: booking.technicianId,
      name: technician.user.name,
      image: technician.user.image,
      title: technician.title,
      phone: phoneOf(technician.user),
    },
    description: booking.description,
    address: booking.address,
    priceQuoted: booking.priceQuoted,
    paymentMethod: booking.paymentMethod,
    escrowStatus: booking.escrowStatus,
    escrowDeadline: booking.escrowDeadline,
    cashConfirmedByPro: booking.cashConfirmedByPro,
    cashConfirmedByCustomer: booking.cashConfirmedByCustomer,
    requestedAt: booking.requestedAt,
    scheduledFor: booking.scheduledFor,
    workDoneAt: booking.workDoneAt,
    completedAt: booking.completedAt,
    cancelledAt: booking.cancelledAt,
    cancelReason: booking.cancelReason,
    disputeReason: booking.disputeReason,
    review: booking.review,
    allowedActions: allowedActions(role, booking),
  };
}
