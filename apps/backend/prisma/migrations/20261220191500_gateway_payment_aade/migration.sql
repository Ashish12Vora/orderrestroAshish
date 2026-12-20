-- Viva app-to-app: Greek interconnected-terminal fiscal fields reported by
-- the provider's terminal app callback. Stored on the gateway payment at
-- callback time; the settle path forwards them to checkout, which persists
-- them on the Payment row for the myDATA chain (payment types 7/8).
ALTER TABLE "gateway_payments" ADD COLUMN "aadeTransactionId" TEXT;
ALTER TABLE "gateway_payments" ADD COLUMN "aadeProviderSignature" TEXT;
