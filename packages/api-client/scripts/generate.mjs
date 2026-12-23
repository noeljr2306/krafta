import { execFileSync } from "node:child_process";

const source = process.env.OPENAPI_URL ?? "openapi.json";
execFileSync("npx", ["openapi-typescript", source, "-o", "src/schema.d.ts"], {
  stdio: "inherit",
  shell: true,
});
