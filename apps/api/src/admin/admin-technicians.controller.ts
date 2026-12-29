import { Body, Controller, Get, Header, HttpCode, Param, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiDefaultResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";

import { CurrentUser, type CurrentUserData, Roles } from "../auth/decorators.js";
import { ApiErrors } from "../errors/api-errors.js";
import { ErrorResponse } from "../errors/error-response.dto.js";
import { AdminListsService } from "./admin-lists.service.js";
import {
  AdminListTechniciansDto,
  AdminTechnicianPage,
  IdDocumentLink,
  RejectTechnicianDto,
  VerificationDecision,
} from "./admin.dto.js";
import { VerificationService } from "./verification.service.js";

@ApiTags("admin")
@ApiBearerAuth()
@ApiDefaultResponse({ type: ErrorResponse })
@ApiErrors("UNAUTHENTICATED", "FORBIDDEN", "ACCOUNT_DEACTIVATED")
@Roles("ADMIN")
@Controller("admin/technicians")
export class AdminTechniciansController {
  constructor(
    private readonly lists: AdminListsService,
    private readonly verification: VerificationService,
  ) {}

  @Get()
  @ApiOperation({ summary: "Every professional, newest first. `status=PENDING` is the verification queue" })
  @ApiOkResponse({ type: AdminTechnicianPage })
  @ApiErrors("VALIDATION_FAILED")
  list(@Query() query: AdminListTechniciansDto): Promise<AdminTechnicianPage> {
    return this.lists.technicians(query);
  }

  @Get(":id/id-document")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "A link to the ID document, valid for 5 minutes. Recorded in the audit log" })
  @ApiOkResponse({ type: IdDocumentLink })
  @ApiErrors("NOT_FOUND")
  idDocument(@CurrentUser() admin: CurrentUserData, @Param("id") id: string): Promise<IdDocumentLink> {
    return this.verification.idDocumentLink(admin.id, id);
  }

  @Post(":id/approve")
  @HttpCode(200)
  @ApiOperation({ summary: "Approve a pending professional" })
  @ApiOkResponse({ type: VerificationDecision })
  @ApiErrors("NOT_FOUND", "INVALID_TRANSITION", "PROFILE_INCOMPLETE")
  approve(@CurrentUser() admin: CurrentUserData, @Param("id") id: string): Promise<VerificationDecision> {
    return this.verification.approve(admin.id, id);
  }

  @Post(":id/reject")
  @HttpCode(200)
  @ApiOperation({ summary: "Reject a pending professional, with a reason" })
  @ApiOkResponse({ type: VerificationDecision })
  @ApiErrors("VALIDATION_FAILED", "NOT_FOUND", "INVALID_TRANSITION")
  reject(
    @CurrentUser() admin: CurrentUserData,
    @Param("id") id: string,
    @Body() body: RejectTechnicianDto,
  ): Promise<VerificationDecision> {
    return this.verification.reject(admin.id, id, body.reason);
  }
}
