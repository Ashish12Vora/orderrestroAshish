-- Reservation deposits: requested amount was already a note-only column;
-- add the server-derived status and the money movement ledger.
CREATE TYPE "DepositStatus" AS ENUM ('NONE', 'REQUESTED', 'PARTIALLY_PAID', 'PAID', 'APPLIED', 'REFUNDED', 'CANCELLED');
CREATE TYPE "ReservationPaymentKind" AS ENUM ('PAYMENT', 'REFUND');

ALTER TABLE "reservations" ADD COLUMN "depositStatus" "DepositStatus" NOT NULL DEFAULT 'NONE';
ALTER TABLE "reservations" ADD COLUMN "depositAppliedOrderId" TEXT;
ALTER TABLE "reservations" ADD COLUMN "depositAppliedPaymentId" TEXT;

-- Legacy rows whose deposit was only ever a note start as REQUESTED, not paid.
UPDATE "reservations" SET "depositStatus" = 'REQUESTED' WHERE "deposit" IS NOT NULL AND "deposit" > 0;

CREATE TABLE "reservation_payments" (
    "id" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "kind" "ReservationPaymentKind" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" TEXT,
    "reason" TEXT,
    "idempotencyKey" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reservation_payments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "reservation_payments_reservationId_idempotencyKey_key"
    ON "reservation_payments"("reservationId", "idempotencyKey");

CREATE INDEX "reservation_payments_branchId_createdAt_idx"
    ON "reservation_payments"("branchId", "createdAt");

ALTER TABLE "reservation_payments"
    ADD CONSTRAINT "reservation_payments_reservationId_fkey"
    FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "reservation_payments"
    ADD CONSTRAINT "reservation_payments_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "reservation_payments"
    ADD CONSTRAINT "reservation_payments_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
