import { Injectable } from "@nestjs/common";

import { toAccount } from "../auth/accounts.js";
import type { AccountResponse } from "../auth/auth.dto.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { UpdateAccountDto } from "./users.dto.js";

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async update(userId: string, { name, phone }: UpdateAccountDto): Promise<AccountResponse> {
    return toAccount(await this.prisma.user.update({ where: { id: userId }, data: { name, phone } }));
  }
}
