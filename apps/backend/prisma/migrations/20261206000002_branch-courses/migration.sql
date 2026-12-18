-- Course assignment (#199): branch courses, an item's default course, and
-- per-line/per-ticket course snapshots. All nullable: no courses configured
-- keeps the original single-flow behaviour unchanged.
CREATE TABLE "branch_courses" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "branch_courses_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "branch_courses_branchId_sortOrder_idx"
    ON "branch_courses"("branchId", "sortOrder");

ALTER TABLE "branch_courses"
    ADD CONSTRAINT "branch_courses_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "menu_items" ADD COLUMN "defaultCourseId" TEXT;
ALTER TABLE "menu_items"
    ADD CONSTRAINT "menu_items_defaultCourseId_fkey"
    FOREIGN KEY ("defaultCourseId") REFERENCES "branch_courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "order_items" ADD COLUMN "courseId" TEXT;
ALTER TABLE "order_items" ADD COLUMN "courseNameSnapshot" TEXT;
ALTER TABLE "order_items"
    ADD CONSTRAINT "order_items_courseId_fkey"
    FOREIGN KEY ("courseId") REFERENCES "branch_courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "kots" ADD COLUMN "courseId" TEXT;
ALTER TABLE "kots" ADD COLUMN "courseNameSnapshot" TEXT;
ALTER TABLE "kots"
    ADD CONSTRAINT "kots_courseId_fkey"
    FOREIGN KEY ("courseId") REFERENCES "branch_courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
