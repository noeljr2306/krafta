import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsOptional, IsString, Matches } from "class-validator";

import { MayBeOmitted, Text, trim } from "../validation/text.js";

export class UpdateAccountDto {
  @ApiProperty({ type: String, required: false, maxLength: 100 })
  @MayBeOmitted()
  @Text(100)
  name?: string;

  @ApiProperty({ type: String, required: false, nullable: true, description: "7 to 15 digits. Null removes it" })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @Matches(/^(?=.{7,25}$)\+?(?:[ ()-]*[0-9]){7,15}$/, { message: "phone must be a phone number" })
  phone?: string | null;
}
