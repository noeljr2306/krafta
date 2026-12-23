const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export const SEED_OVERRIDE = "ALLOW_DESTRUCTIVE_SEED";

type Env = Record<string, string | undefined>;

/** Every host the URL can connect to. A `host` query parameter overrides the main one. */
function databaseHosts(databaseUrl: string): string[] {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    // The original error can contain the password, so it is not passed on.
    throw new Error("Seed refused: krafta_DATABASE_URL is not a valid URL.");
  }
  return [url.hostname, ...url.searchParams.getAll("host")];
}

/** An absolute path is a Unix socket, which is always on this machine. */
function isLocal(host: string): boolean {
  return LOCAL_HOSTS.has(host.toLowerCase()) || host.startsWith("/");
}

/**
 * Seeding deletes all data. Returns the database URL when seeding is allowed,
 * and throws in production or when the database is not on this machine.
 */
export function assertSeedAllowed(env: Env): string {
  const databaseUrl = env.krafta_DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("Seed refused: krafta_DATABASE_URL is not set.");
  }

  const hosts = databaseHosts(databaseUrl);
  if (env[SEED_OVERRIDE] === "true") return databaseUrl;

  const hint = `Seeding deletes all data. To do it anyway, set ${SEED_OVERRIDE}=true.`;

  if (env.NODE_ENV === "production" || env.VERCEL_ENV === "production") {
    throw new Error(`Seed refused: this is a production environment. ${hint}`);
  }

  const remote = hosts.find((host) => !isLocal(host));
  if (remote !== undefined) {
    throw new Error(
      `Seed refused: database host "${remote}" is not local. ${hint}`,
    );
  }

  return databaseUrl;
}
