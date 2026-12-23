import { Body, Controller, Get, Header, Headers, HttpCode, Ip, Post } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiDefaultResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";

import { ErrorResponse } from "../errors/error-response.dto.js";
import { AccountResponse, AuthResponse, LoginDto, RefreshDto, SignupDto, TokensResponse } from "./auth.dto.js";
import { AuthService } from "./auth.service.js";
import { CurrentUser, type CurrentUserData, Public, RequireActive } from "./decorators.js";
import { RateLimiter } from "./rate-limiter.js";
import { SessionsService } from "./sessions.service.js";

@ApiTags("auth")
@ApiDefaultResponse({ type: ErrorResponse })
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
    private readonly limiter: RateLimiter,
  ) {}

  @Post("signup")
  @Public()
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Create a customer or professional account and sign in" })
  @ApiCreatedResponse({ type: AuthResponse })
  async signup(
    @Body() body: SignupDto,
    @Ip() ip: string,
    @Headers("user-agent") device?: string,
  ): Promise<AuthResponse> {
    await this.limiter.hitIp("signupIp", ip);
    return this.auth.signup(body, device);
  }

  @Post("login")
  @Public()
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Sign in" })
  @ApiOkResponse({ type: AuthResponse })
  async login(
    @Body() body: LoginDto,
    @Ip() ip: string,
    @Headers("user-agent") device?: string,
  ): Promise<AuthResponse> {
    await this.limiter.hitIp("loginIp", ip);
    return this.auth.login(body, device);
  }

  @Post("refresh")
  @Public()
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Exchange a refresh token for a new pair of tokens" })
  @ApiOkResponse({ type: TokensResponse })
  async refresh(@Body() body: RefreshDto, @Ip() ip: string): Promise<TokensResponse> {
    await this.limiter.hitIp("refreshIp", ip);
    return this.sessions.refresh(body.refreshToken);
  }

  @Post("logout")
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Revoke the current session" })
  @ApiNoContentResponse()
  async logout(@CurrentUser() user: CurrentUserData): Promise<void> {
    await this.sessions.revoke(user.sessionId);
  }

  @Get("me")
  @RequireActive()
  @ApiBearerAuth()
  @ApiOperation({ summary: "The signed-in user's account" })
  @ApiOkResponse({ type: AccountResponse })
  me(@CurrentUser() user: CurrentUserData): Promise<AccountResponse> {
    return this.auth.account(user.id);
  }
}
