import { type PrismaClient, Prisma, Role, type User } from "@prisma/client";

import { ApiException } from "../errors/api-exception.js";
import { BLANK_PROFILE } from "../technicians/profile.js";
import type { AccountResponse, NewAccountDto } from "./auth.dto.js";
import { hashPassword } from "./passwords.js";

/** Older accounts can have capitals in their email, and two can differ only by case. */
export async function findUsersByEmail(prisma: PrismaClient, email: string): Promise<User[]> {
  // Not Prisma's case-insensitive filter: it uses ILIKE, where % and _ in an email are wildcards.
  // The input is lowercased here, as for the login limit. Postgres also turns "İ" into "i", which would
  // let one account be reached by spellings that are counted separately.
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "User" WHERE lower(email) = ${email.toLowerCase()} OR email = ${email}`;
  return rows.length === 0 ? [] : prisma.user.findMany({ where: { id: { in: rows.map(({ id }) => id) } } });
}

/** Creates the user, with a blank draft profile for a professional. The caller decides which roles are allowed. */
export async function createAccount(prisma: PrismaClient, account: NewAccountDto, role: Role): Promise<User> {
  if ((await findUsersByEmail(prisma, account.email)).length > 0) throw emailTaken();

  const hashedPassword = await hashPassword(account.password);
  try {
    return await prisma.user.create({
      data: {
        email: account.email,
        name: account.name,
        hashedPassword,
        role,
        ...(role === Role.PROFESSIONAL ? { technician: { create: BLANK_PROFILE } } : {}),
      },
    });
  } catch (error) {
    // Another signup took the email after the check above.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw emailTaken();
    throw error;
  }
}

export function toAccount({ id, name, email, role, image, phone }: User): AccountResponse {
  return { id, name, email, role, image, phone };
}

function emailTaken(): ApiException {
  return new ApiException("EMAIL_TAKEN", "This email is already registered");
}
