import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";

import { Env } from "../config/env.js";

/**
 * Connects on the first query, not at startup, so the API can start and report
 * itself unhealthy while the database is down.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(env: Env) {
    super({
      datasourceUrl: env.DATABASE_URL,
      // The default format prints query arguments, which can hold password hashes.
      errorFormat: "minimal",
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
