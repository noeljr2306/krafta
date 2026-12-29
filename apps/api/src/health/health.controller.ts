import { Controller, Get, Logger } from "@nestjs/common";
import { ApiDefaultResponse, ApiOkResponse, ApiOperation, ApiProperty, ApiTags } from "@nestjs/swagger";

import { Public } from "../auth/decorators.js";
import { ApiErrors } from "../errors/api-errors.js";
import { ApiException } from "../errors/api-exception.js";
import { ErrorResponse } from "../errors/error-response.dto.js";
import { PrismaService } from "../prisma/prisma.service.js";

const TIMEOUT_MS = 3000;

export class HealthResponse {
  @ApiProperty({ enum: ["ok"] })
  status!: "ok";
}

@ApiTags("health")
@ApiDefaultResponse({ type: ErrorResponse })
@Controller("health")
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Public()
  @ApiOperation({ summary: "Check that the API can reach its database" })
  @ApiOkResponse({ type: HealthResponse })
  @ApiErrors("SERVICE_UNAVAILABLE")
  async check(): Promise<HealthResponse> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`No answer within ${TIMEOUT_MS} ms`)), TIMEOUT_MS);
    });
    try {
      await Promise.race([this.prisma.$queryRaw`SELECT 1`, timeout]);
      return { status: "ok" };
    } catch (err) {
      this.logger.error({ err }, "Database check failed");
      throw new ApiException("SERVICE_UNAVAILABLE", "Database is unreachable");
    } finally {
      clearTimeout(timer);
    }
  }
}
