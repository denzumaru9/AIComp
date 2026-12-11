-- Consolidate duplicate evidence references without losing opportunity links.
DROP TABLE IF EXISTS "EvidenceReferenceDedupMap";
CREATE TEMP TABLE "EvidenceReferenceDedupMap" AS
SELECT "id" AS "duplicateId", "canonicalId"
FROM (
  SELECT
    "id",
    FIRST_VALUE("id") OVER (
      PARTITION BY "creatorId", "recordId", "contentHash", "locator"
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS "canonicalId",
    ROW_NUMBER() OVER (
      PARTITION BY "creatorId", "recordId", "contentHash", "locator"
      ORDER BY "createdAt" ASC, "id" ASC
    ) AS "rowNumber"
  FROM "EvidenceReference"
) ranked
WHERE "rowNumber" > 1;

-- When both references were attached to the same opportunity, retain the
-- canonical link and carry over review metadata only where it is not set.
UPDATE "OpportunityEvidenceReference" canonical_link
SET
  "qualityLabel" = CASE
    WHEN canonical_link."qualityLabel" = 'UNASSESSED' THEN duplicate_link."qualityLabel"
    ELSE canonical_link."qualityLabel"
  END,
  "qualityNote" = COALESCE(canonical_link."qualityNote", duplicate_link."qualityNote")
FROM "OpportunityEvidenceReference" duplicate_link
JOIN "EvidenceReferenceDedupMap" mapping
  ON duplicate_link."evidenceReferenceId" = mapping."duplicateId"
WHERE canonical_link."creatorId" = duplicate_link."creatorId"
  AND canonical_link."opportunityId" = duplicate_link."opportunityId"
  AND canonical_link."evidenceReferenceId" = mapping."canonicalId";

-- Avoid unique (opportunityId, evidenceReferenceId) conflicts when both
-- duplicate and canonical references were already attached to one opportunity.
DELETE FROM "OpportunityEvidenceReference" duplicate_link
USING "EvidenceReferenceDedupMap" mapping
WHERE duplicate_link."evidenceReferenceId" = mapping."duplicateId"
  AND EXISTS (
    SELECT 1
    FROM "OpportunityEvidenceReference" canonical_link
    WHERE canonical_link."creatorId" = duplicate_link."creatorId"
      AND canonical_link."opportunityId" = duplicate_link."opportunityId"
      AND canonical_link."evidenceReferenceId" = mapping."canonicalId"
  );

UPDATE "OpportunityEvidenceReference" link
SET "evidenceReferenceId" = mapping."canonicalId"
FROM "EvidenceReferenceDedupMap" mapping
WHERE link."evidenceReferenceId" = mapping."duplicateId";

DELETE FROM "EvidenceReference" evidence
USING "EvidenceReferenceDedupMap" mapping
WHERE evidence."id" = mapping."duplicateId";

CREATE UNIQUE INDEX "EvidenceReference_creatorId_recordId_contentHash_locator_key"
ON "EvidenceReference"("creatorId", "recordId", "contentHash", "locator");

DROP TABLE "EvidenceReferenceDedupMap";
