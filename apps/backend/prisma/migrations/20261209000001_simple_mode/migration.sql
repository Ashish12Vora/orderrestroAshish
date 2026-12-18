-- Simple/counter mode groundwork:
--  * branches.kdsFastFlow: KDS tickets may jump NEW -> PREPARING ("Start cooking").
--  * branches.customerOrderingPaused: emergency stop for kiosk/QR order intake.
--  * table_session_grants binding columns for scan-issued (seated-table) passes.
ALTER TABLE "branches"
  ADD COLUMN "kdsFastFlow" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "customerOrderingPaused" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "table_session_grants"
  ADD COLUMN "ipHash" TEXT,
  ADD COLUMN "uaHash" TEXT,
  ADD COLUMN "deviceId" TEXT;
