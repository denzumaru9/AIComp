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

-- If multiple duplicate links collapse onto one canonical opportunity link,
-- choose the earliest non-default label and earliest non-empty note deterministically.
UPDATE "OpportunityEvidenceReference" canonical_link
SET
  "qualityLabel" = CASE
    WHEN canonical_link."qualityLabel" = 'UNASSESSED'
      THEN COALESCE(merged."qualityLabel", canonical_link."qualityLabel")
    ELSE canonical_link."qualityLabel"
  END,
  "qualityNote" = COALESCE(canonical_link."qualityNote", merged."qualityNote")
FROM (
  SELECT
    duplicate_link."creatorId",
    duplicate_link."opportunityId",
    mapping."canonicalId",
    (ARRAY_AGG(duplicate_link."qualityLabel" ORDER BY duplicate_link."createdAt" ASC, duplicate_link."id" ASC)
      FILTER (WHERE duplicate_link."qualityLabel" <> 'UNASSESSED'))[1] AS "qualityLabel",
    (ARRAY_AGG(duplicate_link."qualityNote" ORDER BY duplicate_link."createdAt" ASC, duplicate_link."id" ASC)
      FILTER (WHERE duplicate_link."qualityNote" IS NOT NULL))[1] AS "qualityNote"
  FROM "OpportunityEvidenceReference" duplicate_link
  JOIN "EvidenceReferenceDedupMap" mapping
    ON duplicate_link."evidenceReferenceId" = mapping."duplicateId"
  GROUP BY duplicate_link."creatorId", duplicate_link."opportunityId", mapping."canonicalId"
) merged
WHERE canonical_link."creatorId" = merged."creatorId"
  AND canonical_link."opportunityId" = merged."opportunityId"
  AND canonical_link."evidenceReferenceId" = merged."canonicalId";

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
