Loaded Prisma config from prisma.config.ts.

-- CreateEnum
CREATE TYPE "MydataEnvironment" AS ENUM ('TEST', 'PRODUCTION');

-- CreateEnum
CREATE TYPE "MydataStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'ERROR', 'CANCELLED');

-- CreateTable
CREATE TABLE "mydata_settings" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "environment" "MydataEnvironment" NOT NULL DEFAULT 'TEST',
    "aadeUserId" TEXT,
    "subscriptionKeyEncrypted" BYTEA,
    "seriesPrefix" TEXT NOT NULL DEFAULT 'A',
    "nextNumber" INTEGER NOT NULL DEFAULT 1,
    "nextRefundNumber" INTEGER NOT NULL DEFAULT 1,
    "establishment" INTEGER NOT NULL DEFAULT 0,
    "vatCategories" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mydata_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mydata_records" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "environment" "MydataEnvironment" NOT NULL,
    "invoiceType" TEXT NOT NULL,
    "series" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "issueDate" TEXT NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "taxTotalCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "xml" TEXT NOT NULL,
    "orderId" TEXT,
    "refundId" TEXT,
    "status" "MydataStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uid" TEXT,
    "mark" TEXT,
    "qrUrl" TEXT,
    "errorCode" TEXT,
    "errorText" TEXT,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mydata_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mydata_settings_branchId_key" ON "mydata_settings"("branchId");

-- CreateIndex
CREATE INDEX "mydata_records_orderId_idx" ON "mydata_records"("orderId");

-- CreateIndex
CREATE INDEX "mydata_records_branchId_status_nextAttemptAt_idx" ON "mydata_records"("branchId", "status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "mydata_records_branchId_environment_series_number_invoiceTy_key" ON "mydata_records"("branchId", "environment", "series", "number", "invoiceType");

-- AddForeignKey
ALTER TABLE "mydata_settings" ADD CONSTRAINT "mydata_settings_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mydata_records" ADD CONSTRAINT "mydata_records_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

