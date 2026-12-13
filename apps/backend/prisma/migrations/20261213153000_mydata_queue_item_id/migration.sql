-- Persist the v2 queue item UUID so the Portal receipt link can be built.
ALTER TABLE "MyDataReceipt" ADD COLUMN "ftQueueItemID" TEXT;
