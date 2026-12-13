ALTER TABLE "Creator"
  ADD COLUMN "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "totpSecretEncrypted" TEXT,
  ADD COLUMN "pendingTotpSecretEncrypted" TEXT,
  ADD COLUMN "lastTotpStep" INTEGER;

CREATE TABLE "CreatorMfaChallenge" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "challengeTokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CreatorMfaChallenge_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreatorMfaChallenge_challengeTokenHash_key" ON "CreatorMfaChallenge"("challengeTokenHash");
CREATE INDEX "CreatorMfaChallenge_creatorId_expiresAt_consumedAt_idx" ON "CreatorMfaChallenge"("creatorId", "expiresAt", "consumedAt");
ALTER TABLE "CreatorMfaChallenge" ADD CONSTRAINT "CreatorMfaChallenge_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TYPE "RecoveryCodePurpose" AS ENUM ('ACCOUNT_RECOVERY', 'MFA_BACKUP');
CREATE TABLE "CreatorRecoveryCode" (
  "id" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "purpose" "RecoveryCodePurpose" NOT NULL,
  "codeHash" TEXT NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CreatorRecoveryCode_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreatorRecoveryCode_creatorId_purpose_codeHash_key" ON "CreatorRecoveryCode"("creatorId", "purpose", "codeHash");
CREATE INDEX "CreatorRecoveryCode_creatorId_purpose_usedAt_idx" ON "CreatorRecoveryCode"("creatorId", "purpose", "usedAt");
ALTER TABLE "CreatorRecoveryCode" ADD CONSTRAINT "CreatorRecoveryCode_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "Creator"("id") ON DELETE CASCADE ON UPDATE CASCADE;
