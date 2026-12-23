import { ApiException } from "../errors/api-exception.js";

type CursorValue = string | number;

/** Packs the sort values of the last item on a page. Clients must treat the result as opaque. */
export function encodeCursor(values: CursorValue[]): string {
  return Buffer.from(JSON.stringify(values)).toString("base64url");
}

/** Reads a cursor whose values must pass `isValid`, because a client can send anything. */
export function decodeCursor<T extends CursorValue[]>(cursor: string, isValid: (value: unknown) => value is T): T {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, "base64url").toString());
  } catch {
    // Reported below.
  }
  if (isValid(value)) return value;
  throw new ApiException("VALIDATION_FAILED", "Some fields are invalid", {
    fields: { cursor: ["cursor must be the nextCursor of a list with the same sort"] },
  });
}
