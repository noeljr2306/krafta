import { applyDecorators } from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { ApplicationStatus } from "@prisma/client";
import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from "class-validator";

import { blankToUndefined, PageQueryDto, toNumber } from "../pagination/page-query.dto.js";
import { MayBeOmitted, SINGLE_LINE, Text } from "../validation/text.js";

/** What a professional can choose from. Older profiles can hold other values. */
export const CATEGORIES = [
  "Plumbing",
  "Electrical",
  "Carpentry",
  "Painting",
  "Cleaning",
  "HVAC",
  "Appliance Repair",
  "Landscaping",
  "Moving",
  "General Handyman",
] as const;

const MAX_RATE = 10_000_000;

/** Trims the items and drops repeats, ignoring case. */
const cleanList = ({ value }: { value: unknown }) => {
  if (!Array.isArray(value)) return value;
  const seen = new Set<unknown>();
  return value
    .map((item: unknown) => (typeof item === "string" ? item.trim() : item))
    .filter((item) => {
      const key = typeof item === "string" ? item.toLowerCase() : item;
      return !seen.has(key) && seen.add(key);
    });
};

/** Text fields and categories cannot be blanked, so a complete profile stays complete. */
export class UpdateProfileDto {
  @ApiProperty({ type: String, required: false, maxLength: 100 })
  @MayBeOmitted()
  @Text(100)
  title?: string;

  @ApiProperty({ type: String, required: false, maxLength: 2000 })
  @MayBeOmitted()
  @Text(2000, { multiline: true })
  bio?: string;

  @ApiProperty({ type: [String], required: false, maxItems: 30, description: "At most 50 characters each" })
  @MayBeOmitted()
  @Transform(cleanList)
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(50, { each: true })
  @Matches(SINGLE_LINE, { each: true, message: "each value in skills must not contain control characters" })
  skills?: string[];

  @ApiProperty({ enum: CATEGORIES, enumName: "Category", isArray: true, required: false, minItems: 1 })
  @MayBeOmitted()
  @Transform(cleanList)
  @IsArray()
  @ArrayNotEmpty()
  @IsIn(CATEGORIES, { each: true })
  categories?: string[];

  @ApiProperty({ type: String, required: false, maxLength: 100 })
  @MayBeOmitted()
  @Text(100)
  city?: string;

  @ApiProperty({ type: String, required: false, maxLength: 100 })
  @MayBeOmitted()
  @Text(100)
  area?: string;

  @ApiProperty({
    type: "integer",
    required: false,
    nullable: true,
    minimum: 0,
    maximum: MAX_RATE,
    description: "Visit fee in whole naira. Null removes it",
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_RATE)
  baseRate?: number | null;

  @ApiProperty({
    type: "integer",
    required: false,
    nullable: true,
    minimum: 0,
    maximum: MAX_RATE,
    description: "In whole naira. Null removes it",
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_RATE)
  hourlyRate?: number | null;
}

export const SORTS = ["rating", "newest"] as const;
export type Sort = (typeof SORTS)[number];

const SearchText = () =>
  applyDecorators(
    Transform(blankToUndefined),
    IsOptional(),
    IsString(),
    MaxLength(100),
    Matches(SINGLE_LINE, { message: "$property must not contain control characters" }),
  );

export class SearchTechniciansDto extends PageQueryDto {
  @ApiProperty({
    type: String,
    required: false,
    maxLength: 100,
    description: "Every word must appear in the name, title, bio, skills, categories, city or area",
  })
  @SearchText()
  q?: string;

  @ApiProperty({ type: String, required: false, maxLength: 100, description: "Exact, ignoring case" })
  @SearchText()
  category?: string;

  @ApiProperty({ type: String, required: false, maxLength: 100, description: "Exact, ignoring case" })
  @SearchText()
  city?: string;

  @ApiProperty({ type: String, required: false, maxLength: 100, description: "Exact, ignoring case" })
  @SearchText()
  area?: string;

  @ApiProperty({ type: Number, required: false, minimum: 0, maximum: 5 })
  @Transform(toNumber)
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(5)
  minRating?: number;

  @ApiProperty({ enum: SORTS, required: false, default: "rating" })
  @Transform(blankToUndefined)
  @IsOptional()
  @IsIn(SORTS)
  sort?: Sort;
}

/** What anyone can see. Never add an email, phone or anything about the ID document. */
export class PublicTechnician {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String, nullable: true })
  name!: string | null;

  @ApiProperty({ type: String, nullable: true })
  image!: string | null;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: String })
  bio!: string;

  @ApiProperty({ type: [String] })
  skills!: string[];

  @ApiProperty({ type: [String] })
  categories!: string[];

  @ApiProperty({ type: String })
  city!: string;

  @ApiProperty({ type: String })
  area!: string;

  @ApiProperty({ type: "integer", nullable: true, description: "Visit fee in whole naira" })
  baseRate!: number | null;

  @ApiProperty({ type: "integer", nullable: true, description: "In whole naira" })
  hourlyRate!: number | null;

  @ApiProperty({ type: Number })
  averageRating!: number;

  @ApiProperty({ type: "integer" })
  reviewCount!: number;

  @ApiProperty({ type: Boolean, description: "Approved by an admin. Always true in public responses" })
  isVerified!: boolean;
}

export class TechnicianPage {
  @ApiProperty({ type: [PublicTechnician] })
  items!: PublicTechnician[];

  @ApiProperty({ type: String, nullable: true })
  nextCursor!: string | null;
}

export const REQUIRED_FIELDS = ["name", "title", "bio", "categories", "city", "area", "idDocument"] as const;
export type RequiredField = (typeof REQUIRED_FIELDS)[number];

/** The professional's own view. */
export class OwnProfile extends PublicTechnician {
  @ApiProperty({ enum: ApplicationStatus, enumName: "ApplicationStatus" })
  status!: ApplicationStatus;

  @ApiProperty({ type: String, nullable: true })
  rejectionReason!: string | null;

  @ApiProperty({ type: Date, nullable: true })
  submittedAt!: Date | null;

  @ApiProperty({
    enum: REQUIRED_FIELDS,
    enumName: "RequiredField",
    isArray: true,
    description: "What is still needed to submit for verification",
  })
  missingFields!: RequiredField[];
}

export class TechnicianStats {
  @ApiProperty({ type: "integer", description: "Agreed prices of completed jobs, in whole naira. Includes cash" })
  totalEarnings!: number;

  @ApiProperty({ type: "integer" })
  completedJobs!: number;

  @ApiProperty({ type: Number })
  averageRating!: number;

  @ApiProperty({ type: "integer" })
  reviewCount!: number;
}
