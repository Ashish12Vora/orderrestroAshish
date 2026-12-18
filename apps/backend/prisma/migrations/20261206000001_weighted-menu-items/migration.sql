-- Sell menu items by weight: per-kg price on the item, and the weighed
-- grams + frozen per-kg price snapshotted on each order line.
ALTER TABLE "menu_items" ADD COLUMN "soldByWeight" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "menu_items" ADD COLUMN "weightPricePerKg" DECIMAL(12,2);

ALTER TABLE "order_items" ADD COLUMN "weightGrams" INTEGER;
ALTER TABLE "order_items" ADD COLUMN "weightPricePerKgSnapshot" DECIMAL(12,2);
