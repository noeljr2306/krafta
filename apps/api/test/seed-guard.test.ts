import assert from "node:assert/strict";
import { test } from "node:test";
import { assertSeedAllowed, LOCAL_SEED_PASSWORD, seedPassword } from "../prisma/seed-guard.js";

const LOCAL = "postgresql://user:secret@localhost:5432/krafta";
const REMOTE = "postgresql://user:secret@db.example.com:5432/krafta";

for (const url of [
  LOCAL,
  "postgresql://user:secret@LOCALHOST/krafta",
  "postgres://user:secret@127.0.0.1:5433/krafta",
  "postgresql://user:secret@[::1]:5432/krafta",
  "postgresql://user:secret@localhost/krafta?host=/var/run/postgresql",
]) {
  test(`allows ${url}`, () => {
    assert.equal(assertSeedAllowed({ DATABASE_URL: url }), url);
  });
}

for (const url of [
  REMOTE,
  "postgresql://user:secret@localhost.example.com/krafta",
  "postgresql://user:secret@10.0.0.5/krafta",
  "postgresql://user:secret@localhost/krafta?host=db.example.com",
  "postgresql://localhost:secret@db.example.com/localhost",
]) {
  test(`refuses ${url}`, () => {
    assert.throws(
      () => assertSeedAllowed({ DATABASE_URL: url }),
      /is not local/,
    );
  });
}

for (const name of ["NODE_ENV", "VERCEL_ENV"]) {
  test(`refuses a local database when ${name} is production`, () => {
    assert.throws(
      () =>
        assertSeedAllowed({ DATABASE_URL: LOCAL, [name]: "production" }),
      /production environment/,
    );
  });
}

test("the override allows a remote database and production", () => {
  const env = {
    DATABASE_URL: REMOTE,
    NODE_ENV: "production",
    ALLOW_DESTRUCTIVE_SEED: "true",
  };
  assert.equal(assertSeedAllowed(env), REMOTE);
});

test("only the exact value 'true' overrides", () => {
  for (const value of ["", "false", "0", "1", "TRUE"]) {
    assert.throws(() =>
      assertSeedAllowed({
        DATABASE_URL: REMOTE,
        ALLOW_DESTRUCTIVE_SEED: value,
      }),
    );
  }
});

test("refuses a missing or invalid URL, even with the override", () => {
  for (const url of [undefined, "", "not a url"]) {
    assert.throws(
      () =>
        assertSeedAllowed({
          DATABASE_URL: url,
          ALLOW_DESTRUCTIVE_SEED: "true",
        }),
      /Seed refused/,
    );
  }
});

test("error messages never contain the password", () => {
  for (const url of [REMOTE, "postgresql://user:secret@bad host/krafta"]) {
    assert.throws(
      () => assertSeedAllowed({ DATABASE_URL: url }),
      (error: Error) => !error.message.includes("secret"),
    );
  }
});

test("the public demo password is only used on a local database", () => {
  assert.equal(seedPassword({}, LOCAL), LOCAL_SEED_PASSWORD);
  assert.throws(() => seedPassword({}, REMOTE), /SEED_PASSWORD/);
  assert.throws(() => seedPassword({ NODE_ENV: "production" }, LOCAL), /SEED_PASSWORD/);
  assert.equal(seedPassword({ SEED_PASSWORD: "own" }, REMOTE), "own");
});
