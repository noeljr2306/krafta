import { type DynamicModule, Module } from "@nestjs/common";
import { LoggerModule } from "nestjs-pino";
import type { DestinationStream } from "pino";

import { AuthModule } from "./auth/auth.module.js";
import { ConfigModule } from "./config/config.module.js";
import type { Env } from "./config/env.js";
import { HealthModule } from "./health/health.module.js";
import { loggerOptions } from "./logging/logger-options.js";
import { PrismaModule } from "./prisma/prisma.module.js";

@Module({})
export class AppModule {
  /** `logDestination` lets tests read the logs. They go to stdout by default. */
  static forRoot(env: Env, logDestination?: DestinationStream): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(env),
        LoggerModule.forRoot(loggerOptions(env, logDestination)),
        PrismaModule,
        AuthModule,
        HealthModule,
      ],
    };
  }
}
