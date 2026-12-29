import { ApiProperty } from "@nestjs/swagger";
import { ApplicationStatus, Role } from "@prisma/client";
import { Transform } from "class-transformer";
import { IsIn, IsOptional, IsString, Matches, MaxLength } from "class-validator";

import { blankToUndefined, PageQueryDto } from "../pagination/page-query.dto.js";
import { OwnProfile } from "../technicians/technicians.dto.js";
import { SINGLE_LINE, Text } from "../validation/text.js";

export class RejectTechnicianDto {
  @ApiProperty({ type: String, maxLength: 500, description: "Shown to the professional" })
  @Text(500, { multiline: true })
  reason!: string;
}

export class VerificationDecision {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ enum: ApplicationStatus, enumName: "ApplicationStatus" })
  status!: ApplicationStatus;

  @ApiProperty({ type: String, nullable: true })
  rejectionReason!: string | null;
}

export class IdDocumentLink {
  @ApiProperty({ type: String, description: "Opens the file without signing in, until it expires" })
  url!: string;

  @ApiProperty({ type: String, example: "image/jpeg" })
  contentType!: string;

  @ApiProperty({ type: Date })
  expiresAt!: Date;
}

export class AdminStats {
  @ApiProperty({ type: "integer", description: "Active accounts, in every role" })
  users!: number;

  @ApiProperty({ type: "integer", description: "Active professionals, verified or not" })
  technicians!: number;

  @ApiProperty({ type: "integer" })
  bookings!: number;

  @ApiProperty({ type: "integer", description: "Bookings waiting for an admin to resolve them" })
  openDisputes!: number;
}

export class AdminListTechniciansDto extends PageQueryDto {
  @ApiProperty({ enum: ApplicationStatus, enumName: "ApplicationStatus", required: false })
  @Transform(blankToUndefined)
  @IsOptional()
  @IsIn(Object.values(ApplicationStatus))
  status?: ApplicationStatus;
}

/** Admins only: it has the professional's email and phone. */
export class AdminTechnician extends OwnProfile {
  @ApiProperty({ type: String, description: "The account to deactivate" })
  userId!: string;

  @ApiProperty({ type: String, nullable: true })
  email!: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone!: string | null;

  @ApiProperty({ type: Date })
  createdAt!: Date;

  @ApiProperty({ type: Date, nullable: true, description: "Set while the account is deactivated" })
  deactivatedAt!: Date | null;
}

export class AdminTechnicianPage {
  @ApiProperty({ type: [AdminTechnician] })
  items!: AdminTechnician[];

  @ApiProperty({ type: String, nullable: true })
  nextCursor!: string | null;
}

export class AdminListUsersDto extends PageQueryDto {
  @ApiProperty({ type: String, required: false, maxLength: 100, description: "Every word must appear in the name or email" })
  @Transform(blankToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(SINGLE_LINE, { message: "$property must not contain control characters" })
  q?: string;

  @ApiProperty({ enum: Role, enumName: "Role", required: false })
  @Transform(blankToUndefined)
  @IsOptional()
  @IsIn(Object.values(Role))
  role?: Role;
}

/** Admins only: it has the user's email and phone. */
export class AdminUser {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String, nullable: true })
  name!: string | null;

  @ApiProperty({ type: String, nullable: true })
  email!: string | null;

  @ApiProperty({ enum: Role, enumName: "Role" })
  role!: Role;

  @ApiProperty({ type: String, nullable: true })
  image!: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone!: string | null;

  @ApiProperty({ type: Date })
  createdAt!: Date;

  @ApiProperty({ type: Date, nullable: true, description: "Set while the account is deactivated" })
  deactivatedAt!: Date | null;
}

export class AdminUserPage {
  @ApiProperty({ type: [AdminUser] })
  items!: AdminUser[];

  @ApiProperty({ type: String, nullable: true })
  nextCursor!: string | null;
}
