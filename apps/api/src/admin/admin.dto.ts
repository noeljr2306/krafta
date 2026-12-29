import { ApiProperty } from "@nestjs/swagger";
import { ApplicationStatus } from "@prisma/client";

import { Text } from "../validation/text.js";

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
