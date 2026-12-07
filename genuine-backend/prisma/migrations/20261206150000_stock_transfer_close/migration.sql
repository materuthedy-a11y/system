-- A SENT/PARTIAL transfer can be closed: undelivered stock is returned to source or recorded as lost.
ALTER TABLE "StockTransfer" ADD COLUMN IF NOT EXISTS "closedBy" TEXT;
ALTER TABLE "StockTransfer" ADD COLUMN IF NOT EXISTS "closedAt" TIMESTAMP(3);
ALTER TABLE "StockTransfer" ADD COLUMN IF NOT EXISTS "closeReason" TEXT;
ALTER TABLE "StockTransfer" ADD COLUMN IF NOT EXISTS "closeResolution" TEXT;
ALTER TABLE "StockTransferItem" ADD COLUMN IF NOT EXISTS "returnedQuantity" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "StockTransferItem" ADD COLUMN IF NOT EXISTS "lostQuantity" DOUBLE PRECISION NOT NULL DEFAULT 0;
