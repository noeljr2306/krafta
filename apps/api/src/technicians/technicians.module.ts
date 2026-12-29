import { Module } from "@nestjs/common";

import { DirectoryService } from "./directory.service.js";
import { IdDocumentsService } from "./id-documents.service.js";
import { IdRetentionJob } from "./id-retention.job.js";
import { ProfilesService } from "./profiles.service.js";
import { OwnProfileController, TechniciansController } from "./technicians.controller.js";

@Module({
  controllers: [OwnProfileController, TechniciansController],
  providers: [DirectoryService, IdDocumentsService, IdRetentionJob, ProfilesService],
  exports: [DirectoryService],
})
export class TechniciansModule {}
