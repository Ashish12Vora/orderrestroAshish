-- CreateTable
CREATE TABLE "allergen_configs" (
    "branchId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "version" TEXT NOT NULL,
    "catalog" JSONB NOT NULL DEFAULT '[]',
    "reference" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "allergen_configs_pkey" PRIMARY KEY ("branchId")
);

-- CreateTable
CREATE TABLE "allergen_subjects" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "ingredientId" TEXT,
    "menuItemId" TEXT,
    "modifierId" TEXT,

    CONSTRAINT "allergen_subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allergen_revisions" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "parentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sourceIds" TEXT[] NOT NULL,
    "catalogVersion" TEXT NOT NULL,
    "catalog" JSONB NOT NULL,
    "sourceScope" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "allergen_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allergen_sources" (
    "id" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "supplierId" TEXT,
    "reference" TEXT NOT NULL,
    "evidenceDate" TEXT NOT NULL,
    "validUntil" TIMESTAMP(3),
    "results" JSONB NOT NULL,

    CONSTRAINT "allergen_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allergen_reviews" (
    "parentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "id" TEXT NOT NULL,
    "revisionId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "coverageConfirmed" BOOLEAN NOT NULL,
    "reviewedById" TEXT NOT NULL,
    "reviewedByName" TEXT NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nextReviewAt" TIMESTAMP(3),

    CONSTRAINT "allergen_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "allergen_subjects_ingredientId_key" ON "allergen_subjects"("ingredientId");

-- CreateIndex
CREATE UNIQUE INDEX "allergen_subjects_menuItemId_key" ON "allergen_subjects"("menuItemId");

-- CreateIndex
CREATE UNIQUE INDEX "allergen_subjects_modifierId_key" ON "allergen_subjects"("modifierId");

-- CreateIndex
CREATE INDEX "allergen_subjects_branchId_idx" ON "allergen_subjects"("branchId");

-- CreateIndex
CREATE INDEX "allergen_revisions_subjectId_createdAt_idx" ON "allergen_revisions"("subjectId", "createdAt");

-- CreateIndex
CREATE INDEX "allergen_sources_revisionId_idx" ON "allergen_sources"("revisionId");

-- CreateIndex
CREATE INDEX "allergen_reviews_revisionId_reviewedAt_idx" ON "allergen_reviews"("revisionId", "reviewedAt");

-- AddForeignKey
ALTER TABLE "allergen_configs" ADD CONSTRAINT "allergen_configs_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allergen_subjects" ADD CONSTRAINT "allergen_subjects_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allergen_subjects" ADD CONSTRAINT "allergen_subjects_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allergen_subjects" ADD CONSTRAINT "allergen_subjects_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "menu_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allergen_subjects" ADD CONSTRAINT "allergen_subjects_modifierId_fkey" FOREIGN KEY ("modifierId") REFERENCES "modifiers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allergen_revisions" ADD CONSTRAINT "allergen_revisions_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "allergen_subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allergen_sources" ADD CONSTRAINT "allergen_sources_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "allergen_revisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allergen_sources" ADD CONSTRAINT "allergen_sources_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allergen_reviews" ADD CONSTRAINT "allergen_reviews_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "allergen_revisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE allergen_subjects ADD CONSTRAINT allergen_subject_one_entity
  CHECK (num_nonnulls("ingredientId", "menuItemId", "modifierId") = 1);
ALTER TABLE allergen_reviews ADD CONSTRAINT allergen_review_confirmed CHECK ("coverageConfirmed");

-- Idempotent sync replay is allowed; evidence cannot be rewritten or removed.
CREATE FUNCTION allergen_evidence_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN OLD; END IF;
  RAISE EXCEPTION '% is append-only; create a new declaration or review', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER allergen_subject_immutable BEFORE UPDATE OR DELETE ON allergen_subjects FOR EACH ROW EXECUTE FUNCTION allergen_evidence_append_only();
CREATE TRIGGER allergen_revision_immutable BEFORE UPDATE OR DELETE ON allergen_revisions FOR EACH ROW EXECUTE FUNCTION allergen_evidence_append_only();
CREATE TRIGGER allergen_source_immutable BEFORE UPDATE OR DELETE ON allergen_sources FOR EACH ROW EXECUTE FUNCTION allergen_evidence_append_only();
CREATE TRIGGER allergen_review_immutable BEFORE UPDATE OR DELETE ON allergen_reviews FOR EACH ROW EXECUTE FUNCTION allergen_evidence_append_only();

CREATE FUNCTION allergen_scope_guard() RETURNS trigger AS $$
DECLARE target_branch text;
BEGIN
  IF TG_TABLE_NAME = 'allergen_subjects' THEN
    IF NEW."ingredientId" IS NOT NULL THEN SELECT "branchId" INTO target_branch FROM ingredients WHERE id = NEW."ingredientId";
    ELSIF NEW."menuItemId" IS NOT NULL THEN SELECT "branchId" INTO target_branch FROM menu_items WHERE id = NEW."menuItemId";
    ELSE SELECT g."branchId" INTO target_branch FROM modifiers m JOIN modifier_groups g ON g.id = m."groupId" WHERE m.id = NEW."modifierId";
    END IF;
    IF target_branch IS DISTINCT FROM NEW."branchId" THEN RAISE EXCEPTION 'Allergen subject is outside its branch' USING ERRCODE = '23503'; END IF;
  ELSIF TG_TABLE_NAME = 'allergen_sources' THEN
    IF NOT EXISTS (SELECT 1 FROM allergen_revisions WHERE id = NEW."revisionId" AND NEW.id = ANY("sourceIds")) THEN RAISE EXCEPTION 'Source is not part of this immutable declaration' USING ERRCODE = '23503'; END IF;
    IF NEW."supplierId" IS NOT NULL THEN
    SELECT s."branchId" INTO target_branch FROM allergen_revisions r JOIN allergen_subjects s ON s.id = r."subjectId" WHERE r.id = NEW."revisionId";
    IF NOT EXISTS (SELECT 1 FROM suppliers WHERE id = NEW."supplierId" AND "branchId" = target_branch) THEN RAISE EXCEPTION 'Allergen supplier is outside its branch' USING ERRCODE = '23503'; END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'allergen_reviews' THEN
    IF EXISTS (SELECT 1 FROM unnest(NEW."parentIds") p WHERE NOT EXISTS (SELECT 1 FROM allergen_reviews r WHERE r.id = p AND r."revisionId" = NEW."revisionId")) THEN
      RAISE EXCEPTION 'Allergen review parent is missing or belongs to another revision' USING ERRCODE = '23503';
    END IF;
  ELSIF TG_TABLE_NAME = 'allergen_revisions' THEN
    IF EXISTS (SELECT 1 FROM unnest(NEW."parentIds") p WHERE NOT EXISTS (SELECT 1 FROM allergen_revisions r WHERE r.id = p AND r."subjectId" = NEW."subjectId")) THEN
      RAISE EXCEPTION 'Allergen revision parent is missing or belongs to another subject' USING ERRCODE = '23503';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER allergen_subject_scope BEFORE INSERT ON allergen_subjects FOR EACH ROW EXECUTE FUNCTION allergen_scope_guard();
CREATE TRIGGER allergen_source_scope BEFORE INSERT ON allergen_sources FOR EACH ROW EXECUTE FUNCTION allergen_scope_guard();
CREATE TRIGGER allergen_revision_scope BEFORE INSERT ON allergen_revisions FOR EACH ROW EXECUTE FUNCTION allergen_scope_guard();

CREATE TRIGGER allergen_review_scope BEFORE INSERT ON allergen_reviews FOR EACH ROW EXECUTE FUNCTION allergen_scope_guard();
