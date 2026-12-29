import { Module } from "@nestjs/common";

import { BookingsModule } from "../bookings/bookings.module.js";
import { AdminBookingsController } from "./admin-bookings.controller.js";
import { AdminTechniciansController } from "./admin-technicians.controller.js";
import { VerificationService } from "./verification.service.js";

@Module({
  imports: [BookingsModule],
  controllers: [AdminBookingsController, AdminTechniciansController],
  providers: [VerificationService],
})
export class AdminModule {}
