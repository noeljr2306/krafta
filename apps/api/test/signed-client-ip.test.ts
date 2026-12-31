import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  signClientIp,
  verifyClientIp,
} from "../src/auth/signed-client-ip.js";

describe("signed client IP", () => {
  const secret = "shared-web-ip-signing-secret-at-least-32";
  const now = 1_800_000_000_000;

  it("accepts a current signature for a valid address", () => {
    const ip = "203.0.113.42";
    const timestamp = String(now);
    assert.equal(
      verifyClientIp(ip, timestamp, signClientIp(ip, now, secret), secret, now),
      ip,
    );
  });

  it("rejects unsigned, altered, invalid-address, and expired values", () => {
    const ip = "203.0.113.42";
    const timestamp = String(now);
    const signature = signClientIp(ip, now, secret);
    assert.equal(verifyClientIp(ip, timestamp, signature, "wrong secret", now), undefined);
    assert.equal(verifyClientIp("203.0.113.41", timestamp, signature, secret, now), undefined);
    assert.equal(verifyClientIp("not-an-ip", timestamp, signature, secret, now), undefined);
    assert.equal(verifyClientIp(ip, String(now - 60_001), signature, secret, now), undefined);
    assert.equal(verifyClientIp(ip, timestamp, undefined, secret, now), undefined);
  });
});
