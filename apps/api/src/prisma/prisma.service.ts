import { Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";

import { Env } from "../config/env.js";

/**
 * Connects on the first query, not at startup, so the API can start and report
 * itself unhealthy while the database is down.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnApplicationShutdown {
  constructor(env: Env) {
    super({
      datasourceUrl: env.DATABASE_URL,
      // The default format prints query arguments, which can hold password hashes.
      errorFormat: "minimal",
    });
  }

  /** Not `onModuleDestroy`, which runs while requests are still open: disconnecting undoes their transactions. */
  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }
}
