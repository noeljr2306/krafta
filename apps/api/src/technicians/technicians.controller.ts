import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiDefaultResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";

import { CurrentUser, type CurrentUserData, Public, RequireActive, Roles } from "../auth/decorators.js";
import { ErrorResponse } from "../errors/error-response.dto.js";
import { DirectoryService } from "./directory.service.js";
import { ProfilesService } from "./profiles.service.js";
import {
  OwnProfile,
  PublicTechnician,
  SearchTechniciansDto,
  TechnicianPage,
  TechnicianStats,
  UpdateProfileDto,
} from "./technicians.dto.js";

/** Registered before `TechniciansController`, whose `:id` would match "me". */
@ApiTags("technicians")
@ApiBearerAuth()
@ApiDefaultResponse({ type: ErrorResponse })
@Roles("PROFESSIONAL")
@RequireActive()
@Controller("technicians/me")
export class OwnProfileController {
  constructor(private readonly profiles: ProfilesService) {}

  @Get()
  @ApiOperation({ summary: "The professional's own profile, with its status and missing fields" })
  @ApiOkResponse({ type: OwnProfile })
  get(@CurrentUser() user: CurrentUserData): Promise<OwnProfile> {
    return this.profiles.get(user.id);
  }

  @Patch()
  @ApiOperation({ summary: "Change the professional's own profile" })
  @ApiOkResponse({ type: OwnProfile })
  update(@CurrentUser() user: CurrentUserData, @Body() body: UpdateProfileDto): Promise<OwnProfile> {
    return this.profiles.update(user.id, body);
  }

  @Post("submit")
  @HttpCode(200)
  @ApiOperation({ summary: "Submit a draft or rejected profile for verification" })
  @ApiOkResponse({ type: OwnProfile })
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
  search(@Query() query: SearchTechniciansDto): Promise<TechnicianPage> {
    return this.directory.search(query);
  }

  @Get(":id")
  @ApiOperation({ summary: "An approved professional's public profile" })
  @ApiOkResponse({ type: PublicTechnician })
  get(@Param("id") id: string): Promise<PublicTechnician> {
    return this.directory.get(id);
  }
}
