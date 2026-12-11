-- Link each persisted session to one durable conversation transcript.
ALTER TABLE "Conversation" ADD COLUMN "sessionId" TEXT;

CREATE UNIQUE INDEX "Conversation_sessionId_key" ON "Conversation"("sessionId");

ALTER TABLE "Conversation"
ADD CONSTRAINT "Conversation_sessionId_fkey"
FOREIGN KEY ("sessionId") REFERENCES "Session"("sessionId")
ON DELETE CASCADE ON UPDATE CASCADE;
