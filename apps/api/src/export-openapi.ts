import "reflect-metadata";

import { writeFile } from "node:fs/promises";

import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";

import { AppModule } from "./app.module.js";
import { parseEnv } from "./config/env.js";
import { createOpenApiDocument } from "./openapi.js";
import { setupApp } from "./setup-app.js";

// Building the document never queries the database, so this URL is only a placeholder.
const env = parseEnv({ NODE_ENV: "production", LOG_LEVEL: "error", DATABASE_URL: "postgresql://localhost/unused" });
const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env), { logger: ["error"] });
await setupApp(app);

const file = new URL("../openapi.json", import.meta.url);
await writeFile(file, `${JSON.stringify(createOpenApiDocument(app), null, 2)}\n`);
await app.close();
console.log("Wrote apps/api/openapi.json");
