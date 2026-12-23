import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import { normalizeIp } from "@nestjs/throttler";

import { ApiException } from "../errors/api-exception.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** Requests allowed in any period of `windowMs`. */
export const RATE_LIMITS = {
  loginIp: { limit: 100, windowMs: 15 * MINUTE },
  /** Failed logins only. Includes the IP, so that nobody can lock a user out from elsewhere. */
  loginEmailIp: { limit: 10, windowMs: 15 * MINUTE },
  signupIp: { limit: 20, windowMs: 60 * MINUTE },
  refreshIp: { limit: 300, windowMs: MINUTE },
  refreshSession: { limit: 30, windowMs: MINUTE },
} as const;

/** Failed logins for one email, from any IP, before a warning is logged. Not a limit: that would lock the user out. */
export const LOGIN_FAILURE_ALERT = { threshold: 100, windowMs: 15 * MINUTE };

type LimitName = keyof typeof RATE_LIMITS;

/** Counts are in memory: they reset on restart, and each API instance has its own. */
@Injectable()
export class RateLimiter implements OnModuleDestroy {
  /** When each counted request stops counting, oldest first. */
  private readonly hits = new Map<string, number[]>();
  private readonly sweep = setInterval(() => this.removeExpired(), MINUTE).unref();

  /**
   * Counts one request, and throws `RATE_LIMITED` if it is over the limit. Returns a
   * function that uncounts it, for limits on failures. Counting first, rather than after
   * a failure, stops parallel requests from all passing before any of them is counted.
   */
  hit(name: LimitName, key: string): () => void {
    const { limit, windowMs } = RATE_LIMITS[name];
    const id = `${name}:${key}`;
    const now = Date.now();
    const active = this.active(id, now);
    const oldest = active[0];
    if (oldest !== undefined && active.length >= limit) {
      throw new ApiException("RATE_LIMITED", "Too many attempts. Try again later", {
        retryAfterSeconds: Math.ceil((oldest - now) / SECOND),
      });
    }
    const expiresAt = now + windowMs;
    active.push(expiresAt);
    return () => {
      const current = this.hits.get(id);
      const index = current?.indexOf(expiresAt) ?? -1;
      if (index >= 0) current?.splice(index, 1);
    };
  }

  /** Counts a failed login without ever refusing one. Returns true when the count reaches the threshold. */
  loginFailed(email: string): boolean {
    const now = Date.now();
    const active = this.active(`loginFailed:${email}`, now);
    if (active.length >= LOGIN_FAILURE_ALERT.threshold) return false;
    return active.push(now + LOGIN_FAILURE_ALERT.windowMs) === LOGIN_FAILURE_ALERT.threshold;
  }

  /** As `hit`, by client address. */
  hitIp(name: LimitName, ip: string | undefined): () => void {
    return this.hit(name, clientKey(ip));
  }

  onModuleDestroy(): void {
    clearInterval(this.sweep);
  }

  /** The unexpired hits for `id`, as the stored array. */
  private active(id: string, now: number): number[] {
    const active = (this.hits.get(id) ?? []).filter((expiresAt) => expiresAt > now);
    this.hits.set(id, active);
    return active;
  }

  private removeExpired(): void {
    const now = Date.now();
    for (const [id, expiries] of this.hits) {
      if (expiries.every((expiresAt) => expiresAt <= now)) this.hits.delete(id);
    }
  }
}

/** IPv6 is counted per /64, which one client usually controls. */
export function clientKey(ip: string | undefined): string {
  return normalizeIp(ip ?? "unknown");
}
