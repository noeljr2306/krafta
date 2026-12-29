import { Body, Controller, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiDefaultResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";

import { CurrentUser, type CurrentUserData, Public, RequireActive, Roles } from "../auth/decorators.js";
import { BookingResponse } from "../bookings/bookings.dto.js";
import { ApiErrors } from "../errors/api-errors.js";
import { ErrorResponse } from "../errors/error-response.dto.js";
import { PageQueryDto } from "../pagination/page-query.dto.js";
import { CreateReviewDto, ReviewPage } from "./reviews.dto.js";
import { ReviewsService } from "./reviews.service.js";

@ApiTags("reviews")
@ApiDefaultResponse({ type: ErrorResponse })
@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Post("bookings/:id/review")
  @HttpCode(200)
  @Roles("CUSTOMER")
  @RequireActive()
  @ApiBearerAuth()
  @ApiOperation({ summary: "Review a completed booking, once" })
  @ApiOkResponse({ type: BookingResponse })
  @ApiErrors("UNAUTHENTICATED", "FORBIDDEN", "ACCOUNT_DEACTIVATED")
  @ApiErrors("VALIDATION_FAILED", "NOT_FOUND", "INVALID_TRANSITION", "ALREADY_REVIEWED")
  create(
    @CurrentUser() user: CurrentUserData,
    @Param("id") id: string,
    @Body() body: CreateReviewDto,
  ): Promise<BookingResponse> {
    return this.reviews.create(user, id, body);
  }

  @Get("technicians/:id/reviews")
  @Public()
  @ApiOperation({ summary: "An approved professional's reviews, newest first" })
  @ApiOkResponse({ type: ReviewPage })
  @ApiErrors("VALIDATION_FAILED", "NOT_FOUND")
  list(@Param("id") id: string, @Query() query: PageQueryDto): Promise<ReviewPage> {
    return this.reviews.list(id, query);
  }
}
