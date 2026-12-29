import "reflect-metadata";
import "dotenv/config";

import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";

import { PrismaClient, Role } from "@prisma/client";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";

import { createAccount } from "./auth/accounts.js";
import { NewAccountDto } from "./auth/auth.dto.js";
import { databaseHosts, isLocalHost } from "./database/hosts.js";

const USAGE = `Usage: npm run admin:create -- --email <email> --name <name> [--confirm-host <host>]
The password is asked for, or read from standard input when that is not a terminal.
--confirm-host is required for a database on another machine.`;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { email: { type: "string" }, name: { type: "string" }, "confirm-host": { type: "string" } },
  });
  if (!values.email || !values.name) throw new Error(USAGE);

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const remote = databaseHosts(url).filter((host) => !isLocalHost(host));
  if (remote.some((host) => host !== values["confirm-host"])) {
    throw new Error(`The database is on ${remote.join(", ")}. To use it, add --confirm-host <host>.`);
  }

  const account = plainToInstance(NewAccountDto, {
    email: values.email,
    name: values.name,
    password: await readPassword(),
  });
  const problems = validateSync(account).flatMap((error) => Object.values(error.constraints ?? {}));
  if (problems.length > 0) throw new Error(problems.join("\n"));

  const prisma = new PrismaClient({ datasourceUrl: url, errorFormat: "minimal" });
  try {
    const user = await createAccount(prisma, account, Role.ADMIN);
    console.log(`Created admin ${user.email}`);
  } finally {
    await prisma.$disconnect();
  }
}

async function readPassword(): Promise<string> {
  if (!process.stdin.isTTY) {
    for await (const line of createInterface({ input: process.stdin })) return line;
    throw new Error("No password on standard input");
  }
  const password = await askHidden("Password: ");
  if ((await askHidden("Repeat password: ")) !== password) throw new Error("The passwords do not match");
  return password;
}

/** Shows the question, but not what is typed. */
async function askHidden(question: string): Promise<string> {
  process.stdout.write(question);
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const prompt = createInterface({ input: process.stdin, output: silent, terminal: true });
  prompt.on("SIGINT", () => {
    process.stdout.write("\n");
    process.exit(130);
  });
  try {
    return await prompt.question("");
  } finally {
    prompt.close();
    process.stdout.write("\n");
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
