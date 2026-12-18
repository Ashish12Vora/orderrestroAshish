-- Per-diner allergy instructions (#203): seat + staff-entered note per
-- order line. Nullable: unchanged behaviour when unused.
ALTER TABLE "order_items" ADD COLUMN "seatNumber" INTEGER;
ALTER TABLE "order_items" ADD COLUMN "allergyNote" TEXT;
