import { applyDecorators } from "@nestjs/common";
import { ApiResponse, getSchemaPath } from "@nestjs/swagger";

import { ERROR_STATUS, type ErrorCode } from "./api-exception.js";
import { ErrorBody } from "./error-response.dto.js";

/**
 * Documents the error codes a route can return, one response per HTTP status. On a controller it applies
 * to every route, but a route's own codes replace the controller's codes for the same status.
 * The tests fail when a route returns a code that is not listed. `INTERNAL_ERROR` never needs listing.
 */
export function ApiErrors(...codes: [ErrorCode, ...ErrorCode[]]) {
  const statuses = [...new Set(codes.map((code) => ERROR_STATUS[code]))];
  return applyDecorators(
    ...statuses.map((status) => {
      const listed = codes.filter((code) => ERROR_STATUS[code] === status);
      return ApiResponse({
        status,
        description: listed.map((code) => `\`${code}\``).join(", "),
        schema: {
          type: "object",
          required: ["error"],
          properties: {
            error: {
              allOf: [
                { $ref: getSchemaPath(ErrorBody) },
                { type: "object", required: ["code"], properties: { code: { type: "string", enum: listed } } },
              ],
            },
          },
        },
      });
    }),
  );
}
