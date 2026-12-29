import { Controller, Get } from "@nestjs/common";
import { ApiBearerAuth, ApiDefaultResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";

import { Roles } from "../auth/decorators.js";
import { ApiErrors } from "../errors/api-errors.js";
import { ErrorResponse } from "../errors/error-response.dto.js";
import { AdminListsService } from "./admin-lists.service.js";
import { AdminStats } from "./admin.dto.js";

@ApiTags("admin")
@ApiBearerAuth()
@ApiDefaultResponse({ type: ErrorResponse })
@ApiErrors("UNAUTHENTICATED", "FORBIDDEN", "ACCOUNT_DEACTIVATED")
@Roles("ADMIN")
@Controller("admin/stats")
export class AdminStatsController {
  constructor(private readonly lists: AdminListsService) {}

  @Get()
  @ApiOperation({ summary: "Totals for the overview page" })
  @ApiOkResponse({ type: AdminStats })
  stats(): Promise<AdminStats> {
    return this.lists.stats();
  }
}
