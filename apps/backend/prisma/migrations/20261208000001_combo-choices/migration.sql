-- Quantity-selectable choice combos: min/max total picks on the combo item
-- (0/0 = fixed-recipe combo, the previous behaviour), plus the per-line
-- snapshot of what was actually picked at sale time.
ALTER TABLE "menu_items"
  ADD COLUMN "comboMinSelect" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "comboMaxSelect" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "order_item_combo_components" (
    "id" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "componentItemId" TEXT NOT NULL,
    "nameSnapshot" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "order_item_combo_components_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "order_item_combo_components_orderItemId_idx" ON "order_item_combo_components"("orderItemId");

ALTER TABLE "order_item_combo_components" ADD CONSTRAINT "order_item_combo_components_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
