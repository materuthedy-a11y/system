-- Low-stock alerts fire once when stock falls to/below the threshold and re-arm only after
-- stock rises above it again (owner decision, 04/12/2026), instead of one alert per day.
ALTER TABLE "StockBalance" ADD COLUMN "lowStockAlertedAt" TIMESTAMP(3);

-- Pairs that already received an alert and are still low count as alerted, so deploying this
-- change does not send a fresh burst of alerts for stock everybody has already been told about.
UPDATE "StockBalance" s
SET "lowStockAlertedAt" = latest."createdAt"
FROM (
  SELECT split_part(n."idempotencyKey", ':', 2) AS "productId",
         split_part(n."idempotencyKey", ':', 3) AS "locationId",
         MAX(n."createdAt") AS "createdAt"
  FROM "Notification" n
  WHERE n."eventType" = 'LOW_STOCK' AND n."idempotencyKey" LIKE 'LOW_STOCK:%'
  GROUP BY 1, 2
) latest, "Product" p
WHERE s."productId" = latest."productId"
  AND s."locationId" = latest."locationId"
  AND p."id" = s."productId"
  AND s."quantity" <= GREATEST(p."reorderLevel", p."minimumStock");
