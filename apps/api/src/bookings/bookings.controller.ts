import { Body, Controller, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiDefaultResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";

import { CurrentUser, type CurrentUserData, RequireActive, Roles } from "../auth/decorators.js";
import { ApiErrors } from "../errors/api-errors.js";
import { ErrorResponse } from "../errors/error-response.dto.js";
import {
  AcceptBookingDto,
  BookingPage,
  BookingResponse,
  CancelBookingDto,
  CreateBookingDto,
  DisputeBookingDto,
  ListBookingsDto,
  PayBookingDto,
} from "./bookings.dto.js";
import { BookingsService } from "./bookings.service.js";

@ApiTags("bookings")
@ApiBearerAuth()
@ApiDefaultResponse({ type: ErrorResponse })
@ApiErrors("UNAUTHENTICATED", "FORBIDDEN", "ACCOUNT_DEACTIVATED")
@RequireActive()
@Controller("bookings")
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Post()
  @Roles("CUSTOMER")
  @ApiOperation({ summary: "Request a booking with an approved professional" })
  @ApiCreatedResponse({ type: BookingResponse })
  @ApiErrors("VALIDATION_FAILED", "TECHNICIAN_UNAVAILABLE")
  create(@CurrentUser() user: CurrentUserData, @Body() body: CreateBookingDto): Promise<BookingResponse> {
    return this.bookings.create(user, body);
  }

  @Get()
  @Roles("CUSTOMER", "PROFESSIONAL")
  @ApiOperation({ summary: "The caller's own bookings, newest first" })
  @ApiOkResponse({ type: BookingPage })
  @ApiErrors("VALIDATION_FAILED")
  list(@CurrentUser() user: CurrentUserData, @Query() query: ListBookingsDto): Promise<BookingPage> {
    return this.bookings.list(user, query);
  }

  @Get(":id")
  @Roles("CUSTOMER", "PROFESSIONAL", "ADMIN")
  @ApiOperation({ summary: "A booking, for its participants and admins" })
  @ApiOkResponse({ type: BookingResponse })
  @ApiErrors("NOT_FOUND")
  get(@CurrentUser() user: CurrentUserData, @Param("id") id: string): Promise<BookingResponse> {
    return this.bookings.get(user, id);
  }

  @Post(":id/accept")
  @HttpCode(200)
  @Roles("PROFESSIONAL")
  @ApiOperation({ summary: "Accept a pending booking with a price and a date" })
  @ApiOkResponse({ type: BookingResponse })
  @ApiErrors("VALIDATION_FAILED", "NOT_FOUND", "INVALID_TRANSITION")
  accept(
    @CurrentUser() user: CurrentUserData,
    @Param("id") id: string,
    @Body() body: AcceptBookingDto,
  ): Promise<BookingResponse> {
    return this.bookings.accept(user, id, body);
  }

  @Post(":id/reject")
  @HttpCode(200)
  @Roles("PROFESSIONAL")
  @ApiOperation({ summary: "Reject a pending booking" })
  @ApiOkResponse({ type: BookingResponse })
  @ApiErrors("NOT_FOUND", "INVALID_TRANSITION")
  reject(@CurrentUser() user: CurrentUserData, @Param("id") id: string): Promise<BookingResponse> {
    return this.bookings.reject(user, id);
  }

  @Post(":id/cancel")
  @HttpCode(200)
  @Roles("CUSTOMER")
  @ApiOperation({ summary: "Cancel a booking before it is paid" })
  @ApiBody({ type: CancelBookingDto, required: false })
  @ApiOkResponse({ type: BookingResponse })
  @ApiErrors("VALIDATION_FAILED", "NOT_FOUND", "INVALID_TRANSITION")
  cancel(
    @CurrentUser() user: CurrentUserData,
    @Param("id") id: string,
    @Body() body?: CancelBookingDto,
  ): Promise<BookingResponse> {
    return this.bookings.cancel(user, id, body?.reason);
  }

  @Post(":id/pay")
  @HttpCode(200)
  @Roles("CUSTOMER")
  @ApiOperation({ summary: "Pay an accepted booking into escrow, or choose cash" })
  @ApiOkResponse({ type: BookingResponse })
  @ApiErrors("VALIDATION_FAILED", "NOT_FOUND", "INVALID_TRANSITION", "TECHNICIAN_UNAVAILABLE", "PAYMENT_PROVIDER_ERROR")
  pay(
    @CurrentUser() user: CurrentUserData,
    @Param("id") id: string,
    @Body() body: PayBookingDto,
  ): Promise<BookingResponse> {
    return this.bookings.pay(user, id, body);
  }

  @Post(":id/work-done")
  @HttpCode(200)
  @Roles("PROFESSIONAL")
  @ApiOperation({ summary: "Mark the work done. The money can be released 48 hours later, or 48 hours after `scheduledFor` if that is later" })
  @ApiOkResponse({ type: BookingResponse })
  @ApiErrors("NOT_FOUND", "INVALID_TRANSITION")
  workDone(@CurrentUser() user: CurrentUserData, @Param("id") id: string): Promise<BookingResponse> {
    return this.bookings.workDone(user, id);
  }

  @Post(":id/release")
  @HttpCode(200)
  @Roles("CUSTOMER")
  @ApiOperation({ summary: "Release the held money to the professional" })
  @ApiOkResponse({ type: BookingResponse })
  @ApiErrors("NOT_FOUND", "INVALID_TRANSITION", "PAYMENT_PROVIDER_ERROR")
  release(@CurrentUser() user: CurrentUserData, @Param("id") id: string): Promise<BookingResponse> {
    return this.bookings.release(user, id);
  }

  @Post(":id/dispute")
  @HttpCode(200)
  @Roles("CUSTOMER")
  @ApiOperation({ summary: "Dispute a paid booking. The money stays held until an admin decides" })
  @ApiOkResponse({ type: BookingResponse })
  @ApiErrors("VALIDATION_FAILED", "NOT_FOUND", "INVALID_TRANSITION")
  dispute(
    @CurrentUser() user: CurrentUserData,
    @Param("id") id: string,
    @Body() body: DisputeBookingDto,
  ): Promise<BookingResponse> {
    return this.bookings.dispute(user, id, body.reason);
  }

  @Post(":id/confirm-cash")
  @HttpCode(200)
  @Roles("CUSTOMER", "PROFESSIONAL")
  @ApiOperation({ summary: "Confirm the caller's side of a cash payment" })
  @ApiOkResponse({ type: BookingResponse })
  @ApiErrors("NOT_FOUND", "INVALID_TRANSITION")
  confirmCash(@CurrentUser() user: CurrentUserData, @Param("id") id: string): Promise<BookingResponse> {
    return this.bookings.confirmCash(user, id);
  }
}
