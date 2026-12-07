-- Readable help desk ticket numbers (HD-YYYYMM-00001), replacing a slice of the internal id.
ALTER TABLE "FeedbackSubmission" ADD COLUMN "ticketNumber" TEXT;

-- Existing tickets get numbers in creation order within each business and business month
-- (East Africa time, the businesses' default zone).
WITH numbered AS (
  SELECT
    "id",
    to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Dar_es_Salaam', 'YYYYMM') AS ym,
    ROW_NUMBER() OVER (
      PARTITION BY "businessId",
        to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Dar_es_Salaam', 'YYYYMM')
      ORDER BY "createdAt", "id"
    ) AS seq
  FROM "FeedbackSubmission"
)
UPDATE "FeedbackSubmission" f
SET "ticketNumber" = 'HD-' || numbered.ym || '-' || lpad(numbered.seq::text, 5, '0')
FROM numbered
WHERE numbered."id" = f."id";

CREATE UNIQUE INDEX "FeedbackSubmission_businessId_ticketNumber_key"
  ON "FeedbackSubmission"("businessId", "ticketNumber");
