CREATE TYPE "MarketingDraftChannel" AS ENUM ('SOCIAL_POST', 'EMAIL_DRAFT', 'LANDING_PAGE_OUTLINE');
CREATE TYPE "MarketingDraftStatus" AS ENUM ('NEEDS_REVIEW', 'APPROVED', 'REJECTED');

CREATE TABLE "MarketingDraft" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "blueprintId" TEXT NOT NULL,
  "channel" "MarketingDraftChannel" NOT NULL,
  "audienceHypothesis" VARCHAR(300) NOT NULL,
  "contentGoal" VARCHAR(300) NOT NULL,
  "evidenceSnapshot" JSONB NOT NULL,
  "creatorAssumptions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "draftOutline" TEXT[] NOT NULL,
  "factualClaimPolicy" TEXT NOT NULL,
  "assemblerVersion" TEXT NOT NULL DEFAULT '1',
  "status" "MarketingDraftStatus" NOT NULL DEFAULT 'NEEDS_REVIEW',
  "reviewNote" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MarketingDraft_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MarketingDraft_id_creatorId_key" UNIQUE ("id", "creatorId"),
  CONSTRAINT "MarketingDraft_creatorId_fkey"
    FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "MarketingDraft_blueprintId_creatorId_fkey"
    FOREIGN KEY ("blueprintId", "creatorId")
    REFERENCES "ProductServiceBlueprint"("id", "creatorId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "MarketingDraft_creatorId_status_updatedAt_idx"
  ON "MarketingDraft"("creatorId", "status", "updatedAt");
CREATE INDEX "MarketingDraft_blueprintId_creatorId_createdAt_idx"
  ON "MarketingDraft"("blueprintId", "creatorId", "createdAt");

-- Add dedicated permissions for existing Creator accounts without changing prior choices.
INSERT INTO "CreatorPermission" ("id", "creatorId", "resource", "action", "granted", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, c."id", p."resource", p."action", TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Creator" c
CROSS JOIN (VALUES
  ('marketing_draft', 'read'),
  ('marketing_draft', 'manage')
) AS p("resource", "action")
ON CONFLICT ("creatorId", "resource", "action") DO NOTHING;
