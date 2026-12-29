import { Module } from "@nestjs/common";

import { PaymentsModule } from "../payments/payments.module.js";
import { AutoReleaseJob } from "./auto-release.job.js";
import { BookingsController } from "./bookings.controller.js";
import { BookingsService } from "./bookings.service.js";

@Module({
  imports: [PaymentsModule],
  controllers: [BookingsController],
  providers: [AutoReleaseJob, BookingsService],
  exports: [BookingsService],
})
export class BookingsModule {}
