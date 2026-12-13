-- Dedicated least-privilege access for opportunity intelligence.
INSERT INTO "CreatorPermission" ("id", "creatorId", "resource", "action", "granted", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, c."id", p."resource", p."action", TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Creator" c
CROSS JOIN (VALUES
  ('opportunity', 'read'),
  ('opportunity', 'manage')
) AS p("resource", "action")
ON CONFLICT ("creatorId", "resource", "action") DO NOTHING;
