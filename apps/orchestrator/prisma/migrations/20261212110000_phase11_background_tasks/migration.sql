CREATE TYPE "BackgroundTaskStatus" AS ENUM (
  'QUEUED', 'RUNNING', 'RETRY_WAIT', 'WAITING_FOR_APPROVAL', 'PAUSED', 'SUCCEEDED', 'FAILED', 'CANCELLED'
);
CREATE TYPE "BackgroundTaskType" AS ENUM ('SYSTEM_HEALTH_CHECK');

CREATE TABLE "BackgroundTask" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "type" "BackgroundTaskType" NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "status" "BackgroundTaskStatus" NOT NULL DEFAULT 'QUEUED',
  "payload" JSONB NOT NULL,
  "result" JSONB,
  "errorCode" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  "runAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "nextRunAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseOwner" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "heartbeatAt" TIMESTAMP(3),
  "leaseVersion" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BackgroundTask_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BackgroundTask_id_creatorId_key" ON "BackgroundTask"("id", "creatorId");
CREATE UNIQUE INDEX "BackgroundTask_creatorId_idempotencyKey_key" ON "BackgroundTask"("creatorId", "idempotencyKey");
CREATE INDEX "BackgroundTask_status_nextRunAt_createdAt_idx" ON "BackgroundTask"("status", "nextRunAt", "createdAt");
CREATE INDEX "BackgroundTask_creatorId_status_updatedAt_idx" ON "BackgroundTask"("creatorId", "status", "updatedAt");
ALTER TABLE "BackgroundTask" ADD CONSTRAINT "BackgroundTask_creatorId_fkey"
  FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
