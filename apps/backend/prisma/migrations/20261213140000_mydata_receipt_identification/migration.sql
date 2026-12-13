-- PosSystem API v2 returns ftReceiptIdentification + ftQueueRow, never the v0
-- ftReceiptJournal object. Additive columns; existing rows stay NULL.
ALTER TABLE "MyDataReceipt" ADD COLUMN "ftReceiptIdentification" TEXT;
ALTER TABLE "MyDataReceipt" ADD COLUMN "ftQueueRow" INTEGER;
