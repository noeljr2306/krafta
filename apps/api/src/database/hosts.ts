const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/** Every host the URL can connect to. A `host` query parameter overrides the main one. */
export function databaseHosts(databaseUrl: string): string[] {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    // The original error can contain the password, so it is not passed on.
    throw new Error("DATABASE_URL is not a valid URL");
  }
  return [url.hostname, ...url.searchParams.getAll("host")];
}

/** An absolute path is a Unix socket, which is always on this machine. */
export function isLocalHost(host: string): boolean {
  return LOCAL_HOSTS.has(host.toLowerCase()) || host.startsWith("/");
}
