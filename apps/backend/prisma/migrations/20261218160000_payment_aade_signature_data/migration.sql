-- Provider signature + AADE transaction id for Greek interconnected-terminal
-- payments (A.1155/2023). Stored per payment row (JSON) so the myDATA submit
-- can copy it into ftPayItemCaseData of the fiscal document.
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "aadeSignatureData" TEXT;
