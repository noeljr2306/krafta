/**
 * The schema belongs to the API, which names this variable DATABASE_URL. Without this check
 * Prisma would fall back to that name and could connect to another database.
 */
export function databaseUrl(): string {
  const url = process.env.krafta_DATABASE_URL;
  if (!url) throw new Error("krafta_DATABASE_URL is not set. Add it to apps/web/.env");
  return url;
}
