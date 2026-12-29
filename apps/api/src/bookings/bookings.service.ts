import { Injectable } from "@nestjs/common";
import { ApplicationStatus, BookingStatus, Prisma, Role } from "@prisma/client";

import type { CurrentUserData } from "../auth/decorators.js";
import { ApiException } from "../errors/api-exception.js";
import { decodeCursor, encodeCursor, isId, isIsoDate } from "../pagination/cursor.js";
import { DEFAULT_LIMIT } from "../pagination/page-query.dto.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  AcceptBookingDto,
  BookingPage,
  BookingResponse,
  CreateBookingDto,
  ListBookingsDto,
} from "./bookings.dto.js";
import { allowedActions, type BuiltAction, findTransition } from "./state-machine.js";

const PERSON = { select: { name: true, image: true, phone: true } } satisfies Prisma.UserDefaultArgs;
const WITH_PEOPLE = {
  customer: PERSON,
  technician: { select: { title: true, user: PERSON } },
} satisfies Prisma.BookingInclude;
type BookingWithPeople = Prisma.BookingGetPayload<{ include: typeof WITH_PEOPLE }>;

/** Statuses in which the two sides do not see each other's phone number. */
const PHONE_HIDDEN: BookingStatus[] = [BookingStatus.PENDING, BookingStatus.REJECTED, BookingStatus.CANCELLED];

const PAST_TENSE: Record<BuiltAction, string> = { accept: "accepted", reject: "rejected", cancel: "cancelled" };

/** The only place that changes a booking's status. */
@Injectable()
export class BookingsService {
  constructor(private readonly prisma: PrismaService) {}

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
    return toResponse(booking, user.role);
  }

  /** The caller's own bookings, newest first. */
  async list(user: CurrentUserData, query: ListBookingsDto): Promise<BookingPage> {
    const limit = query.limit ?? DEFAULT_LIMIT;
    const rows = await this.prisma.booking.findMany({
      where: {
        AND: [visibleTo(user), { status: { in: query.status } }, query.cursor === undefined ? {} : after(query.cursor)],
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
    return this.act(user, id, "accept", (booking) => {
      const scheduledFor = dto.scheduledFor ?? booking.scheduledFor;
      if (!scheduledFor || scheduledFor <= new Date()) {
        throw new ApiException("VALIDATION_FAILED", "Some fields are invalid", {
          fields: { scheduledFor: ["scheduledFor is required, because the customer did not set a future date"] },
        });
      }
      return { priceQuoted: dto.priceQuoted, scheduledFor };
    });
  }

  reject(user: CurrentUserData, id: string): Promise<BookingResponse> {
    return this.act(user, id, "reject", () => ({}));
  }

  cancel(user: CurrentUserData, id: string, reason?: string): Promise<BookingResponse> {
    return this.act(user, id, "cancel", () => ({
      cancelledAt: new Date(),
      cancelledById: user.id,
      cancelReason: reason,
    }));
  }

  /** Makes a transition from the state machine. `changes` gives the other columns to set. */
  private async act(
    user: CurrentUserData,
    id: string,
    action: BuiltAction,
    changes: (booking: BookingWithPeople) => Prisma.BookingUncheckedUpdateManyInput,
  ): Promise<BookingResponse> {
    const booking = await this.load(user, id);
    const transition = findTransition(action, user.role, booking);
    if (!transition) throw notAllowed(action);

    // Conditional, so that of two requests at once only one succeeds.
    const { count } = await this.prisma.booking.updateMany({
      where: { ...transition.when, id, status: transition.from },
      data: { ...changes(booking), status: transition.to },
    });
    if (count === 0) throw notAllowed(action);
    return this.get(user, id);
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

function after(cursor: string): Prisma.BookingWhereInput {
  const [requestedAt, id] = decodeCursor(cursor, isBookingCursor);
  return { OR: [{ requestedAt: { lt: requestedAt } }, { requestedAt, id: { lt: id } }] };
}

function isBookingCursor(value: unknown): value is [string, string] {
  return Array.isArray(value) && value.length === 2 && isIsoDate(value[0]) && isId(value[1]);
}

function notAllowed(action: BuiltAction): ApiException {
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
    allowedActions: allowedActions(role, booking),
  };
}
