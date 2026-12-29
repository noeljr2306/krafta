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
    if (this.isPublic(context)) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    let user = await this.accessTokens.fromHeader(req.get("authorization"));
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

  /** A method's own `@Roles()` or `@RequireActive()` wins over `@Public()`, wherever that is set. */
  private isPublic(context: ExecutionContext): boolean {
    const restricted = [ROLES_KEY, REQUIRE_ACTIVE_KEY].some((key) =>
      this.reflector.get<unknown>(key, context.getHandler()),
    );
    return !restricted && this.metadata<boolean>(context, PUBLIC_KEY) === true;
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
