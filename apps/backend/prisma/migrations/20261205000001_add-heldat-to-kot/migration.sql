-- Add heldAt timestamp to Kot for course pacing / hold-fire controls.
ALTER TABLE "kots" ADD COLUMN "heldAt" TIMESTAMP(3);
