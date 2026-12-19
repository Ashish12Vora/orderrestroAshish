-- A goods receipt can be invoiced only once: without this constraint the
-- same delivery could be billed repeatedly (BSI-BUGHUNT-2026-12-19 HIGH).
-- NULL goodsReceiptId is allowed (ad-hoc invoice) and not limited.
ALTER TABLE "supplier_invoices"
  ADD CONSTRAINT "supplier_invoices_goodsReceiptId_key"
  UNIQUE ("goodsReceiptId");
