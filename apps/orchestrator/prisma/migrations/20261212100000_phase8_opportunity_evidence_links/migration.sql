CREATE TABLE "OpportunityEvidenceReference" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "opportunityId" TEXT NOT NULL,
  "evidenceReferenceId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OpportunityEvidenceReference_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OpportunityEvidenceReference_opportunityId_evidenceReferenceId_key"
  ON "OpportunityEvidenceReference"("opportunityId", "evidenceReferenceId");
CREATE INDEX "OpportunityEvidenceReference_creatorId_evidenceReferenceId_idx"
  ON "OpportunityEvidenceReference"("creatorId", "evidenceReferenceId");
ALTER TABLE "OpportunityEvidenceReference" ADD CONSTRAINT "OpportunityEvidenceReference_creatorId_fkey"
  FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpportunityEvidenceReference" ADD CONSTRAINT "OpportunityEvidenceReference_opportunityId_creatorId_fkey"
  FOREIGN KEY ("opportunityId", "creatorId") REFERENCES "OpportunityRecord"("id", "creatorId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpportunityEvidenceReference" ADD CONSTRAINT "OpportunityEvidenceReference_evidenceReferenceId_creatorId_fkey"
  FOREIGN KEY ("evidenceReferenceId", "creatorId") REFERENCES "EvidenceReference"("id", "creatorId") ON DELETE CASCADE ON UPDATE CASCADE;
