-- Optional branch service charge (percent of discounted subtotal + flat),
-- snapshotted onto each order. Defaults keep every existing bill at zero.
ALTER TABLE "branches"
  ADD COLUMN "serviceChargePercent" DECIMAL(12,3) NOT NULL DEFAULT 0,
  ADD COLUMN "serviceChargeFlat" DECIMAL(12,2) NOT NULL DEFAULT 0;

ALTER TABLE "orders"
  ADD COLUMN "serviceChargeAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "serviceChargePercentSnapshot" DECIMAL(12,3) NOT NULL DEFAULT 0,
  ADD COLUMN "serviceChargeFlatSnapshot" DECIMAL(12,2) NOT NULL DEFAULT 0;
