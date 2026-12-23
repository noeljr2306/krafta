import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Refresh tokens look like `<session ID>.<secret>.<signature>`.
 *
 * The signature shows that a token was issued here even when its hash is no longer
 * stored, so any old token can revoke its session, and a made-up one cannot.
 *
 * A token's successor is derived from it with the server key. Parallel refreshes
 * therefore get the same new token, without the token itself being stored.
 */
export class RefreshTokens {
  private readonly key: Buffer;

  constructor(jwtSecret: string) {
    this.key = createHmac("sha256", jwtSecret).update("refresh-token-key").digest();
  }

  create(sessionId: string): string {
    return this.build(sessionId, randomBytes(32).toString("base64url"));
  }

  /** Returns the session ID, or null if the token was not issued here. */
  sessionId(token: string): string | null {
    const [sessionId, secret, signature, ...rest] = token.split(".");
    if (!sessionId || !secret || !signature || rest.length > 0) return null;
    const expected = Buffer.from(this.build(sessionId, secret));
    const actual = Buffer.from(token);
    return actual.length === expected.length && timingSafeEqual(actual, expected) ? sessionId : null;
  }

  successor(sessionId: string, token: string): string {
    return this.build(sessionId, this.hmac(`next:${token}`));
  }

  /** What is stored. The secret has 256 random bits, so a fast hash is enough. */
  static hash(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  private build(sessionId: string, secret: string): string {
    const body = `${sessionId}.${secret}`;
    return `${body}.${this.hmac(`sign:${body}`)}`;
  }

  private hmac(value: string): string {
    return createHmac("sha256", this.key).update(value).digest("base64url");
  }
}
