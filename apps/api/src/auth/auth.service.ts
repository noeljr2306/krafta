import { Injectable, Logger } from "@nestjs/common";
import type { User } from "@prisma/client";

import { ApiException } from "../errors/api-exception.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { createAccount, findUsersByEmail } from "./accounts.js";
import type { AccountResponse, AuthResponse, LoginDto, SignupDto } from "./auth.dto.js";
import { passwordMatches } from "./passwords.js";
import { clientKey, RateLimiter } from "./rate-limiter.js";
import { SessionsService } from "./sessions.service.js";

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
    private readonly limiter: RateLimiter,
  ) {}

  async signup(dto: SignupDto, device?: string): Promise<AuthResponse> {
    const user = await createAccount(this.prisma, dto, dto.role);
    return { ...(await this.sessions.start(user, device)), user: toAccount(user) };
  }

  async login(dto: LoginDto, ip: string, device?: string): Promise<AuthResponse> {
    const email = dto.email.toLowerCase();
    const uncount = this.limiter.hit("loginEmailIp", `${email} ${clientKey(ip)}`);
    let result: { user: User | undefined; matches: boolean };
    try {
      result = await this.checkPassword(dto);
    } catch (error) {
      uncount(); // The password was not checked, for example because the database is down.
      throw error;
    }
    const { user, matches } = result;
    if (!user || !matches) {
      if (this.limiter.loginFailed(email)) {
        this.logger.warn({ userId: user?.id ?? null }, "Many failed logins for one email");
      }
      throw new ApiException("INVALID_CREDENTIALS", "Wrong email or password");
    }
    uncount();
    // Only after the password check, so that it reveals nothing to anyone else.
    if (user.deactivatedAt) throw new ApiException("ACCOUNT_DEACTIVATED", "This account is deactivated");
    return { ...(await this.sessions.start(user, device)), user: toAccount(user) };
  }

  private async checkPassword({ email, password }: LoginDto): Promise<{ user: User | undefined; matches: boolean }> {
    const users = await findUsersByEmail(this.prisma, email);
    const user = users.length > 1 ? users.find((candidate) => candidate.email === email) : users[0];
    return { user, matches: await passwordMatches(password, user?.hashedPassword) };
  }

  async account(userId: string): Promise<AccountResponse> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new ApiException("UNAUTHENTICATED", "Sign in to continue");
    return toAccount(user);
  }
}

function toAccount({ id, name, email, role, image, phone }: User): AccountResponse {
  return { id, name, email, role, image, phone };
}
