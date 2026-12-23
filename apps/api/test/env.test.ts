import "reflect-metadata";

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import { InvalidEnvError, parseEnv } from "../src/config/env.js";

const DATABASE_URL = "postgresql://user:hunter2@localhost/db";
const JWT_SECRET = "hunter2-hunter2-hunter2-hunter2-hunter2";
const REQUIRED = { DATABASE_URL, JWT_SECRET };

describe("parseEnv", () => {
  it("applies defaults and converts the port", () => {
    assert.deepEqual({ ...parseEnv(REQUIRED) }, {
      NODE_ENV: "production",
      PORT: 4000,
      LOG_LEVEL: "info",
      DATABASE_URL,
      JWT_SECRET,
      TRUST_PROXY: 0,
    });
    assert.equal(parseEnv({ ...REQUIRED, PORT: "8080" }).PORT, 8080);
  });

  it("names a missing or empty variable", () => {
    const expected = { message: "Invalid environment variables:\n  - DATABASE_URL is required" };
    assert.throws(() => parseEnv({ JWT_SECRET }), expected);
    assert.throws(() => parseEnv({ JWT_SECRET, DATABASE_URL: "" }), expected);
  });

  it("reports every invalid variable without printing values", () => {
    assert.throws(
      () =>
        parseEnv({
          DATABASE_URL: "mysql://user:hunter2@localhost/db",
          JWT_SECRET: "hunter2",
          PORT: "abc",
          NODE_ENV: "staging",
        }),
      (error) => {
        assert.ok(error instanceof InvalidEnvError);
        assert.equal(error.problems.length, 4);
        assert.doesNotMatch(error.message, /hunter2/);
        return true;
      },
    );
  });

  it("refuses the public example secret unless this is explicitly development", () => {
    const example = { DATABASE_URL, JWT_SECRET: "local-development-secret-do-not-deploy" };
    assert.ok(parseEnv({ ...example, NODE_ENV: "development" }));
    for (const env of [example, { ...example, NODE_ENV: "production" }]) {
      assert.throws(() => parseEnv(env), /JWT_SECRET must not be the example/);
    }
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
