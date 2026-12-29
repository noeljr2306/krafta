import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { ApplicationStatus, type Prisma } from "@prisma/client";

import { Env } from "../config/env.js";
import { ObjectStore } from "../files/object-store.js";
import { PrismaService } from "../prisma/prisma.service.js";

const DAYS_90 = 90 * 24 * 60 * 60 * 1000;
/** Longer than the file store's own limit. */
const TRANSACTION_TIMEOUT = 40_000;

/**
 * Deletes ID documents that are no longer needed, by the rule in docs/backend/id-documents.md.
 * Does nothing unless ID_RETENTION_ENABLED is true.
 */
@Injectable()
export class IdRetentionJob {
  private readonly logger = new Logger(IdRetentionJob.name);

  constructor(
    private readonly env: Env,
    private readonly prisma: PrismaService,
    private readonly store: ObjectStore,
  ) {}

  @Cron(CronExpression.EVERY_HOUR, { name: "id-retention", waitForCompletion: true })
  async run(): Promise<void> {
    if (!this.env.ID_RETENTION_ENABLED) return;
    try {
      const result = await this.deleteExpired();
      if (result.deleted + result.failed > 0) this.logger.log(result, "ID document retention finished");
    } catch (error) {
      this.logger.error({ err: error }, "ID document retention could not run");
    }
  }

  /** One that fails is tried again on the next run. */
  async deleteExpired(): Promise<{ deleted: number; failed: number }> {
    const rules = expiryRules(new Date());
    const rows = await this.prisma.technician.findMany({
      where: { idDocumentKey: { not: null }, OR: Object.values(rules) },
      select: { id: true },
      orderBy: { id: "asc" },
    });
    const result = { deleted: 0, failed: 0 };
    for (const { id } of rows) {
      try {
        if (await this.deleteOne(id, rules)) result.deleted += 1;
      } catch (error) {
        result.failed += 1;
        this.logger.error({ technicianId: id, err: error }, "An expired ID document was not deleted. The next run tries again");
      }
    }
    return result;
  }

  /** False when it no longer applies, or when someone else is changing the profile. */
  private deleteOne(id: string, rules: ExpiryRules): Promise<boolean> {
    return this.prisma.$transaction(
      async (tx) => {
        // Locked, so that the profile cannot be submitted, or its file replaced, between the check and the deletion.
        const locked = await tx.$queryRaw<unknown[]>`
          SELECT t.id FROM "Technician" t JOIN "User" u ON u.id = t."userId"
          WHERE t.id = ${id} FOR NO KEY UPDATE SKIP LOCKED`;
        if (locked.length === 0) return false;

        for (const [reason, rule] of Object.entries(rules)) {
          const row = await tx.technician.findFirst({
            where: { AND: [{ id, idDocumentKey: { not: null } }, rule] },
            select: { idDocumentKey: true },
          });
          if (!row?.idDocumentKey) continue;
          await tx.technician.update({
            where: { id },
            // The base64 column can still hold a copy from the old app.
            data: { idDocumentKey: null, idDocumentUploadedAt: null, idDocument: null },
            select: { id: true },
          });
          await tx.auditLog.create({
            data: { action: "technician.id_document_deleted", targetType: "Technician", targetId: id, details: { reason } },
          });
          // Last, so that a failure undoes the rest. If the commit fails instead, the next run deletes it again.
          await this.store.delete(row.idDocumentKey);
          return true;
        }
        return false;
      },
      { timeout: TRANSACTION_TIMEOUT },
    );
  }
}

type ExpiryRules = ReturnType<typeof expiryRules>;

/** When a file has expired, by the reason that is written to the audit log. */
function expiryRules(now: Date) {
  const days90 = { lte: new Date(now.getTime() - DAYS_90) };
  const yearAgo = new Date(now);
  yearAgo.setUTCFullYear(now.getUTCFullYear() - 1);
  return {
    account_deactivated: { user: { deactivatedAt: { lte: yearAgo } } },
    never_submitted: { applicationStatus: ApplicationStatus.DRAFT, idDocumentUploadedAt: days90 },
    // A file uploaded after the rejection gets its own 90 days. The old app did not record when it rejected.
    rejected: {
      applicationStatus: ApplicationStatus.REJECTED,
      idDocumentUploadedAt: days90,
      OR: [{ rejectedAt: days90 }, { rejectedAt: null }],
    },
  } satisfies Record<string, Prisma.TechnicianWhereInput>;
}
