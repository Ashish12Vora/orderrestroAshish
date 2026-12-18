-- Counter takeaway contact: phone typed at the POS till alongside the
-- guest name, so staff can call the customer when the order is ready.
ALTER TABLE "orders" ADD COLUMN "guestPhone" TEXT;
