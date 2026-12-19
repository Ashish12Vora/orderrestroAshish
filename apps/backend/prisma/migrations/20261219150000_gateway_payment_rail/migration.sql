-- Which rail an intent settles: CARD (default, incl. old rows) or IRIS
-- (Greek account-to-account, myDATA payment type 8).
CREATE TYPE "GatewayRail" AS ENUM ('CARD', 'IRIS');
ALTER TABLE "gateway_payments"
  ADD COLUMN "rail" "GatewayRail" NOT NULL DEFAULT 'CARD';
