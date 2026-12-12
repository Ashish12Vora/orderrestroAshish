-- Bill split (groups of lines paid by one guest).
-- Additive only: a new table plus two nullable columns. Every existing order,
-- line and payment keeps splitGroupId = NULL, which is exactly "no split", so
-- nothing changes for a bill that never uses the split editor.

CREATE TABLE "bill_split_groups" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bill_split_groups_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "bill_split_groups_orderId_idx" ON "bill_split_groups"("orderId");

ALTER TABLE "bill_split_groups" ADD CONSTRAINT "bill_split_groups_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Which group a line belongs to (NULL = master / unassigned, and the value on
-- every pre-existing row). Deleting a group unassigns its lines.
ALTER TABLE "order_items" ADD COLUMN "splitGroupId" TEXT;
CREATE INDEX "order_items_splitGroupId_idx" ON "order_items"("splitGroupId");
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_splitGroupId_fkey" FOREIGN KEY ("splitGroupId") REFERENCES "bill_split_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Which group a payment settled (NULL for an unsplit bill and for master
-- payments). The order's totals still sum every payment as before.
ALTER TABLE "payments" ADD COLUMN "splitGroupId" TEXT;
CREATE INDEX "payments_splitGroupId_idx" ON "payments"("splitGroupId");
ALTER TABLE "payments" ADD CONSTRAINT "payments_splitGroupId_fkey" FOREIGN KEY ("splitGroupId") REFERENCES "bill_split_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;
