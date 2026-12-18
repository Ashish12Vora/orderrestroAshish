-- Reservation guest email toggles/lead time on the branch, and the
-- per-reservation public manage/cancel token (#200/#232).
ALTER TABLE "branches" ADD COLUMN "reservationEmailsEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "branches" ADD COLUMN "reservationRemindersEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "branches" ADD COLUMN "reservationReminderLeadHours" INTEGER NOT NULL DEFAULT 24;

ALTER TABLE "reservations" ADD COLUMN "publicToken" TEXT;
CREATE UNIQUE INDEX "reservations_publicToken_key" ON "reservations"("publicToken");
