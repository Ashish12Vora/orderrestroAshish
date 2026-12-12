-- A gateway payment (hosted link or card terminal) can settle ONE split
-- group's share instead of the whole order. Additive and nullable: every
-- existing row stays NULL, which is exactly the old whole-order behaviour.
ALTER TABLE "gateway_payments" ADD COLUMN "splitGroupId" TEXT;

CREATE INDEX "gateway_payments_orderId_splitGroupId_idx" ON "gateway_payments"("orderId", "splitGroupId");
