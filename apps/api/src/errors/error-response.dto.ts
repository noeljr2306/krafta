import { ApiProperty } from "@nestjs/swagger";

import { ERROR_STATUS, type ErrorCode } from "./api-exception.js";

export class ErrorBody {
  @ApiProperty({ enum: Object.keys(ERROR_STATUS), enumName: "ErrorCode" })
  code!: ErrorCode;

  @ApiProperty({ type: String })
  message!: string;

  @ApiProperty({ type: "object", additionalProperties: true })
  details!: Record<string, unknown>;

  @ApiProperty({ type: String })
  requestId!: string;
}

export class ErrorResponse {
  @ApiProperty({ type: ErrorBody })
  error!: ErrorBody;
}
