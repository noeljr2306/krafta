import { Module } from "@nestjs/common";

import { BookingsModule } from "../bookings/bookings.module.js";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { AdminBookingsController } from "./admin-bookings.controller.js";
import { AdminListsService } from "./admin-lists.service.js";
import { AdminStatsController } from "./admin-stats.controller.js";
import { AdminTechniciansController } from "./admin-technicians.controller.js";
import { AdminUsersController } from "./admin-users.controller.js";
import { UserAccessService } from "./user-access.service.js";
import { VerificationService } from "./verification.service.js";

@Module({
  imports: [BookingsModule, NotificationsModule],
  controllers: [AdminBookingsController, AdminStatsController, AdminTechniciansController, AdminUsersController],
  providers: [AdminListsService, UserAccessService, VerificationService],
})
export class AdminModule {}
