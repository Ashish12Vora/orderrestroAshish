-- CreateEnum
CREATE TYPE "CashMovementDirection" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "PeriodKind" AS ENUM ('MONTH', 'YEAR');

-- CreateEnum
CREATE TYPE "PeriodStatus" AS ENUM ('LOCKED', 'REOPENED');

-- AlterTable
ALTER TABLE "cash_closings" ADD COLUMN     "cashMovementsNet" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "cash_movements" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "direction" "CashMovementDirection" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "voidReason" TEXT,

    CONSTRAINT "cash_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "period_closings" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "kind" "PeriodKind" NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "status" "PeriodStatus" NOT NULL DEFAULT 'LOCKED',
    "snapshot" JSONB NOT NULL,
    "note" TEXT,
    "closedById" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reopenedById" TEXT,
    "reopenedAt" TIMESTAMP(3),
    "reopenReason" TEXT,
    "reopenCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "period_closings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cash_movements_branchId_businessDate_idx" ON "cash_movements"("branchId", "businessDate");

-- CreateIndex
CREATE INDEX "period_closings_branchId_status_idx" ON "period_closings"("branchId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "period_closings_branchId_kind_periodStart_key" ON "period_closings"("branchId", "kind", "periodStart");

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "period_closings" ADD CONSTRAINT "period_closings_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

