import { Body, Controller, Patch } from "@nestjs/common";
import { ApiBearerAuth, ApiDefaultResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";

import { AccountResponse } from "../auth/auth.dto.js";
import { CurrentUser, type CurrentUserData, RequireActive } from "../auth/decorators.js";
import { ApiErrors } from "../errors/api-errors.js";
import { ErrorResponse } from "../errors/error-response.dto.js";
import { UpdateAccountDto } from "./users.dto.js";
import { UsersService } from "./users.service.js";

@ApiTags("users")
@ApiBearerAuth()
@ApiDefaultResponse({ type: ErrorResponse })
@Controller("users")
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Patch("me")
  @RequireActive()
  @ApiOperation({ summary: "Change the signed-in user's name or phone" })
  @ApiOkResponse({ type: AccountResponse })
  @ApiErrors("VALIDATION_FAILED", "UNAUTHENTICATED", "ACCOUNT_DEACTIVATED")
  update(@CurrentUser() user: CurrentUserData, @Body() body: UpdateAccountDto): Promise<AccountResponse> {
    return this.users.update(user.id, body);
  }
}
