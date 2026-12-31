import { Body, Controller, Get, Header, HttpCode, Post } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiDefaultResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";

import { ApiErrors } from "../errors/api-errors.js";
import { ApiException } from "../errors/api-exception.js";
import { ErrorResponse } from "../errors/error-response.dto.js";
import { AccessTokenService } from "./access-token.service.js";
import { AccountResponse, AuthResponse, LoginDto, LogoutDto, RefreshDto, SignupDto, TokensResponse } from "./auth.dto.js";
import { AuthService } from "./auth.service.js";
import { ClientIp, CurrentUser, type CurrentUserData, Public, RequestHeader, RequireActive } from "./decorators.js";
import { RateLimiter } from "./rate-limiter.js";
import { SessionsService } from "./sessions.service.js";

@ApiTags("auth")
@ApiDefaultResponse({ type: ErrorResponse })
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
    private readonly accessTokens: AccessTokenService,
    private readonly limiter: RateLimiter,
  ) {}

  @Post("signup")
  @Public()
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Create a customer or professional account and sign in" })
  @ApiCreatedResponse({ type: AuthResponse })
  @ApiErrors("VALIDATION_FAILED", "EMAIL_TAKEN", "RATE_LIMITED")
  async signup(
    @Body() body: SignupDto,
    @ClientIp() ip: string,
    @RequestHeader("user-agent") device?: string,
  ): Promise<AuthResponse> {
    this.limiter.hitIp("signupIp", ip);
    return this.auth.signup(body, device);
  }

  @Post("login")
  @Public()
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Sign in" })
  @ApiOkResponse({ type: AuthResponse })
  @ApiErrors("VALIDATION_FAILED", "INVALID_CREDENTIALS", "ACCOUNT_DEACTIVATED", "RATE_LIMITED")
  async login(
    @Body() body: LoginDto,
    @ClientIp() ip: string,
    @RequestHeader("user-agent") device?: string,
  ): Promise<AuthResponse> {
    this.limiter.hitIp("loginIp", ip);
    return this.auth.login(body, ip, device);
  }

  @Post("refresh")
  @Public()
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Exchange a refresh token for a new pair of tokens" })
  @ApiOkResponse({ type: TokensResponse })
  @ApiErrors("VALIDATION_FAILED", "UNAUTHENTICATED", "SESSION_REVOKED", "ACCOUNT_DEACTIVATED", "RATE_LIMITED")
  async refresh(@Body() body: RefreshDto, @ClientIp() ip: string): Promise<TokensResponse> {
    this.limiter.hitIp("refreshIp", ip);
    return this.sessions.refresh(body.refreshToken);
  }

  // Public, so that a user can still log out after their access token has expired.
  @Post("logout")
  @Public()
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Revoke the session of the refresh token, the access token, or both" })
  @ApiNoContentResponse()
  @ApiErrors("VALIDATION_FAILED", "UNAUTHENTICATED")
  async logout(@Body() body: LogoutDto, @RequestHeader("authorization") authorization?: string): Promise<void> {
    const user = await this.accessTokens.fromHeader(authorization);
    if (user) await this.sessions.revoke(user.sessionId);
    const byToken = body.refreshToken ? await this.sessions.revokeByToken(body.refreshToken) : false;
    if (!user && !byToken) throw new ApiException("UNAUTHENTICATED", "Send a refresh token or an access token");
  }

  @Get("me")
  @RequireActive()
  @ApiBearerAuth()
  @ApiOperation({ summary: "The signed-in user's account" })
  @ApiOkResponse({ type: AccountResponse })
  @ApiErrors("UNAUTHENTICATED", "ACCOUNT_DEACTIVATED")
  me(@CurrentUser() user: CurrentUserData): Promise<AccountResponse> {
    return this.auth.account(user.id);
  }
}
