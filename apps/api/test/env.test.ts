import "reflect-metadata";

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import { InvalidEnvError, parseEnv } from "../src/config/env.js";

const DATABASE_URL = "postgresql://user:hunter2@localhost/db";
const JWT_SECRET = "hunter2-hunter2-hunter2-hunter2-hunter2";
const WEB_IP_SIGNING_SECRET = "shared-web-ip-signing-secret-for-tests";
const STORAGE = {
  S3_ENDPOINT: "https://files.example.com",
  S3_BUCKET: "ids",
  S3_ACCESS_KEY_ID: "key",
  S3_SECRET_ACCESS_KEY: "hunter2-storage",
};
const EMAIL = { RESEND_API_KEY: "re_hunter2", EMAIL_FROM: "Krafta <no-reply@example.com>" };
const REQUIRED = { DATABASE_URL, JWT_SECRET, WEB_IP_SIGNING_SECRET, ...STORAGE, ...EMAIL, ALLOW_SIMULATED_PAYMENTS: "true" };
const STARTUP_ENV = { JWT_SECRET, WEB_IP_SIGNING_SECRET, ...STORAGE, ...EMAIL, ALLOW_SIMULATED_PAYMENTS: "true" };

describe("parseEnv", () => {
  it("applies defaults and converts the port", () => {
    assert.deepEqual({ ...parseEnv(REQUIRED) }, {
      NODE_ENV: "production",
      PORT: 4000,
      LOG_LEVEL: "info",
      DATABASE_URL,
      JWT_SECRET,
      TRUST_PROXY: 0,
      WEB_IP_SIGNING_SECRET,
      ...STORAGE,
      S3_REGION: "us-east-1",
      SIMULATED_PAYMENT_FAILURES: [],
      AUTO_RELEASE_ENABLED: false,
      ID_RETENTION_ENABLED: false,
      ...EMAIL,
      ALLOW_SIMULATED_PAYMENTS: true,
      SENTRY_ENVIRONMENT: "production",
    });
    assert.equal(parseEnv({ ...REQUIRED, PORT: "8080" }).PORT, 8080);
  });

  it("reads the payment operations that should fail", () => {
    const parse = (SIMULATED_PAYMENT_FAILURES: string) =>
      parseEnv({ ...REQUIRED, NODE_ENV: "test", SIMULATED_PAYMENT_FAILURES }).SIMULATED_PAYMENT_FAILURES;
    assert.deepEqual(parse("hold, release"), ["hold", "release"]);
    assert.deepEqual(parse(""), []);
    assert.throws(() => parse("hold,steal"), /SIMULATED_PAYMENT_FAILURES/);
  });

  it("turns a job on only for exactly true", () => {
    for (const name of ["AUTO_RELEASE_ENABLED", "ID_RETENTION_ENABLED"] as const) {
      const parse = (value: string) => parseEnv({ ...REQUIRED, [name]: value })[name];
      assert.deepEqual([parse("true"), parse("false"), parse("")], [true, false, false]);
      for (const value of ["1", "yes", "TRUE"]) assert.throws(() => parse(value), new RegExp(`${name} must be true or false`));
    }
  });

  it("needs simulated payments to be allowed in production, and never simulates failures there", () => {
    for (const value of ["", "false"]) {
      const env = { ...REQUIRED, ALLOW_SIMULATED_PAYMENTS: value };
      assert.throws(() => parseEnv(env), /ALLOW_SIMULATED_PAYMENTS must be true in production/);
      assert.ok(parseEnv({ ...env, NODE_ENV: "development" }));
    }
    const failing = { ...REQUIRED, SIMULATED_PAYMENT_FAILURES: "hold" };
    assert.throws(() => parseEnv(failing), /SIMULATED_PAYMENT_FAILURES must not be set in production/);
  });

  it("names a missing or empty variable", () => {
    const expected = { message: "Invalid environment variables:\n  - DATABASE_URL is required" };
    assert.throws(() => parseEnv({ ...REQUIRED, DATABASE_URL: undefined }), expected);
    assert.throws(() => parseEnv({ ...REQUIRED, DATABASE_URL: "" }), expected);
  });

  it("requires a shared client IP signing key in production", () => {
    const withoutIpSecret = { ...REQUIRED, WEB_IP_SIGNING_SECRET: "" };
    assert.throws(() => parseEnv(withoutIpSecret), /WEB_IP_SIGNING_SECRET is required/);
    assert.ok(parseEnv({ ...withoutIpSecret, NODE_ENV: "development" }));
    assert.throws(
      () => parseEnv({ ...REQUIRED, WEB_IP_SIGNING_SECRET: "short" }),
      /WEB_IP_SIGNING_SECRET must be at least 32 characters/,
    );
  });

  it("reports every invalid variable without printing values", () => {
    assert.throws(
      () =>
        parseEnv({
          DATABASE_URL: "mysql://user:hunter2@localhost/db",
          JWT_SECRET: "hunter2",
          PORT: "abc",
          NODE_ENV: "staging",
          S3_ENDPOINT: "ftp://hunter2@files",
          S3_BUCKET: "ids",
          S3_ACCESS_KEY_ID: "key",
          RESEND_API_KEY: "hunter2 hunter2",
          EMAIL_FROM: "hunter2",
          SENTRY_DSN: "hunter2",
        }),
      (error) => {
        assert.ok(error instanceof InvalidEnvError);
        assert.equal(error.problems.length, 9);
        assert.doesNotMatch(error.message, /hunter2/);
        return true;
      },
    );
  });

  it("refuses the public example secret unless this is explicitly development", () => {
    const example = { ...REQUIRED, JWT_SECRET: "local-development-secret-do-not-deploy" };
    assert.ok(parseEnv({ ...example, NODE_ENV: "development" }));
    for (const env of [example, { ...example, NODE_ENV: "production" }]) {
      assert.throws(() => parseEnv(env), /JWT_SECRET must not be the example/);
    }
  });

  it("refuses the example storage key and an unencrypted remote store in production", () => {
    const example = { ...REQUIRED, S3_SECRET_ACCESS_KEY: "krafta-local-secret" };
    const http = { ...REQUIRED, S3_ENDPOINT: "http://files.example.com" };
    assert.throws(() => parseEnv(example), /S3_SECRET_ACCESS_KEY must not be the example/);
    assert.throws(() => parseEnv(http), /S3_ENDPOINT must use https/);
    for (const env of [example, http]) assert.ok(parseEnv({ ...env, NODE_ENV: "development" }));
    assert.ok(parseEnv({ ...REQUIRED, S3_ENDPOINT: "http://localhost:9100" }));
  });
});

describe("email settings", () => {
  const LOCAL = { ...REQUIRED, RESEND_API_KEY: "", EMAIL_FROM: "" };

  it("are required in production, and otherwise both or neither", () => {
    assert.throws(() => parseEnv(LOCAL), /RESEND_API_KEY is required\n.*EMAIL_FROM is required/);
    for (const NODE_ENV of ["development", "test"]) {
      const env = { ...LOCAL, NODE_ENV };
      assert.equal(parseEnv(env).RESEND_API_KEY, undefined);
      assert.throws(() => parseEnv({ ...env, RESEND_API_KEY: "re_1" }), /EMAIL_FROM is required/);
      assert.throws(() => parseEnv({ ...env, EMAIL_FROM: "a@example.com" }), /RESEND_API_KEY is required/);
    }
  });

  it("accept a sender with or without a name", () => {
    for (const EMAIL_FROM of ["no-reply@example.com", "Krafta <no-reply@example.com>"]) {
      assert.equal(parseEnv({ ...REQUIRED, EMAIL_FROM }).EMAIL_FROM, EMAIL_FROM);
    }
    assert.throws(() => parseEnv({ ...REQUIRED, EMAIL_FROM: "Krafta" }), /EMAIL_FROM must be an email address/);
  });
});

describe("startup", () => {
  it("stops with a clear message when configuration is invalid", () => {
    const main = fileURLToPath(new URL("../src/main.js", import.meta.url));
    // Keep a developer's .env from making the child process start successfully.
    const result = spawnSync(process.execPath, [main], {
      cwd: tmpdir(),
      env: {
        ...STARTUP_ENV,
        PATH: process.env.PATH,
        DATABASE_URL: "invalid",
      },
      encoding: "utf8",
      timeout: 20_000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /DATABASE_URL must be a postgresql:\/\/ URL/);
    assert.doesNotMatch(result.stderr, /\n\s+at /);
  });
});
