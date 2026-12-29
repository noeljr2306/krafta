import { ApiException } from "../errors/api-exception.js";
import { SINGLE_LINE } from "../validation/text.js";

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

/** Postgres cannot search for some characters, and no ID has them. */
export const isId = (value: unknown): value is string => typeof value === "string" && SINGLE_LINE.test(value);

/** Only the exact format that `toISOString` writes. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-/.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === value;
}

/** For lists ordered by a date and then the ID. */
export function isDateCursor(value: unknown): value is [date: string, id: string] {
  return Array.isArray(value) && value.length === 2 && isIsoDate(value[0]) && isId(value[1]);
}
