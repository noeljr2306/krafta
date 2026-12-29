import "reflect-metadata";

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import { InvalidEnvError, parseEnv } from "../src/config/env.js";

const DATABASE_URL = "postgresql://user:hunter2@localhost/db";
const JWT_SECRET = "hunter2-hunter2-hunter2-hunter2-hunter2";
const STORAGE = {
  S3_ENDPOINT: "https://files.example.com",
  S3_BUCKET: "ids",
  S3_ACCESS_KEY_ID: "key",
  S3_SECRET_ACCESS_KEY: "hunter2-storage",
};
const REQUIRED = { DATABASE_URL, JWT_SECRET, ...STORAGE };

describe("parseEnv", () => {
  it("applies defaults and converts the port", () => {
    assert.deepEqual({ ...parseEnv(REQUIRED) }, {
      NODE_ENV: "production",
      PORT: 4000,
      LOG_LEVEL: "info",
      DATABASE_URL,
      JWT_SECRET,
      TRUST_PROXY: 0,
      ...STORAGE,
      S3_REGION: "us-east-1",
      SIMULATED_PAYMENT_FAILURES: [],
      AUTO_RELEASE_ENABLED: false,
      ID_RETENTION_ENABLED: false,
    });
    assert.equal(parseEnv({ ...REQUIRED, PORT: "8080" }).PORT, 8080);
  });

  it("reads the payment operations that should fail", () => {
    const parse = (SIMULATED_PAYMENT_FAILURES: string) =>
      parseEnv({ ...REQUIRED, SIMULATED_PAYMENT_FAILURES }).SIMULATED_PAYMENT_FAILURES;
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

  it("names a missing or empty variable", () => {
    const expected = { message: "Invalid environment variables:\n  - DATABASE_URL is required" };
    assert.throws(() => parseEnv({ JWT_SECRET, ...STORAGE }), expected);
    assert.throws(() => parseEnv({ ...REQUIRED, DATABASE_URL: "" }), expected);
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
        }),
      (error) => {
        assert.ok(error instanceof InvalidEnvError);
        assert.equal(error.problems.length, 6);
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

describe("startup", () => {
  it("stops with a clear message when a variable is missing", () => {
    const main = fileURLToPath(new URL("../src/main.js", import.meta.url));
    // Another working directory, so that a developer's .env is not read.
    const result = spawnSync(process.execPath, [main], {
      cwd: tmpdir(),
      env: { PATH: process.env.PATH },
      encoding: "utf8",
      timeout: 20_000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /DATABASE_URL is required/);
    assert.doesNotMatch(result.stderr, /\n\s+at /);
  });
});
