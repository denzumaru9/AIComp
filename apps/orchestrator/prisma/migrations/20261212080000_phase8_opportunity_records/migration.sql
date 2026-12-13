CREATE TABLE "OpportunityRecord" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "demandEvidenceCount" INTEGER NOT NULL,
  "evidenceRefs" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "customerFit" DOUBLE PRECISION NOT NULL,
  "deliveryReadiness" DOUBLE PRECISION NOT NULL,
  "revenuePotential" TEXT NOT NULL,
  "capturedAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL,
  "score" INTEGER,
  "confidence" TEXT NOT NULL,
  "components" JSONB,
  "limitations" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OpportunityRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OpportunityRecord_id_creatorId_key" ON "OpportunityRecord"("id", "creatorId");
CREATE INDEX "OpportunityRecord_creatorId_status_updatedAt_idx" ON "OpportunityRecord"("creatorId", "status", "updatedAt");
CREATE INDEX "OpportunityRecord_creatorId_score_updatedAt_idx" ON "OpportunityRecord"("creatorId", "score", "updatedAt");
ALTER TABLE "OpportunityRecord" ADD CONSTRAINT "OpportunityRecord_creatorId_fkey"
  FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
