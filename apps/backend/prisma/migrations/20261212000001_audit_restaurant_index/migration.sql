-- Denormalize restaurant scope onto audit_logs so the audit list can filter
-- and sort by (restaurantId, createdAt) through an index instead of joining
-- through users. Backfills from the actor's current restaurant; rows whose
-- user was already deleted (userId NULL) stay NULL — they were already
-- invisible to every restaurant view and remain so.
ALTER TABLE "audit_logs"
  ADD COLUMN "restaurantId" TEXT;

-- The append-only trigger guards history; extend it narrowly so this one-time
-- backfill (and only this shape of update) is allowed: restaurantId may be
-- filled from NULL, and nothing else may change beyond the existing userId
-- blanking. Every other rewrite still raises.
CREATE OR REPLACE FUNCTION audit_logs_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'audit_logs is append-only: entries cannot be deleted';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.action IS DISTINCT FROM OLD.action
     OR NEW.entity IS DISTINCT FROM OLD.entity
     OR NEW."entityId" IS DISTINCT FROM OLD."entityId"
     OR NEW.metadata IS DISTINCT FROM OLD.metadata
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
     OR (NEW."userId" IS DISTINCT FROM OLD."userId" AND NEW."userId" IS NOT NULL)
     OR (OLD."restaurantId" IS NOT NULL AND NEW."restaurantId" IS DISTINCT FROM OLD."restaurantId") THEN
    RAISE EXCEPTION 'audit_logs is append-only: entries cannot be edited';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

UPDATE "audit_logs" AS a
SET "restaurantId" = u."restaurantId"
FROM "users" AS u
WHERE a."userId" = u.id AND a."restaurantId" IS NULL;

CREATE INDEX "audit_logs_restaurantId_createdAt_idx"
  ON "audit_logs"("restaurantId", "createdAt");
