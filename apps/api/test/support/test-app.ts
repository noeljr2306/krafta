import "reflect-metadata";

import type { Type } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";

import { AppModule } from "../../src/app.module.js";
import { parseEnv } from "../../src/config/env.js";
import { setupApp } from "../../src/setup-app.js";
import { checkContract } from "./check-contract.js";
import { TEST_STORAGE } from "./test-storage.js";

export const TEST_JWT_SECRET = "test-secret-of-at-least-32-characters";

export interface TestApp {
  app: NestExpressApplication;
  /** Log entries written so far. */
  logs: Record<string, unknown>[];
}

/**
 * Starts the real app against `databaseUrl`, plus any controllers and settings a test needs.
 * Every response is also compared with the OpenAPI document.
 */
export async function createTestApp(
  databaseUrl: string,
  controllers: Type[] = [],
  settings: Record<string, string> = {},
): Promise<TestApp> {
  const logs: Record<string, unknown>[] = [];
  const env = parseEnv({
    NODE_ENV: "test",
    LOG_LEVEL: "info",
    DATABASE_URL: databaseUrl,
    JWT_SECRET: TEST_JWT_SECRET,
    ...TEST_STORAGE,
    // Lets a test choose its client address with X-Forwarded-For.
    TRUST_PROXY: "1",
    ...settings,
  });
  const destination = { write: (line: string) => void logs.push(JSON.parse(line) as Record<string, unknown>) };

  const module = await Test.createTestingModule({
    imports: [AppModule.forRoot(env, destination)],
    controllers,
  }).compile();
  const app = module.createNestApplication<NestExpressApplication>();
  checkContract(app);
  await setupApp(app);
  return { app, logs };
}
