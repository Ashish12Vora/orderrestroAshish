-- IRIS (Irish account-to-account instant payment) as its own tender.
--
-- Since 1.12.2025 a Greek EFTPOS operator must offer A2A payment next to card
-- payment (A.1147/2025). The receipt has to name the rail ("IRIS" or "OTHER")
-- instead of the card brand, and myDATA expects payment type 8 for IRIS — so a
-- dedicated tender is required; folding it into OTHER would lose that
-- distinction on the fiscal document.
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'IRIS';
