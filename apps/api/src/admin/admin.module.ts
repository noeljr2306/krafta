import { Module } from "@nestjs/common";

import { AdminTechniciansController } from "./admin-technicians.controller.js";
import { VerificationService } from "./verification.service.js";

@Module({ controllers: [AdminTechniciansController], providers: [VerificationService] })
export class AdminModule {}
