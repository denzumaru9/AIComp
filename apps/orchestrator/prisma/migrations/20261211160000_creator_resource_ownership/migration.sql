ALTER TABLE "Project" ADD COLUMN "creatorId" TEXT;
CREATE INDEX "Project_creatorId_status_updatedAt_idx" ON "Project"("creatorId", "status", "updatedAt");
ALTER TABLE "Project" ADD CONSTRAINT "Project_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Task" ADD COLUMN "creatorId" TEXT;
CREATE INDEX "Task_creatorId_status_updatedAt_idx" ON "Task"("creatorId", "status", "updatedAt");
ALTER TABLE "Task" ADD CONSTRAINT "Task_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ActivityLog" ADD COLUMN "creatorId" TEXT;
CREATE INDEX "ActivityLog_creatorId_timestamp_idx" ON "ActivityLog"("creatorId", "timestamp");
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
