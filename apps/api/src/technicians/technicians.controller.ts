import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiDefaultResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";

import { CurrentUser, type CurrentUserData, Public, RequireActive, Roles } from "../auth/decorators.js";
import { ApiErrors } from "../errors/api-errors.js";
import { ErrorResponse } from "../errors/error-response.dto.js";
import { DirectoryService } from "./directory.service.js";
import { IdDocumentsService } from "./id-documents.service.js";
import { ProfilesService } from "./profiles.service.js";
import {
  OwnProfile,
  PublicTechnician,
  SearchTechniciansDto,
  TechnicianPage,
  TechnicianStats,
  UpdateProfileDto,
} from "./technicians.dto.js";

const MAX_ID_DOCUMENT_BYTES = 5 * 1024 * 1024;

/** Registered before `TechniciansController`, whose `:id` would match "me". */
@ApiTags("technicians")
@ApiBearerAuth()
@ApiDefaultResponse({ type: ErrorResponse })
@ApiErrors("UNAUTHENTICATED", "FORBIDDEN", "ACCOUNT_DEACTIVATED")
@Roles("PROFESSIONAL")
@RequireActive()
@Controller("technicians/me")
export class OwnProfileController {
  constructor(
    private readonly profiles: ProfilesService,
    private readonly idDocuments: IdDocumentsService,
  ) {}

  @Get()
  @ApiOperation({ summary: "The professional's own profile, with its status and missing fields" })
  @ApiOkResponse({ type: OwnProfile })
  get(@CurrentUser() user: CurrentUserData): Promise<OwnProfile> {
    return this.profiles.get(user.id);
  }

  @Patch()
  @ApiOperation({ summary: "Change the professional's own profile" })
  @ApiOkResponse({ type: OwnProfile })
  @ApiErrors("VALIDATION_FAILED")
  update(@CurrentUser() user: CurrentUserData, @Body() body: UpdateProfileDto): Promise<OwnProfile> {
    return this.profiles.update(user.id, body);
  }

  @Post("id-document")
  @HttpCode(200)
  // Runs after the guards, so only a signed-in professional's file is read into memory.
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_ID_DOCUMENT_BYTES, files: 1, fields: 0 } }))
  @ApiOperation({ summary: "Upload or replace the ID document of a draft or rejected profile" })
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      required: ["file"],
      properties: { file: { type: "string", format: "binary", description: "JPEG, PNG or PDF, up to 5 MB" } },
    },
  })
  @ApiOkResponse({ type: OwnProfile })
  @ApiErrors("VALIDATION_FAILED", "INVALID_TRANSITION", "PAYLOAD_TOO_LARGE", "SERVICE_UNAVAILABLE")
  uploadIdDocument(
    @CurrentUser() user: CurrentUserData,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<OwnProfile> {
    return this.idDocuments.upload(user.id, file?.buffer);
  }

  @Post("submit")
  @HttpCode(200)
  @ApiOperation({ summary: "Submit a draft or rejected profile for verification" })
  @ApiOkResponse({ type: OwnProfile })
  @ApiErrors("INVALID_TRANSITION", "PROFILE_INCOMPLETE")
  submit(@CurrentUser() user: CurrentUserData): Promise<OwnProfile> {
    return this.profiles.submit(user.id);
  }

  @Get("stats")
  @ApiOperation({ summary: "The professional's own earnings, jobs and rating" })
  @ApiOkResponse({ type: TechnicianStats })
  stats(@CurrentUser() user: CurrentUserData): Promise<TechnicianStats> {
    return this.profiles.stats(user.id);
  }
}

@ApiTags("technicians")
@ApiDefaultResponse({ type: ErrorResponse })
@Public()
@Controller("technicians")
export class TechniciansController {
  constructor(private readonly directory: DirectoryService) {}

  @Get()
  @ApiOperation({ summary: "Search approved professionals" })
  @ApiOkResponse({ type: TechnicianPage })
  @ApiErrors("VALIDATION_FAILED")
  search(@Query() query: SearchTechniciansDto): Promise<TechnicianPage> {
    return this.directory.search(query);
  }

  @Get(":id")
  @ApiOperation({ summary: "An approved professional's public profile" })
  @ApiOkResponse({ type: PublicTechnician })
  @ApiErrors("NOT_FOUND")
  get(@Param("id") id: string): Promise<PublicTechnician> {
    return this.directory.get(id);
  }
}
