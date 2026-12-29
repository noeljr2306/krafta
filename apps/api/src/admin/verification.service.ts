import { Injectable } from "@nestjs/common";
import { ApplicationStatus, type Prisma } from "@prisma/client";

import { ApiException } from "../errors/api-exception.js";
import { contentTypeOf } from "../files/id-document-key.js";
import { ObjectStore } from "../files/object-store.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { missingFields } from "../technicians/profile.js";
import { SINGLE_LINE } from "../validation/text.js";
import type { IdDocumentLink, VerificationDecision } from "./admin.dto.js";

const LINK_SECONDS = 5 * 60;

/** Admin review of professionals. Every action is recorded in the audit log. */
@Injectable()
export class VerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: ObjectStore,
    private readonly notifications: NotificationsService,
  ) {}

  async idDocumentLink(adminId: string, technicianId: string): Promise<IdDocumentLink> {
    assertId(technicianId);
    const technician = await this.prisma.technician.findUnique({
      where: { id: technicianId },
      select: { idDocumentKey: true },
    });
    if (!technician) throw notFound();
    const key = technician.idDocumentKey;
    if (!key) throw new ApiException("NOT_FOUND", "This professional has no ID document");

    const contentType = contentTypeOf(key);
    const expiresAt = new Date(Date.now() + LINK_SECONDS * 1000);
    const url = await this.store.signedUrl(key, contentType, LINK_SECONDS);
    // Before the link is returned: if this fails, the admin gets no link.
    await this.prisma.auditLog.create({ data: audit(adminId, "technician.id_document_viewed", technicianId) });
    return { url, contentType, expiresAt };
  }

  approve(adminId: string, technicianId: string): Promise<VerificationDecision> {
    return this.decide(adminId, technicianId, { applicationStatus: ApplicationStatus.APPROVED, rejectionReason: null });
  }

  reject(adminId: string, technicianId: string, reason: string): Promise<VerificationDecision> {
    return this.decide(adminId, technicianId, {
      applicationStatus: ApplicationStatus.REJECTED,
      rejectionReason: reason,
    });
  }

  private async decide(
    adminId: string,
    technicianId: string,
    decision: { applicationStatus: "APPROVED" | "REJECTED"; rejectionReason: string | null },
  ): Promise<VerificationDecision> {
    assertId(technicianId);
    const decided = await this.prisma.$transaction(async (tx) => {
      // Locked, so that of two decisions at once the second sees the first and is refused.
      await tx.$queryRaw`SELECT id FROM "Technician" WHERE id = ${technicianId} FOR UPDATE`;
      const technician = await tx.technician.findUnique({
        where: { id: technicianId },
        include: { user: { select: { name: true } } },
      });
      if (!technician) throw notFound();
      if (technician.applicationStatus !== ApplicationStatus.PENDING) {
        throw new ApiException("INVALID_TRANSITION", "Only a pending profile can be approved or rejected");
      }
      if (decision.applicationStatus === ApplicationStatus.APPROVED) {
        // Profiles converted from the old app can be pending without everything the API asks for.
        const missing = missingFields(technician);
        if (missing.length > 0) {
          throw new ApiException("PROFILE_INCOMPLETE", "The profile is not complete", { missingFields: missing });
        }
      }

      const { applicationStatus: status, rejectionReason } = decision;
      const rejectedAt = status === ApplicationStatus.REJECTED ? new Date() : null;
      await tx.technician.update({
        where: { id: technicianId },
        data: { ...decision, rejectedAt },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: rejectionReason === null
          ? audit(adminId, "technician.approved", technicianId)
          : audit(adminId, "technician.rejected", technicianId, { reason: rejectionReason }),
      });
      return { id: technicianId, status, rejectionReason };
    });
    this.notifications.verification(technicianId, decided.rejectionReason);
    return decided;
  }
}

function audit(
  actorId: string,
  action: string,
  targetId: string,
  details?: Prisma.InputJsonObject,
): Prisma.AuditLogUncheckedCreateInput {
  return { actorId, action, targetType: "Technician", targetId, details };
}

/** Postgres cannot search for some characters, and no ID has them. */
function assertId(id: string): void {
  if (!SINGLE_LINE.test(id)) throw notFound();
}

function notFound(): ApiException {
  return new ApiException("NOT_FOUND", "Technician not found");
}
