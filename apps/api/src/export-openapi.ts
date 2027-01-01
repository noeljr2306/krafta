import "reflect-metadata";

import { writeFile } from "node:fs/promises";

import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";

import { AppModule } from "./app.module.js";
import { parseEnv } from "./config/env.js";
import { createOpenApiDocument } from "./openapi.js";
import { setupApp } from "./setup-app.js";

// Building the document never uses the database, tokens, the file store or email, so these are only placeholders.
const env = parseEnv({
  NODE_ENV: "production",
  LOG_LEVEL: "error",
  DATABASE_URL: "postgresql://localhost/unused",
  JWT_SECRET: "unused".repeat(6),
  WEB_IP_SIGNING_SECRET: "unused".repeat(6),
  S3_ENDPOINT: "http://localhost",
  S3_BUCKET: "unused",
  S3_ACCESS_KEY_ID: "unused",
  S3_SECRET_ACCESS_KEY: "unused",
  RESEND_API_KEY: "unused",
  EMAIL_FROM: "unused@example.com",
  ALLOW_SIMULATED_PAYMENTS: "true",
});
const app = await NestFactory.create<NestExpressApplication>(
  AppModule.forRoot(env),
  { logger: ["error"] },
);
await setupApp(app);

const file = new URL("../openapi.json", import.meta.url);
await writeFile(
  file,
  `${JSON.stringify(createOpenApiDocument(app), null, 2)}\n`,
);
await app.close();
console.log("Wrote apps/api/openapi.json");
