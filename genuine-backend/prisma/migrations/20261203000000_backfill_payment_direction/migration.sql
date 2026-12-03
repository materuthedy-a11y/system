-- Sales-invoice and purchase-order payments were created without direction/referenceType,
-- so the finance register's Money in / Money out filters skipped them. Backfill using the
-- same rule reports already apply (paymentDirection): invoice payments are inflows,
-- everything else is an outflow. Only rows with a NULL value are touched.

UPDATE "Payment"
SET "referenceType" = 'SalesInvoice', "referenceId" = COALESCE("referenceId", "invoiceId")
WHERE "referenceType" IS NULL AND "invoiceId" IS NOT NULL;

UPDATE "Payment"
SET "referenceType" = 'PurchaseOrder', "referenceId" = COALESCE("referenceId", "poId")
WHERE "referenceType" IS NULL AND "poId" IS NOT NULL;

UPDATE "Payment"
SET "direction" = CASE
  WHEN "invoiceId" IS NOT NULL OR "referenceType" = 'SalesInvoice' THEN 'INFLOW'
  ELSE 'OUTFLOW'
END
WHERE "direction" IS NULL;
