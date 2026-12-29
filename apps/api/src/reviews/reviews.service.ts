import { Injectable } from "@nestjs/common";
import { BookingStatus, Prisma } from "@prisma/client";

import type { CurrentUserData } from "../auth/decorators.js";
import type { BookingResponse } from "../bookings/bookings.dto.js";
import { BookingsService } from "../bookings/bookings.service.js";
import { ApiException } from "../errors/api-exception.js";
import { afterCursor, NEWEST_FIRST, toPage } from "../pagination/newest-first.js";
import { DEFAULT_LIMIT, type PageQueryDto } from "../pagination/page-query.dto.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { DirectoryService } from "../technicians/directory.service.js";
import type { CreateReviewDto, ReviewPage } from "./reviews.dto.js";

/** The only place that writes reviews, and the rating and count on a profile. */
@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly directory: DirectoryService,
  ) {}

  async create(customer: CurrentUserData, bookingId: string, dto: CreateReviewDto): Promise<BookingResponse> {
    const booking = await this.bookings.get(customer, bookingId);
    // COMPLETED is final, so this cannot change before the review is saved.
    if (booking.status !== BookingStatus.COMPLETED) {
      throw new ApiException("INVALID_TRANSITION", "Only a completed booking can be reviewed");
    }
    const { rating, comment } = dto;
    const technicianId = booking.technician.id;
    try {
      await this.prisma.$transaction(async (tx) => {
        // Locked first, so that of two reviews at once the second counts the first.
        await tx.$queryRaw`SELECT id FROM "Technician" WHERE id = ${technicianId} FOR UPDATE`;
        await tx.review.create({ data: { bookingId, customerId: customer.id, technicianId, rating, comment } });
        const { _avg, _count } = await tx.review.aggregate({
          where: { technicianId },
          _avg: { rating: true },
          _count: true,
        });
        await tx.technician.update({
          where: { id: technicianId },
          data: { averageRating: _avg.rating ?? 0, reviewCount: _count },
          select: { id: true },
        });
      });
    } catch (error) {
      // `bookingId` is unique, so a second review ends here even when both are sent at once.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ApiException("ALREADY_REVIEWED", "You have already reviewed this booking");
      }
      throw error;
    }
    return this.bookings.get(customer, bookingId);
  }

  /** Newest first. */
  async list(technicianId: string, { limit = DEFAULT_LIMIT, cursor }: PageQueryDto): Promise<ReviewPage> {
    // Answers 404 for a hidden profile.
    await this.directory.get(technicianId);
    const rows = await this.prisma.review.findMany({
      where: { AND: [{ technicianId }, afterCursor(cursor)] },
      select: { id: true, rating: true, comment: true, createdAt: true, customer: { select: { name: true } } },
      orderBy: NEWEST_FIRST,
      take: limit + 1,
    });
    return toPage(rows, limit, ({ customer, ...review }) => ({ ...review, customerName: firstName(customer.name) }));
  }
}

function firstName(name: string | null): string | null {
  return name?.trim().split(/\s+/)[0] || null;
}
