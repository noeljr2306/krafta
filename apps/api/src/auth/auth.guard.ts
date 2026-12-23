import { type CanActivate, type ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Role } from "@prisma/client";

import { ApiException } from "../errors/api-exception.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { AccessTokenService } from "./access-token.service.js";
import {
  type AuthenticatedRequest,
  type CurrentUserData,
  PUBLIC_KEY,
  REQUIRE_ACTIVE_KEY,
  ROLES_KEY,
} from "./decorators.js";

/** Applied to every route. See the decorators for how a route changes what is required. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accessTokens: AccessTokenService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.metadata<boolean>(context, PUBLIC_KEY)) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = /^Bearer (\S+)$/i.exec(req.get("authorization") ?? "")?.[1];
    let user = token ? await this.accessTokens.verify(token) : null;
    if (!user) throw new ApiException("UNAUTHENTICATED", "Sign in to continue");

    const roles = this.metadata<Role[]>(context, ROLES_KEY);
    if (this.metadata<boolean>(context, REQUIRE_ACTIVE_KEY) || roles?.includes(Role.ADMIN)) {
      user = await this.loadActive(user);
    }
    if (roles && !roles.includes(user.role)) {
      throw new ApiException("FORBIDDEN", "Your account cannot do this");
    }
    req.user = user;
    return true;
  }

  private async loadActive(user: CurrentUserData): Promise<CurrentUserData> {
    const current = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { role: true, deactivatedAt: true },
    });
    if (!current) throw new ApiException("UNAUTHENTICATED", "Sign in to continue");
    if (current.deactivatedAt) throw new ApiException("ACCOUNT_DEACTIVATED", "This account is deactivated");
    return { ...user, role: current.role };
  }

  /** A decorator on the method wins over one on the controller. */
  private metadata<T>(context: ExecutionContext, key: string): T | undefined {
    return this.reflector.getAllAndOverride<T | undefined>(key, [context.getHandler(), context.getClass()]);
  }
}
