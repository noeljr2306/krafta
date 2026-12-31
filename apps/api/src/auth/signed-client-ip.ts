import { createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

import type { NextFunction, Request, Response } from "express";

export const CLIENT_IP_HEADER = "x-krafta-client-ip";
export const CLIENT_IP_TIMESTAMP_HEADER = "x-krafta-client-ip-timestamp";
export const CLIENT_IP_SIGNATURE_HEADER = "x-krafta-client-ip-signature";
const MAX_SIGNATURE_AGE_MS = 60_000;

interface RequestWithVerifiedClientIp extends Request {
  verifiedClientIp?: string;
}

export function signClientIp(ip: string, timestamp: number, secret: string): string {
  return createHmac("sha256", secret).update(`${ip}.${timestamp}`).digest("hex");
}

export function verifyClientIp(
  ip: string | undefined,
  timestampValue: string | undefined,
  signature: string | undefined,
  secret: string,
  now = Date.now(),
): string | undefined {
  if (!ip || !timestampValue || !signature || isIP(ip) === 0) return undefined;
  const timestamp = Number(timestampValue);
  if (!Number.isSafeInteger(timestamp) || Math.abs(now - timestamp) > MAX_SIGNATURE_AGE_MS) {
    return undefined;
  }
  if (!/^[\da-f]{64}$/i.test(signature)) return undefined;

  const expected = Buffer.from(signClientIp(ip, timestamp, secret), "hex");
  const received = Buffer.from(signature, "hex");
  return timingSafeEqual(expected, received) ? ip : undefined;
}

export function signedClientIpMiddleware(secret?: string) {
  return (request: Request, _response: Response, next: NextFunction) => {
    if (secret) {
      const req = request as RequestWithVerifiedClientIp;
      req.verifiedClientIp = verifyClientIp(
        req.get(CLIENT_IP_HEADER),
        req.get(CLIENT_IP_TIMESTAMP_HEADER),
        req.get(CLIENT_IP_SIGNATURE_HEADER),
        secret,
      );
    }
    next();
  };
}
