import { Controller, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiDefaultResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";

import { CurrentUser, type CurrentUserData, Roles } from "../auth/decorators.js";
import { ApiErrors } from "../errors/api-errors.js";
import { ErrorResponse } from "../errors/error-response.dto.js";
import { AdminListsService } from "./admin-lists.service.js";
import { AdminListUsersDto, AdminUser, AdminUserPage } from "./admin.dto.js";
import { UserAccessService } from "./user-access.service.js";

@ApiTags("admin")
@ApiBearerAuth()
@ApiDefaultResponse({ type: ErrorResponse })
@ApiErrors("UNAUTHENTICATED", "FORBIDDEN", "ACCOUNT_DEACTIVATED")
@Roles("ADMIN")
@Controller("admin/users")
export class AdminUsersController {
  constructor(
    private readonly lists: AdminListsService,
    private readonly access: UserAccessService,
  ) {}

  @Get()
  @ApiOperation({ summary: "Search users, newest first. Includes deactivated ones" })
  @ApiOkResponse({ type: AdminUserPage })
  @ApiErrors("VALIDATION_FAILED")
  list(@Query() query: AdminListUsersDto): Promise<AdminUserPage> {
    return this.lists.users(query);
  }

  @Post(":id/deactivate")
  @HttpCode(200)
  @ApiOperation({ summary: "Block an account and sign it out. Refused while the user has money in escrow" })
  @ApiOkResponse({ type: AdminUser })
  @ApiErrors("NOT_FOUND", "INVALID_TRANSITION", "FUNDS_HELD")
  deactivate(@CurrentUser() admin: CurrentUserData, @Param("id") id: string): Promise<AdminUser> {
    return this.access.deactivate(admin.id, id);
  }

  @Post(":id/reactivate")
  @HttpCode(200)
  @ApiOperation({ summary: "Let a deactivated user sign in again" })
  @ApiOkResponse({ type: AdminUser })
  @ApiErrors("NOT_FOUND", "INVALID_TRANSITION")
  reactivate(@CurrentUser() admin: CurrentUserData, @Param("id") id: string): Promise<AdminUser> {
    return this.access.reactivate(admin.id, id);
  }
}
