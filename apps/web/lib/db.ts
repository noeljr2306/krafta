import { PrismaClient } from "@prisma/client";

const globalForPrisma = global as unknown as {
  prisma: PrismaClient | undefined;
};

export const db = globalForPrisma.prisma ?? new PrismaClient({ datasourceUrl: process.env.krafta_DATABASE_URL });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
