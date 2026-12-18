-- CreateEnum
-- How the guest said they would pay at the table when they asked for the bill.
-- CASH/CARD only notify staff; MPESA also starts an STK push (no hosted page).
CREATE TYPE "PaymentRequestMethod" AS ENUM ('CASH', 'CARD', 'MPESA');

-- AlterTable
-- Both nullable: every existing order simply never asked for the bill from
-- its phone, so there is nothing to backfill.
ALTER TABLE "orders" ADD COLUMN "paymentRequestedAt" TIMESTAMP(3),
ADD COLUMN "paymentRequestMethod" "PaymentRequestMethod";
