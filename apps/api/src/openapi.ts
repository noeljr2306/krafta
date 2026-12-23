import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from "@nestjs/swagger";

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder().setTitle("Krafta API").setVersion("1").addBearerAuth().build();
  return SwaggerModule.createDocument(app, config);
}

/** Swagger UI at /docs and the raw document at /docs-json. */
export function setupOpenApi(app: INestApplication): void {
  SwaggerModule.setup("docs", app, () => createOpenApiDocument(app));
}
