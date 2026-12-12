-- Data-bearing regression fixture for the Phase 8 evidence-reference deduplication migration.
-- Run only against the disposable CI database after all Prisma migrations have been applied.
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF current_database() <> 'aicomp_ci' THEN
    RAISE EXCEPTION 'Refusing to run migration fixture outside aicomp_ci (database=%)', current_database();
  END IF;
END $$;

DROP INDEX IF EXISTS "EvidenceReference_creatorId_recordId_contentHash_locator_key";

INSERT INTO "Creator" ("id", "email", "displayName", "passwordHash", "createdAt", "updatedAt")
VALUES ('mig-fixture-creator', 'phase8-migration-fixture@invalid.example', 'Migration Fixture', 'not-a-real-password-hash', NOW(), NOW());

INSERT INTO "KnowledgeSource" ("id", "creatorId", "kind", "displayName", "trustClass", "policyState", "createdAt", "updatedAt")
VALUES ('mig-fixture-source', 'mig-fixture-creator', 'USER_TEXT', 'Migration fixture source', 'USER_SUPPLIED', 'APPROVED', NOW(), NOW());

INSERT INTO "KnowledgeRecord" ("id", "creatorId", "sourceId", "title", "contentType", "contentHash", "version", "retrievedAt", "freshnessState", "createdAt", "updatedAt")
VALUES ('mig-fixture-record', 'mig-fixture-creator', 'mig-fixture-source', 'Migration fixture record', 'text/plain', 'record-hash', 1, NOW(), 'CURRENT', NOW(), NOW());

INSERT INTO "OpportunityRecord" (
  "id", "creatorId", "category", "demandEvidenceCount", "evidenceRefs", "customerFit",
  "deliveryReadiness", "revenuePotential", "capturedAt", "status", "score", "confidence",
  "limitations", "createdAt", "updatedAt"
)
VALUES
  ('mig-fixture-with-canonical', 'mig-fixture-creator', 'fixture', 2, ARRAY['evidence-a'], 0.8,
   0.8, 'medium', NOW(), 'TRIAGE', 70, 'MEDIUM', ARRAY[]::TEXT[], NOW(), NOW()),
  ('mig-fixture-without-canonical', 'mig-fixture-creator', 'fixture', 2, ARRAY['evidence-a'], 0.8,
   0.8, 'medium', NOW(), 'TRIAGE', 70, 'MEDIUM', ARRAY[]::TEXT[], NOW(), NOW());

INSERT INTO "EvidenceReference" (
  "id", "creatorId", "recordId", "contentHash", "locator", "trustClass", "retrievedAt", "createdAt"
)
VALUES
  ('mig-fixture-evidence-a', 'mig-fixture-creator', 'mig-fixture-record', 'same-hash', 'text:0', 'USER_SUPPLIED', NOW(), TIMESTAMP '2026-12-01 00:00:00'),
  ('mig-fixture-evidence-b', 'mig-fixture-creator', 'mig-fixture-record', 'same-hash', 'text:0', 'USER_SUPPLIED', NOW(), TIMESTAMP '2026-12-02 00:00:00'),
  ('mig-fixture-evidence-c', 'mig-fixture-creator', 'mig-fixture-record', 'same-hash', 'text:0', 'USER_SUPPLIED', NOW(), TIMESTAMP '2026-12-03 00:00:00');

-- Case 1: canonical opportunity link exists; its review metadata must win.
INSERT INTO "OpportunityEvidenceReference" ("id", "creatorId", "opportunityId", "evidenceReferenceId", "qualityLabel", "qualityNote", "createdAt")
VALUES
  ('mig-fixture-canonical-link', 'mig-fixture-creator', 'mig-fixture-with-canonical', 'mig-fixture-evidence-a', 'STRONG', 'canonical-review', TIMESTAMP '2026-12-01 00:00:00'),
  ('mig-fixture-duplicate-link-1', 'mig-fixture-creator', 'mig-fixture-with-canonical', 'mig-fixture-evidence-b', 'MODERATE', 'duplicate-review', TIMESTAMP '2026-12-02 00:00:00'),
  ('mig-fixture-duplicate-link-2', 'mig-fixture-creator', 'mig-fixture-with-canonical', 'mig-fixture-evidence-c', 'WEAK', 'later-review', TIMESTAMP '2026-12-03 00:00:00');

-- Case 2: no canonical opportunity link exists; the earliest duplicate link is promoted.
INSERT INTO "OpportunityEvidenceReference" ("id", "creatorId", "opportunityId", "evidenceReferenceId", "qualityLabel", "qualityNote", "createdAt")
VALUES
  ('mig-fixture-promoted-link', 'mig-fixture-creator', 'mig-fixture-without-canonical', 'mig-fixture-evidence-b', 'UNASSESSED', NULL, TIMESTAMP '2026-12-02 00:00:00'),
  ('mig-fixture-later-link', 'mig-fixture-creator', 'mig-fixture-without-canonical', 'mig-fixture-evidence-c', 'MODERATE', 'preserved-review-note', TIMESTAMP '2026-12-03 00:00:00');

\ir ../apps/orchestrator/prisma/migrations/20261212140000_phase8_evidence_reference_deduplication/migration.sql

DO $$
DECLARE
  evidence_count INTEGER;
  canonical_link_count INTEGER;
  promoted_link_count INTEGER;
  canonical_label TEXT;
  canonical_note TEXT;
  promoted_id TEXT;
  promoted_label TEXT;
  promoted_note TEXT;
BEGIN
  SELECT COUNT(*) INTO evidence_count
  FROM "EvidenceReference"
  WHERE "creatorId" = 'mig-fixture-creator';
  IF evidence_count <> 1 THEN
    RAISE EXCEPTION 'Expected one canonical evidence reference, found %', evidence_count;
  END IF;

  SELECT COUNT(*) INTO canonical_link_count
  FROM "OpportunityEvidenceReference"
  WHERE "creatorId" = 'mig-fixture-creator'
    AND "opportunityId" = 'mig-fixture-with-canonical'
    AND "evidenceReferenceId" = 'mig-fixture-evidence-a';
  IF canonical_link_count <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one canonical opportunity link, found %', canonical_link_count;
  END IF;

  SELECT "qualityLabel"::TEXT, "qualityNote"
  INTO canonical_label, canonical_note
  FROM "OpportunityEvidenceReference"
  WHERE "id" = 'mig-fixture-canonical-link';
  IF canonical_label <> 'STRONG' OR canonical_note <> 'canonical-review' THEN
    RAISE EXCEPTION 'Canonical review metadata was not preserved: %, %', canonical_label, canonical_note;
  END IF;

  SELECT COUNT(*), MIN("id")
  INTO promoted_link_count, promoted_id
  FROM "OpportunityEvidenceReference"
  WHERE "creatorId" = 'mig-fixture-creator'
    AND "opportunityId" = 'mig-fixture-without-canonical'
    AND "evidenceReferenceId" = 'mig-fixture-evidence-a';
  IF promoted_link_count <> 1 OR promoted_id <> 'mig-fixture-promoted-link' THEN
    RAISE EXCEPTION 'Expected earliest duplicate link to be promoted; count=%, id=%', promoted_link_count, promoted_id;
  END IF;

  SELECT "qualityLabel"::TEXT, "qualityNote"
  INTO promoted_label, promoted_note
  FROM "OpportunityEvidenceReference"
  WHERE "id" = 'mig-fixture-promoted-link';
  IF promoted_label <> 'MODERATE' OR promoted_note <> 'preserved-review-note' THEN
    RAISE EXCEPTION 'Promoted review metadata was not preserved: %, %', promoted_label, promoted_note;
  END IF;
END $$;

DELETE FROM "Creator" WHERE "id" = 'mig-fixture-creator';
