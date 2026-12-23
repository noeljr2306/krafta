import { Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { normalizeIp, ThrottlerStorageService } from "@nestjs/throttler";

import { ApiException } from "../errors/api-exception.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** Requests allowed in any period of `windowMs`. */
export const RATE_LIMITS = {
  loginIp: { limit: 100, windowMs: 15 * MINUTE },
  loginEmail: { limit: 10, windowMs: 15 * MINUTE },
  signupIp: { limit: 20, windowMs: 60 * MINUTE },
  refreshIp: { limit: 300, windowMs: MINUTE },
  refreshSession: { limit: 30, windowMs: MINUTE },
} as const;

type LimitName = keyof typeof RATE_LIMITS;

/** Counts are in memory: they reset on restart, and each API instance has its own. */
@Injectable()
export class RateLimiter implements OnApplicationShutdown {
  private readonly storage = new ThrottlerStorageService();

  /** Counts one request, and throws `RATE_LIMITED` if it is over the limit. */
  async hit(name: LimitName, key: string): Promise<void> {
    const { limit, windowMs } = RATE_LIMITS[name];
    const result = await this.storage.increment(`${name}:${key}`, windowMs, limit, 0, name);
    if (result.isBlocked) {
      throw new ApiException("RATE_LIMITED", "Too many attempts. Try again later", {
        retryAfterSeconds: Math.max(1, result.timeToBlockExpire),
      });
    }
  }

  /** As `hit`, by client address. IPv6 is counted per /64, which one client usually controls. */
  hitIp(name: LimitName, ip: string | undefined): Promise<void> {
    return this.hit(name, normalizeIp(ip ?? "unknown"));
  }

  onApplicationShutdown(): void {
    this.storage.onApplicationShutdown();
  }
}
