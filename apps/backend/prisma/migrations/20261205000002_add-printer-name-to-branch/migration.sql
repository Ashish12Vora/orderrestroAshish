-- Windows USB printing: name of the installed Windows printer queue.
-- Nullable: null auto-detects a POS/thermal queue on Windows.
ALTER TABLE "branches" ADD COLUMN "printerName" TEXT;
