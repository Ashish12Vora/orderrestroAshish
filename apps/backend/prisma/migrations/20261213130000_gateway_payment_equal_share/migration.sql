-- Equal "split between N guests" payments (no saved groups): a gateway intent
-- and its booked payment may cover ONE of N guests. Nullable and additive:
-- every existing row stays NULL, the whole-order behaviour as before.
ALTER TABLE "gateway_payments" ADD COLUMN "equalShareCount" INTEGER;
ALTER TABLE "payments" ADD COLUMN "equalShareCount" INTEGER;
