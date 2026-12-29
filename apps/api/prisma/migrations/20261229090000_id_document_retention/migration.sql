-- AlterTable
ALTER TABLE "Technician" ADD COLUMN     "idDocumentUploadedAt" TIMESTAMP(3),
ADD COLUMN     "rejectedAt" TIMESTAMP(3);

-- The upload time of existing files was not recorded. Counting from now keeps them longer, never shorter.
UPDATE "Technician" SET "idDocumentUploadedAt" = now() AT TIME ZONE 'UTC' WHERE "idDocumentKey" IS NOT NULL;

-- Rejections made through the API are in the audit log.
UPDATE "Technician" t SET "rejectedAt" = a."rejectedAt"
FROM (
  SELECT "targetId", max("createdAt") AS "rejectedAt" FROM "AuditLog"
  WHERE "targetType" = 'Technician' AND "action" = 'technician.rejected' GROUP BY "targetId"
) a
WHERE a."targetId" = t."id" AND t."applicationStatus" = 'REJECTED';
