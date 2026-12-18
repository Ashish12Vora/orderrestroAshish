-- Add HELD status to KotStatus enum for course pacing / hold-fire controls.
-- A held ticket is accepted by the system but withheld from the kitchen until fired.
ALTER TYPE "KotStatus" ADD VALUE IF NOT EXISTS 'HELD' BEFORE 'ACCEPTED';
