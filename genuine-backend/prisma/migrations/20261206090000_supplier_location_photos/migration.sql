-- SupplierPhoto and LocationPhoto were added to schema.prisma without a migration, so databases
-- built only from migrations (e.g. production) had no such tables and supplier/location queries
-- failed with Prisma P2021. Written to be safe on databases where the tables already exist.

CREATE UNIQUE INDEX IF NOT EXISTS "Supplier_businessId_id_key" ON "Supplier"("businessId", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "Location_businessId_id_key" ON "Location"("businessId", "id");

CREATE TABLE IF NOT EXISTS "SupplierPhoto" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "contentType" TEXT NOT NULL DEFAULT 'image/webp',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SupplierPhoto_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LocationPhoto" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "contentType" TEXT NOT NULL DEFAULT 'image/webp',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LocationPhoto_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SupplierPhoto_supplierId_key" ON "SupplierPhoto"("supplierId");
CREATE UNIQUE INDEX IF NOT EXISTS "SupplierPhoto_businessId_supplierId_key" ON "SupplierPhoto"("businessId", "supplierId");
CREATE INDEX IF NOT EXISTS "SupplierPhoto_businessId_supplierId_idx" ON "SupplierPhoto"("businessId", "supplierId");

CREATE UNIQUE INDEX IF NOT EXISTS "LocationPhoto_locationId_key" ON "LocationPhoto"("locationId");
CREATE UNIQUE INDEX IF NOT EXISTS "LocationPhoto_businessId_locationId_key" ON "LocationPhoto"("businessId", "locationId");
CREATE INDEX IF NOT EXISTS "LocationPhoto_businessId_locationId_idx" ON "LocationPhoto"("businessId", "locationId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SupplierPhoto_businessId_fkey' AND connamespace = (SELECT oid FROM pg_namespace WHERE nspname = current_schema())) THEN
    ALTER TABLE "SupplierPhoto" ADD CONSTRAINT "SupplierPhoto_businessId_fkey"
      FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SupplierPhoto_businessId_supplierId_fkey' AND connamespace = (SELECT oid FROM pg_namespace WHERE nspname = current_schema())) THEN
    ALTER TABLE "SupplierPhoto" ADD CONSTRAINT "SupplierPhoto_businessId_supplierId_fkey"
      FOREIGN KEY ("businessId", "supplierId") REFERENCES "Supplier"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LocationPhoto_businessId_fkey' AND connamespace = (SELECT oid FROM pg_namespace WHERE nspname = current_schema())) THEN
    ALTER TABLE "LocationPhoto" ADD CONSTRAINT "LocationPhoto_businessId_fkey"
      FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LocationPhoto_businessId_locationId_fkey' AND connamespace = (SELECT oid FROM pg_namespace WHERE nspname = current_schema())) THEN
    ALTER TABLE "LocationPhoto" ADD CONSTRAINT "LocationPhoto_businessId_locationId_fkey"
      FOREIGN KEY ("businessId", "locationId") REFERENCES "Location"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
