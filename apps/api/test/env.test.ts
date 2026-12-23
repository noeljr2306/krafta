import "reflect-metadata";

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import { InvalidEnvError, parseEnv } from "../src/config/env.js";

const DATABASE_URL = "postgresql://user:hunter2@localhost/db";

describe("parseEnv", () => {
  it("applies defaults and converts the port", () => {
    assert.deepEqual({ ...parseEnv({ DATABASE_URL }) }, {
      NODE_ENV: "development",
      PORT: 4000,
      LOG_LEVEL: "info",
      DATABASE_URL,
    });
    assert.equal(parseEnv({ DATABASE_URL, PORT: "8080" }).PORT, 8080);
  });

  it("names a missing or empty variable", () => {
    const expected = { message: "Invalid environment variables:\n  - DATABASE_URL is required" };
    assert.throws(() => parseEnv({}), expected);
    assert.throws(() => parseEnv({ DATABASE_URL: "" }), expected);
  });

  it("reports every invalid variable without printing values", () => {
    assert.throws(
      () => parseEnv({ DATABASE_URL: "mysql://user:hunter2@localhost/db", PORT: "abc", NODE_ENV: "staging" }),
      (error) => {
        assert.ok(error instanceof InvalidEnvError);
        assert.equal(error.problems.length, 3);
        assert.doesNotMatch(error.message, /hunter2/);
        return true;
      },
    );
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
