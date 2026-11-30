CREATE UNIQUE INDEX "User_businessId_id_key" ON "User"("businessId", "id");

CREATE TABLE "UserLocationAccess" (
  "businessId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserLocationAccess_pkey" PRIMARY KEY ("businessId", "userId", "locationId")
);

CREATE INDEX "UserLocationAccess_businessId_locationId_idx"
  ON "UserLocationAccess"("businessId", "locationId");

ALTER TABLE "UserLocationAccess"
  ADD CONSTRAINT "UserLocationAccess_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UserLocationAccess"
  ADD CONSTRAINT "UserLocationAccess_businessId_userId_fkey"
  FOREIGN KEY ("businessId", "userId") REFERENCES "User"("businessId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UserLocationAccess"
  ADD CONSTRAINT "UserLocationAccess_businessId_locationId_fkey"
  FOREIGN KEY ("businessId", "locationId") REFERENCES "Location"("businessId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "UserLocationAccess" ("businessId", "userId", "locationId")
SELECT "Location"."businessId", "Location"."managerId", "Location"."id"
FROM "Location"
JOIN "User"
  ON "User"."businessId" = "Location"."businessId"
  AND "User"."id" = "Location"."managerId"
WHERE "Location"."managerId" IS NOT NULL
ON CONFLICT ("businessId", "userId", "locationId") DO NOTHING;
