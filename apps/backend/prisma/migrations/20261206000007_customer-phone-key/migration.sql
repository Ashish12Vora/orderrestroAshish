-- Normalized phone identity key for instant till lookups at scale:
-- last 10 digits (or all digits when 6-9), indexed by (branchId, phoneKey)
-- so lookup is an equality seek instead of a suffix scan over formatted
-- numbers. Existing rows are backfilled from their stored phone text.
ALTER TABLE "customers" ADD COLUMN "phoneKey" TEXT;

UPDATE "customers" c
SET "phoneKey" = CASE
  WHEN length(s.d) >= 10 THEN right(s.d, 10)
  WHEN length(s.d) >= 6 THEN s.d
  ELSE NULL
END
FROM (
  SELECT id, regexp_replace(coalesce(phone, ''), E'\\D', '', 'g') AS d
  FROM "customers"
) s
WHERE c.id = s.id AND s.d <> '';

CREATE INDEX "customers_branchId_phoneKey_idx" ON "customers"("branchId", "phoneKey");
