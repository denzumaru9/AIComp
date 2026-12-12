-- Consolidate duplicate evidence references without losing opportunity links.
DROP TABLE IF EXISTS pg_temp."EvidenceReferenceDedupMap";
DROP TABLE IF EXISTS pg_temp."EvidenceOpportunityLinkDedup";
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

-- Collapse all duplicate opportunity links into one deterministic survivor per
-- Creator/opportunity/canonical evidence reference. Preserve existing canonical
-- review metadata; otherwise retain the earliest non-default duplicate metadata.
CREATE TEMP TABLE "EvidenceOpportunityLinkDedup" AS
SELECT
  duplicate_link."creatorId",
  duplicate_link."opportunityId",
  mapping."canonicalId",
  (ARRAY_AGG(duplicate_link."id" ORDER BY duplicate_link."createdAt" ASC, duplicate_link."id" ASC))[1] AS "survivorId",
  (ARRAY_AGG(duplicate_link."qualityLabel" ORDER BY duplicate_link."createdAt" ASC, duplicate_link."id" ASC)
    FILTER (WHERE duplicate_link."qualityLabel" <> 'UNASSESSED'))[1] AS "qualityLabel",
  (ARRAY_AGG(duplicate_link."qualityNote" ORDER BY duplicate_link."createdAt" ASC, duplicate_link."id" ASC)
    FILTER (WHERE duplicate_link."qualityNote" IS NOT NULL))[1] AS "qualityNote"
FROM "OpportunityEvidenceReference" duplicate_link
JOIN "EvidenceReferenceDedupMap" mapping
  ON duplicate_link."evidenceReferenceId" = mapping."duplicateId"
GROUP BY duplicate_link."creatorId", duplicate_link."opportunityId", mapping."canonicalId";

-- First enrich a canonical link when one already exists.
UPDATE "OpportunityEvidenceReference" canonical_link
SET
  "qualityLabel" = CASE
    WHEN canonical_link."qualityLabel" = 'UNASSESSED'
      THEN COALESCE(merged."qualityLabel", canonical_link."qualityLabel")
    ELSE canonical_link."qualityLabel"
  END,
  "qualityNote" = COALESCE(canonical_link."qualityNote", merged."qualityNote")
FROM "EvidenceOpportunityLinkDedup" merged
WHERE canonical_link."creatorId" = merged."creatorId"
  AND canonical_link."opportunityId" = merged."opportunityId"
  AND canonical_link."evidenceReferenceId" = merged."canonicalId";

-- If there was no canonical link, promote exactly one duplicate link instead.
UPDATE "OpportunityEvidenceReference" survivor
SET
  "evidenceReferenceId" = merged."canonicalId",
  "qualityLabel" = CASE
    WHEN survivor."qualityLabel" = 'UNASSESSED'
      THEN COALESCE(merged."qualityLabel", survivor."qualityLabel")
    ELSE survivor."qualityLabel"
  END,
  "qualityNote" = COALESCE(survivor."qualityNote", merged."qualityNote")
FROM "EvidenceOpportunityLinkDedup" merged
WHERE survivor."id" = merged."survivorId"
  AND NOT EXISTS (
    SELECT 1
    FROM "OpportunityEvidenceReference" canonical_link
    WHERE canonical_link."creatorId" = merged."creatorId"
      AND canonical_link."opportunityId" = merged."opportunityId"
      AND canonical_link."evidenceReferenceId" = merged."canonicalId"
  );

-- Remove every duplicate link; a canonical link or promoted survivor now holds
-- the relationship and its review metadata.
DELETE FROM "OpportunityEvidenceReference" duplicate_link
USING "EvidenceReferenceDedupMap" mapping, "EvidenceOpportunityLinkDedup" merged
WHERE duplicate_link."evidenceReferenceId" = mapping."duplicateId"
  AND duplicate_link."creatorId" = merged."creatorId"
  AND duplicate_link."opportunityId" = merged."opportunityId"
  AND mapping."canonicalId" = merged."canonicalId";

DELETE FROM "EvidenceReference" evidence
USING "EvidenceReferenceDedupMap" mapping
WHERE evidence."id" = mapping."duplicateId";

CREATE UNIQUE INDEX "EvidenceReference_creatorId_recordId_contentHash_locator_key"
ON "EvidenceReference"("creatorId", "recordId", "contentHash", "locator");

DROP TABLE "EvidenceOpportunityLinkDedup";
DROP TABLE "EvidenceReferenceDedupMap";
