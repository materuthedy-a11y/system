-- Ask (Uliza) answer feedback: 👍/👎 with a reason, kept for the business's quality report.
CREATE TABLE "CopilotFeedback" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "messageId" TEXT,
    "rating" TEXT NOT NULL,
    "reason" TEXT,
    "comment" TEXT,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CopilotFeedback_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CopilotFeedback_messageId_key" ON "CopilotFeedback"("messageId");
CREATE INDEX "CopilotFeedback_businessId_createdAt_idx" ON "CopilotFeedback"("businessId", "createdAt");
CREATE INDEX "CopilotFeedback_businessId_rating_idx" ON "CopilotFeedback"("businessId", "rating");

ALTER TABLE "CopilotFeedback" ADD CONSTRAINT "CopilotFeedback_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CopilotFeedback" ADD CONSTRAINT "CopilotFeedback_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "CopilotMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
