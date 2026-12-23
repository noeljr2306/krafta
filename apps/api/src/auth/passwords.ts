import bcrypt from "bcryptjs";

const ROUNDS = 12;
/** Hash of a discarded random value, compared when there is no user so that the time taken is similar. */
const NO_USER_HASH = "$2a$12$5M20knB8TSvMouYFEaNpo.y/fiRC6aEhEBMc4WWOI3azupVxrSvK.";

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, ROUNDS);
}

export async function passwordMatches(password: string, hash: string | null | undefined): Promise<boolean> {
  const matches = await bcrypt.compare(password, hash ?? NO_USER_HASH);
  return matches && Boolean(hash);
}
