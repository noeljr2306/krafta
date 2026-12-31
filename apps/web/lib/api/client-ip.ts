import { createHmac } from "node:crypto";
import { isIP } from "node:net";

const CLIENT_IP_HEADER = "x-krafta-client-ip";
const CLIENT_IP_TIMESTAMP_HEADER = "x-krafta-client-ip-timestamp";
const CLIENT_IP_SIGNATURE_HEADER = "x-krafta-client-ip-signature";

export function signedClientIpHeaders(incoming: Headers): Headers {
  const secret = process.env.WEB_IP_SIGNING_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV !== "production") return new Headers();
    throw new Error("WEB_IP_SIGNING_SECRET must be configured with at least 32 characters");
  }
  if (secret.length < 32) {
    throw new Error("WEB_IP_SIGNING_SECRET must be configured with at least 32 characters");
  }

  const forwarded = incoming.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (!forwarded || isIP(forwarded) === 0) {
    throw new Error("Trusted proxy did not provide a valid client IP address");
  }

  const timestamp = String(Date.now());
  const signature = createHmac("sha256", secret)
    .update(`${forwarded}.${timestamp}`)
    .digest("hex");
  return new Headers({
    [CLIENT_IP_HEADER]: forwarded,
    [CLIENT_IP_TIMESTAMP_HEADER]: timestamp,
    [CLIENT_IP_SIGNATURE_HEADER]: signature,
  });
}
