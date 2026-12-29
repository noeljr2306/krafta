import { applyDecorators } from "@nestjs/common";
import { Transform } from "class-transformer";
import { IsDate, isISO8601, MinDate } from "class-validator";

// Without a zone, the time would be read in the server's own.
const WITH_ZONE = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/;

const toDate = ({ value }: { value: unknown }) => {
  // Strict refuses days that do not exist, such as 30 February.
  if (typeof value !== "string" || !WITH_ZONE.test(value) || !isISO8601(value, { strict: true })) return value;
  const date = new Date(value);
  return date.getUTCFullYear() <= 9999 ? date : value;
};

/** An ISO 8601 date and time with its zone, later than now. */
export const FutureDate = (): PropertyDecorator =>
  applyDecorators(
    Transform(toDate),
    IsDate({ message: "$property must be an ISO 8601 date and time with a time zone" }),
    MinDate(() => new Date(), { message: "$property must be in the future" }),
  );
