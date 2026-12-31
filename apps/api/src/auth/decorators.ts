import { createParamDecorator, type ExecutionContext, SetMetadata } from "@nestjs/common";
import type { Role } from "@prisma/client";
import type { Request } from "express";

/** Who is calling, taken from the access token. */
export interface CurrentUserData {
  id: string;
  role: Role;
  sessionId: string;
}

export interface AuthenticatedRequest extends Request {
  user: CurrentUserData;
}

export const PUBLIC_KEY = "auth:public";
export const ROLES_KEY = "auth:roles";
export const REQUIRE_ACTIVE_KEY = "auth:require-active";

/** Opens a route to callers without a token. Every other route needs one. */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/** Limits a route to these roles. Allowing ADMIN also applies `RequireActive`. */
export const Roles = (...roles: [Role, ...Role[]]) => SetMetadata(ROLES_KEY, roles);

/**
 * Checks the database that the user is active, and uses their current role. For routes
 * where a deactivated user's remaining access token must not work, such as payments.
 */
export const RequireActive = () => SetMetadata(REQUIRE_ACTIVE_KEY, true);

/** The signed-in user, as a controller parameter. Not available on public routes. */
export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<AuthenticatedRequest>().user,
);

/**
 * A request header, as a controller parameter. Unlike `@Headers()`, it is not documented as a parameter
 * that clients must send.
 */
export const RequestHeader = createParamDecorator((name: string, context: ExecutionContext) =>
  context.switchToHttp().getRequest<Request>().get(name),
);

/** Client address authenticated by the web tier, or the direct address for other API clients. */
export const ClientIp = createParamDecorator((_name: unknown, context: ExecutionContext) => {
  const request = context.switchToHttp().getRequest<Request & { verifiedClientIp?: string }>();
  return request.verifiedClientIp ?? request.ip;
});
