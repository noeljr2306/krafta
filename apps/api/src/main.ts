import "reflect-metadata";
import "dotenv/config";

import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";

import { AppModule } from "./app.module.js";
import { type Env, InvalidEnvError, parseEnv } from "./config/env.js";
import { startErrorReporting } from "./logging/error-reporting.js";
import { setupApp } from "./setup-app.js";

function readEnv(): Env {
  try {
    return parseEnv(process.env);
  } catch (error) {
    if (!(error instanceof InvalidEnvError)) throw error;
    console.error(`${error.message}\nSee apps/api/.env.example.`);
    process.exit(1);
  }
}

const env = readEnv();
startErrorReporting(env);
const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env), { bufferLogs: true });
await setupApp(app);
await app.listen(env.PORT);
