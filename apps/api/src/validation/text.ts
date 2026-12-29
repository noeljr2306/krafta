import { applyDecorators } from "@nestjs/common";
import { Transform } from "class-transformer";
import { IsNotEmpty, IsString, Matches, MaxLength, ValidateIf } from "class-validator";

export const trim = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);

// Postgres cannot store a null character or half of a surrogate pair.
export const SINGLE_LINE = /^[^\p{Cc}\p{Cs}]*$/u;
const MULTI_LINE = /^(?:[^\p{Cc}\p{Cs}]|[\n\r\t])*$/u;

/** Trimmed text that must not be blank. */
export function Text(maxLength: number, { multiline = false } = {}): PropertyDecorator {
  return applyDecorators(
    Transform(trim),
    IsString(),
    IsNotEmpty(),
    MaxLength(maxLength),
    Matches(multiline ? MULTI_LINE : SINGLE_LINE, { message: "$property must not contain control characters" }),
  );
}

/** The field may be left out, but unlike with `@IsOptional()` it may not be null. */
export const MayBeOmitted = () => ValidateIf((_, value) => value !== undefined);
