CREATE TYPE "OpportunityReviewStatus" AS ENUM ('PENDING', 'REVIEWED', 'NEEDS_MORE_EVIDENCE', 'REJECTED');
CREATE TYPE "OpportunityEvidenceQuality" AS ENUM ('UNASSESSED', 'WEAK', 'MODERATE', 'STRONG');
ALTER TABLE "OpportunityRecord"
  ADD COLUMN "reviewStatus" "OpportunityReviewStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "reviewNote" TEXT,
  ADD COLUMN "reviewedAt" TIMESTAMP(3);
ALTER TABLE "OpportunityEvidenceReference"
  ADD COLUMN "qualityLabel" "OpportunityEvidenceQuality" NOT NULL DEFAULT 'UNASSESSED',
  ADD COLUMN "qualityNote" TEXT;
