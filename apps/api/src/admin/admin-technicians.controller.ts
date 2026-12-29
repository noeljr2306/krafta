import { Body, Controller, Get, Header, HttpCode, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiDefaultResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";

import { CurrentUser, type CurrentUserData, Roles } from "../auth/decorators.js";
import { ErrorResponse } from "../errors/error-response.dto.js";
import { IdDocumentLink, RejectTechnicianDto, VerificationDecision } from "./admin.dto.js";
import { VerificationService } from "./verification.service.js";

@ApiTags("admin")
@ApiBearerAuth()
@ApiDefaultResponse({ type: ErrorResponse })
@Roles("ADMIN")
@Controller("admin/technicians/:id")
export class AdminTechniciansController {
  constructor(private readonly verification: VerificationService) {}

  @Get("id-document")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "A link to the ID document, valid for 5 minutes. Recorded in the audit log" })
  @ApiOkResponse({ type: IdDocumentLink })
  idDocument(@CurrentUser() admin: CurrentUserData, @Param("id") id: string): Promise<IdDocumentLink> {
    return this.verification.idDocumentLink(admin.id, id);
  }

  @Post("approve")
  @HttpCode(200)
  @ApiOperation({ summary: "Approve a pending professional" })
  @ApiOkResponse({ type: VerificationDecision })
  approve(@CurrentUser() admin: CurrentUserData, @Param("id") id: string): Promise<VerificationDecision> {
    return this.verification.approve(admin.id, id);
  }

  @Post("reject")
  @HttpCode(200)
  @ApiOperation({ summary: "Reject a pending professional, with a reason" })
  @ApiOkResponse({ type: VerificationDecision })
  reject(
    @CurrentUser() admin: CurrentUserData,
    @Param("id") id: string,
    @Body() body: RejectTechnicianDto,
  ): Promise<VerificationDecision> {
    return this.verification.reject(admin.id, id, body.reason);
  }
}
