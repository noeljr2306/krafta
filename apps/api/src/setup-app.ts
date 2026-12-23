import type { NestExpressApplication } from "@nestjs/platform-express";
import { Logger } from "nestjs-pino";

import { Env } from "./config/env.js";
import { ApiExceptionFilter, unknownPath } from "./errors/exception.filter.js";
import { createValidationPipe } from "./errors/validation.pipe.js";
import { assignRequestId } from "./logging/request-id.js";
import { setupOpenApi } from "./openapi.js";

/** Configures and initialises the app. Shared by the server, the tests and the OpenAPI export. */
export async function setupApp(app: NestExpressApplication): Promise<void> {
  app.useLogger(app.get(Logger));
  app.disable("x-powered-by");
  app.set("trust proxy", app.get(Env).TRUST_PROXY);
  app.use(assignRequestId);
  app.setGlobalPrefix("v1");
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableShutdownHooks();
  setupOpenApi(app);
  await app.init();
  app.use(unknownPath);
}
