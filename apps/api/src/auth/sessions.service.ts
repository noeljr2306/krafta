import { randomUUID } from "node:crypto";

import { Injectable } from "@nestjs/common";
import type { User } from "@prisma/client";

import { Env } from "../config/env.js";
import { ApiException } from "../errors/api-exception.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { ACCESS_TOKEN_SECONDS, AccessTokenService } from "./access-token.service.js";
import { RateLimiter } from "./rate-limiter.js";
import { RefreshTokens } from "./refresh-tokens.js";

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
/** How long the previous refresh token still works, so that parallel requests do not look like theft. */
export const GRACE_MS = 30 * 1000;

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

@Injectable()
export class SessionsService {
  private readonly refreshTokens: RefreshTokens;

  constructor(
    env: Env,
    private readonly prisma: PrismaService,
    private readonly accessTokens: AccessTokenService,
    private readonly limiter: RateLimiter,
  ) {
    this.refreshTokens = new RefreshTokens(env.JWT_SECRET);
  }

  async start(user: Pick<User, "id" | "role">, device?: string): Promise<Tokens> {
    const id = randomUUID();
    const refreshToken = this.refreshTokens.create(id);
    await this.prisma.refreshSession.create({
      data: {
        id,
        userId: user.id,
        tokenHash: RefreshTokens.hash(refreshToken),
        expiresAt: new Date(Date.now() + SESSION_MS),
        device: device?.slice(0, 200) ?? null,
      },
    });
    return this.tokens(user, id, refreshToken);
  }

  async refresh(token: string): Promise<Tokens> {
    const id = this.refreshTokens.sessionId(token);
    if (!id) throw new ApiException("UNAUTHENTICATED", "Invalid refresh token");
    this.limiter.hit("refreshSession", id);

    const session = await this.prisma.refreshSession.findUnique({
      where: { id },
      include: { user: { select: { id: true, role: true, deactivatedAt: true } } },
    });
    if (session?.user.deactivatedAt) {
      await this.revoke(id);
      throw new ApiException("ACCOUNT_DEACTIVATED", "This account is deactivated");
    }
    const now = new Date();
    if (!session || session.revokedAt || session.expiresAt <= now) throw sessionEnded();

    const hash = RefreshTokens.hash(token);
    const next = this.refreshTokens.successor(id, token);
    // Conditional, so only one of several parallel requests replaces the token.
    const { count } = await this.prisma.refreshSession.updateMany({
      where: { id, tokenHash: hash, revokedAt: null },
      data: {
        tokenHash: RefreshTokens.hash(next),
        previousTokenHash: hash,
        rotatedAt: now,
        expiresAt: new Date(now.getTime() + SESSION_MS),
      },
    });
    if (count === 0 && !(await this.isInGraceWindow(id, hash))) {
      await this.revoke(id);
      throw sessionEnded();
    }
    return this.tokens(session.user, id, next);
  }

  /** Ends the session of any refresh token issued here, even an old one. Returns false if it was not. */
  async revokeByToken(token: string): Promise<boolean> {
    const id = this.refreshTokens.sessionId(token);
    if (id) await this.revoke(id);
    return id !== null;
  }

  async revoke(id: string): Promise<void> {
    await this.prisma.refreshSession.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async isInGraceWindow(id: string, hash: string): Promise<boolean> {
    const session = await this.prisma.refreshSession.findFirst({
      where: { id, previousTokenHash: hash, revokedAt: null, rotatedAt: { gte: new Date(Date.now() - GRACE_MS) } },
      select: { id: true },
    });
    return session !== null;
  }

  private async tokens(user: Pick<User, "id" | "role">, sessionId: string, refreshToken: string): Promise<Tokens> {
    const accessToken = await this.accessTokens.sign({ id: user.id, role: user.role, sessionId });
    return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_SECONDS };
  }
}

function sessionEnded(): ApiException {
  return new ApiException("SESSION_REVOKED", "Your session has ended. Sign in again");
}
