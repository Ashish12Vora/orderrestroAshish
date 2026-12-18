-- Idempotent reservation creation: a retry (double-tap, dropped response)
-- with the same client key returns the original booking instead of a second
-- one. Additive; NULL keys (staff bookings) never collide.
ALTER TABLE "reservations"
  ADD COLUMN "idempotencyKey" TEXT;

CREATE UNIQUE INDEX "reservations_branchId_idempotencyKey_key"
  ON "reservations"("branchId", "idempotencyKey");
