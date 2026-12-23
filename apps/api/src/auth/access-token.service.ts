import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { Role } from "@prisma/client";

import type { CurrentUserData } from "./decorators.js";

export const ACCESS_TOKEN_SECONDS = 15 * 60;

interface Claims {
  sub: string;
  role: Role;
  sid: string;
}

@Injectable()
export class AccessTokenService {
  constructor(private readonly jwt: JwtService) {}

  sign(user: CurrentUserData): Promise<string> {
    const claims: Claims = { sub: user.id, role: user.role, sid: user.sessionId };
    return this.jwt.signAsync(claims);
  }

  /** The caller named by an Authorization header, or null if it has no valid access token. */
  async fromHeader(authorization: string | undefined): Promise<CurrentUserData | null> {
    const token = /^Bearer (\S+)$/i.exec(authorization ?? "")?.[1];
    return token ? this.verify(token) : null;
  }

  private async verify(token: string): Promise<CurrentUserData | null> {
    try {
      const { sub, role, sid } = await this.jwt.verifyAsync<Claims>(token);
      return { id: sub, role, sessionId: sid };
    } catch {
      return null;
    }
  }
}
