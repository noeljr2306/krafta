import type { NestExpressApplication } from "@nestjs/platform-express";
import { Logger } from "nestjs-pino";

import { Env } from "./config/env.js";
import { ApiExceptionFilter, unknownPath } from "./errors/exception.filter.js";
import { createValidationPipe } from "./errors/validation.pipe.js";
import { assignRequestId } from "./logging/request-id.js";
import { setupOpenApi } from "./openapi.js";
import { signedClientIpMiddleware } from "./auth/signed-client-ip.js";

/** Configures and initialises the app. Shared by the server, the tests and the OpenAPI export. */
export async function setupApp(app: NestExpressApplication): Promise<void> {
  app.useLogger(app.get(Logger));
  app.disable("x-powered-by");
  const env = app.get(Env);
  app.set("trust proxy", env.TRUST_PROXY);
  app.use(assignRequestId);
  app.use(signedClientIpMiddleware(env.WEB_IP_SIGNING_SECRET));
  app.setGlobalPrefix("v1");
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableShutdownHooks();
  if (env.API_DOCS_ENABLED ?? env.NODE_ENV !== "production") setupOpenApi(app);
  await app.init();
  app.use(unknownPath);
}
