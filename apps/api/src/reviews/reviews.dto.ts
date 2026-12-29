import { ApiProperty } from "@nestjs/swagger";
import { IsInt, Max, Min } from "class-validator";

import { Text } from "../validation/text.js";

export class CreateReviewDto {
  @ApiProperty({ type: "integer", minimum: 1, maximum: 5 })
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @ApiProperty({ type: String, maxLength: 1000, description: "Public" })
  @Text(1000, { multiline: true })
  comment!: string;
}

/** What anyone can see. Never add the customer's full name or ID, or anything about the booking. */
export class PublicReview {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: "integer", minimum: 1, maximum: 5 })
  rating!: number;

  @ApiProperty({ type: String })
  comment!: string;

  @ApiProperty({ type: String, nullable: true, description: "The reviewer's first name" })
  customerName!: string | null;

  @ApiProperty({ type: Date })
  createdAt!: Date;
}

export class ReviewPage {
  @ApiProperty({ type: [PublicReview] })
  items!: PublicReview[];

  @ApiProperty({ type: String, nullable: true })
  nextCursor!: string | null;
}
