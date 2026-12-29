-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "EscrowStatus" AS ENUM ('NONE', 'HELD', 'DISPUTED', 'RELEASED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "LedgerEntryType" AS ENUM ('HOLD', 'RELEASE', 'REFUND');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "deactivatedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Technician" ADD COLUMN     "categoryList" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "idDocumentKey" TEXT,
ADD COLUMN     "rejectionReason" TEXT,
ADD COLUMN     "skillList" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "submittedAt" TIMESTAMP(3);

-- Converted in place to keep the data. An unexpected value stops the migration.
ALTER TABLE "Technician" ALTER COLUMN "applicationStatus" DROP DEFAULT,
ALTER COLUMN "applicationStatus" TYPE "ApplicationStatus" USING COALESCE("applicationStatus", 'PENDING')::"ApplicationStatus",
ALTER COLUMN "applicationStatus" SET DEFAULT 'DRAFT',
ALTER COLUMN "applicationStatus" SET NOT NULL;

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" TEXT,
ADD COLUMN     "workDoneAt" TIMESTAMP(3),
ALTER COLUMN "paymentMethod" DROP DEFAULT;

-- Converted in place to keep the data. An unexpected value stops the migration.
ALTER TABLE "Booking" ALTER COLUMN "escrowStatus" DROP DEFAULT,
ALTER COLUMN "escrowStatus" TYPE "EscrowStatus" USING COALESCE("escrowStatus", 'NONE')::"EscrowStatus",
ALTER COLUMN "escrowStatus" SET DEFAULT 'NONE',
ALTER COLUMN "escrowStatus" SET NOT NULL;

-- CreateTable
CREATE TABLE "RefreshSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "previousTokenHash" TEXT,
    "rotatedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "device" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "type" "LedgerEntryType" NOT NULL,
    "amount" INTEGER NOT NULL,
    "provider" TEXT NOT NULL,
    "reference" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RefreshSession_tokenHash_key" ON "RefreshSession"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshSession_previousTokenHash_key" ON "RefreshSession"("previousTokenHash");

-- CreateIndex
CREATE INDEX "RefreshSession_userId_idx" ON "RefreshSession"("userId");

-- CreateIndex
CREATE INDEX "LedgerEntry_bookingId_idx" ON "LedgerEntry"("bookingId");

-- Partial unique indexes: the last guard against holding or paying out twice.
-- Prisma cannot express these in the schema and ignores them when comparing.
CREATE UNIQUE INDEX "LedgerEntry_one_hold_per_booking" ON "LedgerEntry"("bookingId") WHERE "type" = 'HOLD';
CREATE UNIQUE INDEX "LedgerEntry_one_settlement_per_booking" ON "LedgerEntry"("bookingId") WHERE "type" IN ('RELEASE', 'REFUND');

-- CreateIndex
CREATE INDEX "AuditLog_targetType_targetId_idx" ON "AuditLog"("targetType", "targetId");

-- CreateIndex
CREATE INDEX "Technician_applicationStatus_city_idx" ON "Technician"("applicationStatus", "city");

-- CreateIndex
CREATE INDEX "Booking_customerId_status_idx" ON "Booking"("customerId", "status");

-- CreateIndex
CREATE INDEX "Booking_technicianId_status_idx" ON "Booking"("technicianId", "status");

-- CreateIndex
CREATE INDEX "Booking_status_escrowDeadline_idx" ON "Booking"("status", "escrowDeadline");

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefreshSession" ADD CONSTRAINT "RefreshSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

