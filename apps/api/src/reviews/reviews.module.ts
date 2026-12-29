import { Module } from "@nestjs/common";

import { BookingsModule } from "../bookings/bookings.module.js";
import { TechniciansModule } from "../technicians/technicians.module.js";
import { ReviewsController } from "./reviews.controller.js";
import { ReviewsService } from "./reviews.service.js";

@Module({
  imports: [BookingsModule, TechniciansModule],
  controllers: [ReviewsController],
  providers: [ReviewsService],
})
export class ReviewsModule {}
