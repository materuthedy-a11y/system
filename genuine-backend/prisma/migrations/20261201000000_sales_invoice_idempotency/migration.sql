-- AlterTable
ALTER TABLE "SalesInvoice" ADD COLUMN "idempotencyKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "SalesInvoice_businessId_idempotencyKey_key" ON "SalesInvoice"("businessId", "idempotencyKey");
