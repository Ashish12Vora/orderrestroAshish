-- BSI-BUGHUNT-2026-12-19 (Medium): denormalized tenant pin on audit entries.
-- userId uses onDelete: SetNull, so deleting an actor's account orphaned all
-- of their entries (they became invisible in every restaurant's audit list).
-- The restaurantId column is captured at write time and survives the user.
ALTER TABLE "audit_logs" ADD COLUMN "restaurantId" TEXT;

-- Backfill: entries keep their tenant via the still-present user join.
UPDATE "audit_logs"
SET "restaurantId" = u."restaurantId"
FROM "users" u
WHERE "audit_logs"."userId" = u."id";

CREATE INDEX "audit_logs_restaurantId_idx" ON "audit_logs"("restaurantId");
