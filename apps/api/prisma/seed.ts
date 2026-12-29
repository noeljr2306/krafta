import "dotenv/config";

import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

import { seedDatabase } from "./seed-data.js";
import { assertSeedAllowed, seedPassword } from "./seed-guard.js";

async function main(): Promise<void> {
  // Must run before anything touches the database: the seed deletes all data.
  const url = assertSeedAllowed(process.env);
  const password = seedPassword(process.env, url);

  const prisma = new PrismaClient({ datasourceUrl: url, errorFormat: "minimal" });
  try {
    const emails = await seedDatabase(prisma, await bcrypt.hash(password, 12));
    console.log(`Seeded. Every demo account uses ${process.env.SEED_PASSWORD ? "SEED_PASSWORD" : `"${password}"`}:`);
    for (const email of emails) console.log(`  ${email}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
