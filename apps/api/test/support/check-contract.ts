import type { NestExpressApplication } from "@nestjs/platform-express";
import type { OpenAPIObject } from "@nestjs/swagger";
import { Ajv, type ValidateFunction } from "ajv";
import type { NextFunction, Request, Response } from "express";

import { createOpenApiDocument } from "../../src/openapi.js";

/**
 * Compares every JSON response with the OpenAPI document, from which the client is generated: its status,
 * its fields (none missing, none extra) and its error code. A mismatch is sent as status 599 with the reason,
 * so the test that made the request fails. Controllers that a test adds have no
 * `@ApiDefaultResponse()` and are left out.
 */
export function checkContract(app: NestExpressApplication): void {
  let contract: Contract | undefined;
  app.use((req: Request, res: Response, next: NextFunction) => {
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      contract ??= new Contract(createOpenApiDocument(app));
      const route = req.route as { path: string } | undefined;
      const problem = route && contract.problem(req.method, route.path, res.statusCode, body);
      if (problem) res.status(599);
      return json(problem ? { error: { code: "CONTRACT_MISMATCH", message: problem, body } } : body);
    };
    next();
  });
}

interface JsonSchema {
  [key: string]: unknown;
  $ref?: string;
  nullable?: boolean;
  properties?: Record<string, JsonSchema>;
}

class Contract {
  private readonly ajv = new Ajv({
    strict: false,
    allErrors: true,
    formats: { "date-time": /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/, email: true },
  });
  private readonly validators = new Map<string, ValidateFunction>();

  constructor(private readonly document: OpenAPIObject) {
    const schemas = structuredClone(document.components?.schemas ?? {}) as Record<string, JsonSchema>;
    for (const schema of Object.values(schemas)) {
      if (schema.properties) schema.additionalProperties ??= false;
    }
    this.ajv.addSchema({ $id: "api", components: { schemas: toJsonSchema(schemas) } });
  }

  problem(method: string, path: string, status: number, body: unknown): string | undefined {
    const operation = this.document.paths[path.replace(/:(\w+)/g, "{$1}")]?.[method.toLowerCase() as "get"];
    if (!operation?.responses.default) return undefined;
    const where = `${method} ${path} ${status}`;

    // As the client receives it, with dates as text.
    const received = JSON.parse(JSON.stringify(body)) as { error?: { code?: string } };
    if (status >= 400) {
      const code = received.error?.code ?? "";
      const listed = JSON.stringify(operation.responses[status] ?? {}).includes(`"${code}"`);
      if (!listed && code !== "INTERNAL_ERROR") return `${where}: add ${code} to @ApiErrors()`;
      return this.mismatch(where, "#/components/schemas/ErrorResponse", received);
    }

    const response = operation.responses[status] as { content?: Record<string, { schema: JsonSchema }> } | undefined;
    const ref = response?.content?.["application/json"]?.schema.$ref;
    return ref ? this.mismatch(where, ref, received) : `${where}: this response is not documented`;
  }

  private mismatch(where: string, ref: string, body: unknown): string | undefined {
    let validate = this.validators.get(ref);
    if (!validate) this.validators.set(ref, (validate = this.ajv.compile({ $ref: `api${ref}` })));
    return validate(body) ? undefined : `${where}: ${this.ajv.errorsText(validate.errors)}`;
  }
}

/** OpenAPI 3.0 writes "or null" as `nullable`, which JSON Schema does not have. */
function toJsonSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toJsonSchema);
  if (typeof value !== "object" || value === null) return value;
  const { nullable, ...rest } = value as JsonSchema;
  const schema = Object.fromEntries(Object.entries(rest).map(([key, child]) => [key, toJsonSchema(child)]));
  return nullable === true ? { anyOf: [schema, { type: "null" }] } : schema;
}
