import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";

import { Env } from "../config/env.js";
import { BookingsService } from "./bookings.service.js";

/** Releases held money once the deadline set by marking the work done has passed. Does nothing unless AUTO_RELEASE_ENABLED is true. */
@Injectable()
export class AutoReleaseJob {
  private readonly logger = new Logger(AutoReleaseJob.name);

  constructor(
    private readonly env: Env,
    private readonly bookings: BookingsService,
  ) {}

  @Cron(CronExpression.EVERY_5_MINUTES, { name: "auto-release", waitForCompletion: true })
  async run(): Promise<void> {
    if (!this.env.AUTO_RELEASE_ENABLED) return;
    try {
      const result = await this.bookings.releaseDue();
      if (result.released + result.failed > 0) this.logger.log(result, "Auto-release finished");
    } catch (error) {
      this.logger.error({ err: error }, "Auto-release could not run");
    }
  }
}
