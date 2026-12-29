import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import type { OpenAPIObject } from "@nestjs/swagger";

import { ERROR_STATUS } from "../src/errors/api-exception.js";
import { createOpenApiDocument } from "../src/openapi.js";
import { createTestApp, type TestApp } from "./support/test-app.js";

interface Operation {
  parameters?: { in: string; name: string }[];
  security?: object[];
  responses: Record<string, { content?: Record<string, { schema: { $ref?: string } }> }>;
}

/** The client is generated from this document. Real responses are compared with it in every test, by `createTestApp`. */
describe("the OpenAPI document", () => {
  let test: TestApp;
  let document: OpenAPIObject;
  let operations: [string, Operation][];
  before(async () => {
    test = await createTestApp("postgresql://127.0.0.1:1/unused");
    document = createOpenApiDocument(test.app);
    operations = Object.entries(document.paths).flatMap(([path, item]) =>
      Object.entries(item as Record<string, Operation>).map(([method, operation]): [string, Operation] => [
        `${method} ${path}`,
        operation,
      ]),
    );
  });
  after(() => test.app.close());

  it("types the answer of every route, and any other error", () => {
    for (const [route, { responses }] of operations) {
      const success = Object.keys(responses).filter((status) => status.startsWith("2"));
      assert.equal(success.length, 1, route);
      const [status = ""] = success;
      if (status !== "204") assert.ok(responses[status]?.content?.["application/json"]?.schema.$ref, route);
      const error = responses.default?.content?.["application/json"]?.schema.$ref;
      assert.equal(error, "#/components/schemas/ErrorResponse", route);
    }
  });

  it("lists every error code, and shows who is refused where a token is needed", () => {
    assert.deepEqual((document.components?.schemas?.ErrorCode as { enum: string[] }).enum, Object.keys(ERROR_STATUS));

    const listed = (route: string, { responses }: Operation) =>
      Object.keys(ERROR_STATUS).filter((code) => JSON.stringify({ ...responses, default: route }).includes(`"${code}"`));
    const used = new Set(operations.flatMap(([route, operation]) => listed(route, operation)));
    assert.deepEqual(Object.keys(ERROR_STATUS).filter((code) => !used.has(code)), ["INTERNAL_ERROR"]);
    for (const [route, operation] of operations) {
      if (!operation.security) continue;
      const codes = listed(route, operation);
      assert.ok(codes.includes("UNAUTHENTICATED"), route);
      if (route !== "post /v1/auth/logout") assert.ok(codes.includes("ACCOUNT_DEACTIVATED"), route);
    }
  });

  it("asks clients for no headers, because the token is described separately", () => {
    for (const [route, { parameters = [] }] of operations) {
      assert.deepEqual(parameters.filter((parameter) => parameter.in === "header"), [], route);
    }
  });
});
