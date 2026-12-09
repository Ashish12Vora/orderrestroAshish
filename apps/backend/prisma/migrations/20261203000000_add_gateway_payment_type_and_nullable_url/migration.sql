-- AlterTable
-- `checkoutUrl` is already nullable (it was created as `TEXT` in
-- 20261106000000_payment_gateways), so nothing to change there. `type` tells
-- apart a hosted page ('hosted', every existing row) from a push payment the
-- provider sends straight to the payer's phone, which has no URL.
ALTER TABLE "gateway_payments" ADD COLUMN "type" TEXT NOT NULL DEFAULT 'hosted';
