import { databaseHosts, isLocalHost } from "../src/database/hosts.js";

export const SEED_OVERRIDE = "ALLOW_DESTRUCTIVE_SEED";

type Env = Record<string, string | undefined>;

/**
 * Seeding deletes all data. Returns the database URL when seeding is allowed,
 * and throws in production or when the database is not on this machine.
 */
export function assertSeedAllowed(env: Env): string {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("Seed refused: DATABASE_URL is not set.");
  }

  let hosts: string[];
  try {
    hosts = databaseHosts(databaseUrl);
  } catch {
    throw new Error("Seed refused: DATABASE_URL is not a valid URL.");
  }
  if (env[SEED_OVERRIDE] === "true") return databaseUrl;

  const hint = `Seeding deletes all data. To do it anyway, set ${SEED_OVERRIDE}=true.`;

  if (env.NODE_ENV === "production" || env.VERCEL_ENV === "production") {
    throw new Error(`Seed refused: this is a production environment. ${hint}`);
  }

  const remote = hosts.find((host) => !isLocalHost(host));
  if (remote !== undefined) {
    throw new Error(
      `Seed refused: database host "${remote}" is not local. ${hint}`,
    );
  }

  return databaseUrl;
}

export const LOCAL_SEED_PASSWORD = "krafta-demo";

/**
 * The password for every demo account. The default is public, so production and
 * databases on other machines must be given their own in SEED_PASSWORD.
 */
export function seedPassword(env: Env, databaseUrl: string): string {
  if (env.SEED_PASSWORD) return env.SEED_PASSWORD;
  const production = env.NODE_ENV === "production" || env.VERCEL_ENV === "production";
  if (production || !databaseHosts(databaseUrl).every(isLocalHost)) {
    throw new Error("Seed refused: set SEED_PASSWORD, because the default demo password is public.");
  }
  return LOCAL_SEED_PASSWORD;
}
