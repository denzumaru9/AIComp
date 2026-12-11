CREATE TABLE "Creator" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "disabledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Creator_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Creator_email_key" ON "Creator"("email");

CREATE TABLE "CreatorAuthSession" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "refreshTokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CreatorAuthSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreatorAuthSession_refreshTokenHash_key" ON "CreatorAuthSession"("refreshTokenHash");
CREATE INDEX "CreatorAuthSession_creatorId_expiresAt_idx" ON "CreatorAuthSession"("creatorId", "expiresAt");
ALTER TABLE "CreatorAuthSession" ADD CONSTRAINT "CreatorAuthSession_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CreatorPermission" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "resource" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "granted" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CreatorPermission_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreatorPermission_creatorId_resource_action_key" ON "CreatorPermission"("creatorId", "resource", "action");
CREATE INDEX "CreatorPermission_creatorId_granted_idx" ON "CreatorPermission"("creatorId", "granted");
ALTER TABLE "CreatorPermission" ADD CONSTRAINT "CreatorPermission_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SecurityAuditLog" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT,
  "action" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SecurityAuditLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SecurityAuditLog_creatorId_createdAt_idx" ON "SecurityAuditLog"("creatorId", "createdAt");
CREATE INDEX "SecurityAuditLog_action_createdAt_idx" ON "SecurityAuditLog"("action", "createdAt");
ALTER TABLE "SecurityAuditLog" ADD CONSTRAINT "SecurityAuditLog_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "CreatorSafetyState" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "emergencyStopped" BOOLEAN NOT NULL DEFAULT false,
  "reason" TEXT,
  "stoppedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CreatorSafetyState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreatorSafetyState_creatorId_key" ON "CreatorSafetyState"("creatorId");
ALTER TABLE "CreatorSafetyState" ADD CONSTRAINT "CreatorSafetyState_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Session" ADD COLUMN "creatorId" TEXT;
CREATE INDEX "Session_creatorId_status_lastActive_idx" ON "Session"("creatorId", "status", "lastActive");
ALTER TABLE "Session" ADD CONSTRAINT "Session_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
