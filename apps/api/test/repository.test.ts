import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";

/** Mistakes from the old app that no other test would notice. See O1 and O3 in docs/known-issues.md. */
const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const files = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);

it("no script or build changes the schema without a migration", () => {
  const runnable = files.filter((file) => /(^|\/)(package\.json|vercel\.json|render\.yaml|Dockerfile)$|\.(sh|yml)$/.test(file));
  assert.ok(runnable.includes("apps/web/package.json"));
  for (const file of runnable) assert.doesNotMatch(readFileSync(join(root, file), "utf8"), /\bdb push\b/, file);
});

it("no database, environment file or dump is committed", () => {
  const isData = (file: string) => /\.(db|sqlite3?|dump)$|(^|\/)\.env(?!\.example$)/.test(file);
  assert.deepEqual(files.filter(isData), []);
});
