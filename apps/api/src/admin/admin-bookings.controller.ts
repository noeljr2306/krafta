import { Body, Controller, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiDefaultResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";

import { CurrentUser, type CurrentUserData, Roles } from "../auth/decorators.js";
import { AdminListBookingsDto, BookingPage, BookingResponse, ResolveBookingDto } from "../bookings/bookings.dto.js";
import { BookingsService } from "../bookings/bookings.service.js";
import { ApiErrors } from "../errors/api-errors.js";
import { ErrorResponse } from "../errors/error-response.dto.js";

@ApiTags("admin")
@ApiBearerAuth()
@ApiDefaultResponse({ type: ErrorResponse })
@ApiErrors("UNAUTHENTICATED", "FORBIDDEN", "ACCOUNT_DEACTIVATED")
@Roles("ADMIN")
@Controller("admin/bookings")
export class AdminBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  @ApiOperation({ summary: "Every booking, newest first. `overdue=true` finds money that is still held" })
  @ApiOkResponse({ type: BookingPage })
  @ApiErrors("VALIDATION_FAILED")
  list(@CurrentUser() admin: CurrentUserData, @Query() query: AdminListBookingsDto): Promise<BookingPage> {
    return this.bookings.list(admin, query);
  }

  @Post(":id/resolve")
  @HttpCode(200)
  @ApiOperation({ summary: "Settle a dispute by paying the professional or refunding the customer" })
  @ApiOkResponse({ type: BookingResponse })
  @ApiErrors("VALIDATION_FAILED", "NOT_FOUND", "INVALID_TRANSITION", "PAYMENT_PROVIDER_ERROR")
  resolve(
    @CurrentUser() admin: CurrentUserData,
    @Param("id") id: string,
    @Body() body: ResolveBookingDto,
  ): Promise<BookingResponse> {
    return this.bookings.resolve(admin, id, body);
  }
}
