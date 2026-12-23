import { type ValidationError, ValidationPipe } from "@nestjs/common";

import { ApiException } from "./api-exception.js";

/** Checks requests against their DTO, converts types and rejects unknown fields. */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    exceptionFactory: (errors) =>
      new ApiException("VALIDATION_FAILED", "Some fields are invalid", { fields: messagesByField(errors) }),
  });
}

/** `{ "address.city": ["city must be a string"] }` */
function messagesByField(errors: ValidationError[], parent = ""): Record<string, string[]> {
  return Object.assign(
    {},
    ...errors.map((error) => {
      const field = parent + error.property;
      return {
        ...(error.constraints ? { [field]: Object.values(error.constraints) } : {}),
        ...messagesByField(error.children ?? [], `${field}.`),
      };
    }),
  ) as Record<string, string[]>;
}
