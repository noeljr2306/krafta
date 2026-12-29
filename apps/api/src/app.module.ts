import { type DynamicModule, Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { LoggerModule } from "nestjs-pino";
import type { DestinationStream } from "pino";

import { AdminModule } from "./admin/admin.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { BookingsModule } from "./bookings/bookings.module.js";
import { ConfigModule } from "./config/config.module.js";
import type { Env } from "./config/env.js";
import { FilesModule } from "./files/files.module.js";
import { HealthModule } from "./health/health.module.js";
import { ErrorReporting } from "./logging/error-reporting.js";
import { loggerOptions } from "./logging/logger-options.js";
import { PrismaModule } from "./prisma/prisma.module.js";
import { ReviewsModule } from "./reviews/reviews.module.js";
import { TechniciansModule } from "./technicians/technicians.module.js";
import { UsersModule } from "./users/users.module.js";

@Module({})
export class AppModule {
  /** `logDestination` lets tests read the logs. They go to stdout by default. */
  static forRoot(env: Env, logDestination?: DestinationStream): DynamicModule {
    return {
      module: AppModule,
      providers: [ErrorReporting],
      imports: [
        ConfigModule.forRoot(env),
        LoggerModule.forRoot(loggerOptions(env, logDestination)),
        ScheduleModule.forRoot(),
        PrismaModule,
        FilesModule,
        AdminModule,
        AuthModule,
        BookingsModule,
        HealthModule,
        ReviewsModule,
        TechniciansModule,
        UsersModule,
      ],
    };
  }
}
