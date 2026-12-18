-- Weighed lines: gross/tare capture alongside the net grams (#201).
-- Null = weighed net directly, as before.
ALTER TABLE "order_items" ADD COLUMN "grossWeightGrams" INTEGER;
ALTER TABLE "order_items" ADD COLUMN "tareWeightGrams" INTEGER;
