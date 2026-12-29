import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";

export const DEFAULT_LIMIT = 20;

/** Query values are text. A blank one, as an empty form field sends, counts as not given. */
export const blankToUndefined = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() || undefined : value;

export const toNumber = ({ value }: { value: unknown }) => {
  const text = blankToUndefined({ value });
  return typeof text === "string" ? Number(text) : text;
};

/** `?limit=` and `?cursor=`, for every list. */
export class PageQueryDto {
  @ApiProperty({ type: "integer", required: false, minimum: 1, maximum: 100, default: DEFAULT_LIMIT })
  @Transform(toNumber)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiProperty({ type: String, required: false, description: "`nextCursor` of the previous page" })
  @Transform(blankToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  cursor?: string;
}
