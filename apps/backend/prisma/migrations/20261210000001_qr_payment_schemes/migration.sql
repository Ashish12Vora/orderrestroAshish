-- Local QR payment schemes (Pix, SEPA/EPC, QRIS) beside the existing UPI id. Additive.
ALTER TABLE "restaurants"
  ADD COLUMN "qrScheme" TEXT,
  ADD COLUMN "qrAccount" TEXT,
  ADD COLUMN "qrPayeeCity" TEXT;
