-- Configurable cap on a single gift card's initial value; 0 keeps the
-- previously uncapped behaviour (BSI-BUGHUNT-2026-12-19 HIGH).
ALTER TABLE "restaurants"
  ADD COLUMN "giftCardMaxValue" DECIMAL(12,2) NOT NULL DEFAULT 0;
